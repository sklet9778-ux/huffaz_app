// التذكير اليومي وتذكيرات الأذكار — أذكار واردة عن النبي ﷺ بمصادرها، بلا اختلاق.
export type DhikrCat = 'tasbih'|'tahmid'|'tahlil'|'takbir'|'istighfar'|'salawat'|'other';
export const CAT_LABELS: Record<DhikrCat,string> = {
  tasbih:'التسبيح', tahmid:'التحميد', tahlil:'التهليل', takbir:'التكبير',
  istighfar:'الاستغفار', salawat:'الصلاة على النبي ﷺ', other:'أذكار وأدعية أخرى',
};
export interface Dhikr { text: string; cat: DhikrCat; source: string; virtue: string }
export const ADHKAR: Dhikr[] = [
  {cat:'tasbih', text:'سُبْحَانَ اللهِ وَبِحَمْدِهِ', source:'متفق عليه: البخاري 6405، مسلم 2694',
   virtue:'من قالها مائة مرة حُطَّت خطاياه وإن كانت مثل زبد البحر.'},
  {cat:'tasbih', text:'سُبْحَانَ اللهِ وَبِحَمْدِهِ، سُبْحَانَ اللهِ الْعَظِيمِ', source:'متفق عليه: البخاري 6682، مسلم 2694',
   virtue:'كلمتان خفيفتان على اللسان، ثقيلتان في الميزان، حبيبتان إلى الرحمن.'},
  {cat:'tasbih', text:'سُبْحَانَ اللهِ وَبِحَمْدِهِ، عَدَدَ خَلْقِهِ، وَرِضَا نَفْسِهِ، وَزِنَةَ عَرْشِهِ، وَمِدَادَ كَلِمَاتِهِ',
   source:'مسلم 2726', virtue:'قالها النبي ﷺ ثلاث مرات فرجحت بذكرٍ ذُكر من صلاة الفجر إلى الضحى.'},
  {cat:'tahmid', text:'الْحَمْدُ لِلَّهِ', source:'مسلم 223', virtue:'الحمد لله تملأ الميزان.'},
  {cat:'tahmid', text:'الْحَمْدُ لِلَّهِ حَمْدًا كَثِيرًا طَيِّبًا مُبَارَكًا فِيهِ', source:'البخاري 799',
   virtue:'رأى النبي ﷺ بضعة وثلاثين ملكاً يبتدرونها أيهم يكتبها أولاً.'},
  {cat:'tahlil', text:'لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ، وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
   source:'متفق عليه: البخاري 3293، مسلم 2691',
   virtue:'من قالها مائة مرة كانت له عدل عشر رقاب، وكُتبت له مائة حسنة، ومُحيت عنه مائة سيئة.'},
  {cat:'tahlil', text:'لَا إِلَهَ إِلَّا اللهُ', source:'الترمذي 3383',
   virtue:'أفضل الذكر: لا إله إلا الله، وأفضل الدعاء: الحمد لله.'},
  {cat:'takbir', text:'اللهُ أَكْبَرُ', source:'مسلم 2137',
   virtue:'أحب الكلام إلى الله أربع: سبحان الله، والحمد لله، ولا إله إلا الله، والله أكبر.'},
  {cat:'takbir', text:'سُبْحَانَ اللهِ، وَالْحَمْدُ لِلَّهِ، وَلَا إِلَهَ إِلَّا اللهُ، وَاللهُ أَكْبَرُ',
   source:'مسلم 2137', virtue:'أحب الكلام إلى الله أربع، لا يضرك بأيهن بدأت.'},
  {cat:'istighfar', text:'أَسْتَغْفِرُ اللهَ وَأَتُوبُ إِلَيْهِ', source:'متفق عليه: البخاري 6307، مسلم 2702',
   virtue:'كان النبي ﷺ يستغفر الله ويتوب إليه في اليوم أكثر من سبعين مرة.'},
  {cat:'istighfar', text:'اللَّهُمَّ أَنْتَ رَبِّي لَا إِلَهَ إِلَّا أَنْتَ، خَلَقْتَنِي وَأَنَا عَبْدُكَ، وَأَنَا عَلَى عَهْدِكَ وَوَعْدِكَ مَا اسْتَطَعْتُ، أَعُوذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ، أَبُوءُ لَكَ بِنِعْمَتِكَ عَلَيَّ، وَأَبُوءُ بِذَنْبِي فَاغْفِرْ لِي، فَإِنَّهُ لَا يَغْفِرُ الذُّنُوبَ إِلَّا أَنْتَ',
   source:'البخاري 6306', virtue:'سيد الاستغفار؛ من قالها موقناً بها فمات من يومه أو ليلته دخل الجنة.'},
  {cat:'istighfar', text:'أَسْتَغْفِرُ اللهَ الْعَظِيمَ الَّذِي لَا إِلَهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ وَأَتُوبُ إِلَيْهِ',
   source:'أبو داود 1517، الترمذي 3577', virtue:'من قالها غُفر له وإن كان قد فرَّ من الزحف.'},
  {cat:'salawat', text:'اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ', source:'مسلم 408',
   virtue:'من صلى عليَّ واحدة صلى الله عليه عشراً.'},
  {cat:'salawat', text:'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ وَعَلَى آلِ مُحَمَّدٍ، كَمَا صَلَّيْتَ عَلَى إِبْرَاهِيمَ وَعَلَى آلِ إِبْرَاهِيمَ، إِنَّكَ حَمِيدٌ مَجِيدٌ',
   source:'متفق عليه: البخاري 3370، مسلم 406', virtue:'الصلاة الإبراهيمية التي علّمها النبي ﷺ أصحابه.'},
  {cat:'other', text:'لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللهِ', source:'متفق عليه: البخاري 4205، مسلم 2704',
   virtue:'كنز من كنوز الجنة.'},
  {cat:'other', text:'حَسْبُنَا اللهُ وَنِعْمَ الْوَكِيلُ', source:'البخاري 4563، وآل عمران 173',
   virtue:'قالها إبراهيم عليه السلام حين أُلقي في النار، وقالها محمد ﷺ وأصحابه.'},
  {cat:'other', text:'لَا إِلَهَ إِلَّا أَنْتَ سُبْحَانَكَ إِنِّي كُنْتُ مِنَ الظَّالِمِينَ', source:'الترمذي 3505',
   virtue:'دعوة ذي النون؛ لم يدعُ بها مسلم في شيء قط إلا استجاب الله له.'},
  {cat:'other', text:'رَضِيتُ بِاللهِ رَبًّا، وَبِالْإِسْلَامِ دِينًا، وَبِمُحَمَّدٍ ﷺ رَسُولًا', source:'مسلم 386',
   virtue:'من قالها حين يسمع المؤذن غُفر له ذنبه.'},
  {cat:'other', text:'يَا مُقَلِّبَ الْقُلُوبِ ثَبِّتْ قَلْبِي عَلَى دِينِكَ', source:'الترمذي 3522',
   virtue:'كان أكثر دعاء النبي ﷺ.'},
  {cat:'other', text:'اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا، وَرِزْقًا طَيِّبًا، وَعَمَلًا مُتَقَبَّلًا',
   source:'ابن ماجه 925', virtue:'كان النبي ﷺ يقولها إذا صلى الصبح حين يسلّم.'},
  {cat:'other', text:'اللَّهُمَّ اغْفِرْ لِي، وَارْحَمْنِي، وَاهْدِنِي، وَارْزُقْنِي', source:'مسلم 2697',
   virtue:'علّمها النبي ﷺ من سأله ما يقول إذا أسلم، وقال: هؤلاء يجمعن لك دنياك وآخرتك.'},
  {cat:'other', text:'أَعُوذُ بِكَلِمَاتِ اللهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ', source:'مسلم 2708',
   virtue:'من قالها حين ينزل منزلاً لم يضره شيء حتى يرتحل منه.'},
  {cat:'other', text:'بِسْمِ اللهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ، وَهُوَ السَّمِيعُ الْعَلِيمُ',
   source:'أبو داود 5088، الترمذي 3388', virtue:'من قالها ثلاث مرات لم تصبه فجأة بلاء.'},
  {cat:'other', text:'اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ وَشُكْرِكَ وَحُسْنِ عِبَادَتِكَ',
   source:'أبو داود 1522', virtue:'وصية النبي ﷺ لمعاذ رضي الله عنه أن يقولها في دبر كل صلاة.'},
];

