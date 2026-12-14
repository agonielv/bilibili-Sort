// gap indexes the original list, before removing the selected rows.
export function moveGroup(rows, selected, gap) {
  const movable = rows.filter(f => !f.fixed);
  const chosen = f => !f.fixed && selected.has(f.id);
  const rest = movable.filter(f => !chosen(f));
  const index = rows.slice(0,gap).filter(f => !f.fixed && !chosen(f)).length;
  rest.splice(index,0,...rows.filter(chosen));
  let i = 0;
  return rows.map(f => f.fixed ? f : rest[i++]);
}

export function sameOrder(a,b) {
  return a.length === b.length && a.every((f,i) => f.id === b[i].id &&
    f.title === b[i].title && !!f.fixed === !!b[i].fixed);
}

export async function saveOrder(client, uid, original, next) {
  const current = await client.folders(uid,true);
  if (!sameOrder(current,original)) throw Error('目录或顺序已变化，未提交。请刷新目录后重新排序。');
  const ids = new Set(next.map(f => f.id));
  if (next.length !== current.length || ids.size !== current.length ||
      current.some((f,i) => !ids.has(f.id) || (f.fixed && next[i].id !== f.id)))
    throw Error('排序范围无效，未提交。');
  if (sameOrder(current,next)) return current;
  try {
    await client.sortFolders(next);
  } catch (error) {
    if (!error.ambiguousWrite || error.rateLimited) throw error;
  }
  const after = await client.folders(uid,true);
  if (!sameOrder(after,next)) throw Error('未能核实新的完整顺序，请刷新目录核对。不会自动重复提交。');
  return after;
}
