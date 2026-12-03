/* ══════════════════════════════════════════════════════════════════════════
   pages/stocktake.js — ตรวจนับประจำปี: เดินนับทีละที่เก็บ กด พบ / ไม่พบ / จำนวนไม่ตรง
   ผลเก็บแยกเป็น "รอบ" (เช่น ตรวจนับ 2569) — สรุปส่วนต่างแล้วค่อยปรับยอด/จำหน่ายด้วยปุ่มเดิมของระบบ
   ══════════════════════════════════════════════════════════════════════════ */
import { api, can, getUser } from '../api.js';
import { M, sync, itemOf, unitOf, placeOf, unitsIn, placeOptions, onChange } from '../data.js';
import { $, esc, icon, toast, run, openModal, optionsHtml, fmtNum, downloadCsv, kindTag } from '../ui.js';
import { moveDialog } from '../dialogs.js';
import { openDetail } from '../detail.js';

const KEY = 'labstock.stocktake';
const RES_TH = { FOUND: 'พบ', MISSING: 'ไม่พบ', DIFF: 'จำนวนไม่ตรง' };

function fiscalName() {
  const d = new Date();
  return 'ตรวจนับ ' + (d.getFullYear() + 543 + (d.getMonth() >= 9 ? 1 : 0));
}

/** ขวด/ชิ้นที่ "ควรมีให้เห็น": เครื่องมือทุกชิ้น + ของที่ยอดคงเหลือ > 0 */
function expected(u) {
  const it = itemOf(u.itemId);
  return !!it && u.status === 'ACTIVE' && (it.kind === 'EQUIP' || u.balance > 0);
}
function allExpected() { return [...M().units.values()].filter(expected); }

