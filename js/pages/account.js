/* ══════════════════════════════════════════════════════════════════════════
   pages/account.js — ตั้งค่า: บัญชีของฉัน · รายการตัวเลือก · ข้อมูลในเครื่อง
   ══════════════════════════════════════════════════════════════════════════ */
import { api, getUser, can, setSession } from '../api.js';
import { M, sync, syncState, opts } from '../data.js';
import { $, esc, icon, toast, run, confirmBox, openModal, fmtDateTime, fmtNum } from '../ui.js';
import { ROLE_TH } from './users.js';

const LISTS = [
  ['ChemCategory', 'หมวดสารเคมี'], ['ConsCategory', 'หมวดวัสดุสิ้นเปลือง'], ['EquipCategory', 'หมวดเครื่องมือ'],
  ['Unit', 'หน่วยนับ'], ['Supplier', 'ผู้จำหน่าย'], ['Hazard', 'ความอันตราย'], ['Storage', 'การเก็บรักษา']
];

export function mount(root, params, ctx) {
  let ordering = '';
  function draw() {
    const u = getUser() || {};
    const m = M();
    root.innerHTML = `
      <div class="page-head"><div><h1>ตั้งค่า</h1></div></div>

      <div class="panel">
        <h2>บัญชีของฉัน</h2>
        <p><b>${esc(u.name)}</b> <span class="mono muted">${esc(u.username)}</span> <span class="tag tag-mute">${esc(ROLE_TH[u.role] || u.role)}</span></p>
        <form id="pw" autocomplete="off" class="form-narrow">
          <div class="field"><label>รหัสผ่านเดิม</label><input name="oldPassword" type="password" autocomplete="current-password" required></div>
          <div class="row-2">
            <div class="field"><label>รหัสผ่านใหม่</label><input name="newPassword" type="password" autocomplete="new-password" required minlength="8" maxlength="72"></div>
            <div class="field"><label>พิมพ์รหัสใหม่อีกครั้ง</label><input name="again" type="password" autocomplete="new-password" required></div>
          </div>
          <div class="hint">อย่างน้อย 8 ตัว มีทั้งตัวอักษรและตัวเลข · เปลี่ยนแล้วเครื่องอื่นที่ล็อกอินอยู่จะถูกออกจากระบบ</div>
          <div class="row-gap"><button class="btn" id="pw-ok">เปลี่ยนรหัสผ่าน</button>
            <button class="btn btn-ghost" type="button" id="out-all">${icon.out} ออกจากระบบทุกเครื่อง</button></div>
        </form>
      </div>

      ${can('staff') ? `<div class="panel"><h2>รายการตัวเลือก</h2>
        <p class="muted">ตัวเลือกที่ขึ้นในฟอร์มเพิ่มของ · ลบออกแล้วของเดิมที่ใช้ค่านี้ยังอยู่ครบ · เปลี่ยนชื่อแล้วของเดิมที่ใช้ค่านี้จะเปลี่ยนตามให้ทั้งหมด</p>
        ${LISTS.map(([t, label]) => `
          <div class="set-block" data-type="${t}"><h3>${label}</h3>
            <div class="chips">${opts(t).map((v, i, arr) => `<span class="chip chip-del chip-edit">${ordering === t
              ? `<button data-mv="-1" data-v="${esc(v)}" ${i === 0 ? 'disabled' : ''} aria-label="เลื่อนขึ้น ${esc(v)}">◀</button>${esc(v)}<button data-mv="1" data-v="${esc(v)}" ${i === arr.length - 1 ? 'disabled' : ''} aria-label="เลื่อนลง ${esc(v)}">▶</button>`
              : `${esc(v)}<button data-rn="${esc(v)}" aria-label="เปลี่ยนชื่อ ${esc(v)}" title="เปลี่ยนชื่อ">${icon.edit}</button><button data-rm="${esc(v)}" aria-label="ลบ ${esc(v)}">×</button>`}</span>`).join('') || '<span class="muted">ยังไม่มี</span>'}</div>
            ${opts(t).length > 1 ? `<div class="set-tools"><button class="btn btn-ghost btn-sm" data-order="${t}">${ordering === t ? `${icon.check} เสร็จสิ้นการจัดลำดับ` : 'จัดลำดับ'}</button></div>` : ''}
            <form class="add-row" data-add="${t}"><input maxlength="80" placeholder="เพิ่ม${label}…" required><button class="btn btn-ghost btn-sm">${icon.plus} เพิ่ม</button></form>
          </div>`).join('')}
      </div>` : ''}

      <div class="panel">
        <h2>ข้อมูลในเครื่องนี้</h2>
        <p class="muted">${fmtNum(m.counts.items)} ชนิด · ${fmtNum(m.counts.units)} ขวด/ชิ้น · ${fmtNum(m.counts.places)} ที่เก็บ
          · ซิงก์ล่าสุด ${syncState.at ? esc(fmtDateTime(syncState.at)) : '—'}${syncState.offline ? ' (ออฟไลน์)' : ''}</p>
        <button class="btn btn-ghost" id="resync">${icon.sync} โหลดข้อมูลใหม่ทั้งหมด</button>
      </div>`;
  }

  root.addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.id === 'pw') {
      const f = e.target;
      if (f.newPassword.value !== f.again.value) return toast('รหัสผ่านใหม่สองช่องไม่ตรงกัน', 'risk');
      const r = await run($('#pw-ok', root), () => api.changePassword(f.oldPassword.value, f.newPassword.value), 'เปลี่ยนรหัสผ่านแล้ว');
      if (r.ok) { setSession(r.value.session, r.value.user); f.reset(); }
      return;
    }
    const type = e.target.dataset.add;
    if (type) {
      const inp = e.target.querySelector('input');
      const r = await run(null, () => api.settingsAdd(type, inp.value.trim()), 'เพิ่มแล้ว');
      if (r.ok) { try { await sync(true); } catch (err) { toast(err.message, 'risk'); } draw(); }
    }
  });

  function renameDialog(type, value) {
    const m = openModal({
      title: 'เปลี่ยนชื่อตัวเลือก',
      body: `<form id="rn" autocomplete="off"><div class="field"><label>ชื่อใหม่ *</label>
        <input name="n" maxlength="80" required autofocus value="${esc(value)}">
        <div class="hint">รายการเดิมทุกชิ้นที่ใช้ "${esc(value)}" จะเปลี่ยนเป็นชื่อใหม่ให้อัตโนมัติ</div></div></form>`,
      foot: '<button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn" id="rn-ok">เปลี่ยนชื่อ</button>'
    });
    const go = async () => {
      const nv = $('#rn', m.el).elements.n.value.trim();
      if (!nv || nv === value) { m.close(); return; }
      const r = await run($('#rn-ok', m.el), () => api.settingsRename(type, value, nv));
      if (!r.ok) return;
      m.close();
      const n = Object.values(r.value.updated || {}).reduce((a, b) => a + b, 0);
      toast(n ? `เปลี่ยนชื่อแล้ว · แก้รายการเดิมที่ใช้ค่านี้ ${n} รายการ` : 'เปลี่ยนชื่อแล้ว', 'ok');
      try { await sync(true); } catch (err) { toast(err.message, 'risk'); }
      draw();
    };
    $('#rn-ok', m.el).addEventListener('click', go);
    $('#rn', m.el).addEventListener('submit', ev => { ev.preventDefault(); go(); });
  }

  root.addEventListener('click', async e => {
    const od = e.target.closest('[data-order]');
    if (od) { ordering = ordering === od.dataset.order ? '' : od.dataset.order; draw(); return; }
    const mv = e.target.closest('[data-mv]');
    if (mv && !mv.disabled) {
      const type = mv.closest('[data-type]').dataset.type;
      const list = [...opts(type)];
      const i = list.indexOf(mv.dataset.v), j = i + Number(mv.dataset.mv);
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      const r = await run(mv, () => api.settingsReorder(type, list));
      if (r.ok) { try { await sync(true); } catch (err) { toast(err.message, 'risk'); } draw(); }
      return;
    }
    const rn = e.target.closest('[data-rn]');
    if (rn) { renameDialog(rn.closest('[data-type]').dataset.type, rn.dataset.rn); return; }
    const rm = e.target.closest('[data-rm]');
    if (rm) {
      const type = rm.closest('[data-type]').dataset.type;
      const r = await run(null, () => api.settingsRemove(type, rm.dataset.rm), 'ลบตัวเลือกแล้ว');
      if (r.ok) { try { await sync(true); } catch (err) { toast(err.message, 'risk'); } draw(); }
      return;
    }
    if (e.target.closest('#out-all')) {
      if (!(await confirmBox({ title: 'ออกจากระบบทุกเครื่อง?', message: 'ทุกเครื่องรวมทั้งเครื่องนี้จะต้องล็อกอินใหม่', okText: 'ออกจากระบบ' }))) return;
      const r = await run(null, () => api.logoutAll());
      if (r.ok) ctx.signOut();
      return;
    }
    if (e.target.closest('#resync')) {
      const b = e.target.closest('#resync');
      const r = await run(b, () => sync(true), 'โหลดข้อมูลใหม่แล้ว');
      if (r.ok) draw();
    }
  });

  draw();
  return () => {};
}
