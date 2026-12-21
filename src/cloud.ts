/**
 * طبقة مزامنة سحابية جاهزة للربط (Supabase Auth + جدول progress).
 * لا تعمل إلا بعد إنشاء مشروع Supabase ووضع الرابط والمفتاح العام هنا
 * أو في localStorage بمفتاح huffaz-cloud-config — انظر README.
 * لا حسابات وهمية: بدون إعداد ترجع null ويبقى الحفظ بالنسخة الاحتياطية.
 */
export interface CloudConfig { supabaseUrl: string; supabaseAnonKey: string }

const CONFIG_KEY = 'huffaz-cloud-config';
// يُملأ بعد إنشاء المشروع (المفتاح العام anon آمن للنشر مع RLS).
export const BUILT_IN_CLOUD: CloudConfig | null = null;

export function cloudConfig(): CloudConfig | null {
  if (BUILT_IN_CLOUD) return BUILT_IN_CLOUD;
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<CloudConfig>;
    if (typeof c.supabaseUrl === 'string' && /^https:\/\//.test(c.supabaseUrl)
      && typeof c.supabaseAnonKey === 'string' && c.supabaseAnonKey.length > 20)
      return { supabaseUrl: c.supabaseUrl.replace(/\/$/, ''), supabaseAnonKey: c.supabaseAnonKey };
  } catch { /* لا إعداد */ }
  return null;
}

export const cloudReady = () => cloudConfig() !== null;

async function authFetch(path: string, init: RequestInit): Promise<Response | null> {
  const cfg = cloudConfig(); if (!cfg) return null;
  return fetch(`${cfg.supabaseUrl}/auth/v1/${path}`, {
    ...init,
    headers: { apikey: cfg.supabaseAnonKey, 'Content-Type': 'application/json',
      ...(init.headers || {}) },
  });
}

/** إرسال رابط دخول بالبريد (Magic Link) — يحتاج مشروع Supabase مهيأ. */
export async function sendLoginLink(email: string): Promise<boolean> {
  const res = await authFetch('otp', { method: 'POST',
    body: JSON.stringify({ email, create_user: true }) });
  return !!res?.ok;
}

/** حفظ/جلب التقدم من جدول progress (RLS: كل مستخدم يرى صفه فقط). */
export async function pushProgress(accessToken: string, userId: string, state: unknown): Promise<boolean> {
  const cfg = cloudConfig(); if (!cfg) return false;
  const res = await fetch(`${cfg.supabaseUrl}/rest/v1/progress`, {
    method: 'POST',
    headers: { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ user_id: userId, state, updated_at: new Date().toISOString() }),
  });
  return res.ok;
}

export async function pullProgress(accessToken: string): Promise<unknown | null> {
  const cfg = cloudConfig(); if (!cfg) return null;
  const res = await fetch(`${cfg.supabaseUrl}/rest/v1/progress?select=state`, {
    headers: { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) && rows[0] ? rows[0].state : null;
}
