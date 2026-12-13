// Persist each boundary before the next irreversible clean request.
export async function cleanSelected(client, sources, save, update) {
  const journal = { sources, completed: 0 };
  for (const [index, folder] of sources.entries()) {
    journal.pending = folder.id;
    await save(journal);
    update(index, '正在清理');
    try { await client.cleanInvalid(folder); }
    catch (error) {
      update(index, error.ambiguousWrite ? '结果待核对' : '清理失败');
      throw error;
    }
    update(index, '清理成功');
    journal.completed++;
    journal.pending = null;
    await save(journal);
  }
}

export function comparison(folder, updated) {
  const after = updated.find(f => f.id === folder.id)?.count;
  return 'ID ' + folder.id + ' · ' + folder.count + ' → ' +
    (after === undefined ? '无法核对' : after + ' 条（' + (after > folder.count ? '+' : '') + (after - folder.count) + '）');
}
