/* ══════════════════════════════════════════════════════════════════════════
   app.js — จุดเริ่มต้น: ล็อกอิน · เมนู · เปลี่ยนหน้า · ซิงก์ข้อมูล
   ══════════════════════════════════════════════════════════════════════════ */
import { api, hasSession, getUser, clearSession, setReauthHandler, isAdmin, can } from './api.js';
import { sync, loadLocal, onStatus, syncState, resetModel, M } from './data.js';
import { clearSnapshot } from './store.js';
import { $, esc, icon, toast, installImgFallback } from './ui.js';
import { renderLogin } from './auth.js';
import * as homePage from './pages/home.js';
import * as openPage from './pages/open.js';
import { openScanner } from './scan.js';
import * as mapPage from './pages/map.js';
import * as itemsPage from './pages/items.js';
import * as importPage from './pages/import.js';
import * as usersPage from './pages/users.js';
import * as accountPage from './pages/account.js';
import * as historyPage from './pages/history.js';
import * as stocktakePage from './pages/stocktake.js';

const CFG = window.APP_CONFIG;
const PAGES = {
  home:    { mod: homePage,    label: 'หน้าแรก', icon: icon.home },
  item:    { mod: openPage,    label: 'เปิดรายการ', icon: icon.list, hidden: true },
  map:     { mod: mapPage,     label: 'แผนผัง',  icon: icon.map },
  items:   { mod: itemsPage,   label: 'รายการ',  icon: icon.list },
  history: { mod: historyPage, label: 'ประวัติ', icon: icon.history, staff: true },
  stocktake: { mod: stocktakePage, label: 'ตรวจนับ', icon: icon.clipboard, staff: true },
  import:  { mod: importPage,  label: 'นำเข้า',  icon: icon.upload, admin: true },
  users:   { mod: usersPage,   label: 'ผู้ใช้',   icon: icon.users,  admin: true },
  account: { mod: accountPage, label: 'ตั้งค่า',  icon: icon.gear }
};

let destroy = null;
let timer = null;

/* ── แสดงหน้าล็อกอิน / แอป ─────────────────────────────────────────────── */
function showLogin(message) {
  stopSync();
  if (destroy) { try { destroy(); } catch { /* ไม่เป็นไร */ } destroy = null; }
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  $('#app').hidden = true;
  const box = $('#login');
  box.hidden = false;
  renderLogin(box, { message, onDone: () => { box.hidden = true; startApp(true); } });
}

export async function signOut() {
  clearSession();
  resetModel();
  try { await clearSnapshot(); } catch { /* ไม่เป็นไร */ }
  location.hash = '';
  showLogin();
}

function startApp(fresh) {
  const u = getUser();
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#who').textContent = u.name || u.username;
  $('#who').title = u.username;

  $('#nav').innerHTML = Object.entries(PAGES)
    .filter(([, p]) => !p.hidden && (!p.admin || isAdmin()) && (!p.staff || can('staff')))
    .map(([k, p]) => `<a href="#/${k}" data-nav="${k}">${p.icon}<span>${esc(p.label)}</span></a>`).join('');

  route();
  (async () => {
    if (!fresh && M().version === null) await loadLocal();
    route();
    try { await sync(!fresh ? false : true); } catch (e) { if (e.code !== 'NETWORK') toast(e.message, 'risk'); }
    if (!fresh) api.me().catch(() => {});          // ตรวจว่า session ยังใช้ได้ (หมดอายุจะเด้งไปหน้าล็อกอินเอง)
  })();
  startSync();
}

/* ── เปลี่ยนหน้าด้วย hash:  #/<page>/<id>?k=v ─────────────────────────── */
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const [page, id] = path.split('/');
  const params = {};
  new URLSearchParams(qs || '').forEach((v, k) => { params[k] = v; });
  if (id) params.id = decodeURIComponent(id);
  return { page: page || 'home', params };
}

