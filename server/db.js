import { createFitnessArchiveReader } from "./fitness-archive.js";
import { createFitnessJournalReader } from "./fitness-journal.js";
import { numberedExerciseSets } from "../public/lib/set-order.js";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { canonicalExerciseId, exerciseInputWeightFor, exerciseMetricProfile, statisticsExerciseId, STATISTICS_EXERCISE_ALIASES } from "../public/config/training-config.js";
import { EXERCISE_LIBRARY } from "../public/config/exercise-library.js";
import { withExerciseNames } from "../public/config/exercise-names.js";
import { calculateSetMetrics } from "../public/lib/calculations.js";

import { SESSION_ID as SESSION_ID_PATTERN, SET_ID as SET_ID_PATTERN, decodeHistoryKey, encodeHistoryKey, normalizeTime, timeKey, validCalendarDate, validEventTime } from "../public/lib/entity-contract.js";
import { migrateSync } from "./migrations.js";
import { createPullFeed } from "./pull-feed.js";
import { createSyncProtocol } from "./sync-v2.js";

const EXERCISE_ID_PATTERN = /^ex_[a-z0-9_]+$/;
const AUTH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const AUTH_IDLE_MS = 30 * 24 * 60 * 60 * 1000;
const AUTH_ABSOLUTE_MS = 90 * 24 * 60 * 60 * 1000;
const AUTH_TOUCH_INTERVAL_MS = 60 * 60 * 1000;
function classifyExerciseId(exerciseId) { return canonicalExerciseId(exerciseId); }

function hashToken(value) {
  return createHash("sha256").update(value).digest("hex");
}

function randomToken() {
  return randomBytes(32).toString("base64url");
}

function userAgentHash(userAgent) {
  return userAgent ? hashToken(String(userAgent).slice(0, 1000)) : null;
}

