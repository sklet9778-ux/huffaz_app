import { ABYAT, LEVELS } from './data';
import { t, babName } from './i18n';
export const norm = (s: string) => s
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/[^\u0621-\u064A\s]/g, ' ')
  .replace(/\s+/g, ' ').trim();
export const words = (s: string) => norm(s).split(' ').filter(Boolean);
/** تطبيع صوتي: حروف متقاربة المخرج قد يخلط بينها التعرّف الصوتي. */
const PHON: Record<string,string> = {'ث':'س','ذ':'ز','ظ':'ز','ط':'ت','ص':'س','ض':'د','ق':'ك','ح':'ه','ع':'ا','غ':'خ','ة':'ه','ى':'ي'};
export const phon = (s: string) => norm(s).split('').map(c => PHON[c] || c).join('');
/** محاذاة حروف بين المتوقع والمسموع: تعالج دمج الكلمات وفصلها خطأً
 *  (آخر حروف كلمة تُنسب للكلمة التالية) وتعيد لكل كلمة متوقعة نصيبها من المسموع. */
export function alignSaid(expected: string, said: string): { slots: string[]; hit: boolean[] } {
  const eWords = words(expected);
  const e = phon(expected).replace(/\s+/g, '');
  const a = phon(said).replace(/\s+/g, '');
  const aRaw = norm(said).replace(/\s+/g, '');
  // محاذاة Needleman على الحروف
  const n = e.length, m = a.length;
  const dp: number[][] = Array.from({length: n+1}, () => Array(m+1).fill(0));
  for (let i = 1; i <= n; i++) dp[i][0] = -i;
  for (let j = 1; j <= m; j++) dp[0][j] = -j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
    dp[i][j] = Math.max(dp[i-1][j-1] + (e[i-1] === a[j-1] ? 2 : -1), dp[i-1][j] - 1, dp[i][j-1] - 1);
  const eToA = Array(n).fill(-1); let i = n, j = m;
  while (i > 0 && j > 0) {
    if (dp[i][j] === dp[i-1][j-1] + (e[i-1] === a[j-1] ? 2 : -1)) { eToA[i-1] = j-1; i--; j--; }
    else if (dp[i][j] === dp[i-1][j] - 1) i--; else j--;
  }
  const slots: string[] = [], hit: boolean[] = []; let at = 0;
  for (const w of eWords) {
    const pw = phon(w); let matched = 0; const chars: string[] = [];
    for (let k = 0; k < pw.length; k++) {
      const aj = eToA[at + k];
      if (aj >= 0) { chars.push(aRaw[aj] || ''); if (a[aj] === pw[k]) matched++; }
    }
    slots.push(chars.join(''));
    hit.push(pw.length > 0 && matched / pw.length >= 0.7);
    at += pw.length;
  }
  return { slots, hit };
}
/** مقارنة تسميع بمحاذاة الحروف مع التطبيع الصوتي. */
export function gradeTasmee(expected: string, said: string) {
  const e = words(expected), a = words(said);
  const { hit } = alignSaid(expected, said);
  const correct = hit.filter(Boolean).length;
  return { score: e.length ? Math.round(correct/e.length*100) : 0, hit, expectedWords: e, saidWords: a,
           mistakes: e.filter((_,k)=>!hit[k]) };
}
/** هل اكتمل التسميع؟ تغطية عالية وآخر كلمات البيتين وصلت — للإيقاف التلقائي. */
export function tasmeeComplete(expected: string, said: string): boolean {
  const g = gradeTasmee(expected, said);
  const tail = g.hit.slice(-2);
  return g.score >= 85 && tail.every(Boolean) && g.saidWords.length >= g.expectedWords.length - 3;
}
function rng(seed: number) { let s = seed*2654435761 % 4294967296; return () => (s = (s*1664525+1013904223)%4294967296)/4294967296; }
const shuffle = <T,>(arr: T[], r: () => number) => { const a=[...arr]; for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; };
export interface Q { kind: string; prompt: string; options: string[]; answer: string; explain: string }
export function makeQuiz(levelId: number, attempt = 0): Q[] {
  // كل الأسئلة عن بيتي هذا المستوى فقط — لا بيت تالٍ ولا محتوى من مستويات لاحقة.
  // (الخيارات الخاطئة مجرد بدائل مشتتة، والسؤال وإجابته من هذا المستوى.)
  const lv = LEVELS[levelId-1]; const r = rng(levelId*97 + attempt*13 + 7);
  const others = shuffle(ABYAT.filter(b => !lv.abyat.includes(b)), r);
  const levelWords = [...new Set(lv.abyat.flatMap(b => `${b.sadr} ${b.ajuz}`.split(' ')))];
  const qs: Q[] = [];
  lv.abyat.forEach((b, bi) => {
    const tag = lv.abyat.length > 1 ? t(bi===0?'firstBaytTag':'secondBaytTag') : '';
    qs.push({ kind:t('qComplete'), prompt:`${tag}${t('pComplete',{x:b.sadr})}`,
      options: shuffle([b.ajuz, others[bi*2].ajuz, others[bi*2+1].ajuz, others[bi*2+2].ajuz], r),
      answer: b.ajuz, explain: b.sharh });
    qs.push({ kind:t('qComplete'), prompt:`${tag}${t('pSadr',{x:b.ajuz})}`,
      options: shuffle([b.sadr, others[bi*2+3].sadr, others[bi*2+4].sadr, others[bi*2+5].sadr], r),
      answer: b.sadr, explain: b.sharh });
    const w = b.sadr.split(' '); const cut = w[w.length-1];
    qs.push({ kind:t('qMissing'), prompt:`${tag}${t('pMissing',{x:`${w.slice(0,-1).join(' ')} … ${b.ajuz}`})}`,
      options: shuffle([cut, ...shuffle(levelWords.filter(x=>x!==cut), r).slice(0,3)], r),
      answer: cut, explain: b.sharh });
    const aw = b.ajuz.split(' '); const mid = Math.floor(aw.length/2); const acut = aw[mid];
    qs.push({ kind:t('qMissing'), prompt:`${tag}${t('pMissing',{x:`${b.sadr} ${aw.map((x,i)=>i===mid?'…':x).join(' ')}`})}`,
      options: shuffle([acut, ...shuffle(levelWords.filter(x=>x!==acut), r).slice(0,3)], r),
      answer: acut, explain: b.sharh });
    qs.push({ kind:t('qMeaning'), prompt:`${tag}${t('pMeaning',{x:`${b.sadr} * ${b.ajuz}`})}`,
      options: shuffle([b.sharh, others[bi*2+6].sharh, others[bi*2+7].sharh, others[bi*2+8].sharh], r),
      answer: b.sharh, explain: t('fromBab',{bab:babName(b.bab)}) });
    const scrambled = shuffle(w, r).join(' ');
    qs.push({ kind:t('qOrder'), prompt:`${tag}${t('pOrder')}`,
      options: shuffle([b.sadr, scrambled, [...w].reverse().join(' '),
        shuffle(w, r).join(' ')], r),
      answer: b.sadr, explain: `«${b.sadr} * ${b.ajuz}»` });
    qs.push({ kind:t('qFirst'), prompt:`${tag}${t('pFirst',{x:b.ajuz})}`,
      options: shuffle([w[0], ...shuffle(levelWords.filter(x=>x!==w[0]), r).slice(0,3)], r),
      answer: w[0], explain: `«${b.sadr} * ${b.ajuz}»` });
    qs.push({ kind:t('qLast'), prompt:`${tag}${t('pLast',{x:b.sadr})}`,
      options: shuffle([aw[aw.length-1],
        ...shuffle(levelWords.filter(x=>x!==aw[aw.length-1]), r).slice(0,3)], r),
      answer: aw[aw.length-1], explain: `«${b.sadr} * ${b.ajuz}»` });
  });
  const b0 = lv.abyat[0];
  qs.push({ kind:t('qTrueFalse'), prompt:t('pTrue1',{x:b0.sadr,y:b0.sharh}),
    options:[t('trueWord'),t('falseWord')], answer:t('trueWord'), explain: b0.sharh });
  const wrong = others[10];
  qs.push({ kind:t('qTrueFalse'), prompt:t('pTrue2',{x:b0.sadr,y:wrong.sharh}),
    options:[t('trueWord'),t('falseWord')], answer:t('falseWord'), explain:t('correctIs',{x:b0.sharh}) });
  if (lv.abyat.length === 2) {
    const w1 = lv.abyat[1].sadr.split(' ')[0];
    qs.push({ kind:t('qWhichBayt'), prompt:t('pWhichBayt',{x:w1}),
      options:[t('firstBayt'),t('secondBayt')], answer:t('secondBayt'),
      explain:`«${lv.abyat[1].sadr} * ${lv.abyat[1].ajuz}»` });
  }
  qs.push({ kind:t('qWhichBab'), prompt:t('pWhichBab'),
    options: shuffle([babName(lv.bab), ...shuffle([...new Set(ABYAT.map(b=>b.bab))].filter(x=>x!==lv.bab), r).slice(0,3).map(babName)], r),
    answer: babName(lv.bab), explain: SOURCE_HINT() });
  qs.forEach(q=>{ q.options=[...new Set(q.options)]; });
  return shuffle(qs.filter(q=>q.options.length>=2 && q.options.includes(q.answer)), r).slice(0, 10);
}
const SOURCE_HINT = () => t('reviewSharhHint');
export const PASS = 70;
export const levelPoints = (tasmee: number, quiz: number) => Math.round(tasmee*0.6 + quiz*0.4) * 2;
export const starsFor = (tasmee: number, quiz: number) =>
  tasmee >= 95 && quiz >= 90 ? 3 : tasmee >= 85 && quiz >= 80 ? 2 : tasmee >= PASS && quiz >= PASS ? 1 : 0;