function route() {
  if (!hasSession()) return;
  let { page, params } = parseHash();
  if (!PAGES[page] || (PAGES[page].admin && !isAdmin()) || (PAGES[page].staff && !can('staff'))) { page = 'home'; params = {}; }

  if (destroy) { try { destroy(); } catch (e) { console.error(e); } destroy = null; }
  // กรอบใหม่ทุกครั้ง เพื่อให้ตัวรับเหตุการณ์ของหน้าเดิมหายไปพร้อมกรอบ
  const main = document.createElement('div');
  main.className = 'page';
  $('#main').replaceChildren(main);
  window.scrollTo(0, 0);
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === page));
  try {
    destroy = PAGES[page].mod.mount(main, params, { signOut }) || null;
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="empty"><b>เปิดหน้านี้ไม่ได้</b>${esc(e.message)}</div>`;
  }
}
window.addEventListener('hashchange', route);

/* "ดูบนแผนผัง" จากหน้ารายละเอียด */
window.addEventListener('labstock:goto', e => {
  const d = e.detail || {};
  if (d.page !== 'map') return;
  const h = mapPage.routeFor(d.placeId);
  if (location.hash === h) route(); else location.hash = h;
});

/* ── ซิงก์ ──────────────────────────────────────────────────────────── */
function paintSync() {
  const b = $('#sync');
  if (!b) return;
  b.classList.toggle('off', !!syncState.offline);
  b.title = syncState.offline ? 'ออฟไลน์ — ใช้ข้อมูลล่าสุดที่เก็บในเครื่อง (กดเพื่อลองใหม่)'
    : syncState.at ? 'ซิงก์ล่าสุด ' + syncState.at.toLocaleTimeString('th-TH') + ' (กดเพื่อซิงก์ตอนนี้)' : 'ซิงก์';
  $('#sync-txt').textContent = syncState.offline ? 'ออฟไลน์' : '';
}
onStatus(paintSync);

function startSync() {
  stopSync();
  timer = setInterval(() => { if (!document.hidden && hasSession()) sync(false).catch(() => {}); }, 60000);
}
function stopSync() { if (timer) clearInterval(timer); timer = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden && hasSession()) sync(false).catch(() => {}); });

/* ── เริ่มระบบ ──────────────────────────────────────────────────────── */
function boot() {
  document.title = CFG.APP_NAME;
  $('#brand-name').textContent = CFG.APP_NAME;
  installImgFallback(CFG.PHOTO_FALLBACK_URL);
  setReauthHandler(() => { resetModel(); showLogin('เซสชันหมดอายุหรือถูกยกเลิก กรุณาเข้าสู่ระบบอีกครั้ง'); });

  $('#sync').addEventListener('click', async () => {
    try { const ch = await sync(false); toast(ch ? 'อัปเดตข้อมูลแล้ว' : 'ข้อมูลเป็นปัจจุบัน', 'ok'); }
    catch (e) { toast(e.message, 'risk'); }
  });
  $('#signout').addEventListener('click', signOut);
  $('#icon-sync').innerHTML = icon.sync;
  $('#icon-gs').innerHTML = icon.search;
  $('#icon-scan').innerHTML = icon.qr;
  $('#scan').addEventListener('click', () => openScanner());

  // ช่องค้นหาด้านบน: พิมพ์แล้ว Enter → ไปหน้า "รายการ" พร้อมคำค้น (ใช้ได้จากทุกหน้า)
  $('#gsearch').addEventListener('submit', e => {
    e.preventDefault();
    const q = $('#gs-q').value.trim();
    const h = '#/items' + (q ? '?q=' + encodeURIComponent(q) : '');
    if (location.hash === h) route(); else location.hash = h;
    $('#gs-q').blur();
  });
  // กด "/" จากที่ไหนก็ได้ (ที่ไม่ได้กำลังพิมพ์อยู่) เพื่อกระโดดไปช่องค้นหา
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || !hasSession()) return;
    const a = document.activeElement;
    if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
    if (document.querySelector('dialog[open]')) return;
    e.preventDefault();
    const g = $('#gs-q'); if (g) g.focus();
  });
  $('#icon-out').innerHTML = icon.out;

  // ติดตั้งเป็นแอป + เปิดได้แม้เน็ตหลุด (ต้องเป็น https; ไม่สำเร็จก็ไม่เป็นไร ใช้เว็บปกติได้)
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

  if (hasSession()) startApp(false); else showLogin();
}
boot();
