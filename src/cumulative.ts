// مستويات تراكمية بعد اكتمال كل باب: تسميع المحفوظ كاملاً من بداية المتن
// إلى نهاية الباب + اختبار في المحفوظ كاملاً + اختبار نطق وحكم وسبب (100%).
import { ABYAT } from './data';
import { t, babName } from './i18n';
import { PRON_TESTS, type PronTest, type PronWord } from './pron';

export interface Bab { name: string; from: number; to: number } // أرقام أبيات 1-based شاملة
export const BABS: Bab[] = (() => {
  const out: Bab[] = [];
  ABYAT.forEach((b, i) => {
    const last = out[out.length - 1];
    if (last && last.name === b.bab) last.to = i + 1;
    else out.push({ name: b.bab, from: i + 1, to: i + 1 });
  });
  return out;
})();

export interface Checkpoint {
  id: number; bab: string; upTo: number; afterLevel: number; hasPron: boolean;
}
export const CHECKPOINTS: Checkpoint[] = BABS.map((b, i) => ({
  id: 101 + i,
  bab: b.name,
  upTo: b.to,
  afterLevel: Math.ceil(b.to / 2),
  hasPron: b.name !== 'المقدمة', // الخاتمة: تراكمي أخير بنطق وحكم من كل الأحكام
}));
export const checkpointById = (id: number) => CHECKPOINTS.find(c => c.id === id);

/** تسلسل اللعب: المستويات العادية وبينها التراكمية بعد آخر مستوى في كل باب. */
export const SEQUENCE: number[] = (() => {
  const seq: number[] = [];
  for (let lv = 1; lv <= Math.ceil(ABYAT.length / 2); lv++) {
    seq.push(lv);
    CHECKPOINTS.filter(c => c.afterLevel === lv).forEach(c => seq.push(c.id));
  }
  return seq;
})();

/** التسميع التراكمي: المحفوظ كاملاً معاً في تسميع واحد متصل من البيت الأول
 *  إلى نهاية الباب — لا تقسيم حسب المستويات ولا الأجزاء. */
export function cumulativeChunks(upTo: number): { from: number; to: number; text: string; abyat: string[] }[] {
  const slice = ABYAT.slice(0, upTo);
  return [{ from: 1, to: upTo,
    text: slice.map(b => `${b.sadr} ${b.ajuz}`).join(' '),
    abyat: slice.map(b => `${b.sadr} ${b.ajuz}`) }];
}

// ── الحكم وسببه لكل كلمة ──────────────────────────────────────────────────
const WHY: [RegExp, string, string][] = [
  [/إظهار مطلق/, 'الإظهار المطلق', 'لأن النون الساكنة وحرف الإدغام اجتمعا في كلمة واحدة، فتُظهر النون وجوباً'],
  [/إظهار عند|إظهار حلقي/, 'الإظهار الحلقي', 'لأن بعد النون الساكنة حرفاً من أحرف الحلق الستة، فتُنطق النون واضحة'],
  [/إدغام بغنة|تنوين مدغم بغنة/, 'الإدغام بغنة', 'لأن بعد النون الساكنة أو التنوين حرفاً من «ينمو»، فتُدغم بغنة'],
  [/إدغام بلا غنة|تنوين مدغم بلا غنة/, 'الإدغام بلا غنة', 'لأن بعد النون الساكنة أو التنوين لاماً أو راءً، فتُدغم بلا غنة'],
  [/إقلاب/, 'الإقلاب', 'لأن بعد النون الساكنة أو التنوين باءً، فتُقلب ميماً مخفاة بغنة'],
  [/إخفاء حقيقي|إخفاء عند/, 'الإخفاء الحقيقي', 'لأن بعد النون الساكنة أو التنوين حرفاً من أحرف الإخفاء الخمسة عشر، فتُخفى بغنة'],
  [/مشدد/, 'غنة الميم والنون المشددتين', 'لأن الميم أو النون مشددة، فتُغن بمقدار حركتين'],
  [/إخفاء شفوي/, 'الإخفاء الشفوي', 'لأن الميم الساكنة جاءت قبل الباء، فتُخفى بغنة'],
  [/إدغام مثلين/, 'إدغام المثلين الصغير', 'لأن الميم الساكنة جاءت قبل ميم مثلها، فتُدغم فيها بغنة'],
  [/إظهار.*(أشد|عند الواو|عند الفاء)/, 'الإظهار الشفوي', 'لأن الميم الساكنة قبل الواو أو الفاء تُظهر أشد لقرب المخرج واتحاده'],
  [/إظهار شفوي/, 'الإظهار الشفوي', 'لأن الميم الساكنة جاءت قبل حرف غير الباء والميم، فتُنطق واضحة'],
  [/قمرية/, 'اللام القمرية', 'لأن لام «أل» جاءت قبل حرف من «ابغ حجك وخف عقيمه»، فتُظهر'],
  [/شمسية/, 'اللام الشمسية', 'لأن لام «أل» جاءت قبل حرف شمسي، فتُدغم فيه ويُشدّد'],
  [/لام فعل/, 'إظهار لام الفعل', 'لأن لام الفعل تُظهر مطلقاً أينما وقعت'],
  [/مثلان/, 'إدغام المثلين الصغير', 'لأن الحرفين اتفقا مخرجاً وصفة وسكن أولهما، فيُدغم الأول في الثاني'],
  [/متقاربان/, 'إدغام المتقاربين الصغير', 'لأن الحرفين تقاربا في المخرج وسكن أولهما، فيُدغم الأول في الثاني'],
  [/متجانسان/, 'إدغام المتجانسين الصغير', 'لأن الحرفين اتفقا في المخرج واختلفا في الصفات وسكن أولهما، فيُدغم الأول في الثاني'],
  [/متصل/, 'المد المتصل الواجب', 'لأن الهمز جاء بعد حرف المد في كلمة واحدة، فيُمد 4 أو 5 حركات'],
  [/منفصل/, 'المد المنفصل الجائز', 'لأن حرف المد في آخر كلمة والهمز في أول الكلمة التالية، فيُمد 4 أو 5 حركات'],
  [/عارض/, 'المد العارض للسكون', 'لأن السكون عارض بسبب الوقف بعد حرف المد، فيُمد 2 أو 4 أو 6'],
  [/بدل/, 'مد البدل', 'لأن الهمز تقدّم على حرف المد، فيُمد حركتين'],
  [/لازم كلمي مثقل|كلمي مثقل|^مثقل/, 'المد اللازم الكلمي المثقل', 'لأن بعد حرف المد سكوناً أصلياً مُدغماً في كلمة واحدة، فيُمد 6 حركات'],
  [/لازم كلمي مخفف|كلمي مخفف|^مخفف/, 'المد اللازم الكلمي المخفف', 'لأن بعد حرف المد سكوناً أصلياً غير مُدغم في كلمة واحدة، فيُمد 6 حركات'],
  [/حرفي/, 'المد اللازم الحرفي', 'لأن الحرف في فاتحة السورة هجاؤه ثلاثة أحرف أوسطها مد، فيُمد 6 حركات'],
  [/لين/, 'مد اللين', 'لأن الياء أو الواو ساكنة ومفتوح ما قبلها، فهي حرف لين'],
  [/طبيعي|حروف المد/, 'المد الطبيعي', 'لأن حرف المد لم يأت بعده همز ولا سكون، فيُمد حركتين'],
];
export function hukmWhy(tag: string): { hukm: string; why: string } {
  for (const [re, hukm, why] of WHY) if (re.test(tag)) return { hukm, why };
  return { hukm: tag, why: 'لأنه الحكم الذي دلّ عليه موضع الحرف في الكلمة كما تعلمته في هذا الباب' };
}

