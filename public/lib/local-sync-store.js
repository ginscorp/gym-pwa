import { openGymDatabase, requestResult as req, transactionResult } from "../db.js";
import { ENTITIES, canonicalJson, keyOf, uuid, wireOperation } from "./entity-contract.js";

import { nextSetWriteVersion, sameCatalogVersion, samePullVersion, validPullVersion } from "./pull-version.js";
import { roundOne, sumVolume } from "./calculations.js";

const stores = ["sessions","sets","settings","exercises","sync_queue","server_shadow","sync_meta","sync_recovery","current_workout_state","workout_drafts","exercise_history_cache"];
const copyPayload = value => JSON.parse(JSON.stringify(value));
const sameEntity = (row, entity, id) => row.entity === entity && row.entity_id === id;
const get = (store, key) => req(store.get(key));
const rows = store => req(store.getAll());
const settingValue = row => row == null ? row : {key:row.key,value:row.value};
const pendingRestoreKey = "pending_history_restore";
const restoredHistoryKey = "history_restore_receipts";
const supplementalCacheKeys = ["fitness_archive_offline_v1","fitness_journal_offline_v1","calculated_e1rm_offline_v1"];

export async function beginHistoryRestore() {
  if (navigator.onLine) throw new Error("Сначала переведите устройство в офлайн.");
  return transaction(async s=>{
    const existing = (await get(s.sync_meta,pendingRestoreKey))?.value;
    if (existing) return existing;
    const owner = (await get(s.sync_meta,"history_restore_owner"))?.value;
    if (!owner) throw new Error("Для восстановления нужен ранее подтверждённый аккаунт.");
    const pending = { id:uuid(),owner };
    s.sync_meta.put({ key:pendingRestoreKey,value:pending });
    return pending;
  });
}

export function validRestoreSnapshot(body) {
  const validRev = rev => Number.isSafeInteger(rev) && rev >= 0;
  const object = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
  const keyedRows = (list,key) => Array.isArray(list) && list.every(row=>object(row) && typeof row[key] === "string" && row[key]) &&
    new Set(list.map(row=>row[key])).size === list.length;
  if (!body || body.protocol !== 2 || !validRev(body.dataset_rev) || body.version !== undefined ||
      !keyedRows(body.exercises,"exercise_id") || !keyedRows(body.sessions,"session_id") || !keyedRows(body.sets,"set_id") ||
      ![body.settings,body.setting_revs,body.metadata].every(object) ||
      !Array.isArray(body.tombstones) || !Array.isArray(body.deleted_session_ids) || !Array.isArray(body.deleted_set_ids)) return false;
  const sessions = new Set(body.sessions.map(row=>row.session_id));
  const sets = new Set(body.sets.map(row=>row.set_id));
  const tombstoneIds = new Set(body.tombstones.map(row=>row && keyOf(row.entity,row.entity_id)));
  return body.sessions.every(row=>validRev(row.rev)) &&
    body.sets.every(row=>validRev(row.rev) && sessions.has(row.session_id)) &&
    Object.keys(body.settings).every(key=>Object.hasOwn(body.setting_revs,key) && validRev(body.setting_revs[key])) &&
    body.tombstones.length === tombstoneIds.size &&
    body.tombstones.every(row=>object(row) && typeof row.entity_id === "string" && validRev(row.rev) &&
      (row.entity === "session" ? !sessions.has(row.entity_id) : row.entity === "set" && !sets.has(row.entity_id))) &&
    body.deleted_session_ids.every(id=>tombstoneIds.has(keyOf("session",id))) &&
    body.deleted_set_ids.every(id=>tombstoneIds.has(keyOf("set",id)));
}

