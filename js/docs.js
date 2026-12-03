/* ══════════════════════════════════════════════════════════════════════════
   docs.js — เอกสารแนบ (PDF / รูป) ของรายการ หรือของขวด/ชิ้น: SDS · ใบรับรอง · อื่นๆ
   ══════════════════════════════════════════════════════════════════════════ */
import { api, can } from './api.js';
import { $, esc, safeUrl, toast, run, openModal, confirmBox, icon, fmtDateTime } from './ui.js';
import { resizeImage } from './photo.js';

export const DOC_KIND_TH = { SDS: 'SDS', CERT: 'ใบรับรอง / สอบเทียบ', OTHER: 'อื่นๆ' };
export const MAX_DOC_BYTES = 6000000;

export async function loadDocs(ownerType, ownerId) {
  const r = await api.docList(ownerType, ownerId);
  return r.docs || [];
}

function sizeText(b) {
  if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
  return Math.max(1, Math.round(b / 1024)) + ' KB';
}

function pickDocFile() {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'application/pdf,image/*';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => { const f = inp.files[0] || null; inp.remove(); resolve(f); });
    inp.addEventListener('cancel', () => { inp.remove(); resolve(null); });
    inp.click();
  });
}

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.onerror = () => reject(new Error('อ่านไฟล์ไม่สำเร็จ'));
    fr.readAsDataURL(file);
  });
}

/** ไฟล์ → { data (base64), name } พร้อมตรวจขนาด (รูปถูกย่อให้ก่อน) */
export async function prepareDocFile(file) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (isPdf) {
    if (file.size > MAX_DOC_BYTES) throw new Error('ไฟล์ PDF ใหญ่เกิน 6 MB (' + sizeText(file.size) + ') — ลดขนาดไฟล์ก่อนแนบ');
    return { data: await readBase64(file), name: file.name };
  }
  if (!/^image\//.test(file.type || '')) throw new Error('แนบได้เฉพาะไฟล์ PDF หรือรูปภาพ');
  const img = await resizeImage(file, 2200, 0.85);
  return { data: img.data, name: file.name.replace(/\.[^.]+$/, '') + '.jpg' };
}

/** ลิงก์เอกสารแบบอ่านอย่างเดียว (ใช้ในหน้ารายละเอียด) */
export function docLinksHtml(docs) {
  if (!docs || !docs.length) return '';
  return docs.map(d => {
    const href = safeUrl(d.url);
    return `<span class="doc-link"><span class="tag tag-mute">${esc(DOC_KIND_TH[d.kind] || d.kind)}</span>
      ${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(d.caption || d.name)} ↗</a>` : esc(d.name)}</span>`;
  }).join('');
}

export function docsDialog({ ownerType, ownerId, title, defaultKind }) {
  const editable = can('staff');
  const m = openModal({ title: esc(title || 'เอกสารแนบ'), wide: true, body: '<div id="dd"><div class="empty small">กำลังโหลด …</div></div>' });
  let docs = [], err = '', busy = false;

  async function reload() {
    try { docs = await loadDocs(ownerType, ownerId); err = ''; }
    catch (e) { err = e.message; }
    render();
  }

  function render() {
    const box = $('#dd', m.el);
    if (!box) return;
    box.innerHTML = `
      ${err ? `<div class="note note-risk">${esc(err)}</div>` : ''}
      ${editable ? `
      <form class="doc-add" id="dd-form" autocomplete="off">
        <div class="row-2">
          <div class="field"><label>ชนิดเอกสาร</label>
            <select name="kind">${Object.entries(DOC_KIND_TH).map(([k, v]) => `<option value="${k}"${k === (defaultKind || 'SDS') ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
          <div class="field"><label>คำบรรยาย (ไม่บังคับ)</label><input name="caption" maxlength="120" placeholder="เช่น SDS ฉบับปี 2569"></div>
        </div>
        <div class="row-gap"><button class="btn" type="submit" id="dd-pick" ${busy ? 'disabled' : ''}>${icon.upload} เลือกไฟล์ PDF / รูป แล้วอัปโหลด</button>
          <span class="muted" id="dd-note">ไม่เกิน 6 MB ต่อไฟล์ · แนบได้สูงสุด 10 ไฟล์</span></div>
      </form>` : ''}
      ${docs.length ? `<ul class="doc-list">${docs.map(d => {
        const href = safeUrl(d.url);
        return `<li>
          <div class="doc-main"><span class="tag tag-mute">${esc(DOC_KIND_TH[d.kind] || d.kind)}</span>
            ${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer"><b>${esc(d.caption || d.name)}</b> ↗</a>` : `<b>${esc(d.caption || d.name)}</b>`}</div>
          <div class="muted doc-sub">${esc(d.name)} · ${esc(sizeText(d.bytes))} · ${esc(d.by)} · ${esc(fmtDateTime(d.at))}</div>
          ${editable ? `<button class="link-btn" data-del="${esc(d.docId)}">${icon.trash} ลบ</button>` : ''}
        </li>`;
      }).join('')}</ul>`
        : `<div class="empty"><b>ยังไม่มีเอกสารแนบ</b>${editable ? 'เลือกชนิดเอกสาร แล้วกดปุ่มด้านบนเพื่ออัปโหลด' : ''}</div>`}
      <div class="hint">ไฟล์เก็บใน Google Drive ของเจ้าของระบบ ใครมีลิงก์ก็เปิดดูได้ — อย่าแนบเอกสารที่เป็นความลับ</div>`;
  }

  m.el.addEventListener('submit', async e => {
    if (e.target.id !== 'dd-form') return;
    e.preventDefault();
    if (busy) return;
    const kind = e.target.elements.kind.value, caption = e.target.elements.caption.value.trim();
    const file = await pickDocFile();
    if (!file) return;
    busy = true;
    const note = $('#dd-note', m.el);
    if (note) note.textContent = 'กำลังอัปโหลด …';
    try {
      const f = await prepareDocFile(file);
      await api.docUpload({ ownerType, ownerId, kind, caption, name: f.name, data: f.data });
      toast('แนบเอกสารแล้ว', 'ok');
    } catch (er) { toast(er.message, 'risk'); }
    busy = false;
    await reload();
  });

  m.el.addEventListener('click', async e => {
    const t = e.target.closest('[data-del]');
    if (!t) return;
    if (!(await confirmBox({ title: 'ลบเอกสารนี้?', message: 'ไฟล์จะถูกย้ายไปถังขยะใน Google Drive', okText: 'ลบเอกสาร', danger: true }))) return;
    const r = await run(t, () => api.docDelete(t.dataset.del), 'ลบเอกสารแล้ว');
    if (r.ok) await reload();
  });

  reload();
  return m;
}