export interface ReminderSettings {
  dailyEnabled: boolean; dailyTime: string;           // "HH:MM"
  adhkarEnabled: boolean; intervalMin: number;        // كل كم دقيقة
  categories: DhikrCat[];
  quietEnabled: boolean; quietFrom: string; quietTo: string;
  lastDailyFired: string;                              // YYYY-MM-DD
  lastAdhkarAt: number;                                // epoch ms
  adhkarIndex: number;                                 // دوران الأذكار
}
export const defaultReminders = (): ReminderSettings => ({
  dailyEnabled: false, dailyTime: '20:00',
  adhkarEnabled: false, intervalMin: 60,
  categories: ['tasbih','tahmid','tahlil','takbir','istighfar','salawat','other'],
  quietEnabled: false, quietFrom: '23:00', quietTo: '05:00',
  lastDailyFired: '', lastAdhkarAt: 0, adhkarIndex: 0,
});

export const INTERVAL_PRESETS = [15, 30, 60, 120];
export const clampInterval = (n: number) => Math.min(24*60, Math.max(5, Math.round(n) || 60));

const mins = (hhmm: string) => { const [h,m] = hhmm.split(':').map(Number); return (h||0)*60 + (m||0); };
export const dayStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

/** هل نحن داخل ساعات الهدوء؟ يدعم العبور لمنتصف الليل (23:00 ← 05:00). */
export function inQuietHours(r: ReminderSettings, now: Date): boolean {
  if (!r.quietEnabled) return false;
  const t = now.getHours()*60 + now.getMinutes(), from = mins(r.quietFrom), to = mins(r.quietTo);
  if (from === to) return false;
  return from < to ? (t >= from && t < to) : (t >= from || t < to);
}

