import { ApiError } from './request.js';
import { normalizeMedia } from './planner.js';
import { scan } from './pagination.js';
const zero = value => value === 0 || value === '0';
const custom = f => Number.isSafeInteger(f.attr) && f.attr >= 0 && (f.attr & 2) !== 0;
const protectedFolder = f => (f.attr !== undefined && !custom(f)) || f.title?.trim() === '默认收藏夹' ||
  [f.is_default, f.default, f.is_default_folder].some(flag => flag != null && flag !== false && !zero(flag));
function completeDirectory(data,uid) {
  const list = data?.list;
  if (!Array.isArray(list) || !list.length || (data.count !== undefined && Number(data.count) !== list.length)) return false;
  if (data.has_more != null && data.has_more !== false && !zero(data.has_more)) return false;
  if (new Set(list.map(f => String(f?.id))).size !== list.length) return false;
  return list.every(f => f && /^[1-9]\d*$/.test(String(f.id)) && Number.isSafeInteger(Number(f.id)) &&
    Number.isInteger(f.attr) && f.attr >= 0 && typeof f.title === 'string' && f.title.trim() &&
    (f.mid == null || String(f.mid) === uid) && (f.state == null || zero(f.state)));
}
const ROOT = 'https://api.bilibili.com/x/v3/fav/';
export class BiliClient {
  constructor(queue, checkSession) { this.queue = queue; this.checkSession = checkSession; this.pageSize = 100; this.strategies = new Map(); }
  async request(path, { params, form, recovery, beforeSend } = {}) {
    const url = ROOT + path + (params ? '?' + new URLSearchParams(params) : '');
    const action = attempt => this.queue.request(url, async () => {
      const session = await this.checkSession();
      beforeSend?.(session);
      if (form) return { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: new URLSearchParams({ ...form, csrf: session.csrf, ...(form.csrf_token !== undefined ? { csrf_token: session.csrf } : {}) }).toString() };
      return { method: 'GET', cache: 'no-store', headers: { Accept: 'application/json' } };
    }, attempt ? 'retry' : recovery ? 'recovery' : 'normal');
    return form ? action() : this.queue.read(action);
  }
  async folders(uid, strict = false) {
    if (!uid) uid = (await this.checkSession()).uid;
    const data = await this.request('folder/created/list-all', { params: { up_mid: uid, type: '2', rid: '0' } });
    if (strict && !completeDirectory(data,uid))
      throw Error('目录信息不完整或归属异常，请刷新后核对。');
    if (data?.list === null || (data && Number(data.count) === 0 && !data.list)) return [];
    if (!Array.isArray(data?.list)) throw new Error('收藏夹列表返回格式异常，请稍后重试。');
    if (data.list.some(f => !/^\d+$/.test(String(f.id)) || !f.id)) throw new Error('收藏夹 ID 返回异常。');
    return data.list.map(f => ({ id: String(f.id), title: String(f.title), count: Number(f.media_count) || 0,
      ...(protectedFolder(f) ? { fixed:true } : {}),
      ...(!Number(f.media_count) && (!zero(f.media_count) || !custom(f) || protectedFolder(f)) ? { deletionBlocked:true } : {}) }));
  }
  async page(folder, pn = 1, requested = this.pageSize, recovery = false) {
    let data;
    try {
      data = await this.request('resource/list', { recovery, params: { media_id: folder.id, pn: String(pn), ps: String(requested), keyword: '', order: 'mtime', type: '0', tid: '0', platform: 'web' } });
    } catch (error) {
      if (pn !== 1 || requested <= 20 || !error.rejected || error.code !== -400 || error.rateLimited) throw error;
      this.pageSize = 20;
      return this.page(folder, 1, 20, true);
    }
    const count = Number(data?.info?.media_count);
    if (!data?.info || !Number.isInteger(count) || count < 0 || (data.medias != null && !Array.isArray(data.medias))) throw new Error(`收藏夹“${folder.title}”返回数据异常，已停止读取。`);
    const length = (data.medias || []).length;
    const more = data.has_more === true || data.has_more === 1 || data.has_more === '1';
    if (length > requested) throw new Error('接口返回的分页大小异常，已停止读取。');
    const result = { items: (data.medias || []).map(media => normalizeMedia(media, folder)), count, more, pageSize: requested };
    return result;
  }
  inspect(folder) { return this.page(folder); }
  resources(folder, onPage, options) { return scan(this, folder, onPage, options); }
  async snapshot(folders, onPage) {
    const items = [];
    for (const folder of folders) items.push(...await this.resources(folder, onPage));
    return items;
  }
  async folderInfo(folder) {
    const data = await this.request('folder/info', { params: { media_id: String(folder.id) } });
    const info = data?.info || data;
    const attrPrivacy = Number.isInteger(info?.attr) && info.attr >= 0 ? String(info.attr & 1) : null;
    const privacy = ['0','1'].includes(String(info?.privacy)) ? String(info.privacy) : attrPrivacy;
    if (String(info?.id) !== String(folder.id) || typeof info?.title !== 'string' || !info.title.trim() ||
      typeof info.intro !== 'string' || typeof info.cover !== 'string' || privacy === null || (attrPrivacy !== null && privacy !== attrPrivacy)) {
      throw new Error(`收藏夹“${folder.title || folder.id}”的名称或设置返回不完整，无法安全改名。`);
    }
    return { id: String(info.id), title: info.title, intro: info.intro, cover: info.cover, privacy };
  }
  rename(folder, title, metadata) {
    if (String(metadata?.id) !== String(folder.id) || metadata?.title !== folder.title ||
      typeof metadata.intro !== 'string' || typeof metadata.cover !== 'string' || !['0','1'].includes(metadata.privacy)) throw new Error('收藏夹改名设置不完整，已停止。');
    if (!String(title).trim() || Array.from(title).length > 20 || /[\u0000-\u001f]/.test(title)) throw new Error('收藏夹名称应为 1–20 个字符，不能包含控制字符。');
    return this.request('folder/edit', { form: { media_id: String(folder.id), title, intro: metadata.intro,
      cover: metadata.cover, privacy: metadata.privacy, platform: 'web' } });
  }
  async create(title, privacy) {
    const base = { title, privacy: privacy === 'private' ? '1' : '0' };
    const payloads = [base, { ...base, csrf_token: '', platform: 'web', jsonp: 'jsonp' }, { ...base, intro: '', cover: '' }];
    let last;
    for (const form of payloads) {
      try {
        const data = await this.request('folder/add', { form });
        if (!data?.id || !/^\d+$/.test(String(data.id))) throw new ApiError('收藏夹创建返回异常，可能已经创建，请核对后再试。', { ambiguousWrite: true });
        return { id: String(data.id), title };
      } catch (error) {
        last = error;
        // Only explicit rejections known to need alternate form fields may retry.
        if (!error.rejected || ![-112, -400].includes(error.code)) throw error;
      }
    }
    throw last;
  }
  sortFolders(rows) {
    return this.request('folder/sort', { form: { sort: rows.map(f => f.id).join(',') } });
  }
  async deleteIfEmpty(folder, uid) {
    const { id, title } = folder;
    if (!/^[1-9]\d*$/.test(id) || !title?.trim() || folder.count !== 0 || folder.deletionBlocked || protectedFolder(folder)) return false;
    // Read raw fields. Normal pagination accepts absent arrays and coerces counts.
    const matches = f => String(f?.id) === id && f.title === title && zero(f.media_count) &&
      !protectedFolder(f) && [f.mid, f.upper?.mid].every(mid => mid == null || String(mid) === uid);
    const verificationStart = Date.now();
    const directory = await this.request('folder/created/list-all', { params: { up_mid: uid, type:'2', rid:'0' } });
    if (!completeDirectory(directory,uid)) return false;
    const entry = directory.list.find(f => String(f.id) === id);
    if (!matches(entry) || !custom(entry)) return false;
    const details = await this.request('folder/info', { params: { media_id:id } });
    const info = details?.info || details;
    if (!matches(info) || !custom(info) || String(info.mid ?? info.upper?.mid) !== uid) return false;
    const started = Date.now();
    const page = await this.request('resource/list', { params: { media_id:id, pn:'1', ps:'20', keyword:'', order:'mtime', type:'0', tid:'0', platform:'web' } });
    if (!matches(page?.info) || !(page.has_more === false || zero(page.has_more)) ||
        !(page.medias === null || (Array.isArray(page.medias) && !page.medias.length))) return false;
    // The endpoint has no conditional delete. Never batch IDs or retry a POST.
    await this.request('folder/del', { form: { media_ids:id }, beforeSend: session => {
      if (session.uid !== uid) throw Error('账号已变化，已取消删除。');
      const elapsed = Date.now() - started;
      if (elapsed < 0 || elapsed > 5000 || started < verificationStart || Date.now() - verificationStart > 12000) throw Error('空夹核对超时，已取消删除。');
    } });
    return true;
  }
  cleanInvalid(folder) {
    return this.request('resource/clean', { form: { media_id: folder.id } });
  }
  move(operation, targetId) {
    return this.request('resource/move', { form: { src_media_id: operation.sourceId, tar_media_id: targetId,
      resources: operation.items.map(item => `${item.id}:${item.type}`).join(','), platform: 'web' } });
  }
}
