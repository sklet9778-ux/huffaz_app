import { describe, expect, it } from 'vitest';
import { setLang, t, babName } from './i18n';
// @ts-ignore بيئة الاختبار بلا DOM كامل
globalThis.document = { documentElement: {}, title: '' };
// @ts-ignore
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
describe('i18n', () => {
  it('العربية فصحى والإنجليزية LTR', () => {
    setLang('ar'); expect(t('home')).toBe('الرئيسية');
    expect(t('tasmeeHint')).not.toContain('حيوقف');
    setLang('en'); expect(t('home')).toBe('Home');
    expect(t('levelsOf', { a: 3, b: 40 })).toBe('3 of 40 levels');
    expect(babName('المقدمة')).toBe('Introduction');
    setLang('ar');
  });
});
