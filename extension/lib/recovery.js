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

// Persist the intent before sending irreversible requests. A lost response is
// never evidence of failure. A newly observed ID requires explicit approval.
export async function resolveIntent(client, pending, folders, state, approve) {
  if (!pending) return;
  if (pending.kind === 'rename') {
    const { rename, before } = pending;
    const actual = await client.folderInfo({ id: rename.id });
    if (actual.title !== rename.to || ['intro','privacy','cover'].some(k => actual[k] !== before[k]))
      throw Error('上次改名结果或设置无法确认，已停止。请人工核对后再生成预览。');
    state.sourceRenamed.push(rename);
    return;
  }
  const matches = folders.filter(f => f.title === pending.title && !pending.existing.includes(f.id));
  if (matches.length !== 1) throw Error('无法唯一确认上次创建的收藏夹，不会重复创建。请核对后重新预览。');
  const folder = matches[0];
  const info = await client.folderInfo(folder);
  if (info.title !== pending.title || info.privacy !== (pending.privacy === 'private' ? '1' : '0') ||
      (await client.resources(folder)).length || !await approve(folder))
    throw Error('无法确认新建空夹归属，已停止。');
  const created = { id: folder.id, title: folder.title };
  if (pending.kind === 'buffer') state.buffer = created;
  else state.created.push(created);
}