function assertText(value, field, pattern = null) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${field} is required`);
  }
  if (pattern && !pattern.test(value)) {
    throw new Error(`${field} has an invalid format`);
  }
  return value.trim();
}

function finiteNumber(
  value,
  field,
  { min = -Infinity, max = Infinity, integer = false } = {}
) {
  const number = Number(value);
  if (
    !Number.isFinite(number) ||
    number < min ||
    number > max ||
    (integer && !Number.isInteger(number))
  ) {
    throw new Error(`${field} is invalid`);
  }
  return number;
}

export function createGymDatabase(filename, { uuidEnabled = false, v2Writes = false, pullMode = "off", fitnessArchiveOwner = null, fitnessJournalOwner = null } = {}) {
  const db = new DatabaseSync(filename);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 3000");
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
      session_id_hash TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      csrf_token_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      idle_expires_at TEXT NOT NULL,
      absolute_expires_at TEXT NOT NULL,
      user_agent_hash TEXT,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry
      ON auth_sessions (idle_expires_at, absolute_expires_at);
    CREATE TABLE IF NOT EXISTS deleted_sessions (
      session_id TEXT PRIMARY KEY,
      deleted_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS deleted_sets (
      set_id TEXT PRIMARY KEY,
      deleted_at TEXT NOT NULL
    );
  `);
  const setColumns = db.prepare("PRAGMA table_info(workout_sets)").all();
  if (!setColumns.some((column) => column.name === "recorded_at_utc")) {
    db.exec("ALTER TABLE workout_sets ADD COLUMN recorded_at_utc TEXT");
  }
  const sessionColumns = db.prepare("PRAGMA table_info(sessions)").all();
  if (!sessionColumns.some((column) => column.name === "duration_seconds")) {
    db.exec("ALTER TABLE sessions ADD COLUMN duration_seconds INTEGER");
  }
  db.prepare(`
    INSERT OR IGNORE INTO exercises (
      exercise_id, exercise_name_en, exercise_name_ru, muscle_group,
      equipment_type, default_variant, weight_rule, is_active
    ) VALUES (
      'ex_other_unclassified', 'Other / unclassified', 'Другое упражнение',
      'Unclassified', 'other', 'temporary',
      'weight_effective_kg = weight_input_kg', 1
    )
  `).run();
  const legExtension = withExerciseNames({ exercise_id: "ex_leg_extension_technogym_pure" });
  db.prepare(`
    INSERT OR IGNORE INTO exercises (
      exercise_id, exercise_name_en, exercise_name_ru, muscle_group,
      equipment_type, default_variant, weight_rule, is_active
    ) VALUES (
      ?, ?, ?,
      'Legs', 'plate_loaded', 'bilateral',
      'weight_effective_kg = weight_input_kg (сумма установленных дисков)', 1
    )
  `).run(legExtension.exercise_id, legExtension.exercise_name_en, legExtension.exercise_name_ru);
  db.prepare(`
    INSERT OR IGNORE INTO exercises (
      exercise_id, exercise_name_en, exercise_name_ru, muscle_group,
      equipment_type, default_variant, weight_rule, is_active
    ) VALUES (
      'ex_smith_machine_squat_quadriceps',
      'Smith Machine Squat (quadriceps emphasis)',
      'Приседания в тренажёре Смита (акцент на квадрицепс)',
      'Legs', 'smith_machine', 'quadriceps_emphasis',
      'weight_effective_kg = weight_input_kg (общий рабочий вес)', 1
    )
  `).run();

  const insertCatalogExercise = db.prepare(`
    INSERT OR IGNORE INTO exercises (
      exercise_id, exercise_name_en, exercise_name_ru, muscle_group,
      equipment_type, default_variant, weight_rule, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);
  for (const [exercise_id, ...fields] of [
    ["ex_close_grip_bench_press_smith", "Arms", "smith_machine", "close_grip", "weight_effective_kg = weight_input_kg (общий рабочий вес)"],
    ["ex_leg_press_technogym", "Legs", "machine", "bilateral / обе ноги", "weight_effective_kg = weight_input_kg"],
    ["ex_leg_curl_technogym", "Legs", "machine", "bilateral / обе ноги", "weight_effective_kg = weight_input_kg"],
    ["ex_seated_row_plate_loaded", "Back", "plate_loaded", "seated / bilateral", "weight_effective_kg = weight_input_kg * 2 (вес записан на одной стороне)"],
    ["ex_seated_row_plate_loaded_total", "Back", "plate_loaded", "seated / bilateral / total_load", "weight_effective_kg = weight_input_kg (общий вес на оба рычага)"],
    ["ex_lat_pulldown_plate_loaded_total", "Back", "plate_loaded", "bilateral / total_load", "weight_effective_kg = weight_input_kg (общий вес на оба рычага)"]
  ]) {
    const names = withExerciseNames({ exercise_id });
    insertCatalogExercise.run(exercise_id, names.exercise_name_en, names.exercise_name_ru, ...fields);
  }

  migrateSync(db, { activateV2: v2Writes });

  const selectExercises = db.prepare(`
    SELECT exercise_id, exercise_name_en, exercise_name_ru, muscle_group,
           equipment_type, default_variant, weight_rule, is_active
    FROM exercises
    WHERE is_active = 1 AND exercise_id <> 'ex_triceps_pushdown_ring_handle'
    ORDER BY exercise_name_ru COLLATE NOCASE
  `);
  const selectActiveExerciseIds = db.prepare("SELECT exercise_id FROM exercises WHERE is_active=1");
  let extendedCatalog, checkedCatalogVersion;
  const selectSessions = db.prepare(`
    SELECT session_id, local_date, local_start_time, timezone, country, source, comment,
           duration_seconds, rev
    FROM sessions
    ORDER BY local_date, CASE WHEN length(local_start_time)=5 THEN local_start_time||':00' ELSE local_start_time END, session_id
  `);
  const selectSets = db.prepare(`
    SELECT set_id, session_id, local_date, local_time, local_datetime, recorded_at_utc,
           timezone,
           exercise_id, set_number, weight_input_kg, weight_effective_kg, reps,
           volume_kg, estimated_1rm_kg, comment, rev
    FROM workout_sets
    ORDER BY local_datetime, recorded_at_utc, set_id
  `);
  const selectCalculatedInputs = db.prepare(`
    SELECT set_id, session_id, local_date, exercise_id, weight_input_kg, weight_effective_kg, reps, volume_kg
    FROM workout_sets
  `);
  const selectSettings = db.prepare("SELECT key, value_json, updated_at FROM app_settings");
  const selectDeletedSessions = db.prepare(`
    SELECT session_id FROM deleted_sessions ORDER BY session_id
  `);
  const selectDeletedSession = db.prepare(`
    SELECT session_id FROM deleted_sessions WHERE session_id = ?
  `);
  const selectDeletedSets = db.prepare(`SELECT set_id FROM deleted_sets ORDER BY set_id`);
  const selectDeletedSet = db.prepare(`SELECT set_id FROM deleted_sets WHERE set_id = ?`);
  const selectCounts = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM sessions) AS sessions,
      (SELECT COUNT(*) FROM workout_sets) AS sets,
      (SELECT COUNT(*) FROM exercises WHERE is_active = 1 AND exercise_id <> 'ex_triceps_pushdown_ring_handle') AS exercises,
      (SELECT ROUND(COALESCE(SUM(volume_kg), 0), 1) FROM workout_sets) AS total_volume_kg
  `);
  const upsertSession = db.prepare(`
    INSERT INTO sessions (
      session_id, local_date, local_start_time, timezone, country, source, comment,
      duration_seconds
    ) VALUES (?, ?, ?, ?, ?, 'gym_pwa_local', ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      local_date = excluded.local_date,
      local_start_time = excluded.local_start_time,
      timezone = excluded.timezone,
      country = excluded.country,
      comment = excluded.comment,
      duration_seconds = COALESCE(excluded.duration_seconds, sessions.duration_seconds)
  `);
  const selectStoredSet = db.prepare("SELECT * FROM workout_sets WHERE set_id = ?");
  const updateSetComment = db.prepare("UPDATE workout_sets SET comment = ? WHERE set_id = ?");
  const upsertSet = db.prepare(`
    INSERT INTO workout_sets (
      set_id, session_id, local_date, local_time, local_datetime, recorded_at_utc,
      timezone,
      exercise_id, set_number, weight_input_kg, weight_effective_kg, reps,
      volume_kg, estimated_1rm_kg, comment
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(set_id) DO UPDATE SET
      session_id = excluded.session_id,
      local_date = excluded.local_date,
      local_time = excluded.local_time,
      local_datetime = excluded.local_datetime,
      recorded_at_utc = COALESCE(excluded.recorded_at_utc, workout_sets.recorded_at_utc),
      timezone = excluded.timezone,
      exercise_id = excluded.exercise_id,
      set_number = excluded.set_number,
      weight_input_kg = excluded.weight_input_kg,
      weight_effective_kg = excluded.weight_effective_kg,
      reps = excluded.reps,
      volume_kg = excluded.volume_kg,
      estimated_1rm_kg = excluded.estimated_1rm_kg,
      comment = excluded.comment
  `);
  const upsertSetting = db.prepare(`
    INSERT INTO app_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = excluded.updated_at
  `);
  const insertDeletedSession = db.prepare(`
    INSERT INTO deleted_sessions (session_id, deleted_at)
    VALUES (?, ?)
    ON CONFLICT(session_id) DO UPDATE SET deleted_at = excluded.deleted_at
  `);
  const insertDeletedSet = db.prepare(`
    INSERT INTO deleted_sets (set_id, deleted_at)
    VALUES (?, ?)
    ON CONFLICT(set_id) DO UPDATE SET deleted_at = excluded.deleted_at
  `);
  const deleteSetById = db.prepare("DELETE FROM workout_sets WHERE set_id = ?");
  const selectSetForDeletion = db.prepare(`
    SELECT session_id, exercise_id, set_number FROM workout_sets WHERE set_id = ?
  `);
  const renumberSetsAfterDeletion = db.prepare(`
    UPDATE workout_sets
    SET set_number = set_number - 1
    WHERE session_id = ? AND exercise_id = ? AND set_number > ?
  `);
  const deleteSourceMappingBySetId = db.prepare(
    "DELETE FROM source_mapping_audit WHERE set_id = ?"
  );
  const deleteSetsBySession = db.prepare(
    "DELETE FROM workout_sets WHERE session_id = ?"
  );
  const deleteSessionById = db.prepare(
    "DELETE FROM sessions WHERE session_id = ?"
  );
  const selectHistorySessions = db.prepare(`
    SELECT s.session_id, s.local_date, s.local_start_time
    FROM sessions s
    JOIN workout_sets ws ON ws.session_id = s.session_id
    WHERE ws.exercise_id = ?
      AND s.source NOT GLOB 'fitness_point_legacy_2014_2018_v1|*'
      AND (? IS NULL OR s.session_id < ?)
      AND (? IS NULL OR s.session_id < ?)
    GROUP BY s.session_id, s.local_date, s.local_start_time
    ORDER BY s.session_id DESC
    LIMIT ?
  `);
  const selectHistorySets = db.prepare(`
    SELECT set_id, set_number, exercise_id, local_date, local_time, local_datetime, recorded_at_utc,
           weight_input_kg, weight_effective_kg AS weight_kg, reps,
           volume_kg AS volume, estimated_1rm_kg, comment
    FROM workout_sets
    WHERE session_id = ? AND exercise_id = ?
    ORDER BY set_number, local_time, set_id
  `);
  const insertAuthSession = db.prepare(`
    INSERT INTO auth_sessions (
      session_id_hash, username, csrf_token_hash, created_at, last_seen_at,
      idle_expires_at, absolute_expires_at, user_agent_hash, revoked_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)
  `);
  const selectAuthSession = db.prepare(`
    SELECT session_id_hash, username, csrf_token_hash, created_at, last_seen_at,
           idle_expires_at, absolute_expires_at, user_agent_hash, revoked_at
    FROM auth_sessions
    WHERE session_id_hash = ?
  `);
  const touchAuthSession = db.prepare(`
    UPDATE auth_sessions
    SET last_seen_at = ?, idle_expires_at = ?
    WHERE session_id_hash = ? AND revoked_at IS NULL
  `);
  const rotateAuthCsrf = db.prepare(`
    UPDATE auth_sessions
    SET csrf_token_hash = ?
    WHERE session_id_hash = ? AND revoked_at IS NULL
  `);
  const revokeAuthSession = db.prepare(`
    UPDATE auth_sessions
    SET revoked_at = ?
    WHERE session_id_hash = ? AND revoked_at IS NULL
  `);
  const cleanupAuthSessions = db.prepare(`
    DELETE FROM auth_sessions
    WHERE username <> 'local'
      AND (revoked_at IS NOT NULL OR idle_expires_at <= ? OR absolute_expires_at <= ?)
  `);

  function readMetadata() {
    return { ...selectCounts.get(), sourceVersion: "gym_app_db_clean_v1/2026-06-13",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", country: "Local", units: "kg" };
  }

  function getBootstrap() {
    return {
      exercises: selectExercises.all().map(withExerciseNames),
      sessions: selectSessions.all(),
      sets: selectSets.all(),
      settings: Object.fromEntries(
        selectSettings.all().map((row) => [row.key, JSON.parse(row.value_json)])
      ),
      deleted_session_ids: selectDeletedSessions.all().map((row) => row.session_id),
      deleted_set_ids: selectDeletedSets.all().map((row) => row.set_id),
      metadata: readMetadata()
    };
  }

  const readStart = db.prepare("SELECT local_date,local_start_time FROM sessions WHERE session_id=?");
  const nextSetNumber = db.prepare("SELECT COALESCE(MAX(set_number),0)+1 AS next FROM workout_sets WHERE session_id=? AND exercise_id=?");

  function applyUpsert(operation) {
    if (!operation || operation.action !== "upsert" || !operation.payload) {
      throw new Error("Unsupported sync operation");
    }

    if (operation.entity === "session") {
      const session = operation.payload;
      const sessionId = assertText(
        session.session_id,
        "session_id",
        SESSION_ID_PATTERN
      );
      if (selectDeletedSession.get(sessionId)) throw new Error("Deleted session");
      const durationSeconds =
        session.duration_seconds == null
          ? null
          : finiteNumber(session.duration_seconds, "duration_seconds", {
              min: 0,
              max: 12 * 60 * 60,
              integer: true
            });
      const old = readStart.get(sessionId);
      if ((!old || old.local_date !== session.local_date || old.local_start_time !== session.local_start_time) &&
          (!validCalendarDate(session.local_date) || !normalizeTime(session.local_start_time))) {
        throw new Error("Invalid session start");
      }
      upsertSession.run(
        sessionId,
        assertText(session.local_date, "local_date"),
        assertText(session.local_start_time, "local_start_time"),
        typeof session.timezone === "string" && session.timezone.length <= 64 ? session.timezone : "UTC",
        session.country === "Local" ? session.country : "Local",
        typeof session.comment === "string" ? session.comment.trim() : "",
        durationSeconds
      );
      return;
    }

    if (operation.entity === "set") {
      const set = operation.payload;
      const setId = assertText(set.set_id, "set_id", SET_ID_PATTERN);
      if (selectDeletedSet.get(setId)) throw new Error("Deleted set");
      const sessionId = assertText(
        set.session_id,
        "session_id",
        SESSION_ID_PATTERN
      );
      if (selectDeletedSession.get(sessionId)) throw new Error("Deleted session");
      const comment = typeof set.comment === "string" ? set.comment.trim() : "";
      const previous = selectStoredSet.get(setId);
      const rawExerciseId = assertText(set.exercise_id, "exercise_id", EXERCISE_ID_PATTERN);
      const exerciseId = previous?.exercise_id === rawExerciseId
        ? rawExerciseId : classifyExerciseId(rawExerciseId, comment);
      const numericValue = value => value == null ? null : Number(value);
      const keepMetrics = previous && exerciseId === previous.exercise_id &&
        numericValue(set.weight_input_kg) === previous.weight_input_kg &&
        numericValue(set.reps) === previous.reps;
      const sameNumber = previous && numericValue(set.set_number) === previous.set_number;
      // Imported metadata can predate validation for new entries. Keep it verbatim for a note edit.
      const sameEvent = previous && ["session_id", "local_date", "local_time", "local_datetime", "timezone", "recorded_at_utc"]
        .every(field => (set[field] ?? null) === previous[field]);
      if (keepMetrics && rawExerciseId === previous.exercise_id && sameNumber && sameEvent) {
        updateSetComment.run(comment, setId);
        return;
      }
      if (!sameEvent && !validEventTime(set)) throw new Error("Invalid set event time");
      const requestedNumber = sameNumber ? previous.set_number
        : finiteNumber(set.set_number, "set_number", { min: 1, integer: true });
      // The v2 transaction assigns a number once. Client estimates and exact retries cannot move it.
      const setNumber = operation.authoritativeNumber
        ? (previous?.exercise_id === exerciseId ? previous.set_number : nextSetNumber.get(sessionId,exerciseId).next)
        : requestedNumber;
      const inputWeight = keepMetrics ? previous.weight_input_kg : finiteNumber(set.weight_input_kg, "weight_input_kg", { min: 0 });
      const reps = keepMetrics ? previous.reps : finiteNumber(set.reps, "reps", { min: 1, integer: true });
      const metrics = keepMetrics ? {
        weightEffectiveKg: previous.weight_effective_kg,
        volumeKg: previous.volume_kg,
        estimated1rmKg: previous.estimated_1rm_kg
      } : calculateSetMetrics(inputWeight, reps, exerciseMetricProfile(exerciseId));

      upsertSet.run(
        setId,
        sessionId,
        set.local_date,
        set.local_time,
        set.local_datetime,
        set.recorded_at_utc ?? null,
        typeof set.timezone === "string" && set.timezone.length <= 64 ? set.timezone : "UTC",
        exerciseId,
        setNumber,
        inputWeight,
        metrics.weightEffectiveKg,
        reps,
        metrics.volumeKg,
        metrics.estimated1rmKg,
        comment
      );
      return;
    }

    if (operation.entity === "setting") {
      const setting = operation.payload;
      const key = assertText(setting.key, "setting key");
      upsertSetting.run(key, JSON.stringify(setting.value), new Date().toISOString());
      return;
    }

    throw new Error(`Unsupported entity: ${operation.entity}`);
  }

  const dataVersion = db.prepare("PRAGMA main.data_version");
  const datasetRevision = db.prepare("SELECT dataset_rev FROM sync_metadata WHERE id=1");
  const readReplicaRevision = () => dataVersion.get().data_version + "/" + datasetRevision.get().dataset_rev;
  const pull = pullMode === "off" ? null : createPullFeed(db,{
    mode:pullMode, metadata:readMetadata, readCatalog:() => selectExercises.all()
  });
  function hasExtendedCatalog() {
    const catalogVersion = pull?.version().catalog_rev;
    if (extendedCatalog === undefined || (pull && checkedCatalogVersion !== catalogVersion)) {
      extendedCatalog = [...selectActiveExerciseIds.iterate()].some(row => EXERCISE_LIBRARY.has(row.exercise_id));
      checkedCatalogVersion = catalogVersion;
    }
    return extendedCatalog;
  }
  const protocol = createSyncProtocol(db, { applyUpsert, getBootstrap, renumber:renumberSetsAfterDeletion, uuidEnabled, v2Writes, pull });
  function sync(operations) { return protocol.syncLegacy(operations); }

  function historyV2(exerciseId, options = {}) {
    return getExerciseHistory(exerciseId,{...options, version:2});
  }

  function getExerciseHistory(exerciseId, options = {}) {
    const cleanExerciseId = assertText(exerciseId, "exercise_id", EXERCISE_ID_PATTERN);
    const requestedLimit = Number(options.limit || 1);
    const limit = Math.min(5, Math.max(1, Number.isInteger(requestedLimit) ? requestedLimit : 1));
    const normalizedTime = "CASE WHEN length(s.local_start_time)=5 THEN s.local_start_time||':00' ELSE s.local_start_time END";
    const current = options.version === 2;
    const directoryId = statisticsExerciseId(cleanExerciseId);
    const exerciseIds = current
      ? [directoryId, ...Object.keys(STATISTICS_EXERCISE_ALIASES).filter(id => statisticsExerciseId(id) === directoryId)]
      : [cleanExerciseId];
    const placeholders = exerciseIds.map(() => "?").join(",");

    const beforeKey = current && options.before ? decodeHistoryKey(options.before) : null;
    const cursorKey = current && options.cursor ? decodeHistoryKey(options.cursor) : null;
    const beforeSessionId = current ? null : options.beforeSessionId || null;
    const cursor = current ? null : options.cursor || null;
    if (beforeSessionId) assertText(beforeSessionId, "beforeSessionId", SESSION_ID_PATTERN);
    if (cursor) assertText(cursor, "cursor", SESSION_ID_PATTERN);

    const rows = current ? db.prepare(`
      SELECT s.session_id,s.local_date,s.local_start_time FROM sessions s
      WHERE s.source NOT GLOB 'fitness_point_legacy_2014_2018_v1|*'
      AND EXISTS (SELECT 1 FROM workout_sets w WHERE w.session_id=s.session_id AND w.exercise_id IN (${placeholders}))
      AND (? IS NULL OR (s.local_date,${normalizedTime},s.session_id) < (?,?,?))
      AND (? IS NULL OR (s.local_date,${normalizedTime},s.session_id) < (?,?,?))
      ORDER BY s.local_date DESC,${normalizedTime} DESC,s.session_id DESC LIMIT ?
    `).all(...exerciseIds,beforeKey?.[0]??null,...(beforeKey || [null,null,null]),
       cursorKey?.[0]??null,...(cursorKey || [null,null,null]),limit+1) : selectHistorySessions.all(
      cleanExerciseId,
      beforeSessionId,
      beforeSessionId,
      cursor,
      cursor,
      limit + 1
    );
    const hasMore = rows.length > limit;
    const visibleRows = rows.slice(0, limit);
    const items = visibleRows.map((session) => {
      const rows = exerciseIds.flatMap(id => selectHistorySets.all(session.session_id, id));
      const sets = numberedExerciseSets(rows).map(({set: {
        exercise_id, local_date, local_time, local_datetime, recorded_at_utc, ...row
      }, sequence}) => current ? {
        ...row,
        ...(sequence === null ? {} : {sequence}),
        weight_input_kg: exerciseInputWeightFor({ ...row, exercise_id }, cleanExerciseId)
      } : row);
      const bestSet =
        sets
          .filter((set) => Number(set.estimated_1rm_kg) > 0)
          .sort(
          (left, right) =>
            Number(right.estimated_1rm_kg) -
              Number(left.estimated_1rm_kg) ||
            Number(right.weight_kg) - Number(left.weight_kg)
          )[0] || null;
      return {
        session_id: session.session_id,
        date: session.local_date,
        local_start_time: session.local_start_time,
        sets,
        best_set: bestSet,
        total_volume: Math.round(
          sets.reduce((total, set) => total + (Number(set.volume) || 0), 0) * 10
        ) / 10
      };
    });

    return {
      exercise_id: cleanExerciseId,
      items,
      next_cursor: hasMore ? (current ? encodeHistoryKey(timeKey(visibleRows.at(-1))) : visibleRows.at(-1).session_id) : null,
      ...(current ? {dataset_rev:db.prepare("SELECT dataset_rev FROM sync_metadata WHERE id=1").get().dataset_rev} : {})
    };
  }

  function deleteWorkoutSession(sessionId) {
    assertText(sessionId, "session_id", SESSION_ID_PATTERN);
    const sessionExisted = Boolean(db.prepare("SELECT 1 FROM sessions WHERE session_id=?").get(sessionId));
    const result = protocol.deleteLegacy("session",sessionId);
    return { ...result, session_id:sessionId, session_existed:sessionExisted, deleted_sets:result.tombstones.filter(row=>row.entity==="set").length };
  }

  function deleteWorkoutSet(setId) {
    assertText(setId, "set_id", SET_ID_PATTERN);
    const setExisted = Boolean(selectSetForDeletion.get(setId));
    const result = protocol.deleteLegacy("set",setId);
    return { ...result,set_id:setId,set_existed:setExisted,renumbered_sets:result.changed?.length || 0 };
  }

  function createAuthSession(username, userAgent = "", trustedSessionToken = null) {
    if (trustedSessionToken !== null && (typeof trustedSessionToken !== "string" || !AUTH_TOKEN_PATTERN.test(trustedSessionToken))) throw new Error("Invalid trusted session token");
    const cleanUsername = assertText(username, "username");
    const now = new Date();
    const idleExpiresAt = new Date(now.getTime() + AUTH_IDLE_MS);
    const absoluteExpiresAt = new Date(now.getTime() + AUTH_ABSOLUTE_MS);
    const sessionToken = trustedSessionToken || randomToken();
    const csrfToken = randomToken();

    cleanupAuthSessions.run(now.toISOString(), now.toISOString());
    insertAuthSession.run(
      hashToken(sessionToken),
      cleanUsername,
      hashToken(csrfToken),
      now.toISOString(),
      now.toISOString(),
      idleExpiresAt.toISOString(),
      absoluteExpiresAt.toISOString(),
      userAgentHash(userAgent)
    );

    return {
      sessionToken,
      csrfToken,
      idleExpiresAt: idleExpiresAt.toISOString(),
      absoluteExpiresAt: absoluteExpiresAt.toISOString()
    };
  }

  function getAuthSession(sessionToken) {
    if (typeof sessionToken !== "string" || !AUTH_TOKEN_PATTERN.test(sessionToken)) {
      return null;
    }

    const session = selectAuthSession.get(hashToken(sessionToken));
    if (!session || session.revoked_at) return null;

    const now = new Date();
    const idleExpiresAt = new Date(session.idle_expires_at);
    const absoluteExpiresAt = new Date(session.absolute_expires_at);
    if (idleExpiresAt <= now || absoluteExpiresAt <= now) {
      revokeAuthSession.run(now.toISOString(), session.session_id_hash);
      return null;
    }

    if (now.getTime() - new Date(session.last_seen_at).getTime() >= AUTH_TOUCH_INTERVAL_MS) {
      const nextIdleExpiry = new Date(
        Math.min(now.getTime() + AUTH_IDLE_MS, absoluteExpiresAt.getTime())
      );
      touchAuthSession.run(
        now.toISOString(),
        nextIdleExpiry.toISOString(),
        session.session_id_hash
      );
      session.last_seen_at = now.toISOString();
      session.idle_expires_at = nextIdleExpiry.toISOString();
    }

    return session;
  }

  function getTrustedAuthSession(sessionToken,userAgent="") {
    if (typeof sessionToken !== "string" || !AUTH_TOKEN_PATTERN.test(sessionToken)) return null;
    // A revoked/expired broker identity requires a new broker-issued session token.
    const stored = selectAuthSession.get(hashToken(sessionToken));
    if (!stored) createAuthSession("local",userAgent,sessionToken);
    else if (stored.username !== "local") return null;
    return getAuthSession(sessionToken);
  }

  function issueCsrfToken(sessionIdHash) {
    const csrfToken = randomToken();
    const result = rotateAuthCsrf.run(hashToken(csrfToken), sessionIdHash);
    if (result.changes !== 1) throw new Error("Authentication session is no longer active");
    return csrfToken;
  }

  function verifyCsrfToken(session, csrfToken) {
    if (!session || typeof csrfToken !== "string" || !AUTH_TOKEN_PATTERN.test(csrfToken)) {
      return false;
    }
    const expected = Buffer.from(session.csrf_token_hash, "hex");
    const actual = Buffer.from(hashToken(csrfToken), "hex");
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  function revokeSession(sessionIdHash) {
    revokeAuthSession.run(new Date().toISOString(), sessionIdHash);
  }

  const fitnessArchive = createFitnessArchiveReader(db,fitnessArchiveOwner);
  const fitnessJournal = createFitnessJournalReader(db,fitnessJournalOwner,readReplicaRevision);

  return {
    fitnessArchive,
    fitnessJournal,
    close: () => db.close(),
    createAuthSession,
    deleteWorkoutSet,
    deleteWorkoutSession,
    getBootstrap,
    readCalculatedInputs: () => selectCalculatedInputs.all(),
    readReplicaRevision,
    get hasExtendedCatalog() { return hasExtendedCatalog(); },
    pull,
    getExerciseHistory,
    getHealth: () => ({ ok: true, ...selectCounts.get() }),
    getAuthSession,
    getTrustedAuthSession,
    issueCsrfToken,
    revokeAuthSession: revokeSession,
    verifyCsrfToken,
    sync,
    historyV2,
    ...protocol
  };
}
