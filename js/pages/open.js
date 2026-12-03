/* ══════════════════════════════════════════════════════════════════════════
   pages/open.js — เปิดรายการจากลิงก์/QR:  #/item/<รหัสขวด หรือ รหัสของ>
   เปิดหน้าต่างรายละเอียดทับหน้าแรก แล้วเปลี่ยนที่อยู่กลับเป็น #/home
   (กด "กลับ" ไม่วนมาเปิดซ้ำ)
   ══════════════════════════════════════════════════════════════════════════ */
import { M, onChange, unitOf, itemOf } from '../data.js';
import { toast } from '../ui.js';
import { openDetail } from '../detail.js';

export function mount(root, params) {
  const id = (params && params.id) || '';
  root.innerHTML = '<div class="empty"><b>กำลังเปิดรายการ …</b></div>';
  let done = false, unsub = null;

  function go() {
    if (done || M().version === null) return;
    done = true;
    if (unsub) unsub();
    if (!id || (!unitOf(id) && !itemOf(id))) toast('ไม่พบรายการนี้ (อาจถูกลบไปแล้ว)', 'risk');
    else openDetail(id);
    location.replace('#/home');
  }
  unsub = onChange(go);
  go();
  return () => { done = true; if (unsub) unsub(); };
}
