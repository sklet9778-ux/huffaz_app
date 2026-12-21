import { useEffect, useMemo, useRef, useState } from 'react';
import { ABYAT, COMING, LEVELS, SOURCE } from './data';
import { gradeTasmee, levelPoints, makeCumulativeQuiz, makeQuiz, norm, PASS, tasmeeComplete, starsFor, type Q } from './logic';
import { SEQUENCE, checkpointById, cumulativeChunks, pronTestFor } from './cumulative';
import { exactAlarmGranted, isNative, nativeAskPerm, nativeNotify, nativePermState, openExactAlarmSettings, scheduleNativeReminders, voskStart } from './native';
import { checkPron } from './pron';
import { AVATAR_GROUPS, DEFAULT_AVATAR, avatarById, isAvatarId } from './profile';
import { backupCode, backupFileText, parseBackup } from './backup';
import { checkForUpdate, dismissUpdate, type UpdateInfo } from './update';
import { ADHKAR, CAT_LABELS, INTERVAL_PRESETS, adhkarDue, adhkarPool, clampInterval,
  dailyDue, dayStr, defaultReminders, nextDailyAt, nextDhikr,
  type DhikrCat, type ReminderSettings } from './reminders';

interface LevelState { tasmee: number; quiz: number; pron?: number; done: boolean; lastReview?: string }
interface Profile { name: string; points: number; avatar?: string }
interface State {
  name: string; avatar: string; levels: Record<number, LevelState>; points: number;
  streak: number; lastDay: string; mistakes: string[]; sound: boolean;
  profiles: Profile[]; badges: string[]; dailyGoal: number; todayCount: number; today: string;
  reminders: ReminderSettings;
  tasbih: { count: number; target: number; index: number; todayTotal: number; day: string };
}
const KEY = 'huffaz-v1';
const todayStr = () => new Date().toISOString().slice(0, 10);
const fresh = (): State => ({ name: '', avatar: DEFAULT_AVATAR, levels: {}, points: 0, streak: 0, lastDay: '', mistakes: [],
  sound: true, profiles: [], badges: [], dailyGoal: 1, todayCount: 0, today: todayStr(),
  reminders: defaultReminders(),
  tasbih: { count: 0, target: 33, index: 0, todayTotal: 0, day: todayStr() } });
const load = (): State => { try { const s = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  s.reminders = { ...defaultReminders(), ...(s.reminders || {}) };
  s.tasbih = { ...fresh().tasbih, ...(s.tasbih || {}) };
  if (!isAvatarId(s.avatar)) s.avatar = DEFAULT_AVATAR; return s; } catch { return fresh(); } };

/** إظهار إشعار عبر السيرفس ووركر إن أمكن، وإلا إشعار المتصفح المباشر. */
async function notify(title: string, body: string, tag: string): Promise<boolean> {
  if (isNative()) return nativeNotify(title, body);
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) { await reg.showNotification(title, { body, tag, icon: 'icons/icon.svg',
      badge: 'icons/icon.svg', dir: 'rtl', lang: 'ar' } as NotificationOptions); return true; }
  } catch { /* نجرّب المباشر */ }
  try { new Notification(title, { body, tag, dir: 'rtl', lang: 'ar' }); return true; } catch { return false; }
}
/** حفظ إعدادات التذكير في كاش يقرأه السيرفس ووركر عند Periodic Background Sync. */
async function cacheReminderSettings(r: ReminderSettings, extra: object) {
  try { const c = await caches.open('huffaz-reminders');
    await c.put('reminder-settings.json', new Response(JSON.stringify({ ...r, ...extra }),
      { headers: { 'Content-Type': 'application/json' } })); } catch { /* */ }
}

let AC: AudioContext | null = null;
function beep(kind: 'tap'|'good'|'bad'|'win', on: boolean) {
  if (!on) return;
  try {
    AC = AC || new (window.AudioContext || (window as any).webkitAudioContext)();
    const notes = { tap:[660], good:[784,988], bad:[220,185], win:[659,784,988,1319] }[kind];
    notes.forEach((f, i) => { const o = AC!.createOscillator(), g = AC!.createGain();
      o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(.12, AC!.currentTime + i*.12);
      g.gain.exponentialRampToValueAtTime(.001, AC!.currentTime + i*.12 + .25);
      o.connect(g).connect(AC!.destination); o.start(AC!.currentTime + i*.12); o.stop(AC!.currentTime + i*.12 + .3); });
  } catch { /* لا صوت */ }
}
// صوت المتن: قراءة د. عبد العزيز الصيني (a-alqasim.com) مقسّمة بيتًا بيتًا
// ومحفوظة داخل التطبيق (public/audio) — السماع يشتغل دون إنترنت.
// المقاطع محفوظة داخل التطبيق بصيغة نصية (base64) وتُفكّ عند التشغيل؛
// السيرفس ووركر يخزّنها مسبقًا فتعمل دون إنترنت بعد أول فتح.
const clipCache = new Map<number, string>();
async function baytClipUrl(baytNo: number): Promise<string> {
  const hit = clipCache.get(baytNo); if (hit) return hit;
  const res = await fetch(`audio/bayt-${String(baytNo).padStart(2,'0')}.txt`);
  const b64 = (await res.text()).trim();
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  clipCache.set(baytNo, url); return url;
}
let currentAudio: HTMLAudioElement | null = null;
let playToken = 0;
function stopAudio() { playToken++; if (currentAudio) { currentAudio.pause(); currentAudio = null; } }
async function playAbyat(baytNos: number[], rate: number, onDone: () => void) {
  stopAudio(); const token = playToken;
  for (const no of baytNos) {
    if (token !== playToken) return;
    try {
      const a = new Audio(await baytClipUrl(no));
      if (token !== playToken) return;
      a.playbackRate = rate; (a as any).preservesPitch = true; (a as any).webkitPreservesPitch = true;
      currentAudio = a;
      await new Promise<void>((resolve) => { a.onended = () => resolve(); a.onerror = () => resolve();
        a.play().catch(() => resolve()); });
    } catch { /* مقطع تعذّر: نكمل للبيت التالي */ }
  }
  if (token === playToken) { currentAudio = null; onDone(); }
}

