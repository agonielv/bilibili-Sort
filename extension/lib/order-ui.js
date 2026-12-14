import { moveGroup, sameOrder } from './folder-order.js';
import { attachFolderSelection } from './folder-selection.js';

const $ = id => document.getElementById(id);
export function grip(title) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'order-grip';
  button.title = '拖动排序 · ' + title;
  button.setAttribute('aria-label',button.title);
  button.textContent = '⠿';
  return button;
}

// Only the handle captures a reorder gesture. The rest of a row remains
// available for rectangle selection, checkbox clicks and native scrolling.
function drag(list, enabled, drop) {
  let active, frame, marker, suppress;
  function paint() {
    const box = list.getBoundingClientRect();
    const { x,y,rows } = active;
    marker?.classList.remove('insert-before','insert-after');
    active.gap = null;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
    const i = rows.findIndex(row => {
      const rect = row.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    active.gap = i < 0 ? rows.length : i;
    marker = i < 0 ? rows.at(-1) : rows[i];
    marker.classList.add(i < 0 ? 'insert-after' : 'insert-before');
  }
  function tick() {
    if (!active || !enabled() || !active.handle.isConnected) return cancel();
    const box = list.getBoundingClientRect();
    if (active.x >= box.left && active.x <= box.right && active.y >= box.top && active.y <= box.bottom) {
      if (active.y < box.top + 36) list.scrollTop -= 8;
      else if (active.y > box.bottom - 36) list.scrollTop += 8;
    }
    paint();
    frame = requestAnimationFrame(tick);
  }
  function cancel() {
    if (!active) return;
    const { handle,id,started } = active;
    active = null;
    cancelAnimationFrame(frame);
    marker?.classList.remove('insert-before','insert-after');
    list.classList.remove('ordering');
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    if (started) suppress = true;
  }
  list.addEventListener('pointerdown', e => {
    const handle = e.target.closest('.order-grip');
    suppress = false;
    if (!handle || !enabled() || active || !e.isPrimary || e.button !== 0) return;
    handle.setPointerCapture(e.pointerId);
    active = { handle,id:e.pointerId,start:e.clientY,rows:[...list.querySelectorAll('.folder-row')] };
  });
  list.addEventListener('pointermove', e => {
    if (active?.id !== e.pointerId) return;
    active.x = e.clientX; active.y = e.clientY;
    if (!active.started && Math.abs(active.y - active.start) >= 5) {
      active.started = true;
      list.classList.add('ordering');
      tick();
    }
  });
  list.addEventListener('pointerup', e => {
    if (active?.id !== e.pointerId) return;
    const g = active;
    if (g.started) { g.x = e.clientX; g.y = e.clientY; paint(); }
    const id = g.handle.closest('.folder-row').dataset.folderId;
    cancel();
    if (enabled() && g.started && g.gap !== null) drop(id,g.gap);
  });
  list.addEventListener('click', e => {
    if (suppress && e.detail) { e.stopImmediatePropagation(); e.preventDefault(); suppress = false; }
  },true);
  for (const event of ['pointercancel','lostpointercapture']) list.addEventListener(event,e => {
    if (active?.id === e.pointerId) cancel();
  });
  window.addEventListener('blur',cancel);
  window.addEventListener('resize',cancel);
  window.addEventListener('keydown',e => {
    if (active && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel(); }
  },true);
  return cancel;
}

export function attachOrder({ snapshot, save }) {
  const dialog = $('order-dialog'), list = $('order-list'), submit = $('order-save');
  let original, draft, chosen = new Set(), uid, locked = false;
  const enabled = () => dialog.open && !locked;
  function mark() {
    for (const row of list.querySelectorAll('.folder-row')) {
      const checked = chosen.has(row.dataset.folderId);
      row.classList.toggle('selected',checked);
      row.querySelector('input').checked = checked;
    }
    $('order-note').textContent = '已选 ' + chosen.size + ' 个 · ' + (sameOrder(original,draft) ? '当前为原顺序' : '新顺序尚未保存');
    for (const id of ['order-first','order-last','order-clear']) $(id).disabled = !chosen.size;
    submit.disabled = $('order-reset').disabled = sameOrder(original,draft);
  }
  function choose(next) {
    chosen = new Set(draft.filter(f => !f.fixed && next.has(f.id)).map(f => f.id));
    mark();
  }
  const box = attachFolderSelection(list,{ enabled, getSelected:()=>chosen, onPreview:choose, onFinish:mark });
  function render() {
    list.replaceChildren(...draft.map((f,i) => {
      const row = document.createElement('div'), label = document.createElement('label');
      row.className = 'folder-row';
      row.dataset.folderId = f.id;
      const check = document.createElement('input');
      check.type = 'checkbox'; check.disabled = !!f.fixed;
      check.onchange = () => { if (check.checked) chosen.add(f.id); else chosen.delete(f.id); mark(); };
      const text = document.createElement('span'), meta = document.createElement('small');
      text.textContent = f.title;
      meta.textContent = 'ID ' + f.id + (f.fixed ? ' · 固定位置' : '');
      text.append(meta);
      label.append(check,text);
      row.append(String(i+1),label);
      if (!f.fixed) {
        const handle = grip(f.title);
        handle.onclick = () => check.click();
        row.append(handle);
      }
      return row;
    }));
    mark();
  }
  function move(gap,id) {
    if (id && !chosen.has(id)) chosen = new Set([id]);
    draft = moveGroup(draft,chosen,gap);
    render();
    list.querySelector('.selected')?.scrollIntoView({block:'nearest'});
  }
  const cancel = drag(list,enabled,(id,gap)=>move(gap,id));
  function open(gap) {
    if ($('order-open').disabled || dialog.open) return;
    const state = snapshot();
    uid = state.uid;
    original = draft = state.folders.slice();
    chosen = new Set(original.filter(f=>!f.fixed && state.selected.has(f.id)).map(f=>f.id));
    locked = false;
    $('order-body').inert = false;
    $('order-close').textContent = '取消';
    submit.hidden = false;
    dialog.showModal();
    if (gap == null) { render(); list.scrollTop = 0; }
    else move(gap);
  }
  $('order-open').onclick = () => open();
  const cancelHome = drag($('folders'),()=>!$('order-open').disabled && !dialog.open,(_,gap)=>open(gap));
  $('folders').addEventListener('click', e => { if (e.target.closest('.order-grip')) open(); });
  $('order-first').onclick = () => move(0);
  $('order-last').onclick = () => move(draft.length);
  $('order-clear').onclick = () => choose(new Set());
  $('order-reset').onclick = () => { draft = original; render(); };
  dialog.addEventListener('cancel',e => { if ($('order-close').disabled) e.preventDefault(); });
  dialog.addEventListener('close',()=>{ cancel(); box.cancel(); });
  submit.onclick = async () => {
    if (!enabled() || submit.disabled) return;
    cancel(); box.cancel();
    locked = true;
    $('order-body').inert = true;
    $('order-close').disabled = true;
    submit.hidden = true;
    $('order-note').textContent = '正在核对并保存顺序…';
    try {
      await save(uid,original,draft);
      dialog.close();
    } catch (error) {
      $('order-note').textContent = error.message + ' 请刷新目录核对。';
      $('order-close').textContent = '关闭';
    } finally { $('order-close').disabled = false; }
  };
  return cancelHome;
}
