/* ══════════════════════════════════════════════════════════════════════════
   qr.js — สร้างรหัส QR (เป็น SVG) · ลิงก์เปิดรายการตรงๆ · อ่านผลสแกน
   ใช้ไลบรารี qrcode-generator (อยู่ใน js/vendor — ไม่พึ่งเว็บภายนอก)
   ══════════════════════════════════════════════════════════════════════════ */
import qrcode from './vendor/qrcode.js';

/** QR → SVG ปรับขนาดตามกรอบ (สีดำบนพื้นขาว มีขอบขาว 2 ช่อง) */
export function qrSvg(text, o) {
  const margin = (o && o.margin !== undefined) ? o.margin : 2;
  const q = qrcode(0, 'M');
  q.addData(String(text));
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
  }
  const size = n + margin * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code">`
    + `<rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** ที่อยู่ของแอปนี้ (ไม่รวม hash) */
export const baseUrl = () => location.origin + location.pathname;

/** kind: 'item' = ขวด/ชิ้น/ชนิดของ · 'map' = ที่เก็บ */
export function linkFor(kind, id) {
  return baseUrl() + '#/' + (kind === 'map' ? 'map' : 'item') + '/' + encodeURIComponent(id);
}

/**
 * อ่านผลสแกน/ข้อความที่พิมพ์ → { page:'item'|'map', id } หรือ null
 * รับ: ลิงก์ของแอปนี้ · หรือรหัสเปล่าๆ เช่น U-0001 / IT-0001 / PL-0001
 * ลิงก์ของเว็บอื่น (เช่นแอปอีกชุด) ไม่รับ เพราะรหัสอาจซ้ำกับข้อมูลคนละชุด
 */
export function parseScan(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  let m = s.match(/^(U|IT|PL)-[A-Za-z0-9_-]+$/i);
  if (m) return { page: /^PL/i.test(s) ? 'map' : 'item', id: s.toUpperCase() };
  const hashAt = s.indexOf('#/');
  if (hashAt < 0) return null;
  const head = s.slice(0, hashAt);
  if (/^https?:\/\//i.test(head)) {
    let u; try { u = new URL(head); } catch { return null; }
    if (u.origin !== location.origin || u.pathname.replace(/\/index\.html$/, '/') !== location.pathname.replace(/\/index\.html$/, '/')) return null;
  } else if (head) return null;
  m = s.slice(hashAt).match(/^#\/(item|map)\/([^?#\s]+)/);
  if (!m) return null;
  let id; try { id = decodeURIComponent(m[2]); } catch { return null; }
  return { page: m[1], id };
}