export default function App() {
  const [st, setSt] = useState<State>(load);
  const [tab, setTab] = useState<'home'|'progress'|'adhkar'|'me'>('home');
  const [level, setLevel] = useState<number | null>(null);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(st)); }, [st]);
  const doneCount = SEQUENCE.filter(id => st.levels[id]?.done).length;
  const pct = Math.round(doneCount / SEQUENCE.length * 100);
  const current = SEQUENCE.find(id => !st.levels[id]?.done) ?? SEQUENCE[SEQUENCE.length - 1];
  const unlocked = (id: number) => { const i = SEQUENCE.indexOf(id);
    return i <= 0 || !!st.levels[SEQUENCE[i - 1]]?.done; };
  const [banner, setBanner] = useState<{title:string; body:string} | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  // تنبيه التحديث (APK فقط): فحص يومي هادئ عند الفتح إن توفر إنترنت
  useEffect(() => { if (isNative()) checkForUpdate().then(setUpdateInfo).catch(() => {}); }, []);
  const stRef = useRef(st); stRef.current = st;

  // جدولة التذكيرات: فحص دوري أثناء فتح التطبيق (ولو في الخلفية كتبويب)،
  // ومزامنة الإعدادات للسيرفس ووركر + محاولة Periodic Background Sync وNotification Triggers إن توفرت فعلياً.
  useEffect(() => {
    const check = async () => {
      const s = stRef.current, r = s.reminders, now = new Date();
      if (dailyDue(r, now)) {
        const cur = SEQUENCE.find(id => !s.levels[id]?.done) ?? SEQUENCE[SEQUENCE.length - 1];
        const title = '📖 حُفَّاظ المُتون — وقت الحفظ';
        const body = `واصل حفظك في تحفة الأطفال${s.streak ? `، سلسلتك ${s.streak} يوم 🔥 لا تقطعها` : ''}. بيتان فقط اليوم!`;
        const sent = await notify(title, body, 'huffaz-daily');
        if (!sent && document.visibilityState === 'visible') setBanner({ title, body });
        setSt(prev => ({ ...prev, reminders: { ...prev.reminders, lastDailyFired: dayStr(now) } }));
      }
      if (adhkarDue(r, now)) {
        const d = nextDhikr(r);
        const title = `📿 ${CAT_LABELS[d.cat]}`;
        const body = `${d.text}\n${d.virtue} (${d.source})`;
        const sent = await notify(title, body, 'huffaz-dhikr');
        if (!sent && document.visibilityState === 'visible') setBanner({ title, body });
        setSt(prev => ({ ...prev, reminders: { ...prev.reminders,
          lastAdhkarAt: now.getTime(), adhkarIndex: prev.reminders.adhkarIndex + 1 } }));
      }
    };
    check();
    const t = setInterval(check, 20_000);
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  useEffect(() => {
    const r = st.reminders;
    const cur = SEQUENCE.find(id => !st.levels[id]?.done) ?? SEQUENCE[SEQUENCE.length - 1];
    scheduleNativeReminders(r, cur);
    cacheReminderSettings(r, { currentLevel: cur, streak: st.streak,
      pool: adhkarPool(r).map(d => ({ text: d.text, cat: CAT_LABELS[d.cat], source: d.source, virtue: d.virtue })) });
    (async () => {
      try {
        const reg: any = await navigator.serviceWorker?.getRegistration();
        if (!reg) return;
        // Periodic Background Sync: غير متاحة في كل المتصفحات وتحتاج تثبيت التطبيق وإذناً
        if ((r.dailyEnabled || r.adhkarEnabled) && 'periodicSync' in reg &&
            'Notification' in window && Notification.permission === 'granted') {
          const status = await (navigator as any).permissions?.query({ name: 'periodic-background-sync' }).catch(() => null);
          if (!status || status.state === 'granted')
            await reg.periodicSync.register('huffaz-reminders', { minInterval: 15*60_000 }).catch(() => {});
        }
        // Notification Triggers (TimestampTrigger): تجريبية، نستخدمها فقط إن وُجدت فعلاً
        const TT = (window as any).TimestampTrigger;
        if (TT && r.dailyEnabled && 'Notification' in window && Notification.permission === 'granted') {
          await reg.showNotification('📖 حُفَّاظ المُتون — وقت الحفظ', {
            body: `واصل حفظك في تحفة الأطفال. بيتان فقط اليوم!`,
            tag: 'huffaz-daily-scheduled', dir: 'rtl', lang: 'ar', icon: 'icons/icon.svg',
            showTrigger: new TT(nextDailyAt(r, new Date()).getTime()),
          } as any).catch(() => {});
        }
      } catch { /* التذكير داخل التطبيق يبقى الأساس */ }
    })();
  }, [st.reminders, st.levels, st.streak]);

  const saveResult = (id: number, tasmee: number, quiz: number, pron: number, mistakes: string[]) => {
    setSt(prev => {
      const old = prev.levels[id];
      const pronOk = !pronTestFor(id) || pron >= 100 || (old?.pron ?? 0) >= 100;
      const done = tasmee >= PASS && quiz >= PASS && pronOk;
      const best = { tasmee: Math.max(old?.tasmee ?? 0, tasmee), quiz: Math.max(old?.quiz ?? 0, quiz),
                     pron: Math.max(old?.pron ?? 0, pron),
                     done: (old?.done ?? false) || done, lastReview: todayStr() };
      const gained = Math.max(0, levelPoints(best.tasmee, best.quiz) - levelPoints(old?.tasmee ?? 0, old?.quiz ?? 0));
      const points = prev.points + gained;
      const t = todayStr();
      const streak = prev.lastDay === t ? prev.streak
        : prev.lastDay === new Date(Date.now()-864e5).toISOString().slice(0,10) ? prev.streak+1 : 1;
      const badges = [...prev.badges];
      const add = (b: string, cond: boolean) => { if (cond && !badges.includes(b)) badges.push(b); };
      add('أول مستوى', done); add('خمسة مستويات', SEQUENCE.filter(x=>x===id?best.done:prev.levels[x]?.done).length>=5);
      add('تسميع متقن 100%', tasmee>=100); add('سلسلة 3 أيام', streak>=3); add('ختم التحفة', done && id===SEQUENCE[SEQUENCE.length-1]);
      const profiles = [...prev.profiles];
      if (prev.name) { const p = profiles.find(p=>p.name===prev.name);
        if (p) { p.points = points; p.avatar = prev.avatar; } else profiles.push({name: prev.name, points, avatar: prev.avatar}); }
      return { ...prev, levels: { ...prev.levels, [id]: best }, points, streak, lastDay: t, badges, profiles,
        mistakes: [...new Set([...mistakes, ...prev.mistakes])].slice(0, 60),
        todayCount: prev.today === t ? prev.todayCount + (done && !old?.done ? 1 : 0) : (done ? 1 : 0), today: t };
    });
  };

  if (level) return <LevelScreen key={level} id={level} st={st} back={() => setLevel(null)}
    goNext={() => { const i = SEQUENCE.indexOf(level);
      setLevel(SEQUENCE[Math.min(i + 1, SEQUENCE.length - 1)]); }}
    onDone={(t:number,q:number,pr:number,m:string[])=>saveResult(level,t,q,pr,m)} sound={st.sound} />;

  return (
    <div className="app">
      <header>
        <button className="gear avatar-btn" aria-label="حسابي" onClick={()=>setTab('me')}>{avatarById(st.avatar).symbol}</button>
        <div className="title"><h1>حُفَّاظ المُتون</h1><p>احفظ المتون خطوة بخطوة</p></div>
        <div className="logo">📖</div>
      </header>

      {banner && <div className="banner" role="status">
        <button className="banner-x" aria-label="إغلاق" onClick={()=>setBanner(null)}>✕</button>
        <b>{banner.title}</b><p>{banner.body}</p></div>}

      {updateInfo && <div className="banner" role="status">
        <button className="banner-x" aria-label="إغلاق تنبيه التحديث"
          onClick={()=>{ dismissUpdate(updateInfo.versionCode); setUpdateInfo(null); }}>✕</button>
        <b>⬆️ يتوفر تحديث جديد — إصدار {updateInfo.versionName}</b>
        <p>{updateInfo.notes || 'نزّل الإصدار الجديد وثبّته فوق الحالي، وتقدّمك محفوظ.'}</p>
        <p className="update-actions"><a className="primary update-btn" href={updateInfo.downloadUrl}
          target="_blank" rel="noreferrer">تنزيل التحديث</a></p></div>}

      {tab === 'home' && <>
        <section className="hero">
          <div className="ring" style={{'--p': pct} as any}><b>{pct}%</b><span>أنجزت</span></div>
          <div><small>تقدّمك الكلي في تحفة الأطفال</small>
            <h2>{doneCount} من {SEQUENCE.length} مستوى</h2>
            <p>{doneCount===0 ? 'ابدأ بالمستوى الأول، بيتين فقط اليوم 🌱' : 'استمر، أنت على الطريق الصحيح'}</p>
            <p className="chips">⭐ {st.points} نقطة &nbsp; 🔥 {st.streak} يوم &nbsp; 🎯 هدف اليوم: {st.today===todayStr()?st.todayCount:0}/{st.dailyGoal}</p>
          </div>
          <div className="bar"><i style={{width: pct+'%'}}/></div>
        </section>

        <div className="rowhead"><h3>متن تحفة الأطفال</h3><span>{SEQUENCE.length} مستوى • وبعد كل باب مستوى تراكمي</span></div>
        {SEQUENCE.map(id => {
          const cp = checkpointById(id);
          const l = cp ? null : LEVELS[id - 1];
          const s = st.levels[id]; const open = unlocked(id); const isCur = id === current && open;
          const pron = pronTestFor(id);
          return <button key={id} className={'card'+(isCur?' cur':'')} disabled={!open}
            onClick={()=>{beep('tap',st.sound); setLevel(id);}}>
            <span className="num">{cp ? '🏆' : id}</span>
            <span className="grow"><b>{cp
              ? `مستوى تراكمي — باب ${cp.bab}`
              : `المستوى ${id} — ${l!.bab}`}</b>
              <small>{cp
                ? `تسميع المحفوظ كاملاً (الأبيات 1–${cp.upTo}) + اختبار فيه${cp.hasPron ? ' + نطق وحكم وسبب 100%' : ''}`
                : `البيتان ${(id-1)*2+1}–${(id-1)*2+l!.abyat.length} • تسميع + اختبار 70%${pron ? ' + اختبار نطق 100%' : ''}`}
              {s ? ` • تسميع ${s.tasmee}% • اختبار ${s.quiz}%${pron ? ` • نطق ${s.pron ?? 0}%` : ''} ${'★'.repeat(starsFor(s.tasmee,s.quiz))}` : ''}</small></span>
            {s?.done ? <span className="check">✓</span>
             : isCur ? <span className="go">متابعة ‹</span> : <span className="lock">🔒</span>}
          </button>;
        })}

        <div className="rowhead"><h3>متون قادمة</h3><span>تُضاف تباعاً</span></div>
        {COMING.map((c,i)=><div key={c.name} className="card dim">
          <span className="num soft">{i+2}</span>
          <span className="grow"><b>{c.name}</b><small>{c.info}</small></span><span className="lock">🔒</span></div>)}
        <p className="src">{SOURCE}</p>
      </>}

      {tab === 'progress' && <Progress st={st} setSt={setSt} openLevel={(id:number)=>setLevel(id)} unlocked={unlocked} />}
      {tab === 'adhkar' && <section className="page">
        <h2>📿 الأذكار والمسبحة</h2>
        <TasbihCard st={st} setSt={setSt} goSettings={()=>setTab('me')} />
      </section>}
      {tab === 'me' && <Me st={st} setSt={setSt} />}

      <nav>
        <button className={tab==='home'?'on':''} onClick={()=>setTab('home')}>⌂<span>الرئيسية</span></button>
        <button className={tab==='progress'?'on':''} onClick={()=>setTab('progress')}>📊<span>تقدّمي</span></button>
        <button className={tab==='adhkar'?'on':''} onClick={()=>setTab('adhkar')}>📿<span>المسبحة</span></button>
        <button className={tab==='me'?'on':''} onClick={()=>setTab('me')}>👤<span>حسابي</span></button>
      </nav>
    </div>
  );
}

function TasbihCard({st, setSt, goSettings}: any) {
  const pool = adhkarPool(st.reminders);
  const d = pool[((st.tasbih.index % pool.length) + pool.length) % pool.length];
  const todayTotal = st.tasbih.day === todayStr() ? st.tasbih.todayTotal : 0;
  const tap = () => { beep(st.tasbih.count + 1 >= st.tasbih.target ? 'win' : 'tap', st.sound);
    setSt({ ...st, tasbih: { ...st.tasbih, count: st.tasbih.count + 1,
      todayTotal: todayTotal + 1, day: todayStr() } }); };
  return <section className="tasbih">
    <div className="rowhead" style={{margin:'0 0 6px'}}><h3>📿 سبحة الأذكار</h3>
      <span>اليوم: {todayTotal} ذكراً</span></div>
    <p className="dhikr">{d.text}</p>
    <p className="hint" style={{textAlign:'center'}}>{d.virtue} <br/>({d.source})</p>
    <button className="tasbih-btn" onClick={tap} aria-label="عدّ الذكر">
      <b>{st.tasbih.count}</b><span>من {st.tasbih.target} — اضغط للعدّ</span></button>
    <div className="tools" style={{justifyContent:'center'}}>
      {[33,100].map(n=><button key={n} className={st.tasbih.target===n?'on':''}
        onClick={()=>setSt({...st, tasbih:{...st.tasbih, target:n, count:0}})}>هدف {n}</button>)}
      <button onClick={()=>setSt({...st, tasbih:{...st.tasbih, count:0}})}>تصفير</button>
      <button onClick={()=>setSt({...st, tasbih:{...st.tasbih, count:0, index:st.tasbih.index+1}})}>ذكر آخر ↻</button>
    </div>
    {!st.reminders.adhkarEnabled && !st.reminders.dailyEnabled &&
      <p className="hint" style={{textAlign:'center'}}>داير التطبيق يذكّرك بالحفظ والأذكار كل فترة؟
        <button className="linklike" onClick={goSettings}> فعّل التذكيرات من حسابي 🔔</button></p>}
  </section>;
}

function ReminderSettingsUI({st, setSt}: any) {
  const r: ReminderSettings = st.reminders;
  const set = (patch: Partial<ReminderSettings>) =>
    setSt({ ...st, reminders: { ...r, ...patch } });
  const [perm, setPerm] = useState<string>(
    'Notification' in window ? Notification.permission : 'unsupported');
  useEffect(() => { nativePermState().then(p => { if (p) setPerm(p); }); }, []);
  const [exactOk, setExactOk] = useState<boolean | null>(null);
  useEffect(() => { exactAlarmGranted().then(setExactOk); }, []);
  const [custom, setCustom] = useState('');
  const askPerm = async () => {
    if (isNative()) { const p = await nativeAskPerm(); if (p) setPerm(p); return; }
    if (!('Notification' in window)) { setPerm('unsupported'); return; }
    try { setPerm(await Notification.requestPermission()); } catch { setPerm(Notification.permission); }
  };
  const test = async () => {
    const d = nextDhikr(r);
    const ok = await notify(`📿 ${CAT_LABELS[d.cat]} — تجربة`,
      `${d.text}\n${d.virtue} (${d.source})`, 'huffaz-test');
    if (!ok) alert('الإشعارات غير مفعّلة بعد — اضغط «فعّل إشعارات التلفون» واسمح بها.');
  };
  const toggleCat = (c: DhikrCat) => set({ categories: r.categories.includes(c)
    ? r.categories.filter(x => x !== c) : [...r.categories, c] });
  return <>
    <h2>🔔 التذكيرات</h2>
    <div className="rembox">
      <p className="hint">إشعارات التلفون: {perm==='granted' ? 'مفعّلة ✓'
        : perm==='denied' ? 'محظورة — فعّلها من إعدادات التطبيق في تلفونك'
        : perm==='unsupported' ? 'غير مدعومة في هذا المتصفح'
        : 'لسه ما اتفعّلت'}</p>
      {perm !== 'granted' && perm !== 'unsupported' &&
        <button className="primary" onClick={askPerm}>فعّل إشعارات التلفون</button>}
      {perm === 'granted' && <button className="ghost" onClick={test}>جرّب إشعاراً هسي</button>}
      {isNative() && exactOk === false && <>
        <p className="hint warn">المنبهات الدقيقة غير مسموحة بعد، فقد تتأخر التذكيرات عن موعدها المحدد.</p>
        <button className="primary" onClick={openExactAlarmSettings}>اسمح بالمنبهات الدقيقة</button></>}
      <p className="hint">📿 وكل مرة تفتح تلفونك حيجيك إشعار بذكر وارد عن النبي ﷺ بالتناوب.</p>

      <h3>📖 التذكير اليومي بالحفظ</h3>
      <label className="switch"><input type="checkbox" checked={r.dailyEnabled}
        onChange={e=>set({dailyEnabled:e.target.checked, lastDailyFired:''})}/>
        ذكّرني كل يوم أكمّل حفظي ومراجعتي</label>
      {r.dailyEnabled && <label>وقت التذكير
        <input type="time" value={r.dailyTime}
          onChange={e=>set({dailyTime:e.target.value, lastDailyFired:''})}/></label>}

      <h3>📿 تذكيرات الأذكار</h3>
      <label className="switch"><input type="checkbox" checked={r.adhkarEnabled}
        onChange={e=>set({adhkarEnabled:e.target.checked, lastAdhkarAt:Date.now()})}/>
        ذكّرني بذكر وارد عن النبي ﷺ كل فترة</label>
      {r.adhkarEnabled && <>
        <p className="hint">التذكير يظهر كل كم؟</p>
        <div className="tools">
          {INTERVAL_PRESETS.map(n=><button key={n} className={r.intervalMin===n?'on':''}
            onClick={()=>set({intervalMin:n, lastAdhkarAt:Date.now()})}>
            {n<60 ? `كل ${n} دقيقة` : n===60 ? 'كل ساعة' : `كل ${n/60} ساعتين`}</button>)}
        </div>
        <label>أو مدة من عندك (بالدقائق، من 5 إلى 1440)
          <span className="inline"><input type="number" min={5} max={1440} value={custom}
            onChange={e=>setCustom(e.target.value)} placeholder="مثال: 45"/>
          <button className="ghost" onClick={()=>{ if(custom) set({intervalMin:clampInterval(+custom), lastAdhkarAt:Date.now()}); }}>
            طبّق</button></span></label>
        <p className="hint">المدة الحالية: كل {r.intervalMin} دقيقة، والأذكار تتناوب من الأنواع المختارة:</p>
        <div className="tools">
          {(Object.keys(CAT_LABELS) as DhikrCat[]).map(c=>
            <button key={c} className={r.categories.includes(c)?'on':''} onClick={()=>toggleCat(c)}>
              {r.categories.includes(c)?'✓ ':''}{CAT_LABELS[c]}</button>)}
        </div>
        {r.categories.length===0 && <p className="hint warn">اختار نوعاً واحداً على الأقل عشان تصلك الأذكار.</p>}
        <p className="hint">{ADHKAR.filter(d=>r.categories.includes(d.cat)).length} ذكراً موثقاً بمصدره في اختياراتك، يظهر المصدر مع كل تذكير.</p>
      </>}

      <h3>🌙 ساعات الهدوء</h3>
      <label className="switch"><input type="checkbox" checked={r.quietEnabled}
        onChange={e=>set({quietEnabled:e.target.checked})}/>
        لا تذكيرات في وقت النوم</label>
      {r.quietEnabled && <div className="inline">
        <label>من<input type="time" value={r.quietFrom} onChange={e=>set({quietFrom:e.target.value})}/></label>
        <label>إلى<input type="time" value={r.quietTo} onChange={e=>set({quietTo:e.target.value})}/></label>
      </div>}

      <p className="hint">ثبّت التطبيق على الشاشة الرئيسية عشان توصلك التذكيرات في مواعيدها.</p>
    </div>
  </>;
}

function Progress({st, setSt, openLevel, unlocked}: any) {
  const top = [...st.profiles].sort((a,b)=>b.points-a.points).slice(0,10);
  const due = LEVELS.filter(l => st.levels[l.id]?.done &&
    (!st.levels[l.id].lastReview || (Date.now()-Date.parse(st.levels[l.id].lastReview!)) > 2*864e5));
  return <section className="page">
    <h2>🏆 لوحة التقدم — أعلى 10</h2>
    {!st.name && <p className="hint">اكتب اسمك في «حسابي» عشان تظهر نقاطك في اللوحة.</p>}
    {top.length===0 ? <p className="hint">لسه ما في نقاط مسجلة — أكمل أول مستوى وابدأ اللوحة بنفسك 🤍</p> :
      <ol className="board">{top.map((p,i)=><li key={p.name}><span>{['🥇','🥈','🥉'][i]||`${i+1}.`} {avatarById(p.avatar).symbol} {p.name}</span><b>{p.points} نقطة</b></li>)}</ol>}
    <p className="hint">واصل الحفظ والمراجعة عشان تتقدم في اللوحة 🏆</p>

    <h2>🔁 مراجعة مستحقة</h2>
    {due.length===0 ? <p className="hint">ما في مراجعة مستحقة هسي — أحسنت!</p> :
      due.slice(0,5).map(l=><button key={l.id} className="card" disabled={!unlocked(l.id)} onClick={()=>openLevel(l.id)}>
        <span className="num">{l.id}</span><span className="grow"><b>مراجعة المستوى {l.id} — {l.bab}</b>
        <small>آخر مراجعة: {st.levels[l.id].lastReview||'—'}</small></span><span className="go">راجع ‹</span></button>)}

    <h2>✏️ كلمات أخطأت فيها</h2>
    {st.mistakes.length===0 ? <p className="hint">لا أخطاء مسجلة بعد.</p> :
      <p className="mistakes">{st.mistakes.slice(0,30).map((m:string)=><span key={m}>{m}</span>)}</p>}
    <button className="ghost" onClick={()=>setSt({...st, mistakes:[]})}>مسح قائمة الأخطاء</button>

    <h2>🎖️ أوسمتي</h2>
    <p className="mistakes">{['أول مستوى','خمسة مستويات','تسميع متقن 100%','سلسلة 3 أيام','ختم التحفة'].map(b=>
      <span key={b} className={st.badges.includes(b)?'won':''}>{st.badges.includes(b)?'🏅':'🔒'} {b}</span>)}</p>
  </section>;
}

function Me({st, setSt}: any) {
  const [name, setName] = useState(st.name);
  const [msg, setMsg] = useState('');
  const [restoreText, setRestoreText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const saveProfile = (patch: any) => {
    const next = { ...st, ...patch };
    if (next.name) {
      const profiles = [...next.profiles];
      const p = profiles.find((x: any) => x.name === next.name);
      if (p) { p.points = next.points; p.avatar = next.avatar; }
      else profiles.push({ name: next.name, points: next.points, avatar: next.avatar });
      next.profiles = profiles;
    }
    setSt(next);
  };
  const downloadBackup = () => {
    const blob = new Blob([backupFileText(st)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'huffaz-backup.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    setMsg('نزلت نسختك الاحتياطية 🤍 احفظ الملف في مكان آمن.');
  };
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(backupCode(st));
      setMsg('اتنسخ رمز الاستعادة 🤍 الصقه واحفظه عندك، وبيهو ترجع تقدمك في أي جهاز.');
    } catch { setRestoreText(backupCode(st));
      setMsg('انسخ الرمز الظاهر تحت واحفظه عندك.'); }
  };
  const restore = (text: string) => {
    const restored = parseBackup(text);
    if (!restored) { setMsg('الرمز أو الملف ده ما صاح، تأكد وجرّب تاني.'); return; }
    if (!confirm('استعادة النسخة الاحتياطية؟ حيحل تقدمها محل تقدمك الحالي.')) return;
    const merged = { ...fresh(), ...restored } as State;
    if (!isAvatarId(merged.avatar)) merged.avatar = DEFAULT_AVATAR;
    merged.reminders = { ...defaultReminders(), ...(merged.reminders || {}) };
    setSt(merged); setName(merged.name || '');
    setMsg('رجع تقدمك بنجاح 🤍 أهلاً بعودتك!');
  };
  return <section className="page">
    <h2>👤 حسابي</h2>
    <div className="profile-card">
      <span className="profile-avatar">{avatarById(st.avatar).symbol}</span>
      <span className="grow"><b>{st.name || 'طالب العلم'}</b>
      <small>⭐ {st.points} نقطة • 🔥 {st.streak} يوم</small></span>
    </div>
    <label>اسمك (يظهر في لوحة التقدم)<input value={name} onChange={e=>setName(e.target.value)} placeholder="مثال: أمّ أوّاب"/></label>
    <button className="primary" onClick={()=>{ saveProfile({ name: name.trim() }); setMsg('اتحفظ اسمك 🤍'); }}>حفظ الاسم</button>

    <h3 className="me-h">رمز ملفك الشخصي</h3>
    {AVATAR_GROUPS.map(g => <div key={g.id} className="avatar-group">
      <small>{g.label}</small>
      <div className="avatar-row">{g.avatars.map(a =>
        <button key={a.id} aria-label={`${g.label} — ${a.label}`}
          className={'avatar-pick' + (st.avatar === a.id ? ' on' : '')}
          onClick={()=>saveProfile({ avatar: a.id })}>{a.symbol}</button>)}</div>
    </div>)}

    <h3 className="me-h">💾 حفظ تقدمك واستعادته</h3>
    <p className="hint">عشان تقدمك يفضل ثابت حتى لو حذفت التطبيق أو غيّرت تلفونك،
      احفظ نسخة احتياطية: ملف تنزّله، أو رمز تنسخه وتحفظه عندك.
      وبعد التثبيت من جديد استعدها من هنا فيرجع تقدمك كاملاً.</p>
    <div className="tools">
      <button onClick={downloadBackup}>⬇️ تنزيل نسخة احتياطية</button>
      <button onClick={copyCode}>📋 نسخ رمز الاستعادة</button>
    </div>
    <label>استعادة من رمز
      <textarea rows={3} value={restoreText} onChange={e=>setRestoreText(e.target.value)}
        placeholder="الصق رمز الاستعادة هنا"/></label>
    <div className="tools">
      <button onClick={()=>restore(restoreText)}>استعادة الرمز</button>
      <button onClick={()=>fileRef.current?.click()}>📁 استعادة من ملف</button>
      <input ref={fileRef} type="file" accept=".json,application/json" hidden
        onChange={async e=>{ const f = e.target.files?.[0]; if (f) restore(await f.text()); e.target.value=''; }}/>
    </div>
    {msg && <p className="hint" role="status">{msg}</p>}

    <label className="switch"><input type="checkbox" checked={st.sound}
      onChange={e=>setSt({...st, sound:e.target.checked})}/> المؤثرات الصوتية (بدون موسيقى)</label>
    <label>هدفك اليومي (مستويات)
      <select value={st.dailyGoal} onChange={e=>setSt({...st, dailyGoal:+e.target.value})}>
        {[1,2,3].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
    <ReminderSettingsUI st={st} setSt={setSt} />
    <p className="hint">تقدّمك ونقاطك محفوظة، واصِل الحفظ خطوة بخطوة 🌱</p>
    <button className="ghost danger" onClick={()=>{ if(confirm('مسح كل التقدم؟')) { localStorage.removeItem(KEY); location.reload(); }}}>تصفير التقدم</button>
    <p className="src">{SOURCE}</p>
  </section>;
}

function LevelScreen({id, st, back, goNext, onDone, sound}: any) {
  const cp = checkpointById(id);
  const lv = cp ? { id, bab: cp.bab, abyat: ABYAT.slice(0, cp.upTo) } : LEVELS[id-1];
  const chunks = cp ? cumulativeChunks(cp.upTo)
    : [{ from: (id-1)*2+1, to: (id-1)*2+lv.abyat.length,
         text: lv.abyat.map(b=>`${b.sadr} ${b.ajuz}`).join(' ') }];
  const [chunkIdx, setChunkIdx] = useState(0);
  const [chunkGrades, setChunkGrades] = useState<any[]>([]);
  const [phase, setPhase] = useState<'learn'|'tasmee'|'quiz'|'pron'|'result'>('learn');
  const [hide, setHide] = useState(0); // 0 كامل،1 إخفاء كلمات،2 أوائل،3 مخفي
  const [tasmee, setTasmee] = useState<any>(null);
  const [quizScore, setQuizScore] = useState(0);
  const [pronScore, setPronScore] = useState(0);
  const pronTest = pronTestFor(id);
  const [playing, setPlaying] = useState<string | null>(null);
  const baytNos = cp ? lv.abyat.map((_: any, i: number) => i + 1)
    : lv.abyat.map((_: any, i: number) => (id-1)*2 + i + 1);
  const play = (key: string, nos: number[], rate: number) => {
    if (playing === key) { stopAudio(); setPlaying(null); return; }
    setPlaying(key); playAbyat(nos, rate, () => setPlaying(null));
  };
  useEffect(() => () => stopAudio(), []);
  const expected = lv.abyat.map(b=>`${b.sadr} ${b.ajuz}`).join(' ');
  const mask = (line: string) => {
    const w = line.split(' ');
    if (hide===0) return line;
    if (hide===3) return '• • • • •';
    return w.map((x,i)=> hide===2 ? x.replace(/[\u064B-\u065F]/g,'')[0]+'…' : (i%2? '____' : x)).join(' ');
  };
  return <div className="app">
    <header><button className="gear" onClick={back}>›</button>
      <div className="title"><h1>{cp ? `🏆 مستوى تراكمي — ${cp.bab}` : `المستوى ${id}`}</h1>
        <p>{cp ? `تسميع واختبار في المحفوظ كاملاً: الأبيات 1–${cp.upTo}` : `${lv.bab} — تحفة الأطفال`}</p></div>
      <div className="logo">📖</div></header>

    {phase==='learn' && cp && <section className="page">
      <div className="bayt">
        <p className="verse">🏆 أكملت باب «{cp.bab}»</p>
        <p className="sharh">هسي تسميع المحفوظ كاملاً من بداية المتن إلى البيت {cp.upTo}،
          على {chunks.length} أجزاء (بيتان في كل جزء)، وبعده اختبار في المحفوظ كاملاً
          {cp.hasPron ? '، وبعده اختبار نطق وحكم وسبب لازم فيه 100%' : ''}.
          لازم 70% في التسميع والاختبار عشان تكمل.</p>
        <div className="tools">
          <button className={playing==='all'?'on':''} onClick={()=>play('all',baytNos,1)}>
            {playing==='all'?'⏹️ أوقف':'🔊 استمع للمحفوظ كاملاً'}</button>
        </div>
      </div>
      <button className="primary big" onClick={()=>setPhase('tasmee')}>🎙️ ابدأ التسميع التراكمي</button>
    </section>}
    {phase==='learn' && !cp && <section className="page">
      {lv.abyat.map((b,i)=><div key={i} className="bayt">
        <p className="verse">{mask(b.sadr)}<br/>{mask(b.ajuz)}</p>
        <p className="sharh">💡 {b.sharh}</p>
        <div className="tools">
          <button className={playing===`b${i}`?'on':''} onClick={()=>play(`b${i}`,[baytNos[i]],1)}>{playing===`b${i}`?'⏹️ أوقف':'🔊 اسمع هذا البيت'}</button>
          <button className={playing===`bs${i}`?'on':''} onClick={()=>play(`bs${i}`,[baytNos[i]],.65)}>{playing===`bs${i}`?'⏹️ أوقف':'🐢 ببطء'}</button>
        </div></div>)}
      <div className="tools">
        <button className={playing==='all'?'on':''} onClick={()=>play('all',baytNos,1)}>{playing==='all'?'⏹️ أوقف':'🔊 استمع للبيتين'}</button>
        <button className={playing==='slow'?'on':''} onClick={()=>play('slow',baytNos,.65)}>{playing==='slow'?'⏹️ أوقف':'🐢 استمع ببطء'}</button>
        <button onClick={()=>setHide((hide+1)%4)}>🙈 إخفاء تدريجي ({['كامل','كلمة وكلمة','أوائل الكلمات','مخفي تماماً'][hide]})</button>
      </div>
      <p className="hint">كرّر بصوت عالٍ 5 مرات، ثم أخفِ الكلمات تدريجياً حتى تسمع من ذاكرتك. بعدها التسميع ثم اختبار خليط — لازم 70% في كل واحد{pronTest ? `، وبعدهما اختبار نطق على حكم «${pronTest.title}» لازم فيه 100%` : ''} عشان يفتح المستوى البعديهو.</p>
      <button className="primary big" onClick={()=>setPhase('tasmee')}>🎙️ ابدأ التسميع</button>
    </section>}

    {phase==='tasmee' && <Tasmee key={chunkIdx} expected={chunks[chunkIdx].text} sound={sound}
      label={chunks.length > 1
        ? `الجزء ${chunkIdx+1} من ${chunks.length} — الأبيات ${chunks[chunkIdx].from}–${chunks[chunkIdx].to}`
        : undefined}
      nextLabel={chunkIdx + 1 < chunks.length ? 'الجزء التالي ‹' : '📝 إلى الاختبار'}
      onGrade={(g:any)=>{ const all = [...chunkGrades]; all[chunkIdx] = g; setChunkGrades(all);
        const totW = all.reduce((n,x)=>n+(x?.expectedWords.length||0),0);
        const hitW = all.reduce((n,x)=>n+(x?.hit.filter(Boolean).length||0),0);
        setTasmee({ score: totW ? Math.round(hitW/totW*100) : 0,
          mistakes: [...new Set(all.flatMap(x=>x?.mistakes||[]))] }); }}
      next={()=>{ if (chunkIdx + 1 < chunks.length) setChunkIdx(chunkIdx + 1);
                 else setPhase('quiz'); }} />}

    {phase==='quiz' && <Quiz id={id} sound={sound} questions={cp ? makeCumulativeQuiz(cp.upTo, Math.floor(Math.random()*1000)) : undefined} onFinish={(score:number)=>{
      setQuizScore(score);
      if (score >= PASS && pronTest) { onDone(tasmee.score, score, 0, tasmee.mistakes); setPhase('pron'); }
      else { onDone(tasmee.score, score, pronTest ? 0 : 100, tasmee.mistakes); setPhase('result'); } }} />}

    {phase==='pron' && pronTest && <PronTestScreen test={pronTest} sound={sound}
      onFinish={(score:number)=>{ setPronScore(score);
        onDone(tasmee.score, quizScore, score, tasmee.mistakes); setPhase('result'); }} />}

    {phase==='result' && <section className="page center">
      <h2>{tasmee.score>=PASS && quizScore>=PASS && (!pronTest || pronScore>=100) ? '🎉 أحسنت! فتحت المستوى التالي' : '💪 قريب! راجع وحاول تاني'}</h2>
      <p className="bigscore">التسميع {tasmee.score}% {tasmee.score>=PASS?'✓':'✗'}<br/>الاختبار {quizScore}% {quizScore>=PASS?'✓':'✗'}{pronTest && <><br/>اختبار النطق {pronScore}% {pronScore>=100?'✓':'— لازم 100%'}</>}</p>
      <p>{'★'.repeat(starsFor(tasmee.score,quizScore))}{'☆'.repeat(3-starsFor(tasmee.score,quizScore))}
         &nbsp; +{levelPoints(tasmee.score,quizScore)} نقطة كحد أقصى للمستوى</p>
      {tasmee.mistakes.length>0 && <><h3>كلمات تحتاج مراجعة</h3>
        <p className="mistakes">{tasmee.mistakes.map((m:string)=><span key={m}>{m}</span>)}</p></>}
      {tasmee.score>=PASS && quizScore>=PASS && (!pronTest || pronScore>=100) && SEQUENCE.indexOf(id) < SEQUENCE.length - 1 &&
        <button className="primary big" onClick={goNext}>المستوى التالي ‹</button>}
      {tasmee.score>=PASS && quizScore>=PASS && (!pronTest || pronScore>=100) && SEQUENCE.indexOf(id) >= SEQUENCE.length - 1 &&
        <p className="hint">🏆 ختمت تحفة الأطفال كلها وسمّعتها كاملة، بارك الله فيك!</p>}
      <button className={tasmee.score>=PASS && quizScore>=PASS && (!pronTest || pronScore>=100) && SEQUENCE.indexOf(id) < SEQUENCE.length - 1 ? 'ghost' : 'primary big'}
        onClick={back}>رجوع للمستويات</button>
      <button className="ghost" onClick={()=>{setPhase('learn'); setTasmee(null); setPronScore(0); setChunkIdx(0); setChunkGrades([]);}}>إعادة المستوى</button>
    </section>}
  </div>;
}

function Tasmee({expected, onGrade, next, sound, label, nextLabel}: any) {
  // ثلاث طرق: تسجيل دون إنترنت (تسمع نفسك وتقارن)، كتابة من الذاكرة بتصحيح
  // تلقائي دون إنترنت، وتصحيح صوتي تلقائي (يحتاج إنترنت غالباً في Chrome).
  const [mode, setMode] = useState<'record'|'type'|'voice'>(isNative() ? 'voice' : 'record');
  const [said, setSaid] = useState(''); const [listening, setListening] = useState(false);
  const [grade, setGrade] = useState<any>(null); const recRef = useRef<any>(null);
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  // تسجيل الصوت دون إنترنت
  const [recording, setRecording] = useState(false);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [recErr, setRecErr] = useState('');
  const mrRef = useRef<any>(null); const chunksRef = useRef<Blob[]>([]);
  const [missed, setMissed] = useState<Set<number>>(new Set());
  const [revealed, setRevealed] = useState(false);
  const expWords = expected.split(/\s+/).filter(Boolean);
  const autoRef = useRef(false); const silenceRef = useRef<any>(null);
  const gradeWith = (text: string) => { const g = gradeTasmee(expected, text);
    setGrade(g); onGrade(g); beep(g.score>=PASS?'good':'bad', sound); };
  const startRec = async () => {
    setRecErr(''); setGrade(null); setRevealed(false); setMissed(new Set());
    autoRef.current = false; setClipUrl(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e: any) => { if (e.data.size) chunksRef.current.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        setClipUrl(URL.createObjectURL(blob)); setRecording(false);
      };
      mrRef.current = mr; mr.start(); setRecording(true);
      // إيقاف تلقائي: بعد ما تتكلم ويسكت الصوت ٣.٥ ثانية، نوقف ونعرض المقارنة طوالي
      try {
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const an = ctx.createAnalyser(); an.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(an);
        const buf = new Uint8Array(an.frequencyBinCount);
        let heard = false, lastLoud = Date.now();
        const iv = setInterval(() => {
          an.getByteTimeDomainData(buf);
          let sum = 0; for (const v of buf) sum += (v-128)*(v-128);
          const rms = Math.sqrt(sum/buf.length)/128;
          if (rms > 0.03) { heard = true; lastLoud = Date.now(); }
          else if (heard && Date.now()-lastLoud > 3500 && !autoRef.current) {
            autoRef.current = true; clearInterval(iv); ctx.close().catch(()=>{});
            setRevealed(true); stopRec();
          }
        }, 250);
        mr.addEventListener('stop', () => { clearInterval(iv); ctx.close().catch(()=>{}); });
      } catch { /* بدون تحليل صوت: الإيقاف اليدوي يبقى متاحاً */ }
    } catch { setRecErr('ما قدرنا نوصل للمايك — اسمح للتطبيق بالمايك من إعدادات المتصفح، أو استخدم الكتابة من الذاكرة.'); }
  };
  const stopRec = () => { try { mrRef.current?.stop(); } catch { setRecording(false); } };
  const selfGrade = () => {
    const hit = expWords.map((_: string, i: number) => !missed.has(i));
    const g = { score: Math.round(hit.filter(Boolean).length / expWords.length * 100), hit,
      expectedWords: expWords, mistakes: expWords.filter((_: string, i: number) => missed.has(i)) };
    setGrade(g); onGrade(g); beep(g.score >= PASS ? 'good' : 'bad', sound);
  };
  const voskStopRef = useRef<null | (() => Promise<string>)>(null);
  const start = async () => {
    if (isNative()) {
      setSaid(''); setGrade(null); setRecErr(''); setListening(true);
      autoRef.current = false; let lastText = '';
      const finishAuto = async () => { if (autoRef.current) return; autoRef.current = true;
        clearTimeout(silenceRef.current);
        const f = voskStopRef.current; voskStopRef.current = null;
        let text = lastText;
        if (f) { try { const t = await f(); if (t.trim()) text = t.trim(); } catch { /* */ } }
        setListening(false); setSaid(text); gradeWith(text); };
      try {
        voskStopRef.current = await voskStart(norm(expected).split(' ').filter(Boolean), t => {
          lastText = t; setSaid(t);
          clearTimeout(silenceRef.current);
          // اكتمل البيتان: نوقف ونروح للنتيجة طوالي دون ما تضغط إيقاف
          if (tasmeeComplete(expected, t)) silenceRef.current = setTimeout(finishAuto, 700);
          else if (gradeTasmee(expected, t).score >= PASS)
            silenceRef.current = setTimeout(finishAuto, 6000);
        });
      } catch { setListening(false);
        setRecErr('ما قدرنا نشغّل التسميع الصوتي — اسمح للتطبيق بالمايك من إعدادات التلفون، أو جرّب التسجيل أو الكتابة.'); }
      return;
    }
    if (!SR) { setMode('type'); return; }
    const rec = new SR(); rec.lang='ar-SA'; rec.interimResults=true; rec.continuous=true;
    let final = '';
    rec.onresult = (e:any)=>{ let interim=''; for (const r of e.results) (r.isFinal? final+=r[0].transcript+' ' : interim+=r[0].transcript);
      setSaid((final+interim).trim()); };
    rec.onend = ()=>setListening(false);
    rec.onerror = ()=>{ setListening(false);
      setRecErr('التعرف الصوتي ما اشتغل — جرّب التسجيل أو الكتابة من الذاكرة.'); };
    recRef.current = rec; setSaid(''); setGrade(null); setRecErr(''); setListening(true); rec.start();
  };
  const stop = async () => {
    if (isNative() && voskStopRef.current) {
      const stopFn = voskStopRef.current; voskStopRef.current = null;
      try { const t = await stopFn(); if (t.trim()) setSaid(t.trim()); } catch { /* */ }
      setListening(false); return;
    }
    recRef.current?.stop(); setListening(false); };
  const check = () => gradeWith(said);
  return <section className="page">
    <h2>🎙️ التسميع{label ? ` — ${label}` : ''}</h2>
    <p className="hint">سمّع من ذاكرتك، والتطبيق حيوقف براهو لمن تخلّص ويوريك النتيجة والأغلاط.</p>
    <div className="tools">
      <button className={mode==='record'?'on':''} onClick={()=>setMode('record')}>🎙️ سجّل واسمع نفسك</button>
      <button className={mode==='type'?'on':''} onClick={()=>setMode('type')}>✍️ بالكتابة من الذاكرة</button>
      <button className={mode==='voice'?'on':''} onClick={()=>setMode('voice')}>🤖 تصحيح صوتي تلقائي</button>
    </div>
    {recErr && <p className="hint warn">{recErr}</p>}
    {mode==='record' && <>
      {!recording ? <button className="primary big" onClick={startRec}>🎙️ ابدأ التسجيل وسمّع</button>
                  : <button className="primary big stop" onClick={stopRec}>⏹️ أوقف — خلصت التسميع</button>}
      {clipUrl && !recording && <div className="grade">
        <h3>اسمع تسميعك وقارن</h3>
        <audio controls src={clipUrl} style={{width:'100%'}} />
        {!revealed ? <button className="primary big" onClick={()=>setRevealed(true)}>👀 أظهر البيتين للمقارنة</button>
        : <>
          <p className="hint">اضغط على أي كلمة فاتتك أو غلطت فيها، وبعدها احسب نتيجتك:</p>
          <p className="diff">{expWords.map((w: string, i: number) =>
            <button key={i} className={'wordchip ' + (missed.has(i) ? 'miss' : 'ok')}
              onClick={() => { const m = new Set(missed); m.has(i) ? m.delete(i) : m.add(i); setMissed(m); }}>{w}</button>)}</p>
          <button className="primary big" onClick={selfGrade}>احسب نتيجتي</button>
        </>}
      </div>}
    </>}
    {mode==='voice' && <>
      {!isNative() && !SR && <p className="hint warn">استخدم التسجيل أو الكتابة من الذاكرة.</p>}
      {isNative() && !listening && !said && <p className="hint">سمّع بوضوح وبسرعة عادية.</p>}
      {!listening ? <button className="primary big" onClick={start} disabled={!isNative() && !SR}>🎙️ ابدأ التسميع</button>
                  : <button className="primary big stop" onClick={stop}>⏹️ أوقف — خلصت</button>}
      <p className="said">{said || '… كلامك حيظهر هنا'}</p>
      <button className="primary big" disabled={!said.trim() || listening} onClick={check}>راجع تسميعي</button>
    </>}
    {mode==='type' && <>
      <textarea rows={4} value={said} onChange={e=>setSaid(e.target.value)} placeholder="اكتب البيتين من ذاكرتك…"/>
      <button className="primary big" disabled={!said.trim()} onClick={check}>راجع تسميعي</button>
    </>}
    {grade && <div className="grade">
      <h3>نتيجتك: {grade.score}% {grade.score>=PASS?'✓ ناجح':'— تحتاج 70%'}</h3>
      <p className="diff">{grade.expectedWords.map((w:string,i:number)=>
        <span key={i} className={grade.hit[i]?'ok':'miss'}>{w} </span>)}</p>
      <p className="hint">الكلمات الحمراء فاتتك أو اختلفت. {grade.score>=PASS?'أحسنت، كمّل.':'راجع الكلمات الحمراء وسمّع تاني — لازم 70% عشان تكمل.'}</p>
      {grade.score>=PASS
        ? <button className="primary big" onClick={next}>{nextLabel || '📝 إلى الاختبار الخليط'}</button>
        : <><button className="primary big" disabled>🔒 لازم 70% في التسميع عشان تكمل</button>
            <button className="ghost" onClick={()=>{setGrade(null); setSaid(''); setClipUrl(null);
              setRevealed(false); setMissed(new Set()); autoRef.current=false;}}>🎙️ سمّع تاني</button></>}
    </div>}
  </section>;
}


function PronTestScreen({test, onFinish, sound}: any) {
  // الاختبار الثالث: نطق كلمات قرآنية على حكم المستوى، كلمة كلمة.
  // لا انتقال للمستوى التالي إلا بـ100%: الكلمة الخاطئة تُعاد حتى تصح.
  const [mode, setMode] = useState<'voice'|'record'|'type'>(isNative() ? 'voice' : 'record');
  const [i, setI] = useState(0);
  const [state, setState] = useState<('pending'|'right'|'wrong')[]>(test.words.map(()=>'pending'));
  const [attempts, setAttempts] = useState(0);
  const [listening, setListening] = useState(false);
  const [said, setSaid] = useState('');
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState('');
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [stage, setStage] = useState<'pron'|'hukm'|'why'>('pron');
  const [pickedOpt, setPickedOpt] = useState<string | null>(null);
  const stopRef = useRef<null | (() => Promise<string>)>(null);
  const mrRef = useRef<any>(null); const chunksRef = useRef<Blob[]>([]);
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const word = test.words[i];
  const rightCount = state.filter(x => x === 'right').length;
  const doneAll = rightCount === test.words.length;

  const mark = (ok: boolean) => {
    setAttempts(a => a + 1);
    beep(ok ? 'good' : 'bad', sound);
    if (ok && word.hukm && stage === 'pron') { setStage('hukm'); setPickedOpt(null); return; }
    if (ok) {
      const next = [...state]; next[i] = 'right'; setState(next);
      setSaid(''); setTyped(''); setClipUrl(null); setErr('');
      const nxt = next.findIndex(x => x !== 'right');
      if (nxt >= 0) setI(nxt);
    } else {
      const next = [...state]; if (next[i] !== 'right') next[i] = 'wrong'; setState(next);
    }
  };

  const startVoice = async () => {
    setErr(''); setSaid('');
    if (isNative()) {
      setListening(true);
      try {
        let last = '';
        const stopFn = await voskStart(norm(word.say || word.text).split(' ').filter(Boolean), t => {
          last = t; setSaid(t);
          if (checkPron(word, t)) { // صحّت: نوقف وننتقل طوالي
            const f = stopRef.current; stopRef.current = null;
            setListening(false); f?.().catch(()=>{}); mark(true);
          }
        });
        stopRef.current = stopFn;
        (stopRef as any).last = () => last;
      } catch { setListening(false);
        setErr('ما قدرنا نشغّل التعرف الصوتي — اسمح بالمايك، أو جرّب التسجيل أو الكتابة.'); }
      return;
    }
    if (!SR) { setErr('استخدم التسجيل أو الكتابة من الذاكرة.'); return; }
    const rec = new SR(); rec.lang = 'ar-SA'; rec.interimResults = true; rec.continuous = false;
    let final = '';
    rec.onresult = (e: any) => { let interim = '';
      for (const r of e.results) (r.isFinal ? final += r[0].transcript + ' ' : interim += r[0].transcript);
      const text = (final + interim).trim(); setSaid(text);
      if (checkPron(word, text)) { try { rec.stop(); } catch { /* */ } setListening(false); mark(true); } };
    rec.onend = () => setListening(false);
    rec.onerror = () => { setListening(false);
      setErr('التعرف الصوتي ما اشتغل — جرّب التسجيل أو الكتابة.'); };
    stopRef.current = async () => { try { rec.stop(); } catch { /* */ } return final.trim(); };
    setListening(true); rec.start();
  };
  const stopVoice = async () => {
    const f = stopRef.current; stopRef.current = null; setListening(false);
    let text = said;
    if (f) { try { const t = await f(); if (t.trim()) text = t.trim(); } catch { /* */ } }
    if (text.trim()) { setSaid(text); mark(checkPron(word, text)); }
  };

  const startRec = async () => {
    setErr(''); setClipUrl(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream); chunksRef.current = [];
      mr.ondataavailable = (e: any) => { if (e.data.size) chunksRef.current.push(e.data); };
      mr.onstop = () => { stream.getTracks().forEach(t => t.stop());
        setClipUrl(URL.createObjectURL(new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' })));
        setRecording(false); };
      mrRef.current = mr; mr.start(); setRecording(true);
    } catch { setErr('ما قدرنا نوصل للمايك — اسمح للتطبيق بالمايك، أو استخدم الكتابة.'); }
  };
  const stopRec = () => { try { mrRef.current?.stop(); } catch { setRecording(false); } };

  return <section className="page">
    <h2>🗣️ اختبار النطق — {test.title}</h2>
    <p className="hint">الاختبار الثالث: انطق كل كلمة من القرآن على حكم هذا المستوى.
      لازم <b>100%</b> عشان يفتح المستوى البعديهو — الكلمة الغلط بتتعاد لحد ما تصح.
      {test.words[0]?.hukm ? ' وبعد نطق كل كلمة: ما حكمها؟ وليه نُطقت كده؟' : ''}</p>
    {test.note && <p className="hint warn">{test.note}</p>}
    <div className="bar"><i style={{width:(rightCount/test.words.length*100)+'%'}}/></div>
    <p className="kind">صحّت {rightCount} من {test.words.length} • محاولاتك {attempts}</p>
    <p className="diff">{test.words.map((w: any, k: number) =>
      <button key={k} className={'wordchip ' + (state[k]==='right' ? 'ok' : state[k]==='wrong' ? 'miss' : '')}
        onClick={()=>{ if (state[k] !== 'right') { setI(k); setSaid(''); setTyped(''); setClipUrl(null); } }}>
        {state[k]==='right' ? '✓ ' : state[k]==='wrong' ? '✗ ' : ''}{w.text}</button>)}</p>

    {!doneAll && <>
      <div className="bayt">
        <p className="verse">{word.text}</p>
        <p className="sharh">{word.hukm ? `📖 ${word.ref}` : `🏷️ ${word.tag} • 📖 ${word.ref}`}</p>
      </div>
      {stage !== 'pron' && word.hukm && <div className="grade">
        <h3>{stage === 'hukm' ? 'ما حكم هذه الكلمة؟' : 'وليه نُطقت كده؟'}</h3>
        {(stage === 'hukm' ? word.hukmOptions! : word.whyOptions!).map((o: string) =>
          <button key={o} disabled={!!pickedOpt}
            className={'opt' + (pickedOpt ? (o === (stage === 'hukm' ? word.hukm : word.why) ? ' right'
              : o === pickedOpt ? ' wrong' : '') : '')}
            onClick={() => { setPickedOpt(o);
              const correct = o === (stage === 'hukm' ? word.hukm : word.why);
              beep(correct ? 'good' : 'bad', sound);
              if (!correct) setAttempts(a => a + 1); }}>{o}</button>)}
        {pickedOpt && (pickedOpt === (stage === 'hukm' ? word.hukm : word.why)
          ? <button className="primary big" onClick={() => {
              if (stage === 'hukm') { setStage('why'); setPickedOpt(null); }
              else { setStage('pron'); setPickedOpt(null);
                const next = [...state]; next[i] = 'right'; setState(next);
                setSaid(''); setTyped(''); setClipUrl(null); setErr('');
                const nxt = next.findIndex(x => x !== 'right'); if (nxt >= 0) setI(nxt); } }}>
              {stage === 'hukm' ? 'صح ✓ — وليه؟' : 'صح ✓ — الكلمة التالية'}</button>
          : <button className="primary big" onClick={() => setPickedOpt(null)}>
              ✗ ما صح — حاول تاني (لازم 100%)</button>)}
      </div>}
      {stage === 'pron' && <div className="tools">
        <button className={mode==='voice'?'on':''} onClick={()=>setMode('voice')}>
          🤖 انطق والتصحيح تلقائي</button>
        <button className={mode==='record'?'on':''} onClick={()=>setMode('record')}>🎙️ سجّل وقارن بنفسك</button>
        <button className={mode==='type'?'on':''} onClick={()=>setMode('type')}>✍️ اكتبها</button>
      </div>}
      {err && <p className="hint warn">{err}</p>}
      {stage==='pron' && mode==='voice' && <>
        {!listening ? <button className="primary big" onClick={startVoice}>🎙️ انطق الكلمة</button>
                    : <button className="primary big stop" onClick={stopVoice}>⏹️ خلصت — راجع نطقي</button>}
        <p className="said">{said || '… نطقك حيظهر هنا'}</p>
        {state[i]==='wrong' && <p className="hint warn">✗ ما صحّت بعد — ركّز وانطقها تاني.</p>}
      </>}
      {stage==='pron' && mode==='record' && <>
        {!recording ? <button className="primary big" onClick={startRec}>🎙️ سجّل نطقك</button>
                    : <button className="primary big stop" onClick={stopRec}>⏹️ أوقف التسجيل</button>}
        {clipUrl && !recording && <div className="grade">
          <audio controls src={clipUrl} style={{width:'100%'}} />
          <p className="hint">اسمع نفسك بصدق: هل طبّقت الحكم صح؟ علّم على كل كلمة بنفسك:</p>
          <div className="tools">
            <button className="primary" onClick={()=>mark(true)}>✓ نطقتها صح</button>
            <button className="ghost" onClick={()=>mark(false)}>✗ غلطت — أعيدها</button>
          </div>
        </div>}
      </>}
      {stage==='pron' && mode==='type' && <>
        <input value={typed} onChange={e=>setTyped(e.target.value)} placeholder="اكتب الكلمة كما تنطقها…"/>
        <button className="primary big" disabled={!typed.trim()}
          onClick={()=>mark(checkPron(word, typed))}>راجع</button>
        {state[i]==='wrong' && <p className="hint warn">✗ ما صحّت — حاول تاني.</p>}
      </>}
    </>}
    {doneAll && <div className="grade center">
      <h3>🎉 100% في اختبار النطق!</h3>
      <p className="hint">كل كلمات «{test.title}» صحّت{attempts > test.words.length ? ` في ${attempts} محاولة` : ' من أول مرة، ما شاء الله'}.</p>
      <button className="primary big" onClick={()=>onFinish(100)}>إلى النتيجة والمستوى التالي ‹</button>
    </div>}
  </section>;
}

function Quiz({id, onFinish, sound, questions}: any) {
  const [attempt] = useState(()=>Math.floor(Math.random()*1000));
  const qs = useMemo(()=>questions ?? makeQuiz(id, attempt), [id, attempt, questions]);
  const [i, setI] = useState(0); const [picked, setPicked] = useState<string|null>(null);
  const [right, setRight] = useState(0);
  const q: Q = qs[i];
  const pick = (o: string) => { if (picked) return; setPicked(o);
    const ok = o===q.answer; if (ok) setRight(right+1); beep(ok?'good':'bad', sound); };
  const nextQ = () => { setPicked(null);
    if (i+1 >= qs.length) onFinish(Math.round(right/qs.length*100)); else setI(i+1); };
  return <section className="page">
    <h2>📝 اختبار خليط — {i+1}/{qs.length}</h2>
    <div className="bar"><i style={{width:(i/qs.length*100)+'%'}}/></div>
    <p className="kind">{q.kind}</p><p className="prompt">{q.prompt}</p>
    {q.options.map(o=><button key={o} disabled={!!picked}
      className={'opt'+(picked? o===q.answer?' right': o===picked?' wrong':'':'')}
      onClick={()=>pick(o)}>{o}</button>)}
    {picked && <><p className="hint">{picked===q.answer?'✓ أحسنت! ':'✗ الصواب مظلّل بالأخضر. '}{q.explain}</p>
      <button className="primary big" onClick={nextQ}>{i+1>=qs.length?'النتيجة':'السؤال التالي'}</button></>}
  </section>;
}
export { ABYAT };
