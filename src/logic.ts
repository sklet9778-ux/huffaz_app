import { ABYAT, LEVELS } from './data';
export const norm = (s: string) => s
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/[^\u0621-\u064A\s]/g, ' ')
  .replace(/\s+/g, ' ').trim();
export const words = (s: string) => norm(s).split(' ').filter(Boolean);
/** مقارنة تسميع: LCS على الكلمات المُطبّعة */
export function gradeTasmee(expected: string, said: string) {
  const e = words(expected), a = words(said);
  const dp: number[][] = Array.from({length: e.length+1}, () => Array(a.length+1).fill(0));
  for (let i = e.length-1; i >= 0; i--) for (let j = a.length-1; j >= 0; j--)
    dp[i][j] = e[i] === a[j] ? dp[i+1][j+1]+1 : Math.max(dp[i+1][j], dp[i][j+1]);
  const hit = Array(e.length).fill(false); let i = 0, j = 0;
  while (i < e.length && j < a.length) {
    if (e[i] === a[j]) { hit[i] = true; i++; j++; }
    else if (dp[i+1][j] >= dp[i][j+1]) i++; else j++;
  }
  const correct = hit.filter(Boolean).length;
  return { score: e.length ? Math.round(correct/e.length*100) : 0, hit, expectedWords: e, saidWords: a,
           mistakes: e.filter((_,k)=>!hit[k]) };
}
function rng(seed: number) { let s = seed*2654435761 % 4294967296; return () => (s = (s*1664525+1013904223)%4294967296)/4294967296; }
const shuffle = <T,>(arr: T[], r: () => number) => { const a=[...arr]; for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; };
export interface Q { kind: string; prompt: string; options: string[]; answer: string; explain: string }
export function makeQuiz(levelId: number, attempt = 0): Q[] {
  const lv = LEVELS[levelId-1]; const r = rng(levelId*97 + attempt*13 + 7);
  const others = shuffle(ABYAT.filter(b => !lv.abyat.includes(b)), r);
  const qs: Q[] = [];
  lv.abyat.forEach((b, bi) => {
    qs.push({ kind:'إكمال البيت', prompt:`أكمل: «${b.sadr} …»`,
      options: shuffle([b.ajuz, others[bi*2].ajuz, others[bi*2+1].ajuz, others[bi*2+2].ajuz], r),
      answer: b.ajuz, explain: b.sharh });
    const w = b.sadr.split(' '); const cut = w[w.length-1];
    qs.push({ kind:'الكلمة الناقصة', prompt:`ما الكلمة الناقصة؟ «${w.slice(0,-1).join(' ')} … ${b.ajuz}»`,
      options: shuffle([cut, others[bi*3+3].sadr.split(' ').pop()!, others[bi*3+4].ajuz.split(' ').pop()!, others[bi*3+5].sadr.split(' ')[0]], r),
      answer: cut, explain: b.sharh });
    qs.push({ kind:'معنى البيت', prompt:`ما معنى: «${b.sadr} * ${b.ajuz}»؟`,
      options: shuffle([b.sharh, others[bi*2+6].sharh, others[bi*2+7].sharh, others[bi*2+8].sharh], r),
      answer: b.sharh, explain: `من باب: ${b.bab}` });
  });
  const b0 = lv.abyat[0];
  qs.push({ kind:'صح أم خطأ', prompt:`صح أم خطأ؟ شرح البيت «${b0.sadr}…» هو: ${b0.sharh}`,
    options:['صح','خطأ'], answer:'صح', explain: b0.sharh });
  const wrong = others[10];
  qs.push({ kind:'صح أم خطأ', prompt:`صح أم خطأ؟ البيت «${b0.sadr}…» معناه: ${wrong.sharh}`,
    options:['صح','خطأ'], answer:'خطأ', explain:`الصحيح: ${b0.sharh}` });
  qs.push({ kind:'من أي باب؟', prompt:`بيتا هذا المستوى من باب:`,
    options: shuffle([lv.bab, ...shuffle([...new Set(ABYAT.map(b=>b.bab))].filter(x=>x!==lv.bab), r).slice(0,3)], r),
    answer: lv.bab, explain: SOURCE_HINT });
  const next = ABYAT[lv.abyat.length + (levelId-1)*2];
  if (next) qs.push({ kind:'البيت التالي', prompt:`ما البيت الذي يلي مباشرة آخر بيت في هذا المستوى؟`,
    options: shuffle([`${next.sadr} * ${next.ajuz}`, ...others.slice(12,15).map(b=>`${b.sadr} * ${b.ajuz}`)], r),
    answer: `${next.sadr} * ${next.ajuz}`, explain:'ترتيب أبيات المتن كما نظمها الجمزوري.' });
  else qs.push({ kind:'عدد الأبيات', prompt:'كم عدد أبيات تحفة الأطفال؟',
    options: shuffle(['61 بيتاً','34 بيتاً','100 بيت','40 بيتاً'], r), answer:'61 بيتاً',
    explain:'«أبياته ندٌّ بدا لذي النهى» أي 61 بحساب الجمّل.' });
  if (lv.abyat.length===1) {
    qs.push({kind:'الناظم',prompt:'من ناظم تحفة الأطفال؟',options:shuffle(['سليمان الجمزوري','محمد بن الجزري','الشاطبي','ابن مالك'],r),answer:'سليمان الجمزوري',explain:'«دوماً سليمان هو الجمزوري».'});
    qs.push({kind:'الشيخ',prompt:'عمّن أخذ الجمزوري هذا النظم؟',options:shuffle(['شيخه علي الميهي','الإمام الشافعي','حفص عن عاصم','ورش عن نافع'],r),answer:'شيخه علي الميهي',explain:'«عن شيخنا الميهي ذي الكمال».'});
    qs.push({kind:'الموضوع',prompt:'موضوع تحفة الأطفال الأساسي:',options:shuffle(['أحكام النون الساكنة والتنوين والمدود','أحكام الميراث','علم النحو','أصول الفقه'],r),answer:'أحكام النون الساكنة والتنوين والمدود',explain:'«في النون والتنوين والمدود».'});
  }
  qs.forEach(q=>{ q.options=[...new Set(q.options)]; });
  return shuffle(qs.filter(q=>q.options.length>=2), r).slice(0, 10);
}
const SOURCE_HINT = 'راجع شرح البيتين في المستوى.';
export const PASS = 70;
export const levelPoints = (tasmee: number, quiz: number) => Math.round(tasmee*0.6 + quiz*0.4) * 2;
export const starsFor = (tasmee: number, quiz: number) =>
  tasmee >= 95 && quiz >= 90 ? 3 : tasmee >= 85 && quiz >= 80 ? 2 : tasmee >= PASS && quiz >= PASS ? 1 : 0;
