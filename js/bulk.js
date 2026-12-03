/* ══════════════════════════════════════════════════════════════════════════
   bulk.js — ทำงานเดียวกับหลายรายการพร้อมกัน (จำหน่ายออก · ย้ายที่ · เก็บเข้าคลังเก่า)

   ใช้คำสั่งเดิมของระบบทีละรายการตามลำดับ (ไม่ต้องแก้ฝั่ง Apps Script)
   มีแถบความคืบหน้า กด "หยุด" ได้ และสรุปรายการที่ไม่สำเร็จตอนท้าย
   ══════════════════════════════════════════════════════════════════════════ */
import { api } from './api.js';
import { M, sync, placeOptions, placeOf } from './data.js';
import { $, esc, toast, openModal, fmtNum } from './ui.js';

export const BULK_TITLE = {
  DISPOSE: 'จำหน่ายออก', MOVE: 'ย้ายที่เก็บ', ARCHIVE: 'เก็บเข้าคลังเก่า', UNARCHIVE: 'นำกลับมาใช้งาน'
};

/** แยกว่าแถวที่เลือกอันไหนทำได้ / ข้าม (เช่น จำหน่ายไปแล้ว หรือยังมีขวดที่ใช้งานอยู่) */
export function planBulk(type, rows, destPlaceId) {
  const seen = new Set();
  const ok = [];
  let skip = 0;
  if (type === 'DISPOSE' || type === 'MOVE') {
    for (const r of rows) {
      const u = r.unit;
      const fine = u && u.status === 'ACTIVE' && !seen.has(u.id) && !(type === 'MOVE' && destPlaceId && u.placeId === destPlaceId);
      if (u) seen.add(u.id);
      if (fine) ok.push(r); else skip++;
    }
    return { ok, skip, noun: 'ขวด/ชิ้น' };
  }
  const units = [...M().units.values()];
  for (const r of rows) {
    const it = r.item;
    if (seen.has(it.id)) continue;
    seen.add(it.id);
    if (type === 'ARCHIVE') {
      const live = units.some(u => u.itemId === it.id && u.status === 'ACTIVE');   // ยังมีของใช้งานอยู่ → เก็บไม่ได้
      if (it.status === 'ACTIVE' && !live) ok.push(r); else skip++;
    } else if (it.status === 'ARCHIVED') ok.push(r); else skip++;
  }
  return { ok, skip, noun: 'ชนิด' };
}

/**
 * @param {'DISPOSE'|'MOVE'|'ARCHIVE'|'UNARCHIVE'} type
 * @param {Array} rows แถวจากหน้ารายการ (r.item, r.unit)
 * @param {{name?:string}} user
 * @return {Promise<{ran:number, done:number, fail:number}|null>} null = ยกเลิกก่อนเริ่ม
 */
