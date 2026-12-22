// تحليل صوتي على الجهاز لاختبار النطق: الغنة والإخفاء ومقدار المد.
// يقيس من موجة الصوت نفسها (PCM) لا من النص المعرّف:
// - الغنة: طنين أنفي منخفض التردد (~150-500Hz) ممتد بمقدار حركتين تقريباً.
// - الإظهار: نون/ميم واضحة قصيرة بلا غنة ممتدة. الإدغام بلا غنة: لا طنين أنفي.
// - الإخفاء: غنة حاضرة مع ضعف صوت النون الفموي (بين الإظهار والإدغام).
// - مقدار المد: مدة المقطع الممدود مقيسة بحركة الطالب نفسه
//   (متوسط مدة مقاطعه القصيرة في التسجيل ذاته)، لا بزمن مطلق.
// عند الشك تكون النتيجة «uncertain» فيُطلب الإعادة، لا نجاح ولا رسوب كاذب.

export type PronKind =
  | 'izhar' | 'idgham-ghunna' | 'idgham-bila' | 'ikhfa' | 'iqlab'
  | 'mushaddad' | 'shafawi-ikhfa' | 'shafawi-izhar' | 'meem-idgham'
  | 'madd-natural' | 'madd-muttasil' | 'madd-munfasil' | 'madd-lazim'
  | 'madd-arid' | 'madd-badal' | 'leen' | 'other';

export function pronKind(tag: string): PronKind {
  // الوسم قد يحمل عنوان الاختبار مع وسم الكلمة (فواتح السور مثلاً:
  // «حم» لازم حرفي في باب وطبيعي في باب حي طهر، والعنوان يميز).
  if (/حي طهر/.test(tag)) return 'madd-natural';
  if (/اللازم الحرفي|أقسام المد اللازم|اللازم الكلمي والحرفي|المثقل والمخفف/.test(tag)) return 'madd-lazim';
  // أحكام لا يقيسها التحليل الصوتي موثوقاً: لا ندّعي كشفها
  if (/لام قمرية|لام شمسية|لام فعل|مثلان|متقاربان|متجانسان/.test(tag)) return 'other';
  if (/إقلاب/.test(tag)) return 'iqlab';
  if (/إخفاء شفوي/.test(tag)) return 'shafawi-ikhfa';
  if (/إخفاء/.test(tag)) return 'ikhfa';
  if (/مشدد/.test(tag)) return 'mushaddad';
  if (/إدغام مثلين صغير|إدغام الميم/.test(tag) && /ميم|مثلين/.test(tag)) return 'meem-idgham';
  if (/إدغام بغنة|مدغم بغنة/.test(tag)) return 'idgham-ghunna';
  if (/إدغام بلا غنة|مدغم بلا غنة/.test(tag)) return 'idgham-bila';
  if (/إظهار شفوي|إظهار أشد|إظهار عند الواو|إظهار عند الفاء/.test(tag)) return 'shafawi-izhar';
  if (/إظهار/.test(tag)) return 'izhar';
  if (/متصل/.test(tag)) return 'madd-muttasil';
  if (/منفصل/.test(tag)) return 'madd-munfasil';
  if (/لازم|كلمي|حرفي|مثقل|مخفف/.test(tag)) return 'madd-lazim';
  if (/عارض/.test(tag)) return 'madd-arid';
  if (/بدل/.test(tag)) return 'madd-badal';
  if (/لين/.test(tag)) return 'leen';
  if (/طبيعي|حروف المد|مدية|المد/.test(tag)) return 'madd-natural';
  return 'other';
}

const GHUNNA_KINDS: PronKind[] = ['idgham-ghunna', 'ikhfa', 'iqlab', 'mushaddad', 'shafawi-ikhfa', 'meem-idgham'];
const NO_GHUNNA_KINDS: PronKind[] = ['izhar', 'shafawi-izhar', 'idgham-bila'];
const MADD_EXPECT: Partial<Record<PronKind, [number, number]>> = {
  'madd-natural': [1.5, 2.8], 'madd-badal': [1.5, 2.8], 'leen': [1.2, 3.2],
  'madd-muttasil': [3.2, 5.8], 'madd-munfasil': [3.2, 5.8],
  'madd-lazim': [4.8, 7.5], 'madd-arid': [1.5, 7.0],
};

