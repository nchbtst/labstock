/* ══════════════════════════════════════════════════════════════════════════
   pages/home.js — หน้าแรก: สรุปว่าวันนี้ต้องดูแลอะไรบ้าง
   ตัวเลขทุกใบกดแล้วไปหน้า "รายการ" ที่กรองไว้ให้แล้ว (ไม่ต้องตั้งตัวกรองเอง)
   ══════════════════════════════════════════════════════════════════════════ */
import { can, getUser } from '../api.js';
import { M, onChange } from '../data.js';
import { search } from '../search.js';
import { esc, icon, kindTag, fmtNum, fmtDate, fmtDays } from '../ui.js';
import { openDetail } from '../detail.js';
import { openItemForm } from '../form.js';

const MAX_LIST = 6;

/* [ตัวกรอง, ข้อความ, โทนสี, แสดงเสมอแม้เป็น 0] */
const CARDS = [
  ['expired', 'หมดอายุแล้ว',     'risk', true],
  ['soon',    'ใกล้หมดอายุ',     'warn', true],
  ['low',     'ใกล้หมดสต็อก',    'warn', true],
  ['out',     'หมดแล้ว',         'risk', true],
  ['broken',  'ชำรุด',           'risk', false],
  ['noplace', 'ไม่ระบุที่เก็บ',  'warn', false]
];

