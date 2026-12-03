/* ══════════════════════════════════════════════════════════════════════════
   sw.js — service worker: ให้ติดตั้งเป็นแอปได้ และเปิดหน้าแอปได้แม้เน็ตหลุด

   • ไฟล์ของแอป (หน้าเว็บเดียวกับเว็บ): "เครือข่ายก่อน" — ออนไลน์จะได้ของใหม่เสมอ
     เน็ตหลุดจึงใช้ชุดที่เก็บไว้ครั้งล่าสุด (ข้อมูลของ/ที่เก็บอยู่ใน IndexedDB ตามเดิม)
   • คำขอไป Apps Script / รูปจาก Google ไม่แตะ ปล่อยผ่านเหมือนเดิม
   ══════════════════════════════════════════════════════════════════════════ */
const CACHE = 'labstock-shell-v1';
const PRECACHE = ['./', 'index.html', 'config.js', 'css/app.css', 'manifest.webmanifest', 'icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('labstock-shell-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;            // GAS, Google รูป, ฟอนต์: ไม่เกี่ยว
  e.respondWith(
    fetch(req).then(res => {
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
