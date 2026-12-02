import { api, serverMode } from './api';

// Photos and signatures for inspections and leases, and the routes that send them (server/docs.ts).

/** A photo made smaller in the browser (phones take very large pictures): a JPEG at most `max` pixels across. */
export async function shrinkPhoto(file: Blob, max: number, quality: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('That file is not a photo Keyholder can read. Use a JPEG or PNG.')); i.src = url; });
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  } finally { URL.revokeObjectURL(url); }
}

/**
 * Saves a photo and returns what the record keeps: a file id on the live site; in the browser-only sample (no
 * server), a small picture kept with the record itself.
 */
export async function savePhoto(file: Blob, name: string, kind: 'photo' | 'signature' = 'photo'): Promise<string> {
  if (!serverMode()) return shrinkPhoto(file, 360, 0.6);
  const data = await shrinkPhoto(file, 1600, 0.82);
  return (await api<{ id: string }>('POST', '/api/docs/files', { kind, name, mime: 'image/jpeg', data: data.split(',')[1] })).id;
}
/** A picture already drawn in the browser (a signature): PNG data URL. */
export async function saveDataUrl(dataUrl: string, name: string, kind: 'photo' | 'signature'): Promise<string> {
  if (!serverMode()) return dataUrl;
  return (await api<{ id: string }>('POST', '/api/docs/files', { kind, name, mime: dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg', data: dataUrl.split(',')[1] })).id;
}

/** Where a kept photo is shown from. */
export const photoSrc = (p: string, token?: string) => (p.startsWith('data:') ? p : token ? `/api/t/${encodeURIComponent(token)}/files/${p}` : `/api/docs/files/${p}`);

/** The inspection report as a PDF (opens in a new tab). */
export const inspectionPdfUrl = (noticeId: string, download = false) => `/api/notices/${encodeURIComponent(noticeId)}/inspection.pdf${download ? '?download=1' : ''}`;

/** Emails the report to the tenants (a copy to the landlord), with the link to disagree. */
export const sendInspection = (noticeId: string) => api<{ queued: number; to: string[] }>('POST', `/api/notices/${encodeURIComponent(noticeId)}/inspection/send`);

/** The lease with every signature so far (and its signing record), as a PDF. */
export const leasePdfUrl = (noticeId: string, download = false) => `/api/notices/${encodeURIComponent(noticeId)}/lease.pdf${download ? '?download=1' : ''}`;
/** Each tenant who has not signed gets their own secure link to sign (a copy to the landlord). */
export const sendLease = (noticeId: string) => api<{ queued: number; to: string[] }>('POST', `/api/notices/${encodeURIComponent(noticeId)}/lease/send`);
/** Everyone signed on this device: the signed lease goes to everyone. */
export const completeLease = (noticeId: string) => api<{ to: string[] }>('POST', `/api/notices/${encodeURIComponent(noticeId)}/lease/complete`);

/** A copy of a bill the tenant pays (a photo or a PDF): kept on the server, sent with the tenant's receipt. */
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Files a bill or a receipt can be: photos, PDFs and Excel files. */
export const DOC_ACCEPT = 'image/*,application/pdf,.pdf,.xlsx,.xls,application/vnd.ms-excel,' + XLSX;

/** A copy of a bill or a receipt: a photo, a PDF or an Excel file. Returns its id (a data: URL on the sample app). */
export async function saveBillFile(file: File, kind: 'bill' | 'receipt' = 'bill'): Promise<string> {
  const mime = file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? 'application/pdf'
    : /\.xlsx$/i.test(file.name) || file.type === XLSX ? XLSX
    : /\.xls$/i.test(file.name) || file.type === 'application/vnd.ms-excel' ? 'application/vnd.ms-excel' : null;
  if (!mime) return savePhoto(file, file.name, 'photo').then((id) => id);
  if (file.size > 4.5 * 1024 * 1024) throw new Error(`${file.name} is over 4.5 MB. Use a smaller file or a photo.`);
  const data = await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => bad(r.error); r.readAsDataURL(file); });
  if (!serverMode()) return `data:${mime};base64,${data}`;
  return (await api<{ id: string }>('POST', '/api/docs/files', { kind, name: file.name, mime, data })).id;
}

/** Open a kept file (a bill or receipt copy) in a new tab, or download it (Excel). */
export function fileUrl(id: string) { return id.startsWith('data:') ? id : `/api/docs/files/${encodeURIComponent(id)}`; }