export function restoreHistory(body, confirmed) {
  if (!validRestoreSnapshot(body)) throw new Error("Снимок неполный или несовместимый. Данные на устройстве сохранены.");
  return transaction(async s=>{
    const pending = (await get(s.sync_meta,pendingRestoreKey))?.value;
    if (!pending || pending.id !== confirmed.id || pending.owner !== confirmed.owner) return false;

    const [exercises,sessions,sets,settings,syncQueue,recovery,drafts,workouts,shadow,oldRevision] =
      await Promise.all([s.exercises,s.sessions,s.sets,s.settings,s.sync_queue,s.sync_recovery,s.workout_drafts,
        s.current_workout_state,s.server_shadow].map(rows).concat(get(s.sync_meta,"dataset_rev")));
    const supplemental = (await Promise.all(supplementalCacheKeys.map(key=>get(s.sync_meta,key)))).filter(Boolean);
    const exported_at = new Date().toISOString();
    const checkpoint = {
      app:"Gins Gym",version:1,exported_at,exercises,sessions,sets,syncQueue,recovery,drafts,
      settings:Object.fromEntries(settings.map(row=>[row.key,row.value])),
      currentWorkout:workouts.find(row=>row.key==="active") || null,
      lastCompletedWorkout:workouts.find(row=>row.key==="last_completed") || null,
      restore_context:{dataset_rev:oldRevision?.value ?? null,server_shadow:shadow,supplemental}
    };
    const previous = (await get(s.sync_meta,restoredHistoryKey))?.value || [];
    s.sync_meta.add({key:"history_restore:"+pending.id,value:checkpoint});
    s.sync_meta.put({key:restoredHistoryKey,value:[{id:pending.id,at:exported_at},...previous]});
    for (const name of stores) if (name !== "sync_meta") s[name].clear();
    s.sync_meta.delete("pull_version");
    for (const key of supplementalCacheKeys) s.sync_meta.delete(key);
    for (const exercise of body.exercises) s.exercises.put(exercise);
    await loadBootstrapRows(s,body,[],{shadow:new Map(),session:new Map(),set:new Map(),setting:new Map()});
    s.sync_meta.delete(pendingRestoreKey);
    return true;
  });
}

