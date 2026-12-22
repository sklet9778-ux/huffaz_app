// نسخة الويب: لا جسر أصلي — التعرف الصوتي التلقائي يحتاج إنترنت غالباً،
// والتسجيل/الكتابة يعملان دون إنترنت. نسخة الـAPK تستبدل هذا الملف بجسر Vosk.
import type { ReminderSettings } from './reminders';
export const isNative = () => false;
export interface VoskStopResult { text: string; pcm?: string; sampleRate?: number }
export async function voskStart(_grammarWords: string[],
  _onPartial: (t: string, level?: number) => void): Promise<() => Promise<VoskStopResult>> {
  throw new Error('vosk-unavailable-on-web');
}
export async function nativeNotify(_title: string, _body: string): Promise<boolean> { return false; }
export async function nativePermState(): Promise<string | null> { return null; }
export async function nativeAskPerm(): Promise<string | null> { return null; }
export async function scheduleNativeReminders(_r: ReminderSettings, _currentLevel: number) { /* ويب: لا جدولة أصلية */ }
export async function exactAlarmGranted(): Promise<boolean | null> { return null; }
export async function openExactAlarmSettings() { /* ويب: لا منبهات دقيقة */ }
export type VoskErrorKind = 'mic' | 'model' | 'engine';
export function voskErrorKind(_e: unknown): VoskErrorKind { return 'engine'; }