/** اختبار تراكمي في المحفوظ كاملاً من بداية المتن إلى البيت upTo. */
export function makeCumulativeQuiz(upTo: number, attempt = 0): Q[] {
  const r = rng(upTo * 131 + attempt * 17 + 3);
  const pool = ABYAT.slice(0, upTo);
  // توزيع بالتناوب على الأبواب المحفوظة كلها من البيت الأول، لا آخر باب فقط
  const byBab = new Map<string, number[]>();
  pool.forEach((b, i) => { if (!byBab.has(b.bab)) byBab.set(b.bab, []); byBab.get(b.bab)!.push(i); });
  const groups = [...byBab.values()].map(g => shuffle(g, r));
  const idx: number[] = [];
  for (let round = 0; idx.length < pool.length; round++) {
    let added = false;
    for (const g of groups) if (g[round] !== undefined) { idx.push(g[round]); added = true; }
    if (!added) break;
  }
  const qs: Q[] = [];
  const othersOf = (i: number) => shuffle(pool.filter((_, k) => k !== i), r);
  for (const i of idx) {
    if (qs.length >= 15) break;
    const b = pool[i], o = othersOf(i), kind = qs.length % 5;
    if (kind === 0) qs.push({ kind: t('qComplete'), prompt: t('pCumComplete',{n:i+1,x:b.sadr}),
      options: shuffle([b.ajuz, ...o.slice(0, 3).map(x => x.ajuz)], r), answer: b.ajuz, explain: b.sharh });
    else if (kind === 1) qs.push({ kind: t('qMeaning'), prompt: t('pMeaning',{x:`${b.sadr} * ${b.ajuz}`}),
      options: shuffle([b.sharh, ...o.slice(0, 3).map(x => x.sharh)], r), answer: b.sharh, explain: t('fromBab',{bab:babName(b.bab)}) });
    else if (kind === 2) { const w = b.sadr.split(' '); const cut = w[w.length - 1];
      const lw = [...new Set(pool.flatMap(x => `${x.sadr} ${x.ajuz}`.split(' ')))];
      qs.push({ kind: t('qMissing'), prompt: t('pMissing',{x:`${w.slice(0, -1).join(' ')} … ${b.ajuz}`}),
        options: shuffle([cut, ...shuffle(lw.filter(x => x !== cut), r).slice(0, 3)], r), answer: cut, explain: b.sharh }); }
    else if (kind === 3 && i + 1 < upTo) { const nxt = pool[i + 1];
      qs.push({ kind: t('qNextBayt'), prompt: t('pNextBayt',{x:`${b.sadr} * ${b.ajuz}`}),
        options: shuffle([`${nxt.sadr} * ${nxt.ajuz}`,
          ...o.filter(x => x !== nxt).slice(0, 3).map(x => `${x.sadr} * ${x.ajuz}`)], r),
        answer: `${nxt.sadr} * ${nxt.ajuz}`, explain: nxt.sharh }); }
    else qs.push({ kind: t('qWhichBab'), prompt: t('pCumBab',{x:b.sadr}),
      options: shuffle([babName(b.bab), ...shuffle([...new Set(ABYAT.map(x => x.bab))].filter(x => x !== b.bab), r).slice(0, 3).map(babName)], r),
      answer: babName(b.bab), explain: b.sharh });
  }
  qs.forEach(q => { q.options = [...new Set(q.options)]; });
  return qs.filter(q => q.options.length >= 2 && q.options.includes(q.answer));
}