async function transaction(fn) {
  const db = await openGymDatabase();
  const tx = db.transaction(stores,"readwrite");
  const done = transactionResult(tx);
  // A request can abort before the awaited work rejects.
  done.catch(() => {});
  const s = Object.fromEntries(stores.map(name=>[name,tx.objectStore(name)]));
  try {
    const result=await fn(s);
    await done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* already finished */ }
    await done.catch(()=>{});
    throw error;
  }
}
async function stage(s, entity, payload, action, options = {}) {
  if (await get(s.sync_meta,pendingRestoreKey)) throw new Error("На устройстве ожидается восстановление истории.");
  const spec = ENTITIES[entity];
  const id = payload[spec.key];
  const queue = await rows(s.sync_queue);
  const previous = queue.filter(row => sameEntity(row,entity,id)).at(-1);
  const shadow = await get(s.server_shadow,keyOf(entity,id));
  const current = await get(s[spec.store],id);
  if (previous?.action === "delete") throw new Error("Сначала дождитесь результата удаления");
  const base = options.base_rev ?? (current?.rev ?? shadow?.rev ?? 0);
  if (action === "upsert") action = previous || base ? "update" : "create";
  const {rev: _revision, pending_delete: _pendingDelete, ...business} = payload;
  const op = {
    op_id:uuid(),entity,entity_id:id,action,base_rev:base,payload:copyPayload(business),
    created_at:new Date().toISOString(), after:previous?.op_id || null,
    phase:action === "delete" ? "prepared" : "queued",
    ...(options.recovery ? {recovery:options.recovery} : {})
  };
  if (action === "delete") {
    op.last_payload = copyPayload(current || payload);
    if (entity === "session") op.last_children = await req(s.sets.index("by_session").getAll(id));
    s[spec.store].put({...op.last_payload,pending_delete:true});
  } else s[spec.store].put({...business,...(base ? {rev:base} : {})});
  s.sync_queue.add(op);
  return op.op_id;
}
export function stageWrite(entity, value, options = {}) {
  return transaction(async s => {
    let fastStart = false;
    if (options.start) {
      if (await get(s.current_workout_state,"active")) return false;
      if (options.checkCapability && !(await get(s.sync_meta,"capability"))?.value?.uuid_creation) {
        throw new Error("Сначала синхронизируй приложение, чтобы начать тренировку.");
      }
      // A stale tab, pending edits or a missing version must re-read after commit.
      fastStart = entity === "session" && options.workout?.session_id === value.session_id &&
        samePullVersion(options.startVersion,(await get(s.sync_meta,"pull_version"))?.value) &&
        !(await req(s.sync_queue.count())) && !(await get(s.sessions,value.session_id));
    }
    if (entity === "setting" && options.expectedSetting !== undefined) {
      const current = await get(s.settings, value.key);
      if (!current || canonicalJson(current.value) !== canonicalJson(options.expectedSetting)) {
        throw new Error("План уже изменился в другой вкладке или на другом устройстве. Открой его заново.");
      }
    }
    if (options.correction) {
      // Only a set in the open workout is editable. Compare and enqueue in one IDB transaction.
      const current = await get(s.current_workout_state, "active");
      const session = await get(s.sessions, value.session_id);
      const old = await get(s.sets, value.set_id);
      const pending = await rows(s.sync_queue);
      const unsafe = pending.some(op =>
        (sameEntity(op,"set",value.set_id) || sameEntity(op,"session",value.session_id)) &&
        (op.action==="delete" || !["queued","request_attempted"].includes(op.phase)));
      const fields = ["set_id","session_id","exercise_id","set_number","local_time","local_date","local_datetime","recorded_at_utc","timezone"];
      if (entity!=="set" || !session || session.pending_delete || !old || old.pending_delete || unsafe ||
          current?.session_id!==value.session_id || current.active_exercise_id!==value.exercise_id ||
          !/^set_[a-f0-9-]{36}$/.test(value.set_id) || fields.some(key=>old[key]!==value[key]) ||
          canonicalJson(old)!==canonicalJson(options.correction))
        throw new Error("Подход уже изменился. Открой его заново и проверь данные.");
      const siblings = await req(s.sets.index("by_session").getAll(current.session_id));
      await stage(s,"set",value,"update");
      const updated = await get(s.sets,value.set_id);
      const latest = !siblings.some(row => row.exercise_id===value.exercise_id && row.set_number>old.set_number);
      const workout = latest ? {...current,last_inputs:{...current.last_inputs,[value.exercise_id]:options.inputs}} : current;
      if (latest) s.current_workout_state.put(workout);
      return {session,workout,sets:siblings.map(row=>row.set_id===updated.set_id?updated:row),syncQueue:await rows(s.sync_queue)};
    }
    let savedWorkout=options.workout;
    let activeSession, activeSets;
    if (options.workout && !options.start) {
      const current = await get(s.current_workout_state,"active");
      if (!current || current.session_id !== options.workout.session_id || current.active_exercise_id !== options.workout.active_exercise_id) {
        throw new Error("Активная тренировка изменилась в другой вкладке. Ввод сохранён.");
      }
      if (options.expectedSet) {
        activeSession=await get(s.sessions,current.session_id);
        if (!activeSession || activeSession.pending_delete) throw new Error("Тренировка больше недоступна. Ввод сохранён.");
        activeSets=await req(s.sets.index("by_session").getAll(current.session_id));
        if (activeSets.some(set=>set.exercise_id===value.exercise_id && set.set_number===value.set_number)) {
          throw new Error("Номер подхода уже записан в другой вкладке. Обнови экран и повтори сохранение.");
        }
        savedWorkout={...current, timer:options.workout.timer,
          last_inputs:{...current.last_inputs,[value.exercise_id]:options.workout.last_inputs[value.exercise_id]}};
      }
    }
    const id = await stage(s,entity,value,options.action || "upsert");
    if (savedWorkout) s.current_workout_state.put(savedWorkout);
    if (options.draftKey) s.workout_drafts.delete(options.draftKey);
    if (options.setting) await stage(s,"setting",options.setting,"upsert");
    if (fastStart) {
      return { session:await get(s.sessions,value.session_id), sets:[], workout:savedWorkout, syncQueue:await rows(s.sync_queue) };
    }
    if (options.expectedSet) {
      const set=await get(s.sets,value.set_id);
      return { session:activeSession, sets:[...activeSets,set], workout:savedWorkout, syncQueue:await rows(s.sync_queue) };
    }
    return id;
  });
}
export function completeLocal(sessionId, duration, automatic) {
  return transaction(async s=>{
    const active=await get(s.current_workout_state,"active");
    if (active?.session_id!==sessionId) return false;
    const session=await get(s.sessions,sessionId);
    if (!session) return false;
    await stage(s,"session",{...session,duration_seconds:duration},"upsert");
    s.current_workout_state.put({...active,key:"last_completed",completed_at:new Date().toISOString(),automatic});
    s.current_workout_state.delete("active");
    return true;
  });
}
export function setMeta(key,value) { return transaction(s=>s.sync_meta.put({key,value})); }
export function clientIdentity() {
  return transaction(async s=>{
    const existing = await get(s.sync_meta,"client_id");
    if (existing) return existing.value;
    const value=uuid(); s.sync_meta.put({key:"client_id",value}); return value;
  });
}
export function lease(owner, release=false) {
  return transaction(async s => {
    const row=await get(s.sync_meta,"sync_lease");
    if (release) { if (row?.owner===owner) s.sync_meta.delete("sync_lease"); return true; }
    if (row?.owner!==owner && row?.expiry > Date.now()) return false;
    s.sync_meta.put({key:"sync_lease",owner,expiry:Date.now()+25000});
    return true;
  });
}
export function removePrepared(only=null, {expiredOnly=false}={}) {
  return transaction(async s=>{
    if (await get(s.sync_meta,pendingRestoreKey)) return false;
    for (const row of await rows(s.sync_queue)) if (row.action==="delete" && row.phase==="prepared" && (!only || row.op_id===only) &&
      (!expiredOnly || Date.now() - Date.parse(row.created_at) > 25000)) {
      const store=s[ENTITIES[row.entity].store];
      const current=await get(store,row.entity_id);
      if (current?.pending_delete) store.put(row.last_payload);
      s.sync_queue.delete(row.id);
    }
  });
}
// Move drafts and workout state only when the user explicitly starts a copy.
async function detachDeletedWorkout(s, id, { replacement = null, session = null, conflict = null } = {}) {
  const pending = (await rows(s.sync_queue)).filter(row=>
    row.entity === "set" && (row.payload?.session_id === id || row.last_payload?.session_id === id));
  const approaches = await req(s.sets.index("by_session").getAll(id));
  const drafts = (await rows(s.workout_drafts)).filter(row=>row.key.startsWith(id + "/"));
  const active = await get(s.current_workout_state,"active");
  const lastCompleted = await get(s.current_workout_state,"last_completed");
  const workout = [active,lastCompleted].filter(row=>row?.session_id===id);

  if (conflict || pending.length || drafts.length || active?.session_id===id) {
    s.sync_recovery.put({
      key:"workout:"+id, archived:true, deletedWorkout:true, session_id:id, replacement,
      session, workout, approaches, drafts, pending, conflict
    });
  }
  for (const row of pending) {
    s.sync_queue.delete(row.id);
    const linked = await get(s.sync_recovery,row.op_id);
    if (linked) s.sync_recovery.put({...linked,archived:true,resolving:null});
  }
  for (const set of approaches) s.sets.delete(set.set_id);
  for (const draft of drafts) {
    s.workout_drafts.delete(draft.key);
    if (replacement) s.workout_drafts.put({...draft,key:replacement + draft.key.slice(id.length)});
  }
  for (const record of workout) {
    if (replacement) s.current_workout_state.put({...record,session_id:replacement,exercise_history:{}});
    else s.current_workout_state.delete(record.key);
  }
  s.exercise_history_cache.clear();
}

