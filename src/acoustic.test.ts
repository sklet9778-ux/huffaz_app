import { describe, expect, it } from 'vitest';
import { analyzePronunciation, estimateHarakat, pronKind } from './acoustic';

const SR = 16000;
// إشارات اصطناعية: صائت بتوافقيات وفورمانت متوسط، طنين أنفي منخفض، احتكاك ضوضائي
function tone(ms: number, parts: [number, number][]): number[] {
  const n = Math.round(SR * ms / 1000), out: number[] = [];
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / 400, (n - i) / 400);
    out.push(env * parts.reduce((s, [f, a]) => s + a * Math.sin(2 * Math.PI * f * i / SR), 0));
  }
  return out;
}
const vowel = (ms: number) => tone(ms, [[140, .25], [280, .18], [700, .5], [1100, .35], [1800, .15]]);
const nasal = (ms: number) => tone(ms, [[140, .2], [250, .55], [400, .3], [900, .04]]);
const fric = (ms: number) => { const n = SR * ms / 1000, o: number[] = [];
  let seed = 7; for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647;
    o.push((seed / 2147483647 - .5) * .5); } return o; };
const silence = (ms: number) => new Array(Math.round(SR * ms / 1000)).fill(0);
const seq = (...parts: number[][]) => new Float32Array(parts.flat());

describe('pronKind', () => {
  it('يصنف الأحكام من وسم الكلمة', () => {
    expect(pronKind('إظهار عند الهاء')).toBe('izhar');
    expect(pronKind('إدغام بغنة في الياء')).toBe('idgham-ghunna');
    expect(pronKind('إدغام بلا غنة في الراء')).toBe('idgham-bila');
    expect(pronKind('إخفاء عند القاف')).toBe('ikhfa');
    expect(pronKind('إخفاء شفوي عند الباء')).toBe('shafawi-ikhfa');
    expect(pronKind('إقلاب عند الباء')).toBe('iqlab');
    expect(pronKind('نون مشددة بغنة')).toBe('mushaddad');
    expect(pronKind('متصل واجب')).toBe('madd-muttasil');
    expect(pronKind('لازم كلمي مثقل')).toBe('madd-lazim');
    expect(pronKind('مد طبيعي بالألف')).toBe('madd-natural');
    expect(pronKind('اللازم الحرفي (كم عسل نقص) حا ميم')).toBe('madd-lazim');
    expect(pronKind('فواتح السور: حي طهر حا ميم')).toBe('madd-natural');
    expect(pronKind('اللام الشمسية ولام الفعل لام شمسية')).toBe('other');
  });
  it('يقدر الحركات من التشكيل', () => {
    expect(estimateHarakat('قَالَ')).toBeGreaterThanOrEqual(3);
  });
});

describe('الغنة والإخفاء', () => {
  it('إدغام بغنة: طنين أنفي ممتد = صحيح', () => {
    const pcm = seq(silence(100), vowel(150), nasal(420), vowel(300), silence(100));
    const r = analyzePronunciation(pcm, SR, 'إدغام بغنة في الياء', 'مَن يَقُولُ');
    expect(r.ghunnaPresent).toBe(true);
    expect(r.verdict).toBe('ok');
  });
  it('إدغام بغنة بلا طنين = خطأ (غنة مفقودة)', () => {
    const pcm = seq(silence(100), vowel(150), fric(120), vowel(300), silence(100));
    const r = analyzePronunciation(pcm, SR, 'إدغام بغنة في الياء', 'مَن يَقُولُ');
    expect(r.verdict).toBe('wrong');
    expect(r.detail).toBe('ghunna-missing');
  });
  it('إظهار: نون قصيرة واضحة بلا غنة ممتدة = صحيح', () => {
    const pcm = seq(silence(100), vowel(150), nasal(110), fric(90), vowel(350), silence(100));
    const r = analyzePronunciation(pcm, SR, 'إظهار عند الهاء', 'مِنْ هَادٍ');
    expect(r.verdict).toBe('ok');
  });
  it('إظهار نُطق إدغاماً بغنة ممتدة = خطأ', () => {
    const pcm = seq(silence(100), vowel(150), nasal(520), vowel(350), silence(100));
    const r = analyzePronunciation(pcm, SR, 'إظهار عند الهاء', 'مِنْ هَادٍ');
    expect(r.verdict).toBe('wrong');
    expect(r.detail).toBe('ghunna-extra');
  });
  it('إخفاء: غنة حاضرة = صحيح، وبلا غنة = خطأ', () => {
    const ok = analyzePronunciation(
      seq(silence(100), vowel(150), nasal(400), fric(100), vowel(200), silence(100)),
      SR, 'إخفاء عند القاف', 'مِن قَبْلُ');
    expect(ok.verdict).toBe('ok');
    const bad = analyzePronunciation(
      seq(silence(100), vowel(150), nasal(80), fric(100), vowel(200), silence(100)),
      SR, 'إخفاء عند القاف', 'مِن قَبْلُ');
    expect(bad.verdict).not.toBe('ok');
  });
  it('صمت = غير واضح، لا نجاح كاذب', () => {
    const r = analyzePronunciation(seq(silence(800)), SR, 'إخفاء عند القاف', 'مِن قَبْلُ');
    expect(r.verdict).toBe('uncertain');
  });
});

describe('مقدار المد', () => {
  it('لازم ممدود طويلاً نسبة لحركة الطالب = صحيح، وقصير = خطأ', () => {
    // كلام قصير حول مد طويل: حركة ~150ms ومد ~900ms ≈ 6 حركات
    const long = seq(silence(80), fric(80), vowel(900), fric(120), vowel(150), silence(80));
    const r = analyzePronunciation(long, SR, 'لازم كلمي مثقل', 'الضَّالِّينَ');
    expect(r.maddHarakat).toBeGreaterThan(3.5);
    expect(r.verdict).toBe('ok');
    const short = seq(silence(80), fric(80), vowel(220), fric(120), vowel(150), silence(80));
    const r2 = analyzePronunciation(short, SR, 'لازم كلمي مثقل', 'الضَّالِّينَ');
    expect(r2.verdict).not.toBe('ok');
  });
  it('طبيعي بمقدار حركتين = صحيح', () => {
    const pcm = seq(silence(80), fric(70), vowel(320), fric(90), vowel(160), fric(70), silence(80));
    const r = analyzePronunciation(pcm, SR, 'مد طبيعي بالألف', 'الْكِتَابُ');
    expect(r.verdict).toBe('ok');
  });
});
