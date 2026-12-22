import { describe, expect, it } from 'vitest';
import { BABS, CHECKPOINTS, SEQUENCE, checkpointPron, cumulativeChunks, hukmWhy } from './cumulative';
import { makeCumulativeQuiz } from './logic';
import { ABYAT } from './data';

describe('المستويات التراكمية', () => {
  it('الأبواب تغطي المتن كاملاً بالترتيب', () => {
    expect(BABS[0].from).toBe(1);
    expect(BABS[BABS.length-1].to).toBe(ABYAT.length);
    BABS.forEach((b,i)=>{ if(i) expect(b.from).toBe(BABS[i-1].to+1); });
  });
  it('تراكمي بعد كل باب في التسلسل', () => {
    expect(CHECKPOINTS.length).toBe(BABS.length);
    expect(SEQUENCE.length).toBe(31 + BABS.length);
    CHECKPOINTS.forEach(c=>expect(SEQUENCE).toContain(c.id));
    expect(SEQUENCE[SEQUENCE.length-1]).toBe(CHECKPOINTS[CHECKPOINTS.length-1].id);
  });
  it('التسميع التراكمي واحد متصل من البداية لنهاية الباب', () => {
    const ch = cumulativeChunks(16);
    expect(ch[0].from).toBe(1); expect(ch[ch.length-1].to).toBe(16);
    expect(ch.length).toBe(1); expect(ch[0].abyat.length).toBe(16);
  });
  it('اختبار تراكمي أسئلته من المحفوظ فقط وإجاباته ضمن الخيارات', () => {
    const qs = makeCumulativeQuiz(16, 5);
    expect(qs.length).toBeGreaterThanOrEqual(10);
    qs.forEach(q=>expect(q.options).toContain(q.answer));
  });
  it('اختبار النطق والحكم: حكم وسبب وخيارات لكل كلمة', () => {
    const cp = CHECKPOINTS.find(c=>c.bab.includes('النون الساكنة'))!;
    const t = checkpointPron(cp)!;
    expect(t.words.length).toBeGreaterThanOrEqual(5);
    t.words.forEach(w=>{
      expect(w.hukm).toBeTruthy(); expect(w.why).toBeTruthy();
      expect(w.hukmOptions).toContain(w.hukm);
      expect(w.whyOptions).toContain(w.why);
    });
    expect(checkpointPron(CHECKPOINTS[0])).toBeUndefined(); // المقدمة
  });
  it('الحكم والسبب معروفان', () => {
    expect(hukmWhy('إظهار عند الهاء').hukm).toContain('إظهار');
    expect(hukmWhy('إقلاب عند الباء').hukm).toBe('الإقلاب');
  });
});

describe('التراكمي يشمل كل المحفوظ من البيت الأول', () => {
  it('كل تراكمي تسميعه يبدأ من 1 وينتهي بنهاية بابه، والأخير التحفة كاملة', () => {
    for (const cp of CHECKPOINTS) {
      const ch = cumulativeChunks(cp.upTo);
      expect(ch[0].from).toBe(1);
      expect(ch[ch.length - 1].to).toBe(cp.upTo);
    }
    const last = CHECKPOINTS[CHECKPOINTS.length - 1];
    expect(last.upTo).toBe(ABYAT.length); // 61
  });
  it('نطق التراكمي المتأخر من أحكام أبواب سابقة أيضاً لا بابه فقط', () => {
    const last = CHECKPOINTS[CHECKPOINTS.length - 1];
    const t = checkpointPron(last)!;
    expect(t.words.length).toBe(10);
    const hukms = new Set(t.words.map(w => w.hukm));
    expect(hukms.size).toBeGreaterThanOrEqual(4); // أحكام من أبواب متعددة
  });
  it('اختبار التراكمي الأخير فيه أسئلة من المقدمة أيضاً', () => {
    const qs = makeCumulativeQuiz(ABYAT.length, 7);
    const fromIntro = qs.some(q => q.explain.includes('المقدمة')
      || /البيت [1-5]:/.test(q.prompt));
    expect(fromIntro).toBe(true);
  });
});