export function repairMissingWorkout() {
  return transaction(async s=>{
    for (const key of ["active","last_completed"]) {
      const workout=await get(s.current_workout_state,key);
      if (workout && !await get(s.sessions,workout.session_id)) {
        await detachDeletedWorkout(s,workout.session_id);
      }
    }
  });
}

async function applyServer(s, queue, entity, id, record, rev, deleted = false, batch = null, authoritative = null) {
  const key=keyOf(entity,id);
  const prior=batch ? batch.shadow.get(key) : await get(s.server_shadow,key);
  if (!authoritative && prior && (prior.rev > rev || (prior.deleted && prior.rev === rev && !deleted))) return;
  const store=s[ENTITIES[entity].store];
  const current=batch ? batch[entity].get(id) : await get(store,id);
  const comparable = entity === "setting" ? settingValue : value=>value;
  const diverged = authoritative && (prior ? (prior.deleted !== deleted ||
    canonicalJson(comparable(prior.record)) !== canonicalJson(comparable(record))) : record != null);
  if (authoritative && prior && !diverged && prior.rev === rev) return;
  s.server_shadow.put({key,entity,id,record,rev,deleted});
  const pending = queue.filter(row=>sameEntity(row,entity,id));
  const parent = entity==="set" && queue.find(row=>row.entity==="session"&&row.entity_id===(record || current)?.session_id);
  const parentDelete = parent && (parent.action==="delete" ||
    (deleted && (await get(s.server_shadow,keyOf("session",parent.entity_id)))?.deleted));
  if (pending.length || parentDelete) {
    for (const row of pending) {
      if (!await get(s.sync_queue,row.id)) continue;
      const changedAtSameRevision = diverged && prior && prior.rev === rev;
      const stale = !row.after && (deleted || rev!==row.base_rev || changedAtSameRevision);
      const uncertainAttempt = row.phase === "request_attempted" && diverged && authoritative &&
        (authoritative.generationChanged || changedAtSameRevision);
      if ((["queued","prepared"].includes(row.phase) && stale) || uncertainAttempt) {
        s.sync_queue.put({...row,phase:"blocked",problem:deleted?"Удалено на сервере":"На сервере есть более свежая версия"});
        s.sync_recovery.put({key:row.op_id,local:row,server:record,rev,deleted,problem:deleted?"Удалено на сервере":"На сервере есть более свежая версия"});
      } else if (row.phase==="blocked") {
        const recovered=await get(s.sync_recovery,row.op_id);
        if (recovered && rev >= recovered.rev) s.sync_recovery.put({...recovered,server:record,rev,deleted});
      }
    }
    return;
  }
  if (deleted) {
    store.delete(id);
    if (entity==="session") await detachDeletedWorkout(s,id,{session:current});
    s.exercise_history_cache.clear();
  } else if (record && (authoritative || Number(current?.rev || 0) <= rev)) {
    store.put({...record,rev});
  }
}
async function loadBootstrapRows(s,body,queue,batch) {
  for (const session of body.sessions) await applyServer(s,queue,"session",session.session_id,session,session.rev,false,batch);
  for (const set of body.sets) await applyServer(s,queue,"set",set.set_id,set,set.rev,false,batch);
  for (const [key,value] of Object.entries(body.settings)) {
    const rev=body.setting_revs[key];
    await applyServer(s,queue,"setting",key,{key,value},rev,false,batch);
  }
  for (const row of body.tombstones) await applyServer(s,queue,row.entity,row.entity_id,null,row.rev,true,batch);
  s.settings.put({key:"server_metadata",value:body.metadata});
  s.settings.put({key:"deleted_session_ids",value:body.deleted_session_ids});
  s.settings.put({key:"last_server_import_at",value:new Date().toISOString()});
  s.sync_meta.put({key:"dataset_rev",value:body.dataset_rev});
  s.sync_meta.put({key:"bootstrap_rev",value:body.dataset_rev});
}