export function mount(root) {
  const staff = can('staff');
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { saved = {}; }

  let sessions = [], session = saved.session || '', placeId = saved.placeId || '', tab = 'count', hideDone = !!saved.hideDone;
  const marks = new Map();
  let loadErr = '', loading = true, busy = false;

  const remember = () => { try { localStorage.setItem(KEY, JSON.stringify({ session, placeId, hideDone })); } catch { /* ไม่เป็นไร */ } };
  const unsub = onChange(() => { if (!loading) paint(); });

  async function loadSessions() {
    try {
      const r = await api.stocktakeList(session || '');
      sessions = r.sessions || [];
      marks.clear();
      (r.marks || []).forEach(x => marks.set(x.unitId, x));
      loadErr = '';
    } catch (e) { loadErr = e.message; }
    loading = false;
    paint();
  }

  async function pickSession(name) {
    session = name; remember(); loading = true; paint();
    await loadSessions();
  }

  async function mark(list) {
    if (!session) { toast('ตั้งชื่อรอบตรวจนับก่อน', 'risk'); return false; }
    if (busy) return false;
    busy = true;
    try {
      for (let i = 0; i < list.length; i += 300) {
        await api.stocktakeMark(session, list.slice(i, i + 300));
      }
      const who = (getUser() || {}).username || '';
      list.forEach(x => {
        const u = unitOf(x.unitId);
        const exp = u ? u.balance : 0;
        const counted = x.result === 'MISSING' ? 0 : x.result === 'DIFF' ? Number(x.countedQty) : exp;
        marks.set(x.unitId, { unitId: x.unitId, itemId: u ? u.itemId : '', placeId: u ? u.placeId : '', result: x.result,
          expected: exp, counted, note: x.note || '', by: who, at: new Date().toISOString() });
      });
      if (!sessions.some(s => s.session === session)) sessions.unshift({ session, count: list.length, last: new Date().toISOString() });
      return true;
    } catch (e) { toast(e.message, 'risk'); return false; }
    finally { busy = false; }
  }

  function diffDialog(u) {
    const it = itemOf(u.itemId);
    const m = openModal({
      title: 'นับได้ไม่ตรง · ' + esc(it.name),
      body: `<form id="df" autocomplete="off">
        <div class="field"><label>นับได้จริง (${esc(it.unit)}) *</label>
          <input name="q" type="number" inputmode="decimal" step="any" min="0" required autofocus>
          <div class="hint">ยอดในระบบ ${esc(fmtNum(u.balance))} ${esc(it.unit)}</div></div>
        <div class="field"><label>หมายเหตุ</label><input name="note" maxlength="200" placeholder="เช่น ระเหย / หก / ใช้ไม่ได้ลงบันทึก"></div></form>`,
      foot: `<button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn" id="df-ok">บันทึก</button>`
    });
    const go = async () => {
      const form = $('#df', m.el);
      if (!form.reportValidity()) return;
      const ok = await mark([{ unitId: u.id, result: 'DIFF', countedQty: form.elements.q.value, note: form.elements.note.value.trim() }]);
      if (ok) { m.close(true); paint(); }
    };
    $('#df-ok', m.el).addEventListener('click', go);
    $('#df', m.el).addEventListener('submit', e => { e.preventDefault(); go(); });
  }

  function newSessionDialog() {
    const m = openModal({
      title: 'เริ่มรอบตรวจนับใหม่',
      body: `<form id="ns" autocomplete="off"><div class="field"><label>ชื่อรอบ *</label>
        <input name="n" maxlength="40" required autofocus value="${esc(fiscalName())}">
        <div class="hint">ใช้ชื่อเดิมเพื่อนับต่อรอบเดิม · ชื่อใหม่ = เริ่มนับใหม่ทั้งหมด (ผลรอบก่อนยังเก็บไว้)</div></div></form>`,
      foot: `<button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn" id="ns-ok">เริ่มรอบนี้</button>`
    });
    const go = () => { const n = $('#ns', m.el).elements.n.value.trim(); if (!n) return; m.close(n); pickSession(n); };
    $('#ns-ok', m.el).addEventListener('click', go);
    $('#ns', m.el).addEventListener('submit', e => { e.preventDefault(); go(); });
  }

  /* ── วาด ─────────────────────────────────────────────────────────── */
  function paint() {
    if (!staff) { root.innerHTML = '<div class="empty"><b>หน้านี้สำหรับเจ้าหน้าที่</b>ผู้ดูอย่างเดียวบันทึกการตรวจนับไม่ได้</div>'; return; }
    const known = sessions.map(s => s.session);
    if (session && !known.includes(session)) known.unshift(session);

    root.innerHTML = `
      <div class="page-head"><div><h1>ตรวจนับประจำปี</h1>
        <p class="muted">เดินนับของจริงทีละที่เก็บ แล้วกด "พบ" หรือ "ไม่พบ" — ระบบจะสรุปส่วนต่างให้</p></div></div>
      ${loadErr ? `<div class="note note-risk">${esc(loadErr)}</div>` : ''}
      <div class="panel st-bar">
        <div class="field"><label>รอบตรวจนับ</label>
          <div class="row-gap"><select id="st-session">${optionsHtml(known, session, known.length ? '— เลือกรอบ —' : '— ยังไม่มีรอบ —')}</select>
            <button class="btn btn-ghost" id="st-new">${icon.plus} รอบใหม่</button></div></div>
        ${session ? `<div class="tabs" role="tablist">
          <button role="tab" data-tab="count" aria-selected="${tab === 'count'}">นับของ</button>
          <button role="tab" data-tab="summary" aria-selected="${tab === 'summary'}">สรุปผล</button></div>` : ''}
      </div>
      ${!session ? `<div class="empty"><b>เลือกหรือเริ่มรอบตรวจนับ</b>กด "รอบใหม่" เพื่อเริ่ม (ชื่อเริ่มต้น "${esc(fiscalName())}")</div>`
        : loading ? '<div class="empty small">กำลังโหลดผลการนับ …</div>'
        : tab === 'count' ? countHtml() : summaryHtml()}`;
  }

  function progress(list) {
    const done = list.filter(u => marks.has(u.id)).length;
    return { done, total: list.length, pct: list.length ? Math.round(done * 100 / list.length) : 0 };
  }

  function countHtml() {
    const list = (placeId ? unitsIn(placeId, true) : allExpected()).filter(expected);
    list.sort((a, b) => (itemOf(a.itemId).name || '').localeCompare(itemOf(b.itemId).name || '', 'th'));
    const pg = progress(list);
    const shown = hideDone ? list.filter(u => !marks.has(u.id)) : list;
    return `
      <div class="panel">
        <div class="row-gap"><div class="field grow"><label>ที่เก็บที่กำลังนับ</label>
          <select id="st-place">${placeOptions(placeId, { blank: 'ทุกที่เก็บ' })}</select></div></div>
        <div class="st-prog"><div class="st-meter"><i style="width:${pg.pct}%"></i></div>
          <span>นับแล้ว <b>${fmtNum(pg.done)}</b> / ${fmtNum(pg.total)} (${pg.pct}%)</span></div>
        <div class="row-gap">
          <label class="check"><input type="checkbox" id="st-hide" ${hideDone ? 'checked' : ''}> ซ่อนที่นับแล้ว</label>
          ${pg.done < pg.total ? `<button class="btn btn-ghost btn-sm" id="st-all">${icon.checks} ทำเครื่องหมาย "พบ" ทั้งหมดที่ยังไม่ได้นับ (${fmtNum(pg.total - pg.done)})</button>` : ''}
        </div>
      </div>
      ${shown.length ? `<ul class="st-list">${shown.map(rowHtml).join('')}</ul>`
        : `<div class="empty"><b>${list.length ? 'นับครบแล้ว 🎉' : 'ไม่มีรายการในที่เก็บนี้'}</b>${list.length ? 'ไปดูแท็บ "สรุปผล" ต่อได้เลย' : ''}</div>`}`;
  }

  function rowHtml(u) {
    const it = itemOf(u.itemId), mk = marks.get(u.id), p = placeOf(u.placeId);
    const equip = it.kind === 'EQUIP';
    const state = mk ? `<span class="tag ${mk.result === 'FOUND' ? 'tag-ok' : mk.result === 'MISSING' ? 'tag-risk' : 'tag-warn'}">${esc(RES_TH[mk.result])}${mk.result === 'DIFF' ? ' ' + esc(fmtNum(mk.counted)) : ''}</span>` : '';
    return `<li class="st-row${mk ? ' done' : ''}" data-u="${esc(u.id)}">
      <div class="st-info"><button class="link-btn" data-open="${esc(u.id)}"><b>${esc(it.name)}</b></button> ${kindTag(it.kind)}
        <div class="muted">${u.label ? esc(u.label) + ' · ' : ''}${equip ? '' : 'ในระบบ ' + esc(fmtNum(u.balance)) + ' ' + esc(it.unit) + ' · '}${p ? esc(p.pathText) : 'ยังไม่ระบุที่เก็บ'}</div></div>
      <div class="st-state">${state}</div>
      <div class="st-btns">
        <button class="btn btn-sm ${mk && mk.result === 'FOUND' ? '' : 'btn-ghost'}" data-res="FOUND">${icon.check} พบ</button>
        ${equip ? '' : `<button class="btn btn-sm btn-ghost" data-res="DIFF">ไม่ตรง</button>`}
        <button class="btn btn-sm btn-ghost btn-danger-text" data-res="MISSING">ไม่พบ</button>
      </div></li>`;
  }

  function summaryHtml() {
    const all = allExpected();
    const cnt = { FOUND: 0, MISSING: 0, DIFF: 0, none: 0 };
    all.forEach(u => { const mk = marks.get(u.id); if (mk) cnt[mk.result]++; else cnt.none++; });
    const issues = [...marks.values()].filter(x => x.result !== 'FOUND' && unitOf(x.unitId) && unitOf(x.unitId).status === 'ACTIVE');
    const pg = progress(all);
    // ความคืบหน้าแยกตามที่เก็บ (ระดับบนสุดของแต่ละขวด)
    const byPlace = new Map();
    all.forEach(u => {
      const k = u.placeId || '';
      const o = byPlace.get(k) || { done: 0, total: 0 };
      o.total++; if (marks.has(u.id)) o.done++;
      byPlace.set(k, o);
    });
    const places = [...byPlace.entries()].map(([k, v]) => ({ k, name: k && placeOf(k) ? placeOf(k).pathText : 'ยังไม่ระบุที่เก็บ', ...v }))
      .sort((a, b) => a.name.localeCompare(b.name, 'th'));
    return `
      <div class="panel">
        <div class="stat-row">
          <div><b>${fmtNum(cnt.FOUND)}</b><span>พบครบ</span></div>
          <div class="${cnt.DIFF ? 'bad' : ''}"><b>${fmtNum(cnt.DIFF)}</b><span>จำนวนไม่ตรง</span></div>
          <div class="${cnt.MISSING ? 'bad' : ''}"><b>${fmtNum(cnt.MISSING)}</b><span>ไม่พบ</span></div>
          <div><b>${fmtNum(cnt.none)}</b><span>ยังไม่ได้นับ</span></div>
        </div>
        <div class="st-prog"><div class="st-meter"><i style="width:${pg.pct}%"></i></div><span>นับแล้ว ${pg.pct}% ของทั้งหมด ${fmtNum(pg.total)} รายการ</span></div>
        <div class="row-gap"><button class="btn btn-ghost" id="st-csv">${icon.download} ส่งออกสรุป CSV</button></div>
      </div>
      <div class="panel"><h2>ต้องจัดการต่อ (${fmtNum(issues.length)})</h2>
        ${issues.length ? `<ul class="st-list">${issues.map(x => {
          const u = unitOf(x.unitId), it = itemOf(u.itemId);
          return `<li class="st-row" data-u="${esc(u.id)}"><div class="st-info"><button class="link-btn" data-open="${esc(u.id)}"><b>${esc(it.name)}</b></button>
            <div class="muted">${u.label ? esc(u.label) + ' · ' : ''}${x.result === 'MISSING' ? 'ไม่พบของ' : 'นับได้ ' + esc(fmtNum(x.counted)) + ' ' + esc(it.unit) + ' (ในระบบ ' + esc(fmtNum(u.balance)) + ')'}${x.note ? ' · ' + esc(x.note) : ''}</div></div>
            <div class="st-state"><span class="tag ${x.result === 'MISSING' ? 'tag-risk' : 'tag-warn'}">${esc(RES_TH[x.result])}</span></div>
            <div class="st-btns">${x.result === 'DIFF' ? `<button class="btn btn-sm" data-fix="ADJUST">ปรับยอด</button>` : ''}
              <button class="btn btn-sm btn-ghost" data-fix="DISPOSE">จำหน่ายออก</button></div></li>`;
        }).join('')}</ul>` : '<div class="muted">ไม่มีรายการที่ต้องจัดการ</div>'}
      </div>
      <div class="panel"><h2>ความคืบหน้าแยกตามที่เก็บ</h2>
        <table class="tbl"><thead><tr><th>ที่เก็บ</th><th>นับแล้ว</th><th></th></tr></thead><tbody>
          ${places.map(p => `<tr><td>${esc(p.name)}</td><td class="mono">${fmtNum(p.done)} / ${fmtNum(p.total)}</td>
            <td>${p.done >= p.total ? '<span class="tag tag-ok">ครบ</span>' : p.k ? `<button class="link-btn" data-goto="${esc(p.k)}">ไปนับที่นี่</button>` : ''}</td></tr>`).join('')}
        </tbody></table>
      </div>`;
  }

  /* ── เหตุการณ์ ───────────────────────────────────────────────────── */
  root.addEventListener('change', async e => {
    if (e.target.id === 'st-session') { if (e.target.value) pickSession(e.target.value); return; }
    if (e.target.id === 'st-place') { placeId = e.target.value; remember(); paint(); return; }
    if (e.target.id === 'st-hide') { hideDone = e.target.checked; remember(); paint(); }
  });

  root.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.id === 'st-new') { newSessionDialog(); return; }
    if (t.dataset.tab) { tab = t.dataset.tab; paint(); return; }
    if (t.dataset.open) { openDetail(t.dataset.open); return; }
    if (t.dataset.goto) { placeId = t.dataset.goto; tab = 'count'; remember(); paint(); window.scrollTo(0, 0); return; }

    const row = t.closest('[data-u]');
    if (t.dataset.res && row) {
      const u = unitOf(row.dataset.u);
      if (!u) return;
      if (t.dataset.res === 'DIFF') { diffDialog(u); return; }
      t.disabled = true;
      const ok = await mark([{ unitId: u.id, result: t.dataset.res }]);
      if (ok) paint(); else t.disabled = false;
      return;
    }
    if (t.dataset.fix && row) {
      const mm = moveDialog(row.dataset.u, t.dataset.fix, getUser());
      if (mm) mm.closed.then(r => { if (r) paint(); });
      return;
    }
    if (t.id === 'st-all') {
      const list = (placeId ? unitsIn(placeId, true) : allExpected()).filter(expected).filter(u => !marks.has(u.id));
      if (!list.length) return;
      const m = openModal({ title: 'ทำเครื่องหมาย "พบ" ทั้งหมด?', body: `<p>รายการที่ยังไม่ได้นับ ${fmtNum(list.length)} รายการ ${placeId ? 'ในที่เก็บนี้' : ''} จะถูกบันทึกว่า "พบครบตามยอดในระบบ"<br>ใช้เมื่อคุณเห็นของครบแล้วจริง ๆ เท่านั้น — รายการที่ไม่ตรงให้กดแยกก่อน</p>`,
        foot: '<button class="btn btn-ghost" data-close>ยกเลิก</button><button class="btn" id="ya-ok">ยืนยัน พบทั้งหมด</button>' });
      $('#ya-ok', m.el).addEventListener('click', async () => {
        const r = await run($('#ya-ok', m.el), () => mark(list.map(u => ({ unitId: u.id, result: 'FOUND' }))));
        if (r.ok && r.value) { m.close(true); toast('บันทึกแล้ว ' + list.length + ' รายการ', 'ok'); paint(); }
      });
      return;
    }
    if (t.id === 'st-csv') {
      const rows = allExpected().map(u => {
        const it = itemOf(u.itemId), mk = marks.get(u.id), p = placeOf(u.placeId);
        return [session, it.name, u.label, p ? p.pathText : '', u.balance, it.unit, mk ? RES_TH[mk.result] : 'ยังไม่ได้นับ', mk ? mk.counted : '', mk ? mk.note : '', mk ? mk.by : '', u.id];
      });
      downloadCsv('ตรวจนับ-' + session + '.csv', ['รอบ', 'ชื่อ', 'ล็อต/Serial', 'ที่เก็บ', 'ยอดในระบบ', 'หน่วย', 'ผลการนับ', 'นับได้', 'หมายเหตุ', 'ผู้นับ', 'รหัส'], rows);
    }
  });

  paint();
  loadSessions();
  return () => { unsub(); };
}