const HUKM_POOL = [...new Set(WHY.map(w => w[1]))];
const WHY_POOL = [...new Set(WHY.map(w => w[2]))];
function pick<T>(pool: T[], exclude: T, seed: number, n = 3): T[] {
  const out: T[] = [];
  let s = seed * 2654435761 % 4294967296;
  const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const copy = pool.filter(x => x !== exclude);
  while (out.length < Math.min(n, copy.length)) {
    const x = copy[Math.floor(rnd() * copy.length)];
    if (!out.includes(x)) out.push(x);
  }
  return out;
}
const shuffleSeed = <T,>(arr: T[], seed: number): T[] => {
  const a = [...arr]; let s = seed * 40503 % 4294967296;
  const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

/** اختبار النطق والحكم التراكمي: كلمات من كل الأحكام المتعلمة حتى نهاية هذا الباب
 *  (لا الباب الحالي فقط)، موزعة على الأبواب السابقة كلها،
 *  كل كلمة مع حكمها وسبب نطقها وخيارات للسؤالين. */
export function checkpointPron(cp: Checkpoint): PronTest | undefined {
  if (!cp.hasPron) return undefined;
  const byBab = new Map<string, PronWord[]>();
  const seen = new Set<string>();
  for (let lv = 1; lv <= cp.afterLevel; lv++) {
    const babName = ABYAT[(lv - 1) * 2]?.bab ?? '';
    if (babName === 'المقدمة' || babName === 'الخاتمة') continue;
    for (const w of PRON_TESTS[lv]?.words ?? []) {
      if (seen.has(w.text)) continue;
      seen.add(w.text);
      if (!byBab.has(babName)) byBab.set(babName, []);
      byBab.get(babName)!.push(w);
    }
  }
  // توزيع بالتناوب على الأبواب عشان يشمل كل المحفوظ، لا آخر باب بس
  const groups = [...byBab.values()].map((g, i) => shuffleSeed(g, cp.id + i));
  const chosen: PronWord[] = [];
  for (let round = 0; chosen.length < 10; round++) {
    let added = false;
    for (const g of groups) {
      if (g[round] && chosen.length < 10) { chosen.push(g[round]); added = true; }
    }
    if (!added) break;
  }
  return {
    title: t('cumPronTitle',{bab:babName(cp.bab)}),
    words: chosen.map((w, i) => {
      const { hukm, why } = hukmWhy(w.tag);
      return { ...w, hukm, why,
        hukmOptions: shuffleSeed([hukm, ...pick(HUKM_POOL, hukm, cp.id * 31 + i)], cp.id * 7 + i),
        whyOptions: shuffleSeed([why, ...pick(WHY_POOL, why, cp.id * 17 + i)], cp.id * 13 + i) };
    }),
  };
}
export const pronTestFor = (id: number): PronTest | undefined => {
  const cp = checkpointById(id);
  return cp ? checkpointPron(cp) : PRON_TESTS[id];
};
