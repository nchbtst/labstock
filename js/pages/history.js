/* ══════════════════════════════════════════════════════════════════════════
   pages/history.js — ประวัติทั้งระบบ: ค้นตามช่วงวันที่ · ชนิดรายการ · ผู้บันทึก · คำค้น
   ══════════════════════════════════════════════════════════════════════════ */
import { api } from '../api.js';
import { unitOf, itemOf } from '../data.js';
import { $, esc, icon, toast, run, optionsHtml, fmtNum, fmtDateTime, MOVE_TH, downloadCsv } from '../ui.js';
import { openDetail } from '../detail.js';

const PAGE = 100;

function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

export function mount(root) {
  const today = new Date();
  const back = new Date(); back.setDate(back.getDate() - 30);
  const f = { from: ymd(back), to: ymd(today), type: '', by: '', q: '' };
  let rows = [], total = 0, summary = {}, people = [], loading = false, err = '';

  root.innerHTML = `
    <div class="page-head"><div><h1>ประวัติ</h1><p class="muted">ทุกการรับเข้า เบิก คืน ปรับยอด ย้าย และจำหน่าย ของทั้งระบบ</p></div>
      <div class="head-actions"><button class="btn btn-ghost" id="h-csv">${icon.download} ส่งออก CSV</button></div></div>
    <form class="panel hist-filter" id="h-form" autocomplete="off">
      <div class="hf-grid">
        <div class="field"><label>ตั้งแต่วันที่</label><input type="date" name="from"></div>
        <div class="field"><label>ถึงวันที่</label><input type="date" name="to"></div>
        <div class="field"><label>ชนิดรายการ</label><select name="type"></select></div>
        <div class="field"><label>ผู้บันทึก</label><select name="by"></select></div>
        <div class="field hf-q"><label>ค้นหา (ชื่อของ · CAS · ล็อต · ผู้ทำ · เหตุผล)</label><input name="q" maxlength="60"></div>
      </div>
      <div class="row-gap"><button class="btn" id="h-go">${icon.search} ค้นหา</button>
        <button class="btn btn-ghost" type="button" data-range="7">7 วัน</button>
        <button class="btn btn-ghost" type="button" data-range="30">30 วัน</button>
        <button class="btn btn-ghost" type="button" data-range="365">1 ปี</button>
        <button class="btn btn-ghost" type="button" data-range="0">ทั้งหมด</button></div>
    </form>
    <div id="h-sum"></div>
    <div id="h-list"></div>`;

  const form = $('#h-form', root);
  const fld = n => form.elements[n];
  function fillForm() {
    fld('from').value = f.from; fld('to').value = f.to; fld('q').value = f.q;
    fld('type').innerHTML = optionsHtml([{ value: '', label: 'ทุกชนิด' }, ...Object.entries(MOVE_TH).map(([value, label]) => ({ value, label }))], f.type);
    fld('by').innerHTML = optionsHtml([{ value: '', label: 'ทุกคน' }, ...people.map(p => ({ value: p, label: p }))], f.by);
  }
  function readFilters() {
    f.from = fld('from').value; f.to = fld('to').value; f.type = fld('type').value; f.by = fld('by').value; f.q = fld('q').value.trim();
  }

  function paint() {
    $('#h-sum', root).innerHTML = loading && !rows.length ? '' : `
      <div class="chips hist-sum"><span class="chip"><b>${fmtNum(total)}</b> รายการ</span>
        ${Object.entries(summary).map(([k, n]) => `<span class="chip">${esc(MOVE_TH[k] || k)} <b>${fmtNum(n)}</b></span>`).join('')}</div>`;
    const box = $('#h-list', root);
    if (err) { box.innerHTML = `<div class="note note-risk">${esc(err)}</div>`; return; }
    if (loading && !rows.length) { box.innerHTML = '<div class="empty small">กำลังโหลด …</div>'; return; }
    if (!rows.length) { box.innerHTML = '<div class="empty"><b>ไม่พบรายการ</b>ลองขยายช่วงวันที่หรือล้างคำค้น</div>'; return; }
    box.innerHTML = `<ul class="hist hist-all">${rows.map(h => {
      const cancelled = h.status === 'CANCELLED';
      const sign = h.qty > 0 ? '+' : '';
      const detail = [
        h.type === 'MOVE' ? `${esc(h.from || 'ไม่ระบุ')} → ${esc(h.to)}` : '',
        h.type === 'RECEIVE' && h.to ? `เก็บที่ ${esc(h.to)}` : '',
        h.purpose ? esc(h.purpose) : '', h.notes ? esc(h.notes) : ''
      ].filter(Boolean).join(' · ');
      const canOpen = unitOf(h.unitId) || itemOf(h.itemId);
      return `<li class="h-${esc(h.type)}${cancelled ? ' cancelled' : ''}">
        <div class="h-top"><b>${esc(MOVE_TH[h.type] || h.type)}</b>
          ${canOpen ? `<button class="link-btn" data-open="${esc(unitOf(h.unitId) ? h.unitId : h.itemId)}">${esc(h.itemName || h.itemId)}${h.label ? ' · ' + esc(h.label) : ''}</button>`
                    : `<span>${esc(h.itemName || h.itemId)}${h.label ? ' · ' + esc(h.label) : ''}</span>`}
          ${h.qty !== 0 ? `<span class="qty ${h.qty > 0 ? 'pos' : 'neg'}">${sign}${esc(fmtNum(h.qty))} ${esc(h.unit)}</span><span class="muted">→ คงเหลือ ${esc(fmtNum(h.balanceAfter))}</span>` : ''}
          ${cancelled ? '<span class="tag tag-mute">ยกเลิกแล้ว</span>' : ''}
          <span class="h-when">${esc(fmtDateTime(h.at || h.recordedAt))}</span></div>
        <div class="h-sub">${esc(h.person || h.by)}${h.person && h.by && h.person !== h.by ? ' <span class="muted">(บันทึกโดย ' + esc(h.by) + ')</span>' : ''}${detail ? ' · ' + detail : ''}</div>
      </li>`;
    }).join('')}</ul>
    ${rows.length < total ? `<div class="row-gap"><button class="btn btn-ghost" id="h-more">${icon.down} โหลดเพิ่ม (${fmtNum(rows.length)} จาก ${fmtNum(total)})</button></div>` : ''}`;
  }

  async function search(append) {
    loading = true; err = '';
    if (!append) { rows = []; total = 0; }
    paint();
    try {
      const r = await api.historySearch({ ...f, limit: PAGE, offset: append ? rows.length : 0 });
      rows = append ? rows.concat(r.moves) : r.moves;
      total = r.total; summary = r.summary || {};
      if (r.people && r.people.join() !== people.join()) { people = r.people; fillForm(); }
    } catch (e) { err = e.message; }
    loading = false;
    paint();
  }

  root.addEventListener('submit', e => {
    if (e.target.id !== 'h-form') return;
    e.preventDefault();
    readFilters();
    search(false);
  });
  root.addEventListener('click', async e => {
    const rg = e.target.closest('[data-range]');
    if (rg) {
      const n = Number(rg.dataset.range);
      if (n === 0) { fld('from').value = ''; fld('to').value = ''; }
      else { const b = new Date(); b.setDate(b.getDate() - n); fld('from').value = ymd(b); fld('to').value = ymd(new Date()); }
      readFilters(); search(false); return;
    }
    const op = e.target.closest('[data-open]');
    if (op) { openDetail(op.dataset.open); return; }
    if (e.target.closest('#h-more')) { search(true); return; }
    const csv = e.target.closest('#h-csv');
    if (csv) {
      if (!rows.length) { toast('ยังไม่มีรายการให้ส่งออก', 'risk'); return; }
      const r = await run(csv, async () => {
        // ส่งออกทั้งหมดที่ตรงตัวกรอง (ไม่ใช่แค่ที่โหลดมาแสดง) สูงสุด 500 รายการต่อครั้ง
        const all = await api.historySearch({ ...f, limit: 500, offset: 0 });
        return all.moves;
      });
      if (!r.ok) return;
      downloadCsv('ประวัติ-' + ymd(new Date()) + '.csv',
        ['วันที่', 'ชนิด', 'ชื่อของ', 'ล็อต/Serial', 'จำนวน', 'หน่วย', 'คงเหลือ', 'จากที่เก็บ', 'ไปที่เก็บ', 'ผู้ทำ', 'เหตุผล/หมายเหตุ', 'สถานะ', 'บันทึกโดย', 'รหัส'],
        r.value.map(h => [h.at, MOVE_TH[h.type] || h.type, h.itemName, h.label, h.qty, h.unit, h.balanceAfter, h.from, h.to, h.person,
          [h.purpose, h.notes].filter(Boolean).join(' · '), h.status === 'CANCELLED' ? 'ยกเลิก' : '', h.by, h.moveId]));
      if (r.value.length < total) toast('ส่งออก ' + r.value.length + ' รายการล่าสุดจาก ' + total + ' — ลดช่วงวันที่เพื่อดูส่วนที่เหลือ', 'ok');
    }
  });

  fillForm();
  search(false);
  return () => {};
}