export interface AcousticResult {
  verdict: 'ok' | 'wrong' | 'uncertain' | 'na';
  kind: PronKind;
  ghunnaMs: number;        // أطول طنين أنفي متصل
  ghunnaPresent: boolean;
  maddHarakat: number;     // مقدار أطول مد بالحركات (0 إن لم يُقس)
  harakaMs: number;        // حركة الطالب المقدرة من تسجيله
  speechMs: number;
  detail: 'ghunna-ok' | 'ghunna-missing' | 'ghunna-extra' | 'ikhfa-ok' | 'ikhfa-clear'
        | 'madd-ok' | 'madd-short' | 'madd-long' | 'unclear' | 'na';
}

interface Frame { t: number; rms: number; zcr: number; low: number; mid: number; high: number; nasal: number }

function goertzelPower(x: Float32Array, sr: number, freq: number): number {
  const w = 2 * Math.PI * freq / sr, cw = Math.cos(w), coeff = 2 * cw;
  let s0 = 0, s1 = 0, s2 = 0;
  for (let i = 0; i < x.length; i++) { s0 = x[i] + coeff * s1 - s2; s2 = s1; s1 = s0; }
  return (s1 * s1 + s2 * s2 - coeff * s1 * s2) / (x.length * x.length);
}

export function analyzeFrames(pcm: Float32Array, sr: number): Frame[] {
  const win = Math.round(sr * 0.025), hop = Math.round(sr * 0.01);
  const frames: Frame[] = [];
  for (let start = 0; start + win <= pcm.length; start += hop) {
    const seg = pcm.subarray(start, start + win);
    let sum = 0, cross = 0;
    for (let i = 0; i < seg.length; i++) {
      sum += seg[i] * seg[i];
      if (i && (seg[i] >= 0) !== (seg[i - 1] >= 0)) cross++;
    }
    const rms = Math.sqrt(sum / seg.length);
    const band = (lo: number, hi: number) => {
      let p = 0; for (let f = lo; f <= hi; f += 100) p += goertzelPower(seg, sr, f);
      return p;
    };
    const low = band(150, 500), mid = band(600, 2000), high = band(2500, 5500);
    frames.push({ t: start / sr, rms, zcr: cross / seg.length, low, mid, high,
      nasal: low / (low + mid + high + 1e-12) });
  }
  return frames;
}

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** تقدير عدد الحركات في النص المكتوب بالتشكيل (لقياس المد نسبةً لسرعة الطالب). */
export function estimateHarakat(text: string): number {
  let n = 0;
  const chars = [...text.replace(/\s+/g, '')];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if ('َُِ'.includes(c)) n += 1;
    else if (c === 'ّ') n += 1;
    else if ('اويٰ'.includes(c) && i > 0 && 'َُِ'.includes(chars[i - 1] ?? '')) n += 1; // حرف مد
  }
  return Math.max(n, 2);
}