export function mergeBootstrap(body) {
  return transaction(async s=>{
    if (await get(s.sync_meta,pendingRestoreKey)) return false;
    const previous=await get(s.sync_meta,"dataset_rev");
    if (body.dataset_rev < (previous?.value ?? 0)) return false;
    const catalog=await rows(s.exercises);
    const newCatalog=[...body.exercises].sort((a,b)=>a.exercise_id<b.exercise_id?-1:1);
    const catalogChanged=canonicalJson(catalog)!==canonicalJson(newCatalog);
    if (catalogChanged) {
      s.exercises.clear();
      for (const exercise of newCatalog) s.exercises.put(exercise);
    }
    const imported=await get(s.sync_meta,"bootstrap_rev");
    if (body.dataset_rev===imported?.value) return catalogChanged;
    const [queue, shadows, sessions, sets, settings]=await Promise.all(
      [s.sync_queue,s.server_shadow,s.sessions,s.sets,s.settings].map(rows)
    );
    const batch={
      shadow:new Map(shadows.map(row=>[row.key,row])),
      session:new Map(sessions.map(row=>[row.session_id,row])),
      set:new Map(sets.map(row=>[row.set_id,row])),
      setting:new Map(settings.map(row=>[row.key,row]))
    };
    await loadBootstrapRows(s,body,queue,batch);
    if(body.dataset_rev !== previous?.value) s.exercise_history_cache.clear();
    return true;
  });
}
export async function readPullVersion() {
  const db = await openGymDatabase();
  const store = db.transaction("sync_meta").objectStore("sync_meta");
  return (await get(store,"pull_version"))?.value ?? null;
}

function snapshotChanges(body, shadows) {
  const changes = [
    ...body.sessions.map(record=>({entity:"session",id:record.session_id,record,rev:record.rev})),
    ...body.sets.map(record=>({entity:"set",id:record.set_id,record,rev:record.rev})),
    ...Object.entries(body.settings).map(([key,value])=>({entity:"setting",id:key,record:{key,value},rev:body.setting_revs[key]})),
    ...body.tombstones.map(row=>({entity:row.entity,id:row.entity_id,record:null,rev:row.rev}))
  ];
  const present = new Set(changes.map(row=>keyOf(row.entity,row.id)));
  for (const row of shadows) if (!row.deleted && !present.has(row.key)) {
    changes.push({entity:row.entity,id:row.id,record:null,rev:0});
  }
  return changes;
}

const priority = change => change.record ? (change.entity === "session" ? 0 : 1) :
  (change.entity === "session" ? 2 : 3);

