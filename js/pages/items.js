/* ══════════════════════════════════════════════════════════════════════════
   pages/items.js — รายการของทั้งหมด: ค้นหา · กรอง · เรียง · ส่งออก CSV
   ค้นหาในเครื่อง (ไม่เรียกเซิร์ฟเวอร์) จึงตอบทันทีที่พิมพ์
   ══════════════════════════════════════════════════════════════════════════ */
import { api, can, getUser } from '../api.js';
import { M, sync, onChange, placeOptions, placeOf, opts, categoryType, unitCover } from '../data.js';
import { search } from '../search.js';
import {
  $, $$, esc, icon, kindTag, debounce, fmtNum, fmtDate, fmtDateTime, fmtDays, optionsHtml, downloadCsv,
  KIND_TH, todayYmd, toast, run, confirmBox
} from '../ui.js';
import { photoImg } from '../photo.js';
import { openDetail } from '../detail.js';
import { openItemForm } from '../form.js';
import { moveDialog } from '../dialogs.js';
import { bulkAction } from '../bulk.js';
import { showLabels, unitEntry } from '../labels.js';

const CFG = window.APP_CONFIG;

const PRESETS = [
  ['', 'ทั้งหมด', 'all'],
  ['soon', 'ใกล้หมดอายุ', 'soon'],
  ['expired', 'หมดอายุแล้ว', 'expired'],
  ['low', 'ใกล้หมด', 'low'],
  ['out', 'หมดแล้ว', 'out'],
  ['broken', 'ชำรุด', 'broken'],
  ['noplace', 'ไม่ระบุที่เก็บ', 'noplace'],
  ['disposed', 'จำหน่ายแล้ว', 'disposed'],
  ['archived', 'เก็บเข้าคลังเก่า', 'archived']
];