/** التذكير اليومي مستحق؟ (حان وقته اليوم ولم يُرسل بعد، وليس في ساعات الهدوء) */
export function dailyDue(r: ReminderSettings, now: Date): boolean {
  if (!r.dailyEnabled || inQuietHours(r, now)) return false;
  if (r.lastDailyFired === dayStr(now)) return false;
  return now.getHours()*60 + now.getMinutes() >= mins(r.dailyTime);
}

/** تذكير ذكر مستحق؟ (مرّت المدة المحددة منذ آخر تذكير) */
export function adhkarDue(r: ReminderSettings, now: Date): boolean {
  if (!r.adhkarEnabled || r.categories.length === 0 || inQuietHours(r, now)) return false;
  if (!r.lastAdhkarAt) return true;
  return now.getTime() - r.lastAdhkarAt >= clampInterval(r.intervalMin) * 60_000;
}

export const adhkarPool = (r: ReminderSettings): Dhikr[] => {
  const pool = ADHKAR.filter(d => r.categories.includes(d.cat));
  return pool.length ? pool : ADHKAR;
};
/** الذكر التالي بالتناوب حتى لا يتكرر نفسه كل مرة. */
export const nextDhikr = (r: ReminderSettings): Dhikr => {
  const pool = adhkarPool(r);
  return pool[((r.adhkarIndex % pool.length) + pool.length) % pool.length];
};

/** موعد التذكير اليومي القادم (لجدولة Notification Trigger إن توفرت). */
export function nextDailyAt(r: ReminderSettings, now: Date): Date {
  const d = new Date(now); const [h,m] = r.dailyTime.split(':').map(Number);
  d.setHours(h||0, m||0, 0, 0);
  if (d.getTime() <= now.getTime() || r.lastDailyFired === dayStr(now)) d.setDate(d.getDate()+1);
  return d;
}