export function analyzePronunciation(pcm: Float32Array, sr: number,
  tag: string, text: string): AcousticResult {
  const kind = pronKind(tag);
  const base: AcousticResult = { verdict: 'na', kind, ghunnaMs: 0, ghunnaPresent: false,
    maddHarakat: 0, harakaMs: 0, speechMs: 0, detail: 'na' };
  if (!GHUNNA_KINDS.includes(kind) && !NO_GHUNNA_KINDS.includes(kind) && !MADD_EXPECT[kind])
    return base;
  if (!pcm.length || sr < 8000) return { ...base, verdict: 'uncertain', detail: 'unclear' };

  const frames = analyzeFrames(pcm, sr);
  const rmsSorted = frames.map(f => f.rms).sort((a, b) => a - b);
  const noise = rmsSorted[Math.floor(rmsSorted.length * 0.05)] || 0;
  const peak = rmsSorted[rmsSorted.length - 1] || 0;
  if (peak < 0.01) return { ...base, verdict: 'uncertain', detail: 'unclear' };
  const thresh = Math.min(peak * 0.25, Math.max(noise * 3, peak * 0.08));
  const voiced = frames.map(f => f.rms > thresh);
  const first = voiced.indexOf(true), last = voiced.lastIndexOf(true);
  if (first < 0 || last - first < 8) return { ...base, verdict: 'uncertain', detail: 'unclear' };
  const speech = frames.slice(first, last + 1);
  const speechMs = speech.length * 10;
  // حركة الطالب: زمن الكلام مقسوماً على حركات النص المتوقعة كاملة
  // (بما فيها الغنة حركتين والمد بمقداره)، محصورة في مجال ترتيل معقول
  // حتى لا يُخفي طولُ الغنة/المد الخاطئ نفسه برفع تقدير الحركة.
  const maddMid = MADD_EXPECT[kind] ? (MADD_EXPECT[kind]![0] + MADD_EXPECT[kind]![1]) / 2 : 2;
  const units = estimateHarakat(text)
    + (GHUNNA_KINDS.includes(kind) ? 1 : 0)
    + Math.max(0, maddMid - 2);
  const harakaMs = Math.min(260, Math.max(90, speechMs / units));

  // إطارات الطنين الأنفي: طاقة منخفضة مهيمنة وعبور صفري قليل (صوت مجهور أنفي)
  const nasalFrame = speech.map((f, i) =>
    voiced[first + i] && f.nasal > 0.52 && f.zcr < 0.14 && f.rms > thresh * 1.2);
  let ghunnaFrames = 0, run = 0, gap = 0;
  for (const nf of nasalFrame) {
    if (nf) { run += gap + 1; gap = 0; ghunnaFrames = Math.max(ghunnaFrames, run); }
    else if (run > 0 && ++gap > 3) { run = 0; gap = 0; } // جسر فجوات ≤30ms
  }
  const ghunnaMs = ghunnaFrames * 10;
  const ghunnaHarakat = ghunnaMs / harakaMs;
  // صوت نون فموي واضح: إطارات مجهورة متوسطة التردد مجاورة للطنين (للإخفاء/الإظهار)
  const oralFrames = speech.filter((f, i) => voiced[first + i] && f.nasal <= 0.52 && f.zcr < 0.2).length;

  // أطول مقطع صوتي ممتد مستقر (المد): إطارات مجهورة منخفضة العبور متصلة
  let vowelFrames = 0; run = 0; gap = 0;
  speech.forEach((f, i) => {
    const vowelLike = voiced[first + i] && f.zcr < 0.16 && f.nasal < 0.75;
    if (vowelLike) { run += gap + 1; gap = 0; vowelFrames = Math.max(vowelFrames, run); }
    else if (run > 0 && ++gap > 2) { run = 0; gap = 0; }
  });
  const maddHarakat = (vowelFrames * 10) / harakaMs;

  const out = { ...base, ghunnaMs, ghunnaPresent: ghunnaHarakat >= 1.1,
    maddHarakat: Math.round(maddHarakat * 10) / 10,
    harakaMs: Math.round(harakaMs), speechMs };

  if (GHUNNA_KINDS.includes(kind)) {
    // الغنة مقدارها حركتان: نقبل من 1.1 حركة، ونرفض غيابها الواضح، وبينهما إعادة
    if (ghunnaHarakat >= 1.1) {
      if (kind === 'ikhfa' || kind === 'shafawi-ikhfa') {
        // الإخفاء: غنة مع ضعف النون الفموية؛ نون فموية طويلة واضحة = إظهار لا إخفاء
        const oralRatio = oralFrames / Math.max(1, speech.length);
        if (oralRatio > 0.85 && ghunnaHarakat < 1.6)
          return { ...out, verdict: 'wrong', detail: 'ikhfa-clear' };
        return { ...out, verdict: 'ok', detail: 'ikhfa-ok' };
      }
      return { ...out, verdict: 'ok', detail: 'ghunna-ok' };
    }
    if (ghunnaHarakat < 0.55) return { ...out, verdict: 'wrong', detail: 'ghunna-missing' };
    return { ...out, verdict: 'uncertain', detail: 'unclear' };
  }
  if (NO_GHUNNA_KINDS.includes(kind)) {
    // إظهار/إدغام بلا غنة: طنين ممتد = غنة في غير موضعها (إدغام بدل إظهار مثلاً)
    if (ghunnaHarakat >= 1.7) return { ...out, verdict: 'wrong', detail: 'ghunna-extra' };
    if (ghunnaHarakat <= 1.15) return { ...out, verdict: 'ok', detail: 'ghunna-ok' };
    return { ...out, verdict: 'uncertain', detail: 'unclear' };
  }
  const exp = MADD_EXPECT[kind]!;
  if (maddHarakat >= exp[0] && maddHarakat <= exp[1])
    return { ...out, verdict: 'ok', detail: 'madd-ok' };
  if (maddHarakat < exp[0] * 0.72) return { ...out, verdict: 'wrong', detail: 'madd-short' };
  if (maddHarakat > exp[1] * 1.35) return { ...out, verdict: 'wrong', detail: 'madd-long' };
  return { ...out, verdict: 'uncertain', detail: 'unclear' };
}

/** فك PCM16 من Base64 (من الجسر الأصلي) إلى Float32. */
export function pcmFromBase64(b64: string): Float32Array {
  const bin = atob(b64);
  const out = new Float32Array(Math.floor(bin.length / 2));
  for (let i = 0; i < out.length; i++) {
    const v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
    out[i] = (v > 32767 ? v - 65536 : v) / 32768;
  }
  return out;
}