export function mount(root, params) {
  const p0 = params || {};
  const st = {
    q: p0.q || '', kind: p0.kind || '', preset: p0.preset || '',
    category: '', fiscalYear: '', supplier: '', placeId: p0.place || '',
    sort: { key: 'name', dir: 'asc' }, limit: CFG.PAGE_SIZE || 100,
    selMode: false, sel: new Set()                 // โหมดเลือกหลายรายการ
  };
  let last = null;

  /* ── โครงหน้า (สร้างครั้งเดียว / เมื่อข้อมูลเปลี่ยน) ─────────────────── */
  function shell() {
    const m = M();
    const years = [...new Set([...m.units.values()].map(u => u.fiscalYear).filter(Boolean))].sort().reverse();
    const sup = [...new Set([...m.units.values()].map(u => u.supplier).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'th'));
    const cats = st.kind ? opts(categoryType(st.kind))
      : [...new Set(['ChemCategory', 'ConsCategory', 'EquipCategory'].flatMap(t => opts(t)))];

    root.innerHTML = `
      <div class="page-head">
        <div><h1>รายการ</h1><p class="muted" id="sub"></p></div>
        <div class="head-acts">
          ${can('staff') ? `<button class="btn btn-ghost${st.selMode ? ' on' : ''}" id="selmode">${icon.checks} ${st.selMode ? 'เลิกเลือกหลายรายการ' : 'เลือกหลายรายการ'}</button>` : ''}
          <button class="btn btn-ghost" id="prt">${icon.print} พิมพ์รายงาน</button>
          <button class="btn btn-ghost" id="exp">${icon.download} ส่งออก CSV</button>
          ${can('staff') ? `<button class="btn" id="add">${icon.plus} เพิ่มของ</button>` : ''}
        </div>
      </div>
      <div class="searchbar">${icon.search}
        <input id="q" type="search" placeholder="ค้นหา: ชื่อ · CAS · ยี่ห้อ · รุ่น · ที่เก็บ · ป้าย…" value="${esc(st.q)}" autocomplete="off" enterkeyhint="search">
      </div>
      <div class="chips" id="kinds"></div>
      <div class="chips" id="presets"></div>
      <div class="filters">
        <select id="f-cat" aria-label="หมวด">${optionsHtml(cats, st.category, 'ทุกหมวด')}</select>
        <select id="f-fy" aria-label="ปีงบประมาณ">${optionsHtml(years, st.fiscalYear, 'ทุกปีงบ')}</select>
        <select id="f-sup" aria-label="ผู้จำหน่าย">${optionsHtml(sup, st.supplier, 'ทุกผู้จำหน่าย')}</select>
        <select id="f-place" aria-label="ที่เก็บ">${placeOptions(st.placeId, { blank: 'ทุกที่เก็บ' })}</select>
      </div>
      <div id="res"></div>
      <div id="bulkbar" class="bulkbar" hidden></div>`;
    results();
  }

  /* ── ผลลัพธ์ ─────────────────────────────────────────────────────── */
  function results() {
    const r = search(st.q, st, st.sort);
    last = r;
    $('#sub', root).textContent = M().version === null ? 'กำลังโหลด …'
      : `${fmtNum(r.rows.length)} รายการ · ค้นใน ${r.ms} ms`;

    $('#kinds', root).innerHTML = [['', 'ทุกชนิด', r.kinds.CHEM + r.kinds.CONS + r.kinds.EQUIP],
      ['CHEM', KIND_TH.CHEM, r.kinds.CHEM], ['CONS', KIND_TH.CONS, r.kinds.CONS], ['EQUIP', KIND_TH.EQUIP, r.kinds.EQUIP]]
      .map(([k, l, n]) => `<button class="chip${st.kind === k ? ' on' : ''}" data-kind="${k}">${esc(l)} <em>${n}</em></button>`).join('');

    $('#presets', root).innerHTML = PRESETS
      .filter(([k, , c]) => k === '' || st.preset === k || r.counts[c] > 0)
      .map(([k, l, c]) => `<button class="chip chip-line${st.preset === k ? ' on' : ''}${k && (k === 'expired' || k === 'out' || k === 'broken') ? ' risk' : ''}" data-preset="${k}">${esc(l)} <em>${r.counts[c]}</em></button>`).join('');

    const rows = r.rows.slice(0, st.limit);
    const sh = key => st.sort.key === key ? (st.sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
    $('#res', root).innerHTML = r.rows.length ? `
      <table class="tbl">
        <thead><tr>
          ${st.selMode ? `<th class="c-chk"><input type="checkbox" id="selall" aria-label="เลือกทั้งหมดที่แสดง"${rows.length && rows.every(x => st.sel.has(x.key)) ? ' checked' : ''}></th>` : ''}
          <th class="c-thumb"></th>
          <th><button data-sort="name">ชื่อ${sh('name')}</button></th>
          <th><button data-sort="location">ที่เก็บ${sh('location')}</button></th>
          <th class="r"><button data-sort="balance">คงเหลือ${sh('balance')}</button></th>
          <th><button data-sort="expire">หมดอายุ${sh('expire')}</button></th>
          ${st.selMode ? '' : '<th class="c-act"></th>'}
        </tr></thead>
        <tbody>${rows.map(rowHtml).join('')}</tbody>
      </table>
      ${r.rows.length > rows.length ? `<div class="more"><button class="btn btn-ghost" id="more">แสดงเพิ่ม (เหลืออีก ${r.rows.length - rows.length})</button></div>` : ''}`
      : `<div class="empty"><b>ไม่พบรายการ</b>${st.q || st.kind || st.preset || st.placeId || st.category || st.fiscalYear || st.supplier
          ? 'ลองลบคำค้นหรือตัวกรองบางอย่างออก <br><br><button class="btn btn-ghost" id="clear">ล้างตัวกรองทั้งหมด</button>'
          : 'ยังไม่มีของในระบบ' + (can('staff') ? ' — กด "เพิ่มของ" เพื่อเริ่ม' : '')}</div>`;
    paintBulk();
  }

  /* ── ปุ่มลัดท้ายแถว: ทำงานที่ใช้บ่อยได้เลยโดยไม่ต้องเปิดรายละเอียด ─────────── */
  function quickActs(r) {
    const { item, unit } = r;
    const staff = can('staff');
    const b = [];
    if (unit && !r.disposed && !r.archived) {
      if (staff && item.kind !== 'EQUIP') b.push(`<button class="qa qa-minus" data-qa="USE" data-unit="${esc(unit.id)}">− เบิก</button>`,
        `<button class="qa qa-plus" data-qa="LOT" data-item="${esc(item.id)}" data-place="${esc(unit.placeId)}">+ รับเข้า</button>`);
      if (staff) b.push(`<button class="qa" data-qa="MOVE" data-unit="${esc(unit.id)}">ย้าย</button>`);
      if (unit.placeId) b.push(`<button class="qa" data-qa="MAP" data-place="${esc(unit.placeId)}" title="ดูตำแหน่งบนแผนผัง">${icon.pin} แผนผัง</button>`);
    } else if (!unit && staff && !r.archived) {
      b.push(`<button class="qa qa-plus" data-qa="LOT" data-item="${esc(item.id)}" data-place="">+ รับเข้า</button>`,
        `<button class="qa" data-qa="ARCHIVE" data-item="${esc(item.id)}">เก็บเข้าคลังเก่า</button>`);
    }
    return b.join('');
  }

  /* ── เลือกหลายรายการ ─────────────────────────────────────────────── */
  const selectedRows = () => (last ? last.rows.filter(r => st.sel.has(r.key)) : []);

  function paintBulk() {
    const bar = $('#bulkbar', root);
    if (!bar) return;
    if (!st.selMode) { bar.hidden = true; bar.innerHTML = ''; return; }
    const n = selectedRows().length, total = last ? last.rows.length : 0;
    const arch = st.preset === 'archived';
    bar.hidden = false;
    bar.innerHTML = `
      <span class="bb-n"><b>${fmtNum(n)}</b> รายการที่เลือก</span>
      <button class="btn btn-ghost btn-sm" data-bk="all">เลือกทั้งหมดที่ตรงกับตัวกรอง (${fmtNum(total)})</button>
      <button class="btn btn-ghost btn-sm" data-bk="none" ${n ? '' : 'disabled'}>ล้างที่เลือก</button>
      <span class="spacer"></span>
      <button class="btn btn-ghost btn-sm" data-bk="LABELS" ${n ? '' : 'disabled'}>${icon.qr} ป้าย QR</button>
      ${arch ? `<button class="btn btn-sm" data-bk="UNARCHIVE" ${n ? '' : 'disabled'}>นำกลับมาใช้งาน</button>`
        : `<button class="btn btn-ghost btn-sm" data-bk="MOVE" ${n ? '' : 'disabled'}>${icon.pin} ย้ายที่</button>
           <button class="btn btn-ghost btn-sm" data-bk="ARCHIVE" ${n ? '' : 'disabled'}>เก็บเข้าคลังเก่า</button>
           <button class="btn btn-risk btn-sm" data-bk="DISPOSE" ${n ? '' : 'disabled'}>จำหน่ายออก</button>`}`;
  }

  /* ── พิมพ์รายงาน / บันทึกเป็น PDF (ใช้หน้าพิมพ์ของเบราว์เซอร์) ───────────── */
  function printReport() {
    if (!last || !last.rows.length) { toast('ไม่มีรายการให้พิมพ์', 'risk'); return; }
    const label = (PRESETS.find(p => p[0] === st.preset) || PRESETS[0])[1];
    const pl = st.placeId && placeOf(st.placeId);
    const filt = [st.kind && KIND_TH[st.kind], st.category, st.fiscalYear && 'ปีงบ ' + st.fiscalYear, st.supplier,
      pl && pl.pathText, st.q && 'ค้นหา "' + st.q + '"'].filter(Boolean).join(' · ');
    const u = getUser() || {};
    const status = r => !r.unit ? 'ไม่มีในคลัง' : r.archived ? 'คลังเก่า' : r.disposed ? 'จำหน่ายแล้ว'
      : r.broken ? 'ชำรุด' : r.expiry === 'expired' ? 'หมดอายุ' : r.expiry === 'soon' ? 'ใกล้หมดอายุ' : r.stock === 'low' ? 'ใกล้หมด' : r.stock === 'out' ? 'หมด' : 'ปกติ';
    const body = last.rows.map((r, i) => `<tr>
      <td>${i + 1}</td>
      <td><b>${esc(r.item.name)}</b><br><small>${esc([r.item.brand, r.item.model, r.item.cas && 'CAS ' + r.item.cas].filter(Boolean).join(' · '))}</small></td>
      <td>${esc(KIND_TH[r.kind])}</td>
      <td>${esc(r.pathText || (r.unit && !r.disposed ? 'ไม่ระบุ' : ''))}</td>
      <td>${esc(r.unit ? r.unit.label : '')}</td>
      <td class="r">${r.unit && r.item.kind !== 'EQUIP' ? esc(fmtNum(r.unit.balance)) + ' ' + esc(r.item.unit) : ''}</td>
      <td class="r">${r.item.kind !== 'EQUIP' ? esc(fmtNum(r.total)) + ' ' + esc(r.item.unit) : ''}</td>
      <td class="r">${r.item.reorderPoint !== null && r.item.kind !== 'EQUIP' ? esc(fmtNum(r.item.reorderPoint)) : ''}</td>
      <td>${r.unit && r.unit.expireDate ? esc(fmtDate(r.unit.expireDate)) : ''}</td>
      <td>${esc(r.unit ? r.unit.supplier : '')}</td>
      <td>${esc(status(r))}</td></tr>`).join('');

    document.getElementById('print-area')?.remove();
    const area = document.createElement('div');
    area.id = 'print-area';
    area.innerHTML = `
      <h1>${esc(CFG.APP_NAME || 'Lab Stock')} — ${esc(label)}</h1>
      <p>${filt ? esc(filt) + ' · ' : ''}${fmtNum(last.rows.length)} รายการ · พิมพ์เมื่อ ${esc(fmtDateTime(new Date()))}${u.name ? ' · โดย ' + esc(u.name) : ''}</p>
      <table><thead><tr><th>#</th><th>ชื่อ</th><th>ชนิด</th><th>ที่เก็บ</th><th>ล็อต/Serial</th><th class="r">คงเหลือ</th>
        <th class="r">รวมทุกขวด</th><th class="r">แจ้งเมื่อต่ำกว่า</th><th>หมดอายุ</th><th>ผู้จำหน่าย</th><th>สถานะ</th></tr></thead>
      <tbody>${body}</tbody></table>`;
    document.body.appendChild(area);
    const cleanup = () => { area.remove(); window.removeEventListener('afterprint', cleanup); };
    window.addEventListener('afterprint', cleanup);
    try { window.print(); } catch { toast('พิมพ์ไม่ได้ในเบราว์เซอร์นี้', 'risk'); cleanup(); }
  }

  function rowHtml(r) {
    const { item, unit } = r;
    const cov = unit ? unitCover(unit) : null;
    let qty = '<span class="muted">—</span>';
    if (unit && !r.disposed) {
      if (item.kind === 'EQUIP') qty = unit.condition === 'BROKEN' ? '<span class="tag tag-risk">ชำรุด</span>' : '<span class="tag tag-ok">ใช้ได้</span>';
      else {
        qty = `<span class="qty ${unit.balance <= 0 ? 'neg' : ''}">${esc(fmtNum(unit.balance))}</span> <small>${esc(item.unit)}</small>`;
        if (r.stock === 'low') qty += ' <span class="tag tag-warn">ใกล้หมด</span>';
      }
    } else if (r.disposed) qty = '<span class="tag tag-mute">จำหน่ายแล้ว</span>';
    else if (item.kind !== 'EQUIP') qty = '<span class="tag tag-risk">ไม่มีในคลัง</span>';

    let exp = '<span class="muted">—</span>';
    if (unit && unit.expireDate && !r.disposed) {
      const cls = unit.expiry === 'expired' ? 'tag-risk' : unit.expiry === 'soon' ? 'tag-warn' : '';
      exp = `<span class="${cls ? 'tag ' + cls : ''}" title="${esc(fmtDays(unit.daysLeft))}">${esc(fmtDate(unit.expireDate))}</span>`;
    }
    const picked = st.sel.has(r.key);
    return `<tr data-key="${esc(r.key)}" tabindex="0" class="${r.disposed || r.archived ? 'dim' : ''}${picked ? ' sel' : ''}">
      ${st.selMode ? `<td class="c-chk"><input type="checkbox" tabindex="-1" aria-label="เลือก ${esc(item.name)}"${picked ? ' checked' : ''}></td>` : ''}
      <td class="c-thumb"><span class="thumb">${cov ? photoImg(cov, 120, { noRatio: true }) : icon.image}</span></td>
      <td data-l="ชื่อ"><b>${esc(item.name)}</b>
        <small>${kindTag(item.kind)} ${esc([item.nameEn, item.brand, item.model, item.cas && 'CAS ' + item.cas].filter(Boolean).join(' · '))}${unit && unit.label ? ' <span class="mono">' + esc(unit.label) + '</span>' : ''}</small></td>
      <td data-l="ที่เก็บ">${r.pathText ? esc(r.pathText) : (unit && !r.disposed ? '<span class="tag tag-warn">ไม่ระบุ</span>' : '<span class="muted">—</span>')}</td>
      <td class="r" data-l="คงเหลือ">${qty}</td>
      <td data-l="หมดอายุ">${exp}</td>
      ${st.selMode ? '' : `<td class="c-act" data-l="ปุ่ม">${quickActs(r)}</td>`}
    </tr>`;
  }

  /* ── เหตุการณ์ ───────────────────────────────────────────────────── */
  const onInput = debounce(() => { st.limit = CFG.PAGE_SIZE || 100; results(); }, 90);

  root.addEventListener('input', e => {
    if (e.target.id === 'q') { st.q = e.target.value; onInput(); }
  });
  root.addEventListener('change', e => {
    const map = { 'f-cat': 'category', 'f-fy': 'fiscalYear', 'f-sup': 'supplier', 'f-place': 'placeId' };
    if (map[e.target.id]) { st[map[e.target.id]] = e.target.value; st.limit = CFG.PAGE_SIZE || 100; results(); }
  });
  root.addEventListener('click', e => {
    const t = e.target;
    const kind = t.closest('[data-kind]');
    if (kind) { st.kind = kind.dataset.kind; st.category = ''; st.limit = CFG.PAGE_SIZE || 100; shell(); return; }
    const pre = t.closest('[data-preset]');
    if (pre) { st.preset = pre.dataset.preset; st.limit = CFG.PAGE_SIZE || 100; results(); return; }
    const so = t.closest('[data-sort]');
    if (so) {
      const k = so.dataset.sort;
      st.sort = st.sort.key === k ? { key: k, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' };
      results(); return;
    }
    if (t.closest('#more')) { st.limit += (CFG.PAGE_SIZE || 100); results(); return; }
    if (t.closest('#clear')) { Object.assign(st, { q: '', kind: '', preset: '', category: '', fiscalYear: '', supplier: '', placeId: '' }); shell(); return; }
    if (t.closest('#add')) { openItemForm({ mode: 'new', kind: st.kind || undefined, placeId: st.placeId || undefined }); return; }
    if (t.closest('#exp')) { exportCsv(); return; }
    if (t.closest('#prt')) { printReport(); return; }
    if (t.closest('#selmode')) { st.selMode = !st.selMode; st.sel.clear(); shell(); return; }

    const bk = t.closest('[data-bk]');
    if (bk) {
      const act = bk.dataset.bk;
      if (act === 'all') { last.rows.forEach(r => st.sel.add(r.key)); results(); return; }
      if (act === 'none') { st.sel.clear(); results(); return; }
      const rows = selectedRows();
      if (!rows.length) return;
      if (act === 'LABELS') {
        const es = [...new Map(rows.filter(r => r.unit).map(r => [r.unit.id, unitEntry(r.unit)])).values()];
        if (!es.length) { toast('ที่เลือกไม่มีขวด/ชิ้น (มีแต่ชื่อรายการ) — ป้าย QR พิมพ์ได้เฉพาะขวด/ชิ้น', 'risk'); return; }
        showLabels(es, 'พิมพ์ป้าย QR · ' + es.length + ' ขวด/ชิ้น');
        return;
      }
      bulkAction(act, rows, getUser()).then(res => { if (res && res.done) st.sel.clear(); });
      return;
    }
    if (t.closest('#selall')) {
      const on = t.closest('#selall').checked;
      last.rows.slice(0, st.limit).forEach(r => { if (on) st.sel.add(r.key); else st.sel.delete(r.key); });
      results(); return;
    }

    const qa = t.closest('[data-qa]');
    if (qa) { quick(qa); return; }

    const tr = t.closest('tr[data-key]');
    if (!tr) return;
    if (st.selMode) {                                   // โหมดเลือก: แตะแถว = ติ๊ก/เอาติ๊กออก
      const k = tr.dataset.key;
      if (st.sel.has(k)) st.sel.delete(k); else st.sel.add(k);
      const on = st.sel.has(k);
      tr.classList.toggle('sel', on);
      const cb = $('.c-chk input', tr); if (cb) cb.checked = on;
      paintBulk();
      return;
    }
    openDetail(tr.dataset.key);
  });
  root.addEventListener('keydown', e => {
    if (e.target.matches && e.target.matches('button, input, select, a')) return;
    const tr = e.target.closest && e.target.closest('tr[data-key]');
    if (tr && (e.key === 'Enter' || (e.key === ' ' && st.selMode))) {
      e.preventDefault();
      if (st.selMode) tr.click(); else openDetail(tr.dataset.key);
    }
  });

  async function quick(b) {
    const a = b.dataset.qa;
    if (a === 'USE' || a === 'MOVE' || a === 'ADJUST') { moveDialog(b.dataset.unit, a, getUser()); return; }
    if (a === 'LOT') { openItemForm({ mode: 'lot', itemId: b.dataset.item, placeId: b.dataset.place || '' }); return; }
    if (a === 'MAP') { window.dispatchEvent(new CustomEvent('labstock:goto', { detail: { page: 'map', placeId: b.dataset.place, flash: true } })); return; }
    if (a === 'ARCHIVE') {
      const it = M().items.get(b.dataset.item);
      if (!it || !(await confirmBox({ title: 'เก็บเข้าคลังเก่า?', okText: 'เก็บเข้าคลังเก่า',
        message: `"${it.name}" จะถูกซ่อนจากหน้ารายการปกติ\nดูได้ที่ตัวกรอง "เก็บเข้าคลังเก่า" และนำกลับมาใช้ได้ภายหลัง` }))) return;
      const r = await run(b, () => api.itemSetStatus(it.id, 'ARCHIVED'), 'เก็บเข้าคลังเก่าแล้ว');
      if (r.ok) { try { await sync(true); } catch (e) { toast(e.message, 'risk'); } }
    }
  }

  function exportCsv() {
    if (!last) return;
    const header = ['ชนิด', 'ชื่อ', 'ชื่ออังกฤษ', 'CAS', 'ยี่ห้อ', 'รุ่น', 'หมวด', 'รหัสขวด/ชิ้น', 'ป้าย', 'ที่เก็บ',
      'คงเหลือ', 'หน่วย', 'วันที่รับ', 'หมดอายุ', 'ปีงบ', 'ผู้จำหน่าย', 'ราคา', 'สภาพ', 'สถานะ'];
    const rows = last.rows.map(r => [
      KIND_TH[r.kind], r.item.name, r.item.nameEn, r.item.cas, r.item.brand, r.item.model, r.item.category,
      r.unit ? r.unit.id : '', r.unit ? r.unit.label : '', r.pathText,
      r.unit && r.item.kind !== 'EQUIP' ? r.unit.balance : '', r.item.unit,
      r.unit ? r.unit.receiveDate : '', r.unit ? r.unit.expireDate : '', r.unit ? r.unit.fiscalYear : '',
      r.unit ? r.unit.supplier : '', r.unit && r.unit.price !== null ? r.unit.price : '',
      r.unit ? r.unit.condition : '', r.archived ? 'เก็บเข้าคลังเก่า' : r.disposed ? 'จำหน่ายแล้ว' : 'ใช้งาน'
    ]);
    downloadCsv('labstock-' + todayYmd().replace(/-/g, '') + '.csv', header, rows);
  }

  const unsub = onChange(() => {
    const act = document.activeElement;
    const typing = act && act.id === 'q';
    const pos = typing ? act.selectionStart : 0;
    shell();
    if (typing) { const q = $('#q', root); q.focus(); try { q.setSelectionRange(pos, pos); } catch { /* ไม่เป็นไร */ } }
  });
  shell();
  return () => { unsub(); };
}
