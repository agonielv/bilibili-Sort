import { resourceKey, sameOrder } from './transfer.js';

// Only an exact prefix of finished folders and at most one in-flight folder
// can result from the sequential runner. Never infer ownership from titles.
export async function reconcile(client, plan, state, folders, assertFresh) {
  const moved = new Set(), ids = new Set(plan.sources.map(s => s.id));
  let index = 0, partial = false;
  async function inspect(folder, privacy, chunk) {
    await assertFresh();
    if (!chunk || ids.has(folder.id) || !folders.some(f => f.id === folder.id && f.title === folder.title))
      throw Error('恢复失败，收藏夹身份已变化。');
    ids.add(folder.id);
    const info = await client.folderInfo(folder);
    if (info.title !== folder.title || info.privacy !== (privacy === 'private' ? '1' : '0'))
      throw Error('恢复失败，名称或可见性已变化。');
    const actual = await client.resources(folder);
    const wanted = new Map(chunk.items.map(item => [resourceKey(item), item]));
    for (const item of actual) {
      const original = wanted.get(resourceKey(item));
      if (!original || item.unavailable || moved.has(original)) throw Error('恢复失败，视频归属冲突。');
      moved.add(original);
    }
    return actual;
  }
  for (const [i, folder] of state.created.entries()) {
    const chunk = plan.chunks[i];
    if (chunk?.name !== folder.title) throw Error('恢复目标与计划不符。');
    const actual = await inspect(folder, plan.rules.privacy, chunk);
    if (i !== index && actual.length) throw Error('目标归属异常。');
    if (sameOrder(actual, chunk.items)) {
      index++;
      state.confirmed = state.verified += actual.length;
    } else if (actual.length) partial = true;
  }
  if (state.buffer) {
    const held = await inspect(state.buffer, 'private', plan.chunks[index] || { items: [] });
    if (held.length) partial = true;
  }
  const removed = new Set([...moved].map(item => item.sourceId + ':' + resourceKey(item)));
  return { index, partial, remaining: source => source.items.filter(item => !removed.has(source.id + ':' + resourceKey(item))) };
}
