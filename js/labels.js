/* ══════════════════════════════════════════════════════════════════════════
   labels.js — พิมพ์ป้าย QR ติดขวด/ชิ้น/ตู้/ชั้น/กล่อง
   สแกนแล้วเปิดหน้ารายละเอียด (ขวด/ชิ้น) หรือหน้าที่เก็บนั้นทันที
   ป้ายละ 63×30 มม. A4 แนวตั้ง 3 คอลัมน์ (ตัดตามเส้นประ)
   ══════════════════════════════════════════════════════════════════════════ */
import { itemOf, placeOf, pathOf } from './data.js';
import { qrSvg, linkFor } from './qr.js';
import { $, esc, openModal, toast, fmtDate, fmtNum, KIND_TH, PLACE_KIND_TH } from './ui.js';

/** ป้ายของขวด/ชิ้น */
export function unitEntry(unit) {
  const item = itemOf(unit.itemId);
  if (!item) return null;
  const pl = placeOf(unit.placeId);
  return {
    href: linkFor('item', unit.id), code: unit.id, title: item.name,
    l2: [unit.label, item.kind !== 'EQUIP' && unit.expireDate ? 'หมดอายุ ' + fmtDate(unit.expireDate) : ''].filter(Boolean).join(' · ')
      || KIND_TH[item.kind],
    l3: pl ? pl.pathText : ''
  };
}

/** ป้ายของที่เก็บ (ห้อง/ตู้/ชั้น/กล่อง) */
export function placeEntry(place) {
  const up = pathOf(place.id).slice(0, -1).map(p => p.name).join(' › ');
  return { href: linkFor('map', place.id), code: place.id, title: place.name, l2: PLACE_KIND_TH[place.kind] || '', l3: up };
}

const labelHtml = e => `
  <div class="lbl"><div class="lbl-qr">${qrSvg(e.href)}</div>
    <div class="lbl-t"><b>${esc(e.title)}</b>${e.l2 ? `<span class="w2">${esc(e.l2)}</span>` : ''}${e.l3 ? `<span>${esc(e.l3)}</span>` : ''}<code>${esc(e.code)}</code></div></div>`;

/** พิมพ์: สร้างพื้นที่พิมพ์ชั่วคราว (ซ่อนส่วนอื่นด้วย CSS ตอนพิมพ์) แล้วเรียกหน้าพิมพ์ของเบราว์เซอร์ */
function printNow(html) {
  document.getElementById('print-area')?.remove();
  const area = document.createElement('div');
  area.id = 'print-area';
  area.className = 'labels';
  area.innerHTML = `<div class="lbl-sheet">${html}</div>`;
  document.body.appendChild(area);
  const cleanup = () => { area.remove(); window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  try { window.print(); } catch { toast('พิมพ์ไม่ได้ในเบราว์เซอร์นี้', 'risk'); cleanup(); }
}

/** @param {Array} entries จาก unitEntry/placeEntry  @param {string} title หัวหน้าต่าง */
export function showLabels(entries, title) {
  const list = (entries || []).filter(Boolean);
  if (!list.length) { toast('ไม่มีรายการให้พิมพ์ป้าย', 'risk'); return null; }
  const html = list.map(labelHtml).join('');
  const m = openModal({
    title: esc(title || 'พิมพ์ป้าย QR'), wide: true,
    body: `<div class="note note-info">${fmtNum(list.length)} ป้าย · ขนาด 63×30 มม. (A4 ได้ 27 ป้ายต่อแผ่น) · ตัดตามเส้นประแล้วติดขวด/ตู้
        <div class="hint">QR เก็บลิงก์ของเว็บนี้ ถ้าย้ายที่อยู่เว็บไซต์ในอนาคต ต้องพิมพ์ป้ายใหม่ · ตั้งค่าพิมพ์ให้ "ขนาดจริง 100%" ไม่ย่อให้พอดีหน้า</div></div>
      <div class="lbl-sheet lbl-preview">${html}</div>`,
    foot: `<button class="btn btn-ghost" data-close>ปิด</button><button class="btn" id="lb-print">${'พิมพ์ / บันทึกเป็น PDF'}</button>`
  });
  $('#lb-print', m.el).addEventListener('click', () => printNow(html));
  return m;
}
