import { createHash } from "node:crypto";
import { ENTITIES, LEGACY_SESSION, LEGACY_SET, UUID, canonicalJson, wireOperation } from "../public/lib/entity-contract.js";

const timestamp = () => new Date().toISOString();
const hash = (operation) => createHash("sha256").update(canonicalJson(wireOperation(operation))).digest("hex");

export function createSyncProtocol(db, { applyUpsert, getBootstrap, renumber, uuidEnabled, v2Writes, pull }) {
  const read = {};
  const setRev = {};
  for (const [entity, { table, key }] of Object.entries(ENTITIES)) {
    read[entity] = db.prepare(`SELECT * FROM ${table} WHERE ${key}=?`);
    setRev[entity] = db.prepare(`UPDATE ${table} SET rev=? WHERE ${key}=?`);
  }
  const readReceipt = db.prepare("SELECT * FROM sync_receipts WHERE op_id=?");
  const putReceipt = db.prepare("INSERT INTO sync_receipts VALUES (?,?,?,?)");
  const readDataset = db.prepare("SELECT dataset_rev FROM sync_metadata WHERE id=1");
  const readActivation = db.prepare("SELECT v2_activated FROM sync_metadata WHERE id=1");
  const advance = db.prepare("UPDATE sync_metadata SET dataset_rev=dataset_rev+1 WHERE id=1");
  const countChanges = db.prepare("SELECT total_changes() AS n");
  const tombstones = {
    session: db.prepare("SELECT * FROM deleted_sessions WHERE session_id=?"),
    set: db.prepare("SELECT * FROM deleted_sets WHERE set_id=?")
  };
  const writeTombstones = {
    session: db.prepare("INSERT INTO deleted_sessions(session_id,deleted_at,rev) VALUES (?,?,?)"),
    set: db.prepare("INSERT INTO deleted_sets(set_id,deleted_at,rev) VALUES (?,?,?)")
  };
  const dataset = () => readDataset.get().dataset_rev;
  function raw(entity, id) { return read[entity].get(id) ?? null; }
  function visible(entity, row) {
    return row && (entity === "setting" ? { key: row.key, rev: row.rev, value: JSON.parse(row.value_json) } : row);
  }
  function inTransaction(fn, mode = "IMMEDIATE") {
    db.exec(`BEGIN ${mode}`);
    try { const result = fn(); db.exec("COMMIT"); return result; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  }
  function hasUuid() {
    return Boolean(db.prepare("SELECT 1 FROM sessions WHERE length(session_id)=40 UNION ALL SELECT 1 FROM workout_sets WHERE length(set_id)=40 UNION ALL SELECT 1 FROM deleted_sessions WHERE length(session_id)=40 UNION ALL SELECT 1 FROM deleted_sets WHERE length(set_id)=40 LIMIT 1").get());
  }
  function legacyWritesAllowed() {
    return !v2Writes && readActivation.get().v2_activated === 0 && !hasUuid();
  }
  function deleteEntity(entity, id, existing) {
    const rev = (existing?.rev || 0) + 1;
    const removed = [];
    const changed = [];
    if (entity === "session") {
      const children = db.prepare("SELECT * FROM workout_sets WHERE session_id=?").all(id);
      db.prepare("DELETE FROM source_mapping_audit WHERE session_id=? OR set_id IN (SELECT set_id FROM workout_sets WHERE session_id=?)").run(id,id);
      db.prepare("DELETE FROM workout_sets WHERE session_id=?").run(id);
      db.prepare("DELETE FROM sessions WHERE session_id=?").run(id);
      for (const row of children) {
        writeTombstones.set.run(row.set_id,timestamp(),row.rev+1);
        removed.push({entity:"set",entity_id:row.set_id,rev:row.rev+1});
      }
    } else if (entity === "set") {
      const following = existing ? db.prepare("SELECT set_id,rev FROM workout_sets WHERE session_id=? AND exercise_id=? AND set_number>?")
        .all(existing.session_id,existing.exercise_id,existing.set_number) : [];
      db.prepare("DELETE FROM source_mapping_audit WHERE set_id=?").run(id);
      db.prepare("DELETE FROM workout_sets WHERE set_id=?").run(id);
      if (existing) renumber.run(existing.session_id,existing.exercise_id,existing.set_number);
      for (const row of following) {
        setRev.set.run(row.rev+1,row.set_id);
        changed.push({entity:"set",record:raw("set",row.set_id)});
      }
    } else throw new Error("Нельзя удалять настройку");
    writeTombstones[entity].run(id,timestamp(),rev);
    removed.push({entity,entity_id:id,rev});
    advance.run();
    return {entity_rev:rev,tombstones:removed,changed};
  }
  function deleteLegacy(entity,id) {
    return inTransaction(() => {
      if (tombstones[entity].get(id)) return {deleted:true,entity_rev:tombstones[entity].get(id).rev,tombstones:[]};
      const existing = raw(entity,id);
      return {deleted:true,...deleteEntity(entity,id,existing)};
    });
  }

  function execute(op) {
    const { entity, entity_id:id, action, base_rev:base, payload } = op;
    const spec = Object.hasOwn(ENTITIES,entity) && ENTITIES[entity];
    if (!spec || typeof id !== "string" || !spec.pattern.test(id) ||
      !["create","update","delete"].includes(action) || !Number.isSafeInteger(base) || base < 0 ||
      (action !== "delete" && (!payload || payload[spec.key] !== id)) ||
      (entity === "setting" && (action === "delete" || !Object.hasOwn(payload,"value")))) {
      return {outcome:"rejected",code:"INVALID_OPERATION"};
    }
    const dead = tombstones[entity]?.get(id);
    const existing = raw(entity,id);
    if (dead) {
      return action === "delete"
        ? {outcome:"already_deleted",entity_rev:dead.rev,tombstones:[{entity,entity_id:id,rev:dead.rev}]}
        : {outcome:"conflict_deleted",entity_rev:dead.rev,server:null};
    }
    if (action === "create" && !existing && entity !== "setting" && UUID.test(id.slice(4)) && !uuidEnabled) {
      return {outcome:"deferred",code:"UUID_DISABLED"};
    }
    if (entity === "set" && action !== "delete") {
      const parent = payload.session_id;
      if (typeof parent !== "string" || !ENTITIES.session.pattern.test(parent)) return {outcome:"rejected",code:"INVALID_PARENT"};
      if (tombstones.session.get(parent)) return {outcome:"conflict_deleted",code:"PARENT_DELETED",entity_rev:existing?.rev || 0,server:visible(entity,existing)};
      if (!raw("session",parent)) return {outcome:"deferred",code:"PARENT_PENDING"};
    }
    if ((existing?.rev || 0) !== base || (action === "create") === Boolean(existing)) {
      return {outcome:"conflict",entity_rev:existing?.rev || 0,server:visible(entity,existing)};
    }
    if (action === "delete") return {outcome:"applied",...deleteEntity(entity,id,existing)};
    if (entity === "set" && existing && existing.session_id !== payload.session_id) return {outcome:"rejected",code:"PARENT_IMMUTABLE"};
    applyUpsert({entity,action:"upsert",payload,authoritativeNumber:entity==="set"});
    const rev = base + 1;
    setRev[entity].run(rev,id);
    advance.run();
    return {outcome:"applied",entity_rev:rev,record:visible(entity,raw(entity,id))};
  }

  function syncV2(operations, expectedPull) {
    if (!Array.isArray(operations) || operations.length > 1000 ||
      operations.some(op => !op || typeof op.op_id !== "string" || !UUID.test(op.op_id)) ||
      new Set(operations.map(op=>op.op_id)).size !== operations.length) throw new Error("Некорректный список операций");
    let step;
    const response=inTransaction(() => {
      pull?.assertCurrent(expectedPull);
      const from = pull?.remember && expectedPull && operations.length ? pull.version() : null;
      const changesBefore = from ? countChanges.get().n : null;
      const results = operations.map((op) => {
        const request_hash = hash(op);
        const identity = {op_id:op.op_id,entity_id:op.entity_id,request_hash};
        const prior = readReceipt.get(op.op_id);
        if (prior) {
          if (prior.request_hash !== request_hash) return {...identity,outcome:"rejected",code:"OP_ID_PAYLOAD_MISMATCH",dataset_rev:dataset()};
          const result = JSON.parse(prior.result_json);
          return {...result,outcome:result.outcome === "applied" ? "already_applied" : result.outcome};
        }
        let result;
        db.exec("SAVEPOINT operation");
        try {
          result = execute(op);
        } catch (error) {
          db.exec("ROLLBACK TO operation");
          if (String(error.code || "").startsWith("ERR_SQLITE") && ![275,787,1299,1555,2067].includes(error.errcode)) throw error;
          result = {outcome:"rejected",code:"INVALID_PAYLOAD"};
        } finally {
          db.exec("RELEASE operation");
        }
        const full = {...identity,...result,dataset_rev:dataset()};
        if (result.outcome !== "deferred") putReceipt.run(op.op_id,request_hash,JSON.stringify(full),timestamp());
        return full;
      });
      const revision=dataset();
      // BEGIN IMMEDIATE fences concurrent writers. Each operation writes a receipt
      // and the dataset revision. Each row has a write + revision (or tombstone).
      // Any unaccounted write, including a trigger, breaks the fast path.
      let writeVersion;
      if (from && revision===from.dataset_rev+results.length && results.every(r=>r.outcome==="applied")) {
        const ids=results.flatMap((r,i) => r.tombstones
          ? [...r.tombstones.map(({entity,entity_id})=>({entity,entity_id})),
             ...r.changed.map(({record})=>({entity:"set",entity_id:record.set_id}))]
          : [{entity:operations[i].entity,entity_id:r.entity_id}]);
        if (countChanges.get().n===changesBefore + 2*(results.length+ids.length)) {
          const to=pull.version();
          step={from,to,ids};
          if (operations.every(op=>op.entity==="set" && op.action==="create")) writeVersion=to;
        }
      }
      return {protocol:2,dataset_rev:revision,results,...(writeVersion ? {write_version:writeVersion} : {})};
    });
    if (step) pull.remember(step.from,step.to,step.ids);
    return response;
  }

  function legacyError(op) {
    const error = new Error("Обновите приложение, чтобы сверить сохранённые локальные изменения.");
    error.status = 409;
    error.protocolCode = "LEGACY_RECONCILE_REQUIRED";
    error.entity = op?.entity;
    throw error;
  }
  function comparePayload(entity, row) {
    if (entity === "setting") return canonicalJson(JSON.parse(row.value_json));
    const {rev,source, ...fields} = row;
    return canonicalJson(fields);
  }
  function legacyBridge(operations, { dryRun = false } = {}) {
    return reconcileLegacy(operations, dryRun, false);
  }
  function syncLegacy(operations) {
    return reconcileLegacy(operations, false, true);
  }
  function reconcileLegacy(operations, dryRun, fromLegacyClient) {
    if (!Array.isArray(operations) || operations.length>1000) throw new Error("Некорректный список операций");
    const order = ["session","set","setting"];
    return inTransaction(() => {
      const writable = fromLegacyClient && legacyWritesAllowed();
      const results = [];
      for (const op of [...operations].sort((a,b)=>order.indexOf(a?.entity)-order.indexOf(b?.entity))) {
        const entity = op?.entity;
        const spec = Object.hasOwn(ENTITIES,entity) && ENTITIES[entity];
        const id = spec && op.payload?.[spec.key];
        if (!spec || op.action!=="upsert" || typeof id!=="string" || !spec.pattern.test(id) ||
          (entity==="session" && !LEGACY_SESSION.test(id)) || (entity==="set" && (!LEGACY_SET.test(id) || !LEGACY_SESSION.test(op.payload.session_id))) ||
          tombstones[entity]?.get(id) || (entity==="set" && tombstones.session.get(op.payload.session_id))) legacyError(op);
        const previous = raw(entity,id);
        if (entity === "set" && previous && previous.session_id !== op.payload.session_id) legacyError(op);
        db.exec("SAVEPOINT legacy_check");
        try {
          applyUpsert(op);
          const next = raw(entity,id);
          const exact = previous && comparePayload(entity,previous) === comparePayload(entity,next);
          if (!exact && !writable && (previous || fromLegacyClient)) legacyError(op);
          if (exact || dryRun) {
            db.exec("ROLLBACK TO legacy_check");
          } else {
            if (previous) setRev[entity].run(previous.rev + 1,id);
            advance.run();
          }
          results.push({entity,entity_id:id,outcome:previous?(exact?"exact":"updated"):"missing",record:visible(entity,previous)});
        } finally {
          db.exec("RELEASE legacy_check");
        }
      }
      const bootstrap = getBootstrap();
      return {synced:operations.length,counts:bootstrap.metadata,
        deleted_session_ids:bootstrap.deleted_session_ids,results};
    });
  }
  function bootstrapV2(includePull = false) {
    const readSnapshot = () => inTransaction(() => {
      const body = getBootstrap();
      return {...body,protocol:2,dataset_rev:dataset(),
        ...(includePull && pull?.mode === "delta" ? {version:pull.version()} : {}),
        setting_revs:Object.fromEntries(db.prepare("SELECT key,rev FROM app_settings").all().map(row=>[row.key,row.rev])),
        tombstones:["session","set"].flatMap(entity => {
          const {key}=ENTITIES[entity];
          return db.prepare(`SELECT ${key} AS entity_id,deleted_at,rev FROM deleted_${entity}s`).all()
            .map(row=>({...row,entity}));
        })};
    }, "DEFERRED");
    return includePull && pull?.mode === "version" ? pull.snapshot(readSnapshot) : readSnapshot();
  }
  return {
    syncV2,bootstrapV2,legacyBridge,syncLegacy,deleteLegacy,hasUuid,legacyWritesAllowed,
    capabilities:() => ({protocols:[1,2],min_write_protocol:legacyWritesAllowed()?1:2,
      uuid_creation:uuidEnabled,bootstrap_schema:2})
  };
}
