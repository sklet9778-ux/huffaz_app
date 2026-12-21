// تنبيه التحديث داخل الـAPK: فحص يومي هادئ لملف إصدار صغير على GitHub Pages.
// لا إزعاج: الإغلاق يخفي التنبيه يوماً كاملاً، والفحص نفسه مرة واحدة في اليوم كحد أقصى.
export const APP_VERSION_CODE = 10;
export const APP_VERSION_NAME = '1.6.0';
export const VERSION_MANIFEST_URL = 'https://sklet9778-ux.github.io/huffaz_app/version.json';
const DAY = 24 * 60 * 60 * 1000;
const K_CHECK = 'huffaz-update-last-check';
const K_DISMISS = 'huffaz-update-dismissed';

export interface UpdateInfo { versionCode: number; versionName: string; downloadUrl: string; notes?: string }

export function parseManifest(raw: unknown): UpdateInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const code = Number(m.versionCode);
  const url = typeof m.downloadUrl === 'string' ? m.downloadUrl : '';
  if (!Number.isFinite(code) || code <= 0 || !/^https:\/\//.test(url)) return null;
  return { versionCode: code,
    versionName: typeof m.versionName === 'string' ? m.versionName : String(code),
    downloadUrl: url,
    notes: typeof m.notes === 'string' ? m.notes : undefined };
}
export const isNewer = (info: UpdateInfo, current = APP_VERSION_CODE) => info.versionCode > current;
export const dueForCheck = (last: number, now: number) => !last || now - last >= DAY;
export function dismissedRecently(code: number, raw: string | null, now: number): boolean {
  try { const d = JSON.parse(raw || 'null');
    return !!d && d.code === code && now - Number(d.at || 0) < DAY; } catch { return false; }
}

/** يرجع معلومات التحديث إن توفر إصدار أحدث ولم يُغلق التنبيه اليوم، وإلا null. */
export async function checkForUpdate(now = Date.now()): Promise<UpdateInfo | null> {
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
    const last = Number(localStorage.getItem(K_CHECK) || 0);
    if (!dueForCheck(last, now)) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    let res: Response;
    try { res = await fetch(VERSION_MANIFEST_URL, { cache: 'no-store', signal: ctrl.signal }); }
    finally { clearTimeout(timer); }
    if (!res.ok) return null;
    const info = parseManifest(await res.json());
    localStorage.setItem(K_CHECK, String(now));
    if (!info || !isNewer(info)) return null;
    if (dismissedRecently(info.versionCode, localStorage.getItem(K_DISMISS), now)) return null;
    return info;
  } catch { return null; }
}
export function dismissUpdate(code: number, now = Date.now()) {
  try { localStorage.setItem(K_DISMISS, JSON.stringify({ code, at: now })); } catch { /* */ }
}