export function mount(root) {
  function draw() {
    const m = M();
    if (m.version === null) { root.innerHTML = '<div class="empty"><b>กำลังโหลดข้อมูล …</b></div>'; return; }

    const user = getUser() || {};
    const r = search('', {}, { key: 'name', dir: 'asc' });
    const c = r.counts;

    // ชื่อของที่ไม่มีขวด/ชิ้นเหลือเลย (ป้าย "ไม่มีในคลัง")
    const noStock = m.rows.filter(x => !x.unit && !x.archived && x.item.kind !== 'EQUIP');

    // ควรจัดการก่อน: หมดอายุแล้ว/ใกล้หมดอายุ เรียงจากเลยกำหนดนานสุด
    const expiring = m.rows
      .filter(x => x.unit && !x.archived && !x.disposed && (x.expiry === 'expired' || x.expiry === 'soon') && x.unit.balance > 0)
      .sort((a, b) => a.unit.daysLeft - b.unit.daysLeft);

    // ใกล้หมด/หมด: รวมเป็นรายชนิด
    const lowMap = new Map();
    for (const x of m.rows) {
      if (x.archived || x.disposed || x.item.kind === 'EQUIP') continue;
      const isOut = x.stock === 'out' && (m.itemTotals.get(x.item.id) || 0) <= 0;   // ไม่มีเหลือเลยทั้งชนิด
      if (x.stock !== 'low' && !isOut) continue;      if (!lowMap.has(x.item.id)) lowMap.set(x.item.id, x);
    }
    const lowList = [...lowMap.values()].sort((a, b) => a.item.name.localeCompare(b.item.name, 'th'));

    const cards = CARDS.filter(([k, , , always]) => always || c[k] > 0).map(([k, label, tone, always]) => {
      const n = c[k];
      return `<a class="stat-card ${n ? 'tone-' + tone : 'tone-ok'}" href="#/items?preset=${k}">
        <span class="sc-n">${n ? fmtNum(n) : icon.check}</span><span class="sc-l">${esc(label)}</span>
        <span class="sc-s">${n ? 'กดเพื่อดูรายการ' : 'ไม่มีรายการ'}</span></a>`;
    }).join('');

    const expRow = x => {
      const tone = x.expiry === 'expired' ? 'tag-risk' : 'tag-warn';
      return `<li><button data-open="${esc(x.key)}">
        <span class="hl-main"><b>${esc(x.item.name)}</b>
          <small>${kindTag(x.item.kind)} ${x.unit.label ? esc(x.unit.label) + ' · ' : ''}${x.pathText ? esc(x.pathText) : 'ไม่ระบุที่เก็บ'}</small></span>
        <span class="tag ${tone}" title="${esc(fmtDate(x.unit.expireDate))}">${esc(fmtDays(x.unit.daysLeft))}</span>
      </button></li>`;
    };
    const lowRow = x => `<li><button data-open="${esc(x.key)}">
        <span class="hl-main"><b>${esc(x.item.name)}</b>
          <small>${kindTag(x.item.kind)} ${x.unit ? 'รวมเหลือ ' + esc(fmtNum(x.total)) + ' ' + esc(x.item.unit)
            + (x.item.reorderPoint !== null ? ' · แจ้งเมื่อต่ำกว่า ' + esc(fmtNum(x.item.reorderPoint)) : '') : 'ไม่มีขวด/ชิ้นเหลือในคลัง'}</small></span>
        <span class="tag ${x.stock === 'out' ? 'tag-risk' : 'tag-warn'}">${x.stock === 'out' ? 'หมด' : 'ใกล้หมด'}</span>
      </button></li>`;

    const allClear = !c.expired && !c.soon && !c.low && !c.out && !c.broken && !noStock.length;

    root.innerHTML = `
      <div class="page-head">
        <div><h1>สวัสดี${user.name ? ' ' + esc(user.name) : ''}</h1>
          <p class="muted">${fmtNum(m.counts.items)} ชนิด · ${fmtNum(c.all)} ขวด/ชิ้นที่ใช้งานอยู่ · ${fmtNum(m.counts.places)} ที่เก็บ</p></div>
        <div class="head-acts">
          ${can('staff') ? `<button class="btn" data-go="add">${icon.plus} เพิ่มของ</button>` : ''}
          <a class="btn btn-ghost" href="#/map">${icon.map} แผนผัง</a>
          <a class="btn btn-ghost" href="#/items">${icon.list} รายการทั้งหมด</a>
        </div>
      </div>

      ${allClear ? `<div class="note note-info">${icon.check} ตอนนี้ไม่มีอะไรต้องรีบจัดการ ของไม่หมดอายุ ไม่ใกล้หมด และไม่มีของชำรุด</div>` : ''}

      <div class="stat-grid">${cards}</div>

      ${noStock.length ? `<div class="note note-warn nostock">
        <span><b>${fmtNum(noStock.length)} รายการ "ไม่มีในคลัง"</b> — มีชื่อในระบบแต่ไม่มีขวด/ชิ้นเหลือเลย
          ถ้าไม่ใช้แล้วให้เก็บเข้าคลังเก่า หรือรับเข้าเพิ่มถ้าของยังมี</span>
        <a class="btn btn-ghost btn-sm" href="#/items?preset=out">ดูรายการ</a></div>` : ''}

      <div class="home-grid">
        <section class="panel">
          <h2>ควรจัดการก่อน <span class="muted">หมดอายุ / ใกล้หมดอายุ</span></h2>
          ${expiring.length ? `<ul class="hl-list">${expiring.slice(0, MAX_LIST).map(expRow).join('')}</ul>
            ${expiring.length > MAX_LIST ? `<a class="link-btn" href="#/items?preset=${c.expired ? 'expired' : 'soon'}">ดูทั้งหมด ${fmtNum(expiring.length)} รายการ ${icon.chev}</a>` : ''}`
          : '<div class="empty small"><b>ไม่มีของหมดอายุหรือใกล้หมดอายุ</b></div>'}
        </section>
        <section class="panel">
          <h2>ใกล้หมด / หมดแล้ว <span class="muted">ควรสั่งซื้อ</span></h2>
          ${lowList.length ? `<ul class="hl-list">${lowList.slice(0, MAX_LIST).map(lowRow).join('')}</ul>
            ${lowList.length > MAX_LIST ? `<a class="link-btn" href="#/items?preset=${c.low ? 'low' : 'out'}">ดูทั้งหมด ${fmtNum(lowList.length)} รายการ ${icon.chev}</a>` : ''}`
          : '<div class="empty small"><b>ไม่มีของใกล้หมด</b></div>'}
        </section>
      </div>`;
  }

  root.addEventListener('click', e => {
    const o = e.target.closest('[data-open]');
    if (o) { openDetail(o.dataset.open); return; }
    if (e.target.closest('[data-go="add"]')) openItemForm({ mode: 'new' });
  });

  const unsub = onChange(draw);
  draw();
  return () => { unsub(); };
}
