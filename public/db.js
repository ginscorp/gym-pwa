import { sameCatalogVersion } from "./lib/pull-version.js";
import { catalogExerciseId } from "./config/training-config.js";
import { ENTITIES, SESSION_ID, compareSessions, uuid } from "./lib/entity-contract.js";
import { completeLocal, stageWrite } from "./lib/local-sync-store.js";
import { canResumeWorkout, workoutStartTime } from "./lib/workout-lifecycle.js?v=4";

const DATABASE_NAME = "gins-gym";
const DATABASE_VERSION = 3;

let databasePromise;

export function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function transactionResult(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("Transaction aborted"));
  });
}

export function openGymDatabase() {
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = (event) => {
      const database = request.result;

      if (!database.objectStoreNames.contains("exercises")) {
        const exercises = database.createObjectStore("exercises", {
          keyPath: "exercise_id"
        });
        exercises.createIndex("by_name", "exercise_name_ru");
      }

      if (!database.objectStoreNames.contains("sessions")) {
        const sessions = database.createObjectStore("sessions", {
          keyPath: "session_id"
        });
        sessions.createIndex("by_date", "local_date");
      }

      if (!database.objectStoreNames.contains("sets")) {
        const sets = database.createObjectStore("sets", { keyPath: "set_id" });
        sets.createIndex("by_session", "session_id");
        sets.createIndex("by_exercise", "exercise_id");
        sets.createIndex("by_date", "local_date");
      }

      if (!database.objectStoreNames.contains("current_workout_state")) {
        database.createObjectStore("current_workout_state", { keyPath: "key" });
      }
      if (!database.objectStoreNames.contains("sync_queue")) {
        database.createObjectStore("sync_queue", {
          keyPath: "id",
          autoIncrement: true
        });
      }
      if (!database.objectStoreNames.contains("settings")) {
        database.createObjectStore("settings", { keyPath: "key" });
      }
      if (!database.objectStoreNames.contains("exercise_history_cache")) {
        const history = database.createObjectStore("exercise_history_cache", {
          keyPath: "cache_key"
        });
        history.createIndex("by_exercise", "exercise_id");
      }
      for (const name of ["server_shadow","sync_meta","sync_recovery","workout_drafts"]) {
        if (!database.objectStoreNames.contains(name)) database.createObjectStore(name,{keyPath:"key"});
      }
      if (event.oldVersion > 0 && event.oldVersion < 3) {
        const queue = request.transaction.objectStore("sync_queue");
        const recovery = request.transaction.objectStore("sync_recovery");
        const cursor = queue.openCursor();
        const previous = new Map();
        cursor.onsuccess = () => {
          const item = cursor.result;
          if (!item) return;
          const legacy = item.value;
          const spec = Object.hasOwn(ENTITIES,legacy.entity) && ENTITIES[legacy.entity];
          const entityId = spec && legacy.payload?.[spec.key];
          const opId = uuid();
          const valid = spec && legacy.action==="upsert" && typeof entityId==="string" && spec.pattern.test(entityId) &&
            (legacy.entity!=="set" || typeof legacy.payload.session_id==="string" && SESSION_ID.test(legacy.payload.session_id)) &&
            (legacy.entity!=="setting" || Object.hasOwn(legacy.payload,"value"));
          if (!valid) {
            const problem="Повреждённая запись прежней очереди. Исходные данные включены в экспорт восстановления.";
            recovery.put({key:"legacy:"+opId,local:legacy,problem,archived:true});
            item.delete();
          } else {
            const key = JSON.stringify([legacy.entity,entityId]);
            recovery.put({key:"legacy:"+opId,local:legacy,archived:true});
            item.update({...legacy,op_id:opId,entity_id:entityId,phase:"needs_legacy_reconcile",
              after:previous.get(key)||null});
            previous.set(key,opId);
          }
          item.continue();
        };
      }
    };

    request.onblocked = () => window.dispatchEvent(new Event("gym-database-blocked"));
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        window.dispatchEvent(new Event("gym-database-versionchange"));
        database.close();
        databasePromise = null;
      };
      resolve(database);
    };
    request.onerror = () => { databasePromise = null; reject(request.error); };
  });

  return databasePromise;
}

export async function getAll(storeName) {
  const database = await openGymDatabase();
  const transaction = database.transaction(storeName, "readonly");
  return requestResult(transaction.objectStore(storeName).getAll());
}

export async function getOne(storeName, key) {
  const database = await openGymDatabase();
  const transaction = database.transaction(storeName, "readonly");
  return requestResult(transaction.objectStore(storeName).get(key));
}

export async function putOne(storeName, value) {
  const database = await openGymDatabase();
  const transaction = database.transaction(storeName, "readwrite");
  transaction.objectStore(storeName).put(value);
  await transactionResult(transaction);
}

