/* ══════════════════════════════════════════════════════════════════════════
   scan.js — สแกน QR ด้วยกล้อง (หรือพิมพ์รหัสเอง) แล้วเปิดรายการ/ที่เก็บนั้น
   ใช้ BarcodeDetector ของเบราว์เซอร์ถ้ามี ไม่มี (เช่น iPhone) โหลด jsQR มาแทน
   ══════════════════════════════════════════════════════════════════════════ */
import { $, openModal } from './ui.js';
import { parseScan } from './qr.js';

let jsqrLoad = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!jsqrLoad) {
    jsqrLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('vendor/jsQR.js', import.meta.url).href;
      s.onload = () => (window.jsQR ? resolve(window.jsQR) : reject(new Error('โหลดตัวอ่าน QR ไม่สำเร็จ')));
      s.onerror = () => { jsqrLoad = null; reject(new Error('โหลดตัวอ่าน QR ไม่ได้ (เน็ตหลุด?)')); };
      document.head.appendChild(s);
    });
  }
  return jsqrLoad;
}

export function openScanner() {
  const m = openModal({
    title: 'สแกน QR',
    body: `<video id="sc-v" class="cam-video" playsinline muted autoplay></video>
      <div class="cam-hint" id="sc-hint">กำลังเปิดกล้อง …</div>
      <form id="sc-f" class="pw-row" autocomplete="off">
        <input id="sc-in" placeholder="หรือพิมพ์รหัส เช่น U-0001 · PL-0002 หรือวางลิงก์" autocapitalize="off" spellcheck="false">
        <button class="btn btn-ghost">เปิด</button></form>`,
    foot: '<button class="btn btn-ghost" data-close>ปิด</button>'
  });
  const hint = t => { const h = $('#sc-hint', m.el); if (h) h.textContent = t; };

  let stream = null, timer = null, stopped = false, busy = false, lastBad = '';
  const stop = () => {
    stopped = true;
    if (timer) clearInterval(timer);
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
  };
  m.closed.then(stop);

  function handle(text) {
    const r = parseScan(text);
    if (!r) {
      if (text !== lastBad) hint('ไม่ใช่ QR ของระบบนี้ — ลองใหม่หรือพิมพ์รหัสด้านล่าง');
      lastBad = text; return false;
    }
    stop(); m.close();
    location.hash = '#/' + r.page + '/' + encodeURIComponent(r.id);
    return true;
  }

  $('#sc-f', m.el).addEventListener('submit', e => {
    e.preventDefault();
    const v = $('#sc-in', m.el).value;
    if (!handle(v)) hint('รหัสไม่ถูกต้อง — ต้องเป็นรหัสแบบ U-… / IT-… / PL-… หรือลิงก์จากป้าย QR');
  });

  (async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no-camera');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (stopped) { stop(); return; }
      const v = $('#sc-v', m.el);
      v.srcObject = stream;
      try { await v.play(); } catch { /* บางเบราว์เซอร์เล่นเองอยู่แล้ว */ }
      hint('เล็งกล้องไปที่ QR บนขวด/ตู้');

      let detect;
      if ('BarcodeDetector' in window) {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        detect = async () => { const r = await det.detect(v); return r && r[0] ? r[0].rawValue : ''; };
      } else {
        const jsQR = await loadJsQR();
        const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
        detect = async () => {
          const w0 = v.videoWidth, h0 = v.videoHeight;
          if (!w0 || !h0) return '';
          const k = Math.min(1, 640 / Math.max(w0, h0));
          cv.width = Math.round(w0 * k); cv.height = Math.round(h0 * k);
          cx.drawImage(v, 0, 0, cv.width, cv.height);
          const img = cx.getImageData(0, 0, cv.width, cv.height);
          const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          return r ? r.data : '';
        };
      }
      timer = setInterval(async () => {
        if (busy || stopped) return;
        busy = true;
        try { const txt = await detect(); if (txt) handle(txt); } catch { /* เฟรมนี้อ่านไม่ได้ ลองเฟรมถัดไป */ }
        busy = false;
      }, 250);
    } catch (e) {
      const v = $('#sc-v', m.el); if (v) v.hidden = true;
      hint(e && e.name === 'NotAllowedError' ? 'ไม่ได้รับอนุญาตใช้กล้อง — กดอนุญาตที่ช่องที่อยู่เว็บ หรือพิมพ์รหัสด้านล่างแทน'
        : 'เปิดกล้องไม่ได้ — พิมพ์รหัสหรือวางลิงก์ด้านล่างแทนได้');
    }
  })();
  return m;
}