// Compare-and-merge also covers tabs that lack Web Locks and miss a lease renewal.
export function mergePull(body, expected) {
  const full = body.kind !== "delta";
  const offered = body.version ?? null;
  if ((!full || offered !== null) && !validPullVersion(offered)) throw new Error("Invalid Gym pull version");
  if (!full && (!validPullVersion(expected) || offered.generation !== expected.generation ||
    offered.catalog_schema !== expected.catalog_schema || offered.cursor < expected.cursor)) {
    throw new Error("Invalid Gym delta cursor");
  }
  return transaction(async s => {
    if (await get(s.sync_meta,pendingRestoreKey)) return {retry:true};
    const saved = (await get(s.sync_meta,"pull_version"))?.value ?? null;
    if (!(saved === null && expected === null) && !samePullVersion(saved,expected)) return {retry:true};
    if (!full && samePullVersion(saved,offered)) return {changed:false};
    const generationChanged = Boolean(saved && saved.generation !== offered?.generation);
    const queue = await rows(s.sync_queue);
    let batch;
    let changes = body.changes;
    if (full) {
      const [shadows,sessions,sets,settings] = await Promise.all([s.server_shadow,s.sessions,s.sets,s.settings].map(rows));
      batch = {
        shadow:new Map(shadows.map(row=>[row.key,row])),
        session:new Map(sessions.map(row=>[row.session_id,row])),
        set:new Map(sets.map(row=>[row.set_id,row])),
        setting:new Map(settings.map(row=>[row.key,row]))
      };
      changes = snapshotChanges(body,shadows);
      if (!sameCatalogVersion(saved,offered)) {
        s.exercises.clear();
        for (const exercise of body.exercises) s.exercises.put(exercise);
      }
    }
    const offeredParents = full ? new Set(body.sessions.map(row=>row.session_id)) : null;
    const deletedSessions = new Set(full ? body.deleted_session_ids : (await get(s.settings,"deleted_session_ids"))?.value || []);
    for (const {entity,id,record,rev} of [...changes].sort((a,b)=>priority(a)-priority(b))) {
      if (entity === "exercise") {
        if (typeof id !== "string" || (record && record.exercise_id !== id)) throw new Error("Invalid Gym catalog row");
        if (record) s.exercises.put(record);
        else s.exercises.delete(id);
        continue;
      }
      const spec = Object.hasOwn(ENTITIES,entity) && ENTITIES[entity];
      if (!spec || typeof id !== "string" || !Number.isSafeInteger(rev) || rev < 0 || (record && record[spec.key] !== id)) {
        throw new Error("Invalid Gym pull row");
      }
      if (entity === "session") {
        if (record) deletedSessions.delete(id);
        else deletedSessions.add(id);
      }
      if (entity === "set" && record &&
        !(full ? batch.session.has(record.session_id) || offeredParents.has(record.session_id) : await get(s.sessions,record.session_id))) throw new Error("Missing Gym pull parent");
      await applyServer(s,queue,entity,id,record,rev,!record,batch,{generationChanged});
    }
    s.settings.put({key:"server_metadata",value:body.metadata});
    s.settings.put({key:"deleted_session_ids",value:[...deletedSessions]});
    s.settings.put({key:"last_server_import_at",value:new Date().toISOString()});
    s.exercise_history_cache.clear();
    s.sync_meta.put({key:"dataset_rev",value:offered?.dataset_rev ?? body.dataset_rev});
    if (full) s.sync_meta.put({key:"bootstrap_rev",value:body.dataset_rev});
    if (offered) s.sync_meta.put({key:"pull_version",value:offered});
    else s.sync_meta.delete("pull_version");
    return {changed:true};
  });
}