export async function updateExistingWorkout(workout, fields) {
  const database=await openGymDatabase();
  const transaction=database.transaction("current_workout_state","readwrite");
  const done=transactionResult(transaction);
  const store=transaction.objectStore("current_workout_state");
  const current=await requestResult(store.get("active"));
  if (current?.session_id===workout.session_id) {
    const patch=Object.fromEntries(fields.map(field=>[field,workout[field]]));
    store.put({...current,...patch});
  }
  await done;
  return current?.session_id===workout.session_id;
}

export async function replaceWorkoutExercise(sessionId, exerciseId, alternativeId) {
  const database = await openGymDatabase();
  const transaction = database.transaction(["current_workout_state", "sets"], "readwrite");
  const done = transactionResult(transaction);
  const workouts = transaction.objectStore("current_workout_state");
  const current = await requestResult(workouts.get("active"));
  let change = null;
  if (current?.session_id === sessionId && current.active_exercise_id === exerciseId) {
    const order = [...current.selected_exercise_ids];
    const index = order.indexOf(exerciseId);
    if (index >= 0 && !order.some(id => catalogExerciseId(id) === alternativeId)) {
      const sets = await requestResult(transaction.objectStore("sets").index("by_session").getAll(sessionId));
      const recorded = sets.some(set => catalogExerciseId(set.exercise_id) === catalogExerciseId(exerciseId));
      order.splice(recorded ? index + 1 : index, recorded ? 0 : 1, alternativeId);
      workouts.put({ ...current, selected_exercise_ids: order, active_exercise_id: alternativeId });
      change = recorded ? "added" : "replaced";
    }
  }
  await done;
  return change;
}

export async function deleteOne(storeName, key) {
  const database = await openGymDatabase();
  const transaction = database.transaction(storeName, "readwrite");
  transaction.objectStore(storeName).delete(key);
  await transactionResult(transaction);
}

export async function importBootstrap(payload) {
  const database = await openGymDatabase();
  const transaction = database.transaction(
    ["exercises", "sessions", "sets", "settings"],
    "readwrite"
  );

  for (const exercise of payload.exercises || []) {
    transaction.objectStore("exercises").put(exercise);
  }
  for (const session of payload.sessions || []) {
    transaction.objectStore("sessions").put(session);
  }
  for (const set of payload.sets || []) {
    transaction.objectStore("sets").put(set);
  }

  const settingsStore = transaction.objectStore("settings");
  for (const [key, value] of Object.entries(payload.settings || {})) {
    settingsStore.put({ key, value });
  }
  if (payload.metadata) {
    settingsStore.put({ key: "server_metadata", value: payload.metadata });
    settingsStore.put({ key: "last_server_import_at", value: new Date().toISOString() });
  }
  settingsStore.put({
    key: "deleted_session_ids",
    value: payload.deleted_session_ids || []
  });

  await transactionResult(transaction);
  await removeLocalSessions(payload.deleted_session_ids || []);
  await removeLocalSets(payload.deleted_set_ids || []);
}

export async function replaceWithBootstrap(payload) {
  const database = await openGymDatabase();
  const transaction = database.transaction(
    [
      "exercises",
      "sessions",
      "sets",
      "current_workout_state",
      "exercise_history_cache",
      "settings"
    ],
    "readwrite"
  );
  transaction.objectStore("exercises").clear();
  transaction.objectStore("sessions").clear();
  transaction.objectStore("sets").clear();
  transaction.objectStore("current_workout_state").clear();
  transaction.objectStore("exercise_history_cache").clear();

  for (const exercise of payload.exercises || []) {
    transaction.objectStore("exercises").put(exercise);
  }
  for (const session of payload.sessions || []) {
    transaction.objectStore("sessions").put(session);
  }
  for (const set of payload.sets || []) {
    transaction.objectStore("sets").put(set);
  }

  const settingsStore = transaction.objectStore("settings");
  for (const [key, value] of Object.entries(payload.settings || {})) {
    settingsStore.put({ key, value });
  }
  if (payload.metadata) {
    settingsStore.put({ key: "server_metadata", value: payload.metadata });
    settingsStore.put({ key: "last_server_import_at", value: new Date().toISOString() });
  }
  settingsStore.put({
    key: "deleted_session_ids",
    value: payload.deleted_session_ids || []
  });
  await transactionResult(transaction);
  await removeLocalSessions(payload.deleted_session_ids || []);
  await removeLocalSets(payload.deleted_set_ids || []);
}

export function saveEntityAndQueue(storeName, entity, value, options = {}) {
  if (ENTITIES[entity]?.store !== storeName) throw new Error("Неверное хранилище");
  return stageWrite(entity,value,options);
}

