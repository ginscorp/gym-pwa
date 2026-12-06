import { getAll } from "../db.js";
import { uuid, wireOperation } from "./entity-contract.js";
import { samePullVersion } from "./pull-version.js";
import { applyAcknowledgments, beginRequests, clientIdentity, lease, reconcileLegacy, readyRows, requestHash } from "./local-sync-store.js";

export function createSyncCoordinator({ csrf, status, refreshed, pull }) {
  let running;
  let failures = 0;
  let timer;
  let rerun = false;
  const owner=uuid();
  const allowPrepared=new Set();
  const encoder=new TextEncoder();

  function retry(response) {
    if (!navigator.onLine || document.visibilityState !== "visible") return;
    const value=response?.headers.get("Retry-After");
    const seconds=value ? (Number.isFinite(Number(value)) ? Number(value) : (Date.parse(value)-Date.now())/1000) : NaN;
    const delay=Math.min(60,Math.max(1,Number.isFinite(seconds)?seconds:[1,2,4,8,16,30][Math.min(5,failures++)]));
    clearTimeout(timer);
    timer=setTimeout(()=>wake(),(delay+Math.random()*.3)*1000);
  }
  function sizedBatch(queue) {
    let bytes=100;
    const batch=[];
    for (const row of queue) {
      const size=encoder.encode(JSON.stringify(wireOperation(row))).length + 1;
      if (size>700000) {
        if (!batch.length) return {oversize:row};
        break;
      }
      if ((batch.length && bytes+size>700000) || batch.length>=1000) break;
      bytes+=size; batch.push(row);
    }
    return {batch};
  }
  async function timedFetch(path, body) {
    const control=new AbortController();
    const timeout=setTimeout(()=>control.abort(),15000);
    try {
      const response=await csrf(path,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(body),signal:control.signal});
      return response.ok ? { response,data:await response.json() } : {response};
    } finally { clearTimeout(timeout); }
  }
  function blockedResponse(response) {
    if (!response) return false;
    if (response.status===401 || response.status===403) status("needs_auth");
    else if (response.status===426) status("upgrade");
    else if (response.status===408 || response.status===429 || response.status>=500) {status("unavailable");retry(response);}
    else status("blocked");
    return true;
  }
  async function drain(refresh) {
    if (!navigator.onLine) { status("unavailable"); return false; }
    if (!navigator.locks && !await lease(owner)) {retry();return false;}
    try {
      const clientId=await clientIdentity();
      let deferred=new Set();
      let pullRetries=0;
      let unchanged = true;
      for (;;) {
        if (!navigator.locks && !await lease(owner)) return false;
        const pulled = pull ? await pull() : {version:null};
        if (!pulled) return false;
        const queue=await getAll("sync_queue");
        unchanged &&= pulled.unchanged === true && queue.length === 0;
        refresh.scoped &&= pulled.cached === true &&
          (!refresh.workout || samePullVersion(refresh.workout.to,pulled.version));
        const allowedLegacy = queue.find(r=>r.phase==="needs_legacy_reconcile" && !r.after &&
          !queue.some(parent=>r.entity==="set" && parent.entity==="session" && parent.entity_id===r.payload.session_id));
        const ready=readyRows(queue,allowPrepared).filter(row=>!deferred.has(row.op_id));
        if (!ready.length && !allowedLegacy) break;
        status("syncing");
        if (allowedLegacy) {
          refresh.scoped=false;
          const r=await timedFetch("/api/v2/legacy-check",{operations:[{entity:allowedLegacy.entity,action:"upsert",payload:allowedLegacy.payload}]});
          if (!r.data && r.response.status!==409 && r.response.status!==400) {blockedResponse(r.response);return false;}
          await reconcileLegacy(allowedLegacy,r.data?.results[0]?.outcome,r.data?.results[0]?.record);
          continue;
        }
        const {batch,oversize}=sizedBatch(ready);
        if (oversize) {
          refresh.scoped=false;
          await applyAcknowledgments([oversize],[{outcome:"rejected"}],0);
          continue;
        }
        const sent=await beginRequests(batch);
        if (!sent.length) return false;
        for (const row of sent) allowPrepared.delete(row.op_id);
        const r=await timedFetch("/api/v2/sync",{protocol:2,client_id:clientId,operations:sent.map(wireOperation),
          ...(pulled.version ? {expected_pull:pulled.version} : {})});
        if (pulled.version && r.response.status===409 &&
          (await r.response.json().catch(()=>null))?.code==="PULL_REQUIRED") {
          if (++pullRetries <= 3) continue;
          status("unavailable");
          retry(r.response);
          return false;
        }
        pullRetries=0;
        if (!r.data) {blockedResponse(r.response);return false;}
        const {results,dataset_rev}=r.data;
        const outcomes=new Set(["applied","already_applied","already_deleted","deferred","conflict","conflict_deleted","rejected"]);
        if (!Array.isArray(results) || results.length!==sent.length || !Number.isSafeInteger(dataset_rev) || dataset_rev < 0 ||
          new Set(results.map(row=>row.op_id)).size!==sent.length) throw new Error("Некорректное подтверждение сервера");
        const matched=await Promise.all(sent.map(async row=>{
          const result=results.find(entry=>entry.op_id===row.op_id);
          if (!result || result.entity_id!==row.entity_id || result.request_hash!==await requestHash(row) ||
            !outcomes.has(result.outcome) || (result.outcome==="already_deleted" && row.action!=="delete") ||
            (["applied","already_applied","already_deleted"].includes(result.outcome) && !Number.isSafeInteger(result.entity_rev))) {
            throw new Error("Подтверждение не соответствует исходной записи");
          }
          return result;
        }));
        const progressed=matched.some(row=>row.outcome!=="deferred");
        if(progressed) deferred=new Set();
        for(const result of matched) if(result.outcome==="deferred") deferred.add(result.op_id);
        const ack=await applyAcknowledgments(sent,matched,dataset_rev,pulled.version,r.data.write_version);
        if (!ack) {
          refresh.scoped=false;
          continue;
        }
        const sessionId=sent[0].payload?.session_id;
        refresh.scoped &&= Boolean(ack.version && sessionId) &&
          (!refresh.workout || refresh.workout.sessionId===sessionId) &&
          sent.every(row=>!row.recovery && row.payload.session_id===sessionId);
        if (refresh.scoped) {
          refresh.workout={sessionId,from:refresh.workout?.from || pulled.version,to:ack.version};
        }
        failures=0;
        if(deferred.size) retry(r.response);
      }
      if (!deferred.size) failures=0;
      status("ok");
      return { unchanged };
    } finally { if (!navigator.locks) await lease(owner,true); }
  }
  function wake({ manual=false, prepared=null, onUnchanged }={}) {
    if (prepared) allowPrepared.add(prepared);
    if (manual) { clearTimeout(timer);failures=0; }
    if (running) {rerun=true;return running;}
    let unchanged = Boolean(onUnchanged);
    const refresh={scoped:true,workout:null};
    running=Promise.resolve().then(async()=>{
      const locked=()=>drain(refresh);
      let result;
      do {
        rerun=false;
        result=navigator.locks ? await navigator.locks.request("gins-gym-sync",locked) : await locked();
        unchanged &&= result?.unchanged === true && !rerun;
        if (!result) break;
      } while(rerun);
      return Boolean(result);
    }).catch(error=>{
      unchanged = false;
      refresh.scoped = false;
      if(error.status===401 || error.status===403) status("needs_auth");
      else {status("unavailable");retry();}
      return false;
    }).finally(async()=>{
      running=undefined;
      if (unchanged && !rerun) onUnchanged();
      else await refreshed(refresh.scoped && !rerun ? refresh.workout : null);
      if (rerun && navigator.onLine && document.visibilityState==="visible") retry();
    });
    return running;
  }
  return { wake };
}