export function beginRequests(chosen) {
  return transaction(async s=>{
    if (await get(s.sync_meta,pendingRestoreKey)) return [];
    const sent=[];
    for(const row of chosen) {
      const current=await get(s.sync_queue,row.id);
      if (!current || current.op_id!==row.op_id || !["queued","prepared","request_attempted"].includes(current.phase) || current.after) continue;
      s.sync_queue.put({...current,phase:"request_attempted",attempts:(current.attempts || 0)+1});
      sent.push(current);
    }
    return sent;
  });
}
export function reconcileLegacy(row, ans, body) {
  return transaction(async s=>{
    if (await get(s.sync_meta,pendingRestoreKey)) return false;
    const current=await get(s.sync_queue,row.id);
    if (!current || current.phase!=="needs_legacy_reconcile" || current.after) return;
    const shadow=await get(s.server_shadow,keyOf(row.entity,row.entity_id));
    const queue=await rows(s.sync_queue);
    if (ans==="exact" && !shadow?.deleted && !queue.some(other=>other.id < row.id && sameEntity(other,row.entity,row.entity_id))) {
      s.sync_queue.delete(row.id);
      s.sync_recovery.delete("legacy:"+row.op_id);
      const rest=queue.filter(other=>other.id!==row.id);
      await applyServer(s,rest,row.entity,row.entity_id,body,body.rev);
      for (const successor of rest.filter(other=>other.after===row.op_id)) {
        s.sync_queue.put({...successor,after:null,base_rev:body.rev});
      }
    } else if (ans==="missing" && !shadow?.deleted && !shadow?.record) {
      s.sync_queue.put({...row,action:"create",base_rev:0,phase:"queued"});
    } else {
      const problem="Старое изменение требует сверки";
      const deleted=shadow?.deleted || (row.entity==="set" && (await get(s.server_shadow,keyOf("session",row.payload.session_id)))?.deleted);
      s.sync_queue.put({...row,phase:"blocked",problem});
      s.sync_recovery.put({key:row.op_id,local:row,server:shadow?.record || body || null,rev:shadow?.rev || 0,deleted,problem});
    }
  });
}
export function applyAcknowledgments(sent, results, datasetRev, pullVersion = null, writeVersion = null) {
  return transaction(async s=>{
    if (await get(s.sync_meta,pendingRestoreKey)) return false;
    if (pullVersion && !samePullVersion((await get(s.sync_meta,"pull_version"))?.value,pullVersion)) return false;
    let advanceVersion=nextSetWriteVersion(pullVersion,writeVersion,datasetRev,sent,results);
    let queue=await rows(s.sync_queue);
    for(const [i,row] of sent.entries()) {
      const live=await get(s.sync_queue,row.id);
      if (!live || live.op_id!==row.op_id) {
        advanceVersion=null;
        continue;
      }
      const result=results[i];
      if (result.outcome==="deferred") continue;
      if (!["applied","already_applied","already_deleted"].includes(result.outcome)) {
        const problem=result.outcome.startsWith("conflict")?"Запись изменилась на сервере":"Эту запись нужно проверить";
        s.sync_queue.put({...live,phase:"blocked",problem});
        s.sync_recovery.put({key:live.op_id,local:live,server:result.server??null,rev:result.entity_rev || 0,
          deleted:result.outcome==="conflict_deleted",code:result.code,problem});
        continue;
      }
      s.sync_queue.delete(live.id);
      queue=queue.filter(other=>other.id!==live.id);
      s.sync_meta.put({key:"receipt:"+live.op_id,value:result});
      s.sync_recovery.delete("legacy:"+live.op_id);
      if (live.recovery) {
        let original = live.recovery;
        while (original) {
          const item=await get(s.sync_recovery,original);
          s.sync_recovery.delete(original);
          original=item?.local?.recovery;
        }
      }
      const successors = queue.filter(other=>other.after===live.op_id);
      for (const next of successors) {
        if (["queued","prepared","needs_legacy_reconcile"].includes(next.phase)) {
          s.sync_queue.put({...next,after:null,base_rev:result.entity_rev});
        }
      }
      if (successors.length && result.record) {
        const store=s[ENTITIES[live.entity].store];
        const optimistic=await get(store,live.entity_id);
        if (optimistic && (optimistic.rev ?? 0) < result.entity_rev) {
          store.put({...optimistic,rev:result.entity_rev});
        }
      }
      const latest=await get(s.server_shadow,keyOf(live.entity,live.entity_id));
      // A replay can contain an older value at the same row revision after a direct SQL edit.
      const alreadyPulled = pullVersion && Number.isSafeInteger(result.dataset_rev) && result.dataset_rev <= pullVersion.dataset_rev;
      if (latest && (alreadyPulled || latest.rev > result.entity_rev)) {
        await applyServer(s,queue,live.entity,live.entity_id,latest.record,latest.rev,latest.deleted);
      } else if (!alreadyPulled && result.record) {
        await applyServer(s,queue,live.entity,live.entity_id,result.record,result.entity_rev);
      }
      if (!alreadyPulled) {
        for(const change of result.changed || []) {
          const id=change.record[ENTITIES[change.entity].key];
          await applyServer(s,queue,change.entity,id,change.record,change.record.rev);
        }
        for(const dead of result.tombstones || []) await applyServer(s,queue,dead.entity,dead.entity_id,null,dead.rev,true);
      }
    }
    const previous=await get(s.sync_meta,"dataset_rev");
    s.sync_meta.put({key:"dataset_rev",value:Math.max(datasetRev,previous?.value || 0)});
    s.settings.put({key:"last_sync_at",value:new Date().toISOString()});
    if (advanceVersion) {
      const metadata=(await get(s.settings,"server_metadata"))?.value;
      if (!Number.isSafeInteger(metadata?.sets) || !Number.isFinite(metadata.total_volume_kg)) return {version:null};
      s.settings.put({key:"server_metadata",value:{...metadata, sets:metadata.sets+results.length,
        total_volume_kg:roundOne(metadata.total_volume_kg+sumVolume(results.map(result=>result.record)))}});
      s.exercise_history_cache.clear();
      s.sync_meta.put({key:"pull_version",value:advanceVersion});
      s.sync_meta.put({key:"bootstrap_rev",value:advanceVersion.dataset_rev});
    }
    return {version:advanceVersion};
  });
}
export function resolveConflict(opId, keep) {
  return transaction(async s=>{
    const recovery=await get(s.sync_recovery,opId);
    if (!recovery) return false;
    const {local}=recovery;
    const queue=await rows(s.sync_queue);
    const affected=queue.filter(row=>sameEntity(row,local.entity,local.entity_id));
    if (!affected.some(row=>row.op_id===opId)) return false;
    const {key,store}=ENTITIES[local.entity];
    const real=await get(s.server_shadow,keyOf(local.entity,local.entity_id));
    const chosen=real && real.rev>=recovery.rev ? {...recovery,server:real.record,rev:real.rev,deleted:real.deleted} : recovery;
    if (keep && (chosen.deleted || recovery.code==="PARENT_DELETED") && local.entity==="set") {
      const parent=await get(s.sessions,local.payload.session_id);
      const shadow=await get(s.server_shadow,keyOf("session",local.payload.session_id));
      if (!parent || shadow?.deleted) throw new Error("Тренировка удалена. Спорный подход можно выгрузить в JSON.");
    }
    const last=affected.at(-1);
    const priorSession=local.entity==="session" && chosen.deleted ? await get(s.sessions,local.entity_id) : null;
    for(const item of affected) {
      s.sync_queue.delete(item.id);
      if (item.op_id!==opId) s.sync_recovery.put({key:"archive:"+item.op_id,local:item,rev:0,problem:"Связанная прежняя правка",archived:true});
    }
    if (chosen.server && !chosen.deleted) s[store].put(chosen.server);
    else s[store].delete(local.entity_id);
    if (!keep) {
      if (local.entity==="session" && chosen.deleted) {
        await detachDeletedWorkout(s,local.entity_id,{session:priorSession,conflict:recovery});
      }
      s.sync_recovery.delete(opId);
      return true;
    }
    const createCopy = chosen.deleted || (local.phase==="needs_legacy_reconcile" && local.entity==="set" && chosen.server);
    if (createCopy && local.entity==="setting") throw new Error("У настройки нет отдельной копии");
    const payload = {...last.payload};
    if (createCopy) {
      payload[key]=`${local.entity==="session"?"ses":"set"}_${uuid()}`;
      if (local.entity==="set") {
        const siblings=await req(s.sets.index("by_session").getAll(payload.session_id));
        payload.set_number=1+Math.max(0,...siblings.filter(row=>row.exercise_id===payload.exercise_id).map(row=>row.set_number || 0));
      }
    }
    const replacement=await stage(s,local.entity,payload,createCopy || !chosen.server?"create":last.action==="delete"?"delete":"update",
      {base_rev:createCopy?0:chosen.rev,recovery:opId});
    if (createCopy && local.entity==="session") {
      await detachDeletedWorkout(s,local.entity_id,{replacement:payload[key],session:priorSession,conflict:recovery});
    }
    s.sync_recovery.put({...recovery,resolving:replacement});
    return replacement;
  });
}
export function readyRows(rows, allowPrepared) {
  const seen=new Set();
  return rows.filter(row=>{
    const key=keyOf(row.entity,row.entity_id);
    if (seen.has(key)) return false;
    seen.add(key);
    if (row.after || !["queued","request_attempted"].includes(row.phase) && !(row.phase==="prepared" && allowPrepared.has(row.op_id))) return false;
    if (row.entity==="set" && rows.some(parent=>sameEntity(parent,"session",row.payload.session_id) &&
      (parent.action==="create" || parent.phase==="needs_legacy_reconcile"))) return false;
    if(row.action==="delete" && row.entity==="session" && rows.some(child=>child.entity==="set" && child.payload.session_id===row.entity_id)) return false;
    return true;
  });
}
export async function requestHash(row) {
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonicalJson(wireOperation(row))));
  return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join("");
}
