// Keep absolute offsets independent of the number of visible records.
export class PaginationError extends Error {}
const key = item => item.id + ':' + item.type;
export async function scan(client, folder, notify = () => {}, { gaps } = {}) {
  const items = [], seen = new Set();
  const strategy = client.strategies.get(folder.id);
  const narrow = new Set(strategy?.narrow);
  let expected, size = strategy?.size || client.pageSize, offset = 0, probes = 20, repairs = 0;
  const progress = (page, action) => notify({ folder, page, read: items.length, expected, action });
  async function fetchAt(start, width, recovery = true) {
    const result = await client.page(folder, start / width + 1, width, recovery);
    if (expected !== undefined && expected !== result.count)
      throw Error('收藏夹“' + folder.title + '”在读取期间发生变化，请重新生成预览。');
    expected = result.count;
    return result;
  }
  function duplicate(rows) {
    return rows.some(item => seen.has(key(item))) || new Set(rows.map(key)).size !== rows.length;
  }
  function failure(pn, rows, repeated) {
    return new PaginationError('收藏夹“' + folder.title + '”第 ' + pn + ' 页分页' +
      (repeated ? '重复' : '读取不完整') + '（返回 ' + rows.length + ' 条），已停止读取。');
  }
  async function singles(start, count, rows, pn) {
    const error = failure(start / 10 + 1, rows, duplicate(rows));
    if (count > probes) throw error;
    probes -= count;
    const verified = [];
    for (let i = start; i < start + count; i++) {
      progress(pn, '逐条核对 · 已读取 ' + verified.length + ' 条，剩余 ' + (start + count - i) + ' 条');
      const single = await fetchAt(i, 1);
      if (single.items.length) verified.push(single.items[0]);
      else if (gaps) gaps.push(i + 1);
      else throw new PaginationError(error.message + '未返回第 ' + (i + 1) + ' 条位置的视频。');
    }
    let matched = 0;
    for (const item of verified) if (rows[matched] && key(item) === key(rows[matched])) matched++;
    if (!duplicate(rows) && matched !== rows.length) throw error;
    return verified;
  }
  let retryWindow = false;
  for (let step = 0; step < 1000; step++) {
    const local = size === 20 && narrow.has(offset - offset % 20);
    const result = await fetchAt(offset, local ? 10 : size, retryWindow);
    retryWindow = false;
    let rows = result.items;
    size = result.pageSize;
    // Accept the standard clamp provisionally. Other short lengths are
    // observations, never a new stride for a production-sized folder.
    if (!offset && rows.length < expected && size === 100 && rows.length === 20) size = 20;
    if (!offset && expected <= 3 && rows.length && rows.length < expected) size = rows.length;
    const pn = offset / size + 1, count = Math.min(size, expected - offset);
    const repeated = duplicate(rows);
    if (rows.length !== count || repeated) {
      const error = failure(pn, rows, repeated);
      if (size < 10 || ++repairs > 12) throw error;
      progress(pn, (repeated ? '分页重复' : '分页缺项') + '，正在自动核对异常区间');
      if (size === 100) { size = 20; retryWindow = true; continue; }
      const verified = [];
      for (let i = offset; i < offset + count; i += 10) {
        const n = Math.min(10, expected - i);
        const part = size === 10 || (!rows.length && count <= 10) ? rows : (await fetchAt(i, 10)).items;
        if (part.length === n && !duplicate(part)) verified.push(...part);
        else verified.push(...await singles(i, n, part, pn));
      }
      rows = verified;
      if (duplicate(rows)) throw error;
      if (size === 20) narrow.add(offset);
      if (repairs >= 3) size = 10;
    } else if (offset + count === expected && result.more) throw failure(pn, rows, true);
    for (const item of rows) { seen.add(key(item)); items.push(item); }
    offset += count;
    if (size === 10 && offset % 20 === 0 && repairs < 3 && narrow.has(offset - 20)) size = 20;
    progress(pn, repairs ? '已核对异常区间 · 未核实 ' + (gaps?.length || 0) + ' 条' : '');
    if (offset === expected) {
      if (items.length + (gaps?.length || 0) !== expected) throw failure(pn, rows, false);
      if (!repairs && size === 20) client.pageSize = size;
      if (size >= 10 && !gaps?.length) client.strategies.set(folder.id, { size: narrow.size && repairs < 3 ? 20 : size, narrow });
      return items;
    }
  }
  throw new PaginationError('分页超过读取上限，已停止执行。');
}
