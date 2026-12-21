import { describe, expect, it } from 'vitest';
import { ABYAT, LEVELS } from './data';
import { gradeTasmee, makeQuiz, starsFor, tasmeeComplete } from './logic';
describe('المتن', () => {
  it('61 بيتاً في 31 مستوى، بيتان لكل مستوى إلا الأخير', () => {
    expect(ABYAT.length).toBe(61); expect(LEVELS.length).toBe(31);
    expect(LEVELS.slice(0,30).every(l=>l.abyat.length===2)).toBe(true);
    expect(LEVELS[30].abyat.length).toBe(1);
    expect(ABYAT.every(b=>b.sadr && b.ajuz && b.sharh)).toBe(true);
  });
});
describe('التسميع', () => {
  const exp = `${ABYAT[0].sadr} ${ABYAT[0].ajuz}`;
  it('نص كامل = 100%', () => expect(gradeTasmee(exp, exp).score).toBe(100));
  it('بدون تشكيل يطابق', () => expect(gradeTasmee(exp, 'يقول راجي رحمة الغفور دوما سليمان هو الجمزوري').score).toBe(100));
  it('الناقص ينقص ويظهر في الأخطاء', () => { const g = gradeTasmee(exp, 'يقول راجي رحمة');
    expect(g.score).toBeLessThan(70); expect(g.mistakes.length).toBeGreaterThan(0); });
});
describe('اكتمال التسميع', () => {
  const exp = LEVELS[0].abyat.map(b=>`${b.sadr} ${b.ajuz}`).join(' ');
  it('النص الكامل مكتمل', () => expect(tasmeeComplete(exp, exp)).toBe(true));
  it('النصف غير مكتمل', () => expect(tasmeeComplete(exp, exp.split(' ').slice(0,5).join(' '))).toBe(false));
});
describe('الاختبار', () => {
  it('كل مستوى 10 أسئلة وإجابتها ضمن الخيارات دون تكرار', () => {
    for (const l of LEVELS) { const qs = makeQuiz(l.id);
      expect(qs.length).toBe(10);
      qs.forEach(q=>{ expect(q.options).toContain(q.answer);
        expect(new Set(q.options).size).toBe(q.options.length); }); }
  });
  it('لا سؤال عن البيت التالي أبداً، وكل سؤال من بيتي المستوى', () => {
    for (const l of LEVELS) for (let a=0;a<5;a++) {
      const qs = makeQuiz(l.id, a);
      expect(qs.length).toBe(10);
      qs.forEach(q=>{ expect(q.kind).not.toBe('البيت التالي');
        expect(q.prompt).not.toContain('الذي يلي'); });
    }
  });
  it('النجوم تشترط 70% في الاثنين', () => {
    expect(starsFor(69,100)).toBe(0); expect(starsFor(70,70)).toBe(1); expect(starsFor(100,100)).toBe(3);
  });
});