export function completeWorkoutAndQueue(sessionId, durationSeconds, { automatic = false } = {}) {
  if (!Number.isInteger(durationSeconds) || durationSeconds < 0 || durationSeconds > 12 * 60 * 60) {
    throw new Error("Не удалось определить время тренировки");
  }
  return completeLocal(sessionId,durationSeconds,automatic);
}

export async function restoreCompletedWorkout(workout, today) {
  const database = await openGymDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(["sessions", "settings", "current_workout_state"], "readwrite");
    let changed = false;
    transaction.oncomplete = () => resolve(changed);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("Не удалось продолжить тренировку"));
    const workouts = transaction.objectStore("current_workout_state");
    const activeRequest = workouts.get("active");
    activeRequest.onsuccess = () => {
      if (activeRequest.result) return;
      const sessionRequest = transaction.objectStore("sessions").get(workout.session_id);
      sessionRequest.onsuccess = () => {
        const session = sessionRequest.result;
        const deletedRequest = transaction.objectStore("settings").get("deleted_session_ids");
        deletedRequest.onsuccess = () => {
          if (!canResumeWorkout(session, { today, deletedSessionIds: deletedRequest.result?.value || [] }) ||
              workout.key !== "active" || !workout.selected_exercise_ids?.length ||
              !Number.isFinite(Date.parse(workout.started_at)) ||
              Math.abs(Date.parse(workout.started_at) - workoutStartTime(session)) >= 1000) return;
          workouts.put(workout);
          changed = true;
        };
      };
    };
  });
}

export function saveSettingAndQueue(key, value, expectedSetting) {
  return stageWrite("setting",{key,value},{expectedSetting});
}

export async function deleteQueuedOperations(ids) {
  if (!ids.length) return;
  const database = await openGymDatabase();
  const transaction = database.transaction("sync_queue", "readwrite");
  const queue = transaction.objectStore("sync_queue");
  for (const id of ids) queue.delete(id);
  await transactionResult(transaction);
}

export async function removeLocalSessions(sessionIds) {
  if (!sessionIds.length) return;
  const demoIds = new Set(sessionIds);
  const database = await openGymDatabase();
  const transaction = database.transaction(
    ["sessions", "sets", "sync_queue", "current_workout_state", "exercise_history_cache"],
    "readwrite"
  );

  const sessions = transaction.objectStore("sessions");
  const setsBySession = transaction.objectStore("sets").index("by_session");
  for (const sessionId of demoIds) {
    sessions.delete(sessionId);
    const cursorRequest = setsBySession.openCursor(IDBKeyRange.only(sessionId));
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      cursor.delete();
      cursor.continue();
    };
  }

  const queueRequest = transaction.objectStore("sync_queue").openCursor();
  queueRequest.onsuccess = () => {
    const cursor = queueRequest.result;
    if (!cursor) return;
    const payload = cursor.value?.payload;
    if (demoIds.has(payload?.session_id)) cursor.delete();
    cursor.continue();
  };

  const workoutStore = transaction.objectStore("current_workout_state");
  const workoutRequest = workoutStore.get("active");
  workoutRequest.onsuccess = () => {
    if (demoIds.has(workoutRequest.result?.session_id)) workoutStore.delete("active");
  };
  const completedRequest = workoutStore.get("last_completed");
  completedRequest.onsuccess = () => {
    if (demoIds.has(completedRequest.result?.session_id)) workoutStore.delete("last_completed");
  };

  transaction.objectStore("exercise_history_cache").clear();
  await transactionResult(transaction);
}

export async function removeLocalSets(setIds) {
  if (!setIds.length) return;
  const ids = new Set(setIds);
  const database = await openGymDatabase();
  const transaction = database.transaction(
    ["sets", "sync_queue", "exercise_history_cache"],
    "readwrite"
  );
  const sets = transaction.objectStore("sets");
  for (const setId of ids) sets.delete(setId);

  const queueRequest = transaction.objectStore("sync_queue").openCursor();
  queueRequest.onsuccess = () => {
    const cursor = queueRequest.result;
    if (!cursor) return;
    if (ids.has(cursor.value?.payload?.set_id)) cursor.delete();
    cursor.continue();
  };
  transaction.objectStore("exercise_history_cache").clear();
  await transactionResult(transaction);
}

export async function removeLocalSetAndRenumber(removedSet) {
  const database = await openGymDatabase();
  const transaction = database.transaction(
    ["sets", "sync_queue", "exercise_history_cache"],
    "readwrite"
  );
  const sets = transaction.objectStore("sets");
  sets.delete(removedSet.set_id);
  const cursorRequest = sets.index("by_session").openCursor(
    IDBKeyRange.only(removedSet.session_id)
  );
  cursorRequest.onsuccess = () => {
    const cursor = cursorRequest.result;
    if (!cursor) return;
    const set = cursor.value;
    if (
      set.exercise_id === removedSet.exercise_id &&
      Number(set.set_number) > Number(removedSet.set_number)
    ) {
      cursor.update({ ...set, set_number: Number(set.set_number) - 1 });
    }
    cursor.continue();
  };

  const queueRequest = transaction.objectStore("sync_queue").openCursor();
  queueRequest.onsuccess = () => {
    const cursor = queueRequest.result;
    if (!cursor) return;
    if (cursor.value?.payload?.set_id === removedSet.set_id) cursor.delete();
    cursor.continue();
  };
  transaction.objectStore("exercise_history_cache").clear();
  await transactionResult(transaction);
}

