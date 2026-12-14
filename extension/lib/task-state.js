// Only store task metadata, never the active session or CSRF value.
export function checkpointState(state) {
  return {
    created: [...state.created], buffer: state.buffer, sourceRenamed: [...state.sourceRenamed],
    verified: state.verified, batch: state.batch || null, intent: state.intent || null, moveRequests: state.moveRequests
  };
}
export function createIntent(kind, title, privacy, ids) {
  return { kind, title, privacy, existing: [...ids] };
}

// JSON storage duplicates shared objects. Keep each source membership once,
// including retained copies that share a video ID across different folders.
function mapReferences(plan, convert) {
  return { ...plan, chunks: plan.chunks.map(chunk => ({ ...chunk, items: chunk.items.map(convert) })),
    retainedItems: plan.retainedItems.map(convert), skippedItems: plan.skippedItems.map(convert) };
}
export function packPlan(plan) {
  const key = item => [item.sourceId, item.type, item.id].join(':');
  const index = new Map(plan.sources.flatMap(source => source.items).map((item, i) => [key(item), i]));
  return { ...mapReferences(plan, item => {
    const i = index.get(key(item));
    if (i === undefined) throw Error('找不到任务中的来源记录。');
    return i;
  }), indexed: true };
}
export function unpackPlan(plan) {
  if (!plan.indexed) return plan; // v1.9.0
  const { indexed, ...original } = plan;
  const items = original.sources.flatMap(source => source.items);
  return mapReferences(original, i => {
    if (!Number.isInteger(i) || !items[i]) throw Error('任务记录不完整，已停止。');
    return items[i];
  });
}
