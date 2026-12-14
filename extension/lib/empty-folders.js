// Only acknowledge a successful POST once the directory also confirms absence.
export async function deleteEmptyBatch(client, uid, before, chosen, update) {
  const sent = new Map();
  let stopped;
  for (const [i,folder] of chosen.entries()) {
    if (stopped) { update(i,'未执行'); continue; }
    update(i,'正在核对');
    try {
      if (await client.deleteIfEmpty(folder,uid)) {
        sent.set(folder.id,i);
        update(i,'已提交，待核对');
      } else update(i,'跳过，未证实为空');
    } catch (error) {
      update(i,error.rejected ? '请求被拒绝' : '已停止，请核对');
      stopped = error;
    }
  }
  if (stopped?.rateLimited) throw stopped;
  const updated = await client.folders(uid,true);
  const ids = new Set(updated.map(f => f.id));
  if (before.some(f => !sent.has(f.id) && !ids.has(f.id)))
    throw Error('返回目录不完整或其他收藏夹发生变化，删除结果待核对。');
  let deleted = 0;
  for (const [id,i] of sent) {
    update(i,ids.has(id) ? '仍在目录，请核对' : '已删除');
    if (!ids.has(id)) deleted++;
  }
  return { updated, deleted, stopped };
}