export async function removeKnownDemoSessions(sessionIds) {
  await removeLocalSessions(sessionIds);
}

export async function cacheExerciseHistory(exerciseId, items) {
  if (!items.length) return;
  const database = await openGymDatabase();
  const transaction = database.transaction("exercise_history_cache", "readwrite");
  const store = transaction.objectStore("exercise_history_cache");
  for (const item of items) {
    store.put({
      ...item,
      exercise_id: exerciseId,
      cache_key: `${exerciseId}:${item.session_id}`,
      cached_at: new Date().toISOString()
    });
  }
  await transactionResult(transaction);
}

export async function getCachedExerciseHistory(exerciseId) {
  const database = await openGymDatabase();
  const transaction = database.transaction("exercise_history_cache", "readonly");
  const index = transaction.objectStore("exercise_history_cache").index("by_exercise");
  const items = await requestResult(index.getAll(exerciseId));
  return items.sort((a, b) => compareSessions(b,a));
}

export async function resetLocalDatabase() {
  const database = await openGymDatabase();
  database.close();
  databasePromise = null;
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DATABASE_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("IndexedDB reset is blocked by another tab"));
  });
}

export async function ensureDefaultSettings() {
  const defaults = {
    default_rest_seconds: 120,
    timer_sound_enabled: true,
    timer_vibration_enabled: true,
    keep_screen_awake: true,
    timezone: "UTC",
    country: "Local",
    units: "kg"
  };
  const existing = new Map((await getAll("settings")).map((item) => [item.key, item]));
  const database = await openGymDatabase();
  const transaction = database.transaction("settings", "readwrite");
  const store = transaction.objectStore("settings");

  for (const [key, value] of Object.entries(defaults)) {
    if (!existing.has(key)) store.put({ key, value });
  }
  await transactionResult(transaction);
}

export async function getSnapshot({ knownCatalog } = {}) {
  const database = await openGymDatabase();
  // Read the saved replica and its version in the same IndexedDB transaction.
  const snapshot = database.transaction([
    "exercises", "sessions", "sets", "current_workout_state", "sync_queue", "settings", "sync_recovery", "sync_meta"
  ]);
  const all = store => requestResult(snapshot.objectStore(store).getAll());
  const get = (store, key) => requestResult(snapshot.objectStore(store).get(key));
  const savedVersion=get("sync_meta", "pull_version");
  const catalog=knownCatalog
    ? savedVersion.then(row=>sameCatalogVersion(knownCatalog,row?.value) ? null : all("exercises"))
    : all("exercises");
  const [exercises, sessions, sets, currentWorkout, syncQueue, settings, lastCompletedWorkout, recovery, capability, pullVersion] =
    await Promise.all([
      catalog,
      all("sessions"),
      all("sets"),
      get("current_workout_state", "active"),
      all("sync_queue"),
      all("settings"),
      get("current_workout_state", "last_completed"),
      all("sync_recovery"),
      get("sync_meta", "capability"),
      savedVersion
    ]);

  return {
    exercises,
    sessions,
    sets,
    currentWorkout: currentWorkout || null,
    lastCompletedWorkout: lastCompletedWorkout || null,
    syncQueue,
    recovery,
    capability: capability?.value,
    pullVersion: pullVersion?.value,
    settings: Object.fromEntries(settings.map((item) => [item.key, item.value]))
  };
}

export async function getWorkoutSnapshot(sessionId) {
  const database = await openGymDatabase();
  const transaction = database.transaction(["sessions","sets","current_workout_state","sync_queue","sync_meta","settings"]);
  const get = (name,key) => requestResult(transaction.objectStore(name).get(key));
  const [session,sets,workout,syncQueue,version,restore,lastSync,metadata] = await Promise.all([
    get("sessions",sessionId),
    requestResult(transaction.objectStore("sets").index("by_session").getAll(sessionId)),
    get("current_workout_state","active"),
    requestResult(transaction.objectStore("sync_queue").getAll()),
    get("sync_meta","pull_version"),
    get("sync_meta","pending_history_restore"),
    get("settings","last_sync_at"),
    get("settings","server_metadata")
  ]);
  return {session,sets,workout,syncQueue,pullVersion:version?.value,pendingRestore:restore?.value,
    lastSync:lastSync?.value,metadata:metadata?.value};
}