export function bulkAction(type, rows, user) {
  return new Promise(resolve => {
    const first = planBulk(type, rows);
    if (!first.ok.length) {
      toast(type === 'ARCHIVE' ? 'ที่เลือกยังมีขวด/ชิ้นที่ใช้งานอยู่ — ต้องจำหน่ายออกก่อนจึงจะเก็บเข้าคลังเก่าได้' : 'ไม่มีรายการที่ทำได้ในที่ที่เลือก', 'risk');
      resolve(null); return;
    }

    let stop = false, started = false, outcome = null;
    const title = BULK_TITLE[type];
    const m = openModal({
      title: esc(title) + ' · หลายรายการ',
      body: '<div id="bk"></div>',
      foot: '<span class="err" id="bk-err" role="alert"></span><span class="spacer"></span><button class="btn btn-ghost" data-close id="bk-cancel">ยกเลิก</button><button class="btn" id="bk-ok"></button>'
    });
    m.closed.then(() => { stop = true; resolve(outcome); });

    const okBtn = $('#bk-ok', m.el);
    const nameList = list => list.slice(0, 5).map(r => esc(r.item.name)).join(', ') + (list.length > 5 ? ` และอีก ${fmtNum(list.length - 5)} รายการ` : '');

    function paintForm() {
      const cur = planBulk(type, rows, type === 'MOVE' ? ($('[name=toPlaceId]', m.el) || {}).value : '');
      const n = cur.ok.length;
      const risk = type === 'DISPOSE';
      $('#bk', m.el).innerHTML = `
        <div class="note ${risk ? 'note-warn' : 'note-info'}">
          จะ${esc(title)} <b>${fmtNum(n)}</b> ${cur.noun}${cur.skip ? ` <span class="muted">(ข้าม ${fmtNum(cur.skip)} ที่ทำไม่ได้หรือซ้ำ)</span>` : ''}
          <div class="hint">${nameList(cur.ok)}</div>
          ${risk ? '<div class="hint">ตัดยอดคงเหลือออกทั้งหมด · ยกเลิกย้อนหลังได้ทีละรายการจากแท็บประวัติ</div>' : ''}
          ${type === 'ARCHIVE' ? '<div class="hint">ซ่อนจากหน้ารายการปกติ · ดูได้ที่ตัวกรอง "เก็บเข้าคลังเก่า" และนำกลับมาใช้ได้</div>' : ''}
        </div>
        ${type === 'DISPOSE' ? `<div class="field"><label>เหตุผล *</label>
          <input name="notes" maxlength="300" required autofocus placeholder="เช่น หมดอายุ / ชำรุดซ่อมไม่ได้ / บริจาค"></div>` : ''}
        ${type === 'MOVE' ? `<div class="field"><label>ย้ายไปที่ *</label>
          <select name="toPlaceId" required autofocus>${placeOptions(($('[name=toPlaceId]', m.el) || {}).value || '', { blank: '— เลือกที่เก็บปลายทาง —' })}</select></div>
          <div class="field"><label>หมายเหตุ</label><input name="notes" maxlength="300"></div>` : ''}
        ${n > 60 ? `<div class="hint">รายการเยอะ อาจใช้เวลาประมาณ ${Math.ceil(n * 1.5 / 60)} นาที — เปิดหน้านี้ค้างไว้จนเสร็จ (กด "หยุด" ได้ทุกเมื่อ)</div>` : ''}`;
      okBtn.textContent = `${title} ${fmtNum(n)} ${cur.noun}`;
      okBtn.className = 'btn' + (risk ? ' btn-risk' : '');
      okBtn.disabled = !n;
    }
    paintForm();
    m.el.addEventListener('change', e => { if (!started && e.target.name === 'toPlaceId') paintForm(); });

    okBtn.addEventListener('click', async () => {
      if (started) return;
      const notes = (($('[name=notes]', m.el) || {}).value || '').trim();
      const dest = ($('[name=toPlaceId]', m.el) || {}).value || '';
      const err = $('#bk-err', m.el);
      err.textContent = '';
      if (type === 'DISPOSE' && !notes) { err.textContent = 'ใส่เหตุผลก่อน'; return; }
      if (type === 'MOVE' && (!dest || !placeOf(dest))) { err.textContent = 'เลือกที่เก็บปลายทางก่อน'; return; }

      const { ok: list } = planBulk(type, rows, dest);
      started = true;
      okBtn.hidden = true;
      const cancel = $('#bk-cancel', m.el);
      cancel.textContent = 'หยุด';
      cancel.removeAttribute('data-close');
      cancel.addEventListener('click', () => { stop = true; cancel.disabled = true; cancel.textContent = 'กำลังหยุด …'; });

      const fails = [];
      let done = 0, ran = 0, netStop = false;
      const paint = () => {
        const box = $('#bk', m.el);
        if (!box) return;
        box.innerHTML = `<p>กำลัง${esc(title)} <b>${fmtNum(ran)}</b> / ${fmtNum(list.length)} …</p>
          <div class="prog"><div class="prog-bar" style="width:${list.length ? Math.round(ran / list.length * 100) : 0}%"></div></div>
          <p class="muted">สำเร็จ ${fmtNum(done)} · ไม่สำเร็จ ${fmtNum(fails.length)} — อย่าปิดหน้านี้จนกว่าจะเสร็จ</p>`;
      };
      paint();

      for (const r of list) {
        if (stop) break;
        try {
          if (type === 'DISPOSE') await api.movePost({ unitId: r.unit.id, type: 'DISPOSE', notes });
          else if (type === 'MOVE') await api.movePost({ unitId: r.unit.id, type: 'MOVE', toPlaceId: dest, notes, person: user && user.name || '' });
          else await api.itemSetStatus(r.item.id, type === 'ARCHIVE' ? 'ARCHIVED' : 'ACTIVE');
          done++;
        } catch (e) {
          fails.push({ name: r.item.name + (r.unit && r.unit.label ? ' · ' + r.unit.label : ''), msg: e.message || 'ผิดพลาด' });
          if (e.code === 'NETWORK' || e.code === 'TIMEOUT') { netStop = true; ran++; paint(); break; }   // เน็ตหลุด → หยุด ไม่ยิงต่อ
        }
        ran++; paint();
      }

      try { await sync(true); } catch (e) { toast(e.message, 'risk'); }
      outcome = { ran, done, fail: fails.length };
      const left = list.length - ran;
      $('#bk', m.el).innerHTML = `
        <div class="note ${fails.length || left ? 'note-warn' : 'note-info'}">
          <b>${esc(title)}สำเร็จ ${fmtNum(done)} จาก ${fmtNum(list.length)} ${first.noun}</b>
          ${left > 0 ? `<div>${stop && !netStop ? 'หยุดตามที่สั่ง' : 'หยุดเพราะเชื่อมต่อไม่ได้'} — ยังเหลือ ${fmtNum(left)} ${first.noun} ที่ไม่ได้ทำ (เลือกแล้วทำซ้ำได้)</div>` : ''}
          ${fails.length ? `<div>ไม่สำเร็จ ${fmtNum(fails.length)}:</div><ul class="plain">${fails.slice(0, 10).map(f => `<li>${esc(f.name)} — ${esc(f.msg)}</li>`).join('')}</ul>
            ${fails.length > 10 ? `<div class="muted">และอีก ${fmtNum(fails.length - 10)} รายการ</div>` : ''}` : ''}
        </div>`;
      const c2 = $('#bk-cancel', m.el);
      c2.disabled = false; c2.textContent = 'ปิด'; c2.setAttribute('data-close', '');
    });
  });
}
