/** نسخة احتياطية كاملة للتقدم: ملف أو رمز قابل للنسخ، تُستعاد في أي جهاز. */
export const BACKUP_PREFIX = 'HUFFAZ1.';

export interface BackupEnvelope {
  app: 'huffaz-mutun';
  version: 1;
  exportedAt: string;
  state: Record<string, unknown>;
}

const toB64 = (s: string) => {
  const bytes = new TextEncoder().encode(s); let bin = '';
  for (let i = 0; i < bytes.length; i += 8192)
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
};
const fromB64 = (s: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)));

export function makeBackup(state: unknown, now = new Date()): BackupEnvelope {
  return { app: 'huffaz-mutun', version: 1, exportedAt: now.toISOString(),
    state: state as Record<string, unknown> };
}

export function backupCode(state: unknown): string {
  return BACKUP_PREFIX + toB64(JSON.stringify(makeBackup(state)));
}

export function backupFileText(state: unknown): string {
  return JSON.stringify(makeBackup(state), null, 2);
}

/** يقبل الرمز المنسوخ أو نص ملف النسخة الاحتياطية. يرجع الحالة أو null إن كان غير صالح. */
export function parseBackup(input: string): Record<string, unknown> | null {
  try {
    const t = input.trim();
    const json = t.startsWith(BACKUP_PREFIX) ? fromB64(t.slice(BACKUP_PREFIX.length).replace(/\s/g, '')) : t;
    const env = JSON.parse(json) as Partial<BackupEnvelope>;
    if (env.app !== 'huffaz-mutun' || env.version !== 1) return null;
    if (!env.state || typeof env.state !== 'object' || Array.isArray(env.state)) return null;
    const s = env.state as Record<string, unknown>;
    if (typeof s.points !== 'number' || !s.levels || typeof s.levels !== 'object') return null;
    return s;
  } catch { return null; }
}
