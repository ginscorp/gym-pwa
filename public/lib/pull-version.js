const counters = ["cursor", "dataset_rev", "catalog_rev"];
const fields = ["generation", "catalog_schema", ...counters];

export function validPullVersion(value) {
  return typeof value?.generation === "string" && typeof value.catalog_schema === "string" &&
    counters.every(key => Number.isSafeInteger(value[key]) && value[key] >= 0) &&
    value.catalog_rev <= value.cursor;
}

export function samePullVersion(left,right) {
  return validPullVersion(left) && validPullVersion(right) && fields.every(key => left[key] === right[key]);
}

export function sameCatalogVersion(left,right) {
  return validPullVersion(left) && validPullVersion(right) && left.generation===right.generation &&
    left.catalog_schema===right.catalog_schema && left.catalog_rev===right.catalog_rev;
}

export function nextSetWriteVersion(from, to, datasetRev, sent, results) {
  if (!validPullVersion(from) || !validPullVersion(to) || !sent.length || sent.length !== results.length ||
      from.generation !== to.generation || from.catalog_schema !== to.catalog_schema ||
      from.catalog_rev !== to.catalog_rev || to.cursor !== from.cursor + 1 ||
      to.dataset_rev !== datasetRev || datasetRev !== from.dataset_rev + sent.length) return null;
  return sent.every((row,index)=>{
    const result=results[index];
    return row.entity==="set" && row.action==="create" && result.outcome==="applied" &&
      result.record?.set_id===row.entity_id && result.record.session_id===row.payload.session_id &&
      result.record.rev===result.entity_rev && result.dataset_rev===from.dataset_rev+index+1 &&
      Number.isFinite(result.record.volume_kg) && !result.changed?.length && !result.tombstones?.length;
  }) ? to : null;
}
