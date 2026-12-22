import { useEffect, useMemo, useRef, useState } from 'react';
import { ABYAT, COMING, LEVELS, SOURCE } from './data';
import { alignSaid, gradeTasmee, levelPoints, makeCumulativeQuiz, makeQuiz, norm, PASS, tasmeeComplete, starsFor, type Q } from './logic';
import { SEQUENCE, checkpointById, cumulativeChunks, pronTestFor } from './cumulative';
import { ensureMicPermission, exactAlarmGranted, isNative, nativeAskPerm, nativeNotify, nativePermState, nativeRecordStart, openExactAlarmSettings, openMicSettings, scheduleNativeReminders, voskStart, voskErrorKind } from './native';
import { checkPron, wrongHukmForms } from './pron';
import { analyzePronunciation, pcmFromBase64, pronKind } from './acoustic';
import { AVATAR_GROUPS, DEFAULT_AVATAR, avatarById, isAvatarId } from './profile';
import { backupCode, backupFileText, parseBackup } from './backup';
import { checkForUpdate, dismissUpdate, type UpdateInfo } from './update';
import { type Session } from './session';
import { sanitizeSavedState } from './sanitize';
import { t, initLang, setLang, getLang, babName, comingName, comingInfo, catLabel, groupLabel, avatarLabel, type Lang } from './i18n';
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
  session: Session | null;
}
const KEY = 'huffaz-v1';
const todayStr = () => new Date().toISOString().slice(0, 10);
const fresh = (): State => ({ name: '', avatar: DEFAULT_AVATAR, levels: {}, points: 0, streak: 0, lastDay: '', mistakes: [],
  sound: true, profiles: [], badges: [], dailyGoal: 1, todayCount: 0, today: todayStr(),
  reminders: defaultReminders(),
  tasbih: { count: 0, target: 33, index: 0, todayTotal: 0, day: todayStr() }, session: null });
// استعادة دفاعية: بيانات أقدم/تالفة تُنقّى حقلًا حقلًا، فلا ينهار الفتح
// ولا يضيع التقدم الصحيح. إن تعذّر التحليل أصلًا نبدأ من الرئيسية.
const load = (): State => { try {
  return sanitizeSavedState(JSON.parse(localStorage.getItem(KEY) || '{}'), fresh(), SEQUENCE);
} catch { return fresh(); } };

/** إظهار إشعار عبر السيرفس ووركر إن أمكن، وإلا إشعار المتصفح المباشر. */
async function notify(title: string, body: string, tag: string): Promise<boolean> {
  if (isNative()) return nativeNotify(title, body);
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) { await reg.showNotification(title, { body, tag, icon: 'icons/icon.svg',
      badge: 'icons/icon.svg', dir: getLang()==='ar'?'rtl':'ltr', lang: getLang() } as NotificationOptions); return true; }
  } catch { /* نجرّب المباشر */ }
  try { new Notification(title, { body, tag, dir: getLang()==='ar'?'rtl':'ltr', lang: getLang() }); return true; } catch { return false; }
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

type Tab = 'home'|'progress'|'adhkar'|'me';
type Phase = 'learn'|'tasmee'|'quiz'|'pron'|'result';
interface Route { tab: Tab; level: number | null; phase: Phase }
export default function App() {
  const [st, setSt] = useState<State>(load);
  const stRef = useRef(st); stRef.current = st;
  const [lang, setLangState] = useState<Lang>(() => initLang());
  const changeLang = (l: Lang) => { setLang(l); setLangState(l); };
  const [route, setRoute] = useState<Route>(() => st.session
    ? { tab: 'home', level: st.session.levelId, phase: st.session.phase === 'pron' && !pronTestFor(st.session.levelId) ? 'quiz' : st.session.phase }
    : { tab: 'home', level: null, phase: 'learn' });
  const tab = route.tab, level = route.level;
  const routeRef = useRef(route); routeRef.current = route;
  // تاريخ تنقّل داخل التطبيق: زر رجوع الهاتف/المتصفح يرجع للشاشة السابقة،
  // ولا يخرج من التطبيق إلا من الشاشة الرئيسية.
  useEffect(() => {
    history.replaceState({ huffaz: routeRef.current }, '');
    const onPop = (e: PopStateEvent) => {
      const r = (e.state && e.state.huffaz) as Route | undefined;
      if (r) setRoute(r);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const navigate = (patch: Partial<Route>) => {
    const next = { ...routeRef.current, ...patch };
    if (JSON.stringify(next) === JSON.stringify(routeRef.current)) return;
    routeRef.current = next; setRoute(next);
    history.pushState({ huffaz: next }, '');
  };
  const setTab = (tb: Tab) => navigate({ tab: tb, level: null, phase: 'learn' });
  const setLevel = (id: number | null) => navigate({ level: id,
    phase: id !== null && stRef.current.session?.levelId === id ? stRef.current.session.phase : 'learn' });
  const setPhase = (ph: Phase) => navigate({ phase: ph });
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

  // جدولة التذكيرات: فحص دوري أثناء فتح التطبيق (ولو في الخلفية كتبويب)،
  // ومزامنة الإعدادات للسيرفس ووركر + محاولة Periodic Background Sync وNotification Triggers إن توفرت فعلياً.
  useEffect(() => {
    const check = async () => {
      const s = stRef.current, r = s.reminders, now = new Date();
      if (dailyDue(r, now)) {
        const cur = SEQUENCE.find(id => !s.levels[id]?.done) ?? SEQUENCE[SEQUENCE.length - 1];
        const title = t('dailyNotifTitle');
        const body = t('dailyNotifBody', { streak: s.streak ? t('dailyStreak',{n:s.streak}) : '' });
        const sent = await notify(title, body, 'huffaz-daily');
        if (!sent && document.visibilityState === 'visible') setBanner({ title, body });
        setSt(prev => ({ ...prev, reminders: { ...prev.reminders, lastDailyFired: dayStr(now) } }));
      }
      if (adhkarDue(r, now)) {
        const d = nextDhikr(r);
        const title = `📿 ${catLabel(d.cat, CAT_LABELS[d.cat])}`;
        const body = `${d.text}\n${d.virtue} (${d.source})`;
        const sent = await notify(title, body, 'huffaz-dhikr');
        if (!sent && document.visibilityState === 'visible') setBanner({ title, body });
        setSt(prev => ({ ...prev, reminders: { ...prev.reminders,
          lastAdhkarAt: now.getTime(), adhkarIndex: prev.reminders.adhkarIndex + 1 } }));
      }
    };
    check();
    const timer = setInterval(check, 20_000);
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  useEffect(() => {
    const r = st.reminders;
    const cur = SEQUENCE.find(id => !st.levels[id]?.done) ?? SEQUENCE[SEQUENCE.length - 1];
    scheduleNativeReminders(r, cur);
    cacheReminderSettings(r, { currentLevel: cur, streak: st.streak,
      pool: adhkarPool(r).map(d => ({ text: d.text, cat: catLabel(d.cat, CAT_LABELS[d.cat]), source: d.source, virtue: d.virtue })) });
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
          await reg.showNotification(t('dailyNotifTitle'), {
            body: t('dailyNotifBody', { streak: '' }),
            tag: 'huffaz-daily-scheduled', dir: getLang()==='ar'?'rtl':'ltr', lang: getLang(), icon: 'icons/icon.svg',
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

  if (level) return <LevelScreen key={level} id={level} st={st} phase={route.phase} setPhase={setPhase}
    session={st.session?.levelId === level ? st.session : null}
    onSession={(sess: Session | null) => setSt(prev =>
      JSON.stringify(prev.session) === JSON.stringify(sess) ? prev : { ...prev, session: sess })}
    back={() => history.back()}
    goNext={() => { const i = SEQUENCE.indexOf(level);
      setSt(prev => ({ ...prev, session: null }));
      navigate({ level: SEQUENCE[Math.min(i + 1, SEQUENCE.length - 1)], phase: 'learn' }); }}
    onDone={(t:number,q:number,pr:number,m:string[])=>saveResult(level,t,q,pr,m)} sound={st.sound} />;

  return (
    <div className="app">
      <header>
        <button className="gear avatar-btn" aria-label={t('account')} onClick={()=>setTab('me')}>{avatarById(st.avatar).symbol}</button>
        <div className="title"><h1>{t('appName')}</h1><p>{t('tagline')}</p></div>
        <div className="logo">📖</div>
      </header>

      {banner && <div className="banner" role="status">
        <button className="banner-x" aria-label={t('close')} onClick={()=>setBanner(null)}>✕</button>
        <b>{banner.title}</b><p>{banner.body}</p></div>}

      {updateInfo && <div className="banner" role="status">
        <button className="banner-x" aria-label={t('closeUpdate')}
          onClick={()=>{ dismissUpdate(updateInfo.versionCode); setUpdateInfo(null); }}>✕</button>
        <b>{t('updateAvailable',{v:updateInfo.versionName})}</b>
        <p>{t('updateNotes')}</p>
        <p className="update-actions"><a className="primary update-btn" href={updateInfo.downloadUrl}
          target="_blank" rel="noreferrer">{t('downloadUpdate')}</a></p></div>}

      {tab === 'home' && <>
        <section className="hero">
          <div className="ring" style={{'--p': pct} as any}><b>{pct}%</b><span>{t('completed')}</span></div>
          <div><small>{t('overallProgress')}</small>
            <h2>{t('levelsOf',{a:doneCount,b:SEQUENCE.length})}</h2>
            <p>{doneCount===0 ? t('startFirst') : t('keepGoing')}</p>
            <p className="chips">⭐ {st.points} {t('points')} &nbsp; 🔥 {st.streak} {t('days')} &nbsp; 🎯 {t('todayGoal')}: {st.today===todayStr()?st.todayCount:0}/{st.dailyGoal}</p>
          </div>
          <div className="bar"><i style={{width: pct+'%'}}/></div>
        </section>

        {st.session && <button className="card cur" onClick={()=>{beep('tap',st.sound); setLevel(st.session!.levelId);}}>
          <span className="num">▶</span>
          <span className="grow"><b>{t('resumeTitle')}</b>
            <small>{t('resumeWhere',{where: t('phase'+st.session.phase[0].toUpperCase()+st.session.phase.slice(1))})}</small></span>
          <span className="go">{t('continueBtn')} {getLang()==='ar'?'‹':'›'}</span>
        </button>}
        <div className="rowhead"><h3>{t('matnTitle')}</h3><span>{t('levelsCum',{n:SEQUENCE.length})}</span></div>
        {SEQUENCE.map(id => {
          const cp = checkpointById(id);
          const l = cp ? null : LEVELS[id - 1];
          const s = st.levels[id]; const open = unlocked(id); const isCur = id === current && open;
          const pron = pronTestFor(id);
          return <button key={id} className={'card'+(isCur?' cur':'')} disabled={!open}
            onClick={()=>{beep('tap',st.sound); setLevel(id);}}>
            <span className="num">{cp ? '🏆' : id}</span>
            <span className="grow"><b>{cp
              ? t('cumulativeLevel',{bab:babName(cp.bab)})
              : t('levelN',{n:id,bab:babName(l!.bab)})}</b>
              <small>{cp
                ? t('cumDesc',{n:cp.upTo,pron:cp.hasPron?t('cumPron'):''})
                : t('levelDesc',{a:(id-1)*2+1,b:(id-1)*2+l!.abyat.length,pron:pron?t('pron100'):''})}
              {s ? ` • ${t('tasmeeShort')} ${s.tasmee}% • ${t('quizShort')} ${s.quiz}%${pron ? ` • ${t('pronShort')} ${s.pron ?? 0}%` : ''} ${'★'.repeat(starsFor(s.tasmee,s.quiz))}` : ''}</small></span>
            {s?.done ? <span className="check">✓</span>
             : isCur ? <span className="go">{t('continueBtn')} {getLang()==='ar'?'‹':'›'}</span> : <span className="lock">🔒</span>}
          </button>;
        })}

        <div className="rowhead"><h3>{t('comingTitle')}</h3><span>{t('comingSoon')}</span></div>
        {COMING.map((c,i)=><div key={c.name} className="card dim">
          <span className="num soft">{i+2}</span>
          <span className="grow"><b>{comingName(c)}</b><small>{comingInfo(c)}</small></span><span className="lock">🔒</span></div>)}
        <p className="src">{t('sourceLine')}</p>
      </>}

      {tab === 'progress' && <Progress st={st} setSt={setSt} openLevel={(id:number)=>setLevel(id)} unlocked={unlocked} />}
      {tab === 'adhkar' && <section className="page">
        <h2>{t('adhkarTitle')}</h2>
        <TasbihCard st={st} setSt={setSt} goSettings={()=>setTab('me')} />
      </section>}
      {tab === 'me' && <Me st={st} setSt={setSt} lang={lang} changeLang={changeLang} />}

      <nav>
        <button className={tab==='home'?'on':''} onClick={()=>setTab('home')}>⌂<span>{t('home')}</span></button>
        <button className={tab==='progress'?'on':''} onClick={()=>setTab('progress')}>📊<span>{t('progressTab')}</span></button>
        <button className={tab==='adhkar'?'on':''} onClick={()=>setTab('adhkar')}>📿<span>{t('tasbihTab')}</span></button>
        <button className={tab==='me'?'on':''} onClick={()=>setTab('me')}>👤<span>{t('account')}</span></button>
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
    <div className="rowhead" style={{margin:'0 0 6px'}}><h3>{t('tasbihTitle')}</h3>
      <span>{t('todayDhikr',{n:todayTotal})}</span></div>
    <p className="dhikr">{d.text}</p>
    <p className="hint" style={{textAlign:'center'}}>{d.virtue} <br/>({d.source})</p>
    <button className="tasbih-btn" onClick={tap} aria-label={t('countAria')}>
      <b>{st.tasbih.count}</b><span>{t('tapCount',{n:st.tasbih.target})}</span></button>
    <div className="tools" style={{justifyContent:'center'}}>
      {[33,100].map(n=><button key={n} className={st.tasbih.target===n?'on':''}
        onClick={()=>setSt({...st, tasbih:{...st.tasbih, target:n, count:0}})}>{t('goalN',{n})}</button>)}
      <button onClick={()=>setSt({...st, tasbih:{...st.tasbih, count:0}})}>{t('resetCount')}</button>
      <button onClick={()=>setSt({...st, tasbih:{...st.tasbih, count:0, index:st.tasbih.index+1}})}>{t('anotherDhikr')}</button>
    </div>
    {!st.reminders.adhkarEnabled && !st.reminders.dailyEnabled &&
      <p className="hint" style={{textAlign:'center'}}>{t('enableRemindersQ')}
        <button className="linklike" onClick={goSettings}> {t('enableRemindersLink')}</button></p>}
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
    const ok = await notify(`📿 ${catLabel(d.cat, CAT_LABELS[d.cat])} — ${t('testWord')}`,
      `${d.text}\n${d.virtue} (${d.source})`, 'huffaz-test');
    if (!ok) alert(t('notifNotEnabled'));
  };
  const toggleCat = (c: DhikrCat) => set({ categories: r.categories.includes(c)
    ? r.categories.filter(x => x !== c) : [...r.categories, c] });
  return <>
    <h2>{t('reminders')}</h2>
    <div className="rembox">
      <p className="hint">{t('notifState',{s: perm==='granted' ? t('permGranted')
        : perm==='denied' ? t('permDenied')
        : perm==='unsupported' ? t('permUnsupported')
        : t('permDefault')})}</p>
      {perm !== 'granted' && perm !== 'unsupported' &&
        <button className="primary" onClick={askPerm}>{t('enableNotif')}</button>}
      {perm === 'granted' && <button className="ghost" onClick={test}>{t('testNotif')}</button>}
      {isNative() && exactOk === false && <>
        <p className="hint warn">{t('exactAlarmWarn')}</p>
        <button className="primary" onClick={openExactAlarmSettings}>{t('allowExact')}</button></>}
      <p className="hint">{t('unlockNote')}</p>

      <h3>{t('dailyReminder')}</h3>
      <label className="switch"><input type="checkbox" checked={r.dailyEnabled}
        onChange={e=>set({dailyEnabled:e.target.checked, lastDailyFired:''})}/>
        {t('dailyLabel')}</label>
      {r.dailyEnabled && <label>{t('reminderTime')}
        <input type="time" value={r.dailyTime}
          onChange={e=>set({dailyTime:e.target.value, lastDailyFired:''})}/></label>}

      <h3>{t('adhkarReminders')}</h3>
      <label className="switch"><input type="checkbox" checked={r.adhkarEnabled}
        onChange={e=>set({adhkarEnabled:e.target.checked, lastAdhkarAt:Date.now()})}/>
        {t('adhkarLabel')}</label>
      {r.adhkarEnabled && <>
        <p className="hint">{t('howOften')}</p>
        <div className="tools">
          {INTERVAL_PRESETS.map(n=><button key={n} className={r.intervalMin===n?'on':''}
            onClick={()=>set({intervalMin:n, lastAdhkarAt:Date.now()})}>
            {n<60 ? t('everyMin',{n}) : n===60 ? t('everyHour') : t('every2h')}</button>)}
        </div>
        <label>{t('customInterval')}
          <span className="inline"><input type="number" min={5} max={1440} value={custom}
            onChange={e=>setCustom(e.target.value)} placeholder={t('customPh')}/>
          <button className="ghost" onClick={()=>{ if(custom) set({intervalMin:clampInterval(+custom), lastAdhkarAt:Date.now()}); }}>
            {t('apply')}</button></span></label>
        <p className="hint">{t('currentInterval',{n:r.intervalMin})}</p>
        <div className="tools">
          {(Object.keys(CAT_LABELS) as DhikrCat[]).map(c=>
            <button key={c} className={r.categories.includes(c)?'on':''} onClick={()=>toggleCat(c)}>
              {r.categories.includes(c)?'✓ ':''}{catLabel(c, CAT_LABELS[c])}</button>)}
        </div>
        {r.categories.length===0 && <p className="hint warn">{t('pickOneCat')}</p>}
        <p className="hint">{t('adhkarCount',{n:ADHKAR.filter(d=>r.categories.includes(d.cat)).length})}</p>
      </>}

      <h3>{t('quietHours')}</h3>
      <label className="switch"><input type="checkbox" checked={r.quietEnabled}
        onChange={e=>set({quietEnabled:e.target.checked})}/>
        {t('quietLabel')}</label>
      {r.quietEnabled && <div className="inline">
        <label>{t('from')}<input type="time" value={r.quietFrom} onChange={e=>set({quietFrom:e.target.value})}/></label>
        <label>{t('to')}<input type="time" value={r.quietTo} onChange={e=>set({quietTo:e.target.value})}/></label>
      </div>}

      <p className="hint">{t('installHint')}</p>
    </div>
  </>;
}

function Progress({st, setSt, openLevel, unlocked}: any) {
  const top = [...st.profiles].sort((a,b)=>b.points-a.points).slice(0,10);
  const due = LEVELS.filter(l => st.levels[l.id]?.done &&
    (!st.levels[l.id].lastReview || (Date.now()-Date.parse(st.levels[l.id].lastReview!)) > 2*864e5));
  return <section className="page">
    <h2>{t('boardTitle')}</h2>
    {!st.name && <p className="hint">{t('writeNameHint')}</p>}
    {top.length===0 ? <p className="hint">{t('noPoints')}</p> :
      <ol className="board">{top.map((p,i)=><li key={p.name}><span>{['🥇','🥈','🥉'][i]||`${i+1}.`} {avatarById(p.avatar).symbol} {p.name}</span><b>{p.points} {t('points')}</b></li>)}</ol>}
    <p className="hint">{t('boardHint')}</p>

    <h2>{t('reviewDue')}</h2>
    {due.length===0 ? <p className="hint">{t('noReview')}</p> :
      due.slice(0,5).map(l=><button key={l.id} className="card" disabled={!unlocked(l.id)} onClick={()=>openLevel(l.id)}>
        <span className="num">{l.id}</span><span className="grow"><b>{t('reviewLevel',{n:l.id,bab:babName(l.bab)})}</b>
        <small>{t('lastReview',{d:st.levels[l.id].lastReview||'—'})}</small></span><span className="go">{t('reviewBtn')} {getLang()==='ar'?'‹':'›'}</span></button>)}

    <h2>{t('mistakesTitle')}</h2>
    {st.mistakes.length===0 ? <p className="hint">{t('noMistakes')}</p> :
      <p className="mistakes">{st.mistakes.slice(0,30).map((m:string)=><span key={m} className="miss">{m}</span>)}</p>}
    <button className="ghost" onClick={()=>setSt({...st, mistakes:[]})}>{t('clearMistakes')}</button>

    <h2>{t('badgesTitle')}</h2>
    <p className="mistakes">{[['أول مستوى','badge1'],['خمسة مستويات','badge5'],['تسميع متقن 100%','badgePerfect'],['سلسلة 3 أيام','badgeStreak'],['ختم التحفة','badgeKhatm']].map(([b,k])=>
      <span key={b} className={st.badges.includes(b)?'won':''}>{st.badges.includes(b)?'🏅':'🔒'} {t(k)}</span>)}</p>
  </section>;
}

function Me({st, setSt, lang, changeLang}: any) {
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
    setMsg(t('backupDownloaded'));
  };
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(backupCode(st));
      setMsg(t('codeCopied'));
    } catch { setRestoreText(backupCode(st));
      setMsg(t('codeCopyFail')); }
  };
  const restore = (text: string) => {
    const restored = parseBackup(text);
    if (!restored) { setMsg(t('restoreInvalid')); return; }
    if (!confirm(t('restoreConfirm'))) return;
    const merged = sanitizeSavedState(restored, fresh(), SEQUENCE) as State;
    setSt(merged); setName(merged.name || '');
    setMsg(t('restoreDone'));
  };
  return <section className="page">
    <h2>👤 {t('account')}</h2>
    <div className="profile-card">
      <span className="profile-avatar">{avatarById(st.avatar).symbol}</span>
      <span className="grow"><b>{st.name || t('student')}</b>
      <small>⭐ {st.points} {t('points')} • 🔥 {st.streak} {t('days')}</small></span>
    </div>
    <label>{t('yourName')}<input value={name} onChange={e=>setName(e.target.value)} placeholder={t('namePh')}/></label>
    <button className="primary" onClick={()=>{ saveProfile({ name: name.trim() }); setMsg(t('nameSaved')); }}>{t('saveName')}</button>

    <h3 className="me-h">{t('avatarTitle')}</h3>
    {AVATAR_GROUPS.map(g => <div key={g.id} className="avatar-group">
      <small>{groupLabel(g.id, g.label)}</small>
      <div className="avatar-row">{g.avatars.map(a =>
        <button key={a.id} aria-label={`${groupLabel(g.id, g.label)} — ${avatarLabel(a.id, a.label)}`}
          className={'avatar-pick' + (st.avatar === a.id ? ' on' : '')}
          onClick={()=>saveProfile({ avatar: a.id })}>{a.symbol}</button>)}</div>
    </div>)}

    <h3 className="me-h">{t('backupTitle')}</h3>
    <p className="hint">{t('backupHint')}</p>
    <div className="tools">
      <button onClick={downloadBackup}>{t('downloadBackup')}</button>
      <button onClick={copyCode}>{t('copyCode')}</button>
    </div>
    <label>{t('restoreFromCode')}
      <textarea rows={3} value={restoreText} onChange={e=>setRestoreText(e.target.value)}
        placeholder={t('restorePh')}/></label>
    <div className="tools">
      <button onClick={()=>restore(restoreText)}>{t('restoreCodeBtn')}</button>
      <button onClick={()=>fileRef.current?.click()}>{t('restoreFileBtn')}</button>
      <input ref={fileRef} type="file" accept=".json,application/json" hidden
        onChange={async e=>{ const f = e.target.files?.[0]; if (f) restore(await f.text()); e.target.value=''; }}/>
    </div>
    {msg && <p className="hint" role="status">{msg}</p>}

    <label className="switch"><input type="checkbox" checked={st.sound}
      onChange={e=>setSt({...st, sound:e.target.checked})}/> {t('soundLabel')}</label>
    <label>{t('dailyGoalLabel')}
      <select value={st.dailyGoal} onChange={e=>setSt({...st, dailyGoal:+e.target.value})}>
        {[1,2,3].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
    <h3 className="me-h">{t('language')}</h3>
    <div className="tools">
      <button className={lang==='ar'?'on':''} onClick={()=>changeLang('ar')}>العربية</button>
      <button className={lang==='en'?'on':''} onClick={()=>changeLang('en')}>English</button>
    </div>
    <ReminderSettingsUI st={st} setSt={setSt} />
    <p className="hint">{t('keepProgress')}</p>
    <button className="ghost danger" onClick={()=>{ if(confirm(t('resetConfirm'))) { localStorage.removeItem(KEY); location.reload(); }}}>{t('resetProgress')}</button>
    <p className="src">{t('sourceLine')}</p>
  </section>;
}

function LevelScreen({id, st, back, goNext, onDone, sound, phase, setPhase, session, onSession}: any) {
  const cp = checkpointById(id);
  const lv = cp ? { id, bab: cp.bab, abyat: ABYAT.slice(0, cp.upTo) } : LEVELS[id-1];
  const chunks = cp ? cumulativeChunks(cp.upTo)
    : [{ from: (id-1)*2+1, to: (id-1)*2+lv.abyat.length,
         text: lv.abyat.map(b=>`${b.sadr} ${b.ajuz}`).join(' '),
         abyat: lv.abyat.map(b=>`${b.sadr} ${b.ajuz}`) }];
  const saved: Session | null = session ?? null;
  const [chunkIdx, setChunkIdx] = useState(Math.min(saved?.chunkIdx ?? 0, chunks.length - 1));
  const [chunkGrades, setChunkGrades] = useState<any[]>(saved?.chunkGrades ?? []);
  const [hide, setHide] = useState(saved?.hide ?? 0); // 0 كامل،1 إخفاء كلمات،2 أوائل،3 مخفي
  const [tasmee, setTasmee] = useState<any>(saved?.tasmee ?? null);
  const [quizScore, setQuizScore] = useState(saved?.quizScore ?? 0);
  const [pronScore, setPronScore] = useState(saved?.pronScore ?? 0);
  const [tasmeeDraft, setTasmeeDraft] = useState<any>(saved?.tasmeeDraft ?? null);
  const [quizState, setQuizState] = useState<any>(saved?.quiz ?? null);
  const [pronState, setPronState] = useState<any>(saved?.pron ?? null);
  const [runKey, setRunKey] = useState(0);
  // حفظ موضع التوقف عند كل تغيير: إغلاق التطبيق أو قتله لا يعيد من البداية
  useEffect(() => {
    onSession({ levelId: id, phase, hide, chunkIdx, chunkGrades, tasmee,
      quizScore, pronScore, tasmeeDraft, quiz: quizState, pron: pronState,
      updatedAt: Date.now() });
  }, [id, phase, hide, chunkIdx, chunkGrades, tasmee, quizScore, pronScore,
      tasmeeDraft, quizState, pronState]);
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
      <div className="title"><h1>{cp ? t('cumHeader',{bab:babName(cp.bab)}) : t('levelHeader',{n:id})}</h1>
        <p>{cp ? t('cumSub',{n:cp.upTo}) : t('levelSub',{bab:babName(lv.bab)})}</p></div>
      <div className="logo">📖</div></header>

    {phase==='learn' && cp && <section className="page">
      <div className="bayt">
        <p className="verse">{t('cumDoneBab',{bab:babName(cp.bab)})}</p>
        <p className="sharh">{t('cumIntro',{n:cp.upTo,c:chunks.length,pron:cp.hasPron?t('cumIntroPron'):''})}</p>
        <div className="tools">
          <button className={playing==='all'?'on':''} onClick={()=>play('all',baytNos,1)}>
            {playing==='all'?t('stopBtn'):t('listenAll')}</button>
        </div>
      </div>
      <button className="primary big" onClick={()=>setPhase('tasmee')}>{t('startCum')}</button>
    </section>}
    {phase==='learn' && !cp && <section className="page">
      {lv.abyat.map((b,i)=><div key={i} className="bayt">
        <p className="verse">{mask(b.sadr)}<br/>{mask(b.ajuz)}</p>
        <p className="sharh">💡 {b.sharh}</p>
        <div className="tools">
          <button className={playing===`b${i}`?'on':''} onClick={()=>play(`b${i}`,[baytNos[i]],1)}>{playing===`b${i}`?t('stopBtn'):t('listenBayt')}</button>
          <button className={playing===`bs${i}`?'on':''} onClick={()=>play(`bs${i}`,[baytNos[i]],.65)}>{playing===`bs${i}`?t('stopBtn'):t('listenSlowShort')}</button>
        </div></div>)}
      <div className="tools">
        <button className={playing==='all'?'on':''} onClick={()=>play('all',baytNos,1)}>{playing==='all'?t('stopBtn'):t('listenTwo')}</button>
        <button className={playing==='slow'?'on':''} onClick={()=>play('slow',baytNos,.65)}>{playing==='slow'?t('stopBtn'):t('listenSlow')}</button>
        <button onClick={()=>setHide((hide+1)%4)}>{t('hideGradual',{s:t('hide'+hide)})}</button>
      </div>
      <p className="hint">{t('learnHint',{pron:pronTest?t('learnHintPron',{title:pronTest.title}):''})}</p>
      <button className="primary big" onClick={()=>setPhase('tasmee')}>{t('startTasmee')}</button>
    </section>}

    {phase==='tasmee' && <Tasmee key={`${runKey}-${chunkIdx}`} initial={tasmeeDraft} onState={setTasmeeDraft} expected={chunks[chunkIdx].text} abyat={chunks[chunkIdx].abyat} sound={sound}
      label={chunks.length > 1
        ? t('chunkLabel',{a:chunkIdx+1,b:chunks.length,c:chunks[chunkIdx].from,d:chunks[chunkIdx].to})
        : undefined}
      nextLabel={chunkIdx + 1 < chunks.length ? t('nextChunk') : t('toQuiz')}
      onGrade={(g:any)=>{ const all = [...chunkGrades]; all[chunkIdx] = g; setChunkGrades(all);
        const totW = all.reduce((n,x)=>n+(x?.expectedWords.length||0),0);
        const hitW = all.reduce((n,x)=>n+(x?.hit.filter(Boolean).length||0),0);
        setTasmee({ score: totW ? Math.round(hitW/totW*100) : 0,
          mistakes: [...new Set(all.flatMap(x=>x?.mistakes||[]))] }); }}
      next={()=>{ if (chunkIdx + 1 < chunks.length) setChunkIdx(chunkIdx + 1);
                 else setPhase('quiz'); }} />}

    {phase==='quiz' && <Quiz key={runKey} id={id} sound={sound}
      questions={quizState?.questions ?? (cp ? makeCumulativeQuiz(cp.upTo, Math.floor(Math.random()*1000)) : undefined)}
      initial={quizState} onState={setQuizState} onFinish={(score:number)=>{
      setQuizScore(score);
      if (score >= PASS && pronTest) { onDone(tasmee?.score ?? 0, score, 0, tasmee?.mistakes ?? []); setPhase('pron'); }
      else { onDone(tasmee?.score ?? 0, score, pronTest ? 0 : 100, tasmee?.mistakes ?? []); setPhase('result'); } }} />}

    {phase==='pron' && pronTest && <PronTestScreen key={runKey} test={pronTest} sound={sound} initial={pronState} onState={setPronState}
      onFinish={(score:number)=>{ setPronScore(score);
        onDone(tasmee?.score ?? 0, quizScore, score, tasmee?.mistakes ?? []); setPhase('result'); }} />}

    {phase==='result' && <section className="page center">
      <h2>{(tasmee?.score ?? 0)>=PASS && quizScore>=PASS && (!pronTest || pronScore>=100) ? t('resultWin') : t('resultRetry')}</h2>
      <p className="bigscore" dangerouslySetInnerHTML={{__html:t('resultScores',{a:(tasmee?.score ?? 0),am:(tasmee?.score ?? 0)>=PASS?'✓':'✗',b:quizScore,bm:quizScore>=PASS?'✓':'✗'})}}/>
      {pronTest && <p className="bigscore">{t('resultPron',{a:pronScore,m:pronScore>=100?'✓':t('must100')})}</p>}
      <p>{'★'.repeat(starsFor((tasmee?.score ?? 0),quizScore))}{'☆'.repeat(3-starsFor((tasmee?.score ?? 0),quizScore))}
         &nbsp; {t('maxPoints',{n:levelPoints((tasmee?.score ?? 0),quizScore)})}</p>
      {(tasmee?.mistakes ?? []).length>0 && <><h3>{t('reviewWords')}</h3>
        <p className="mistakes">{(tasmee?.mistakes ?? []).map((m:string)=><span key={m} className="miss">{m}</span>)}</p></>}
      {(tasmee?.score ?? 0)>=PASS && quizScore>=PASS && (!pronTest || pronScore>=100) && SEQUENCE.indexOf(id) < SEQUENCE.length - 1 &&
        <button className="primary big" onClick={goNext}>{t('nextLevel')} {getLang()==='ar'?'‹':'›'}</button>}
      {(tasmee?.score ?? 0)>=PASS && quizScore>=PASS && (!pronTest || pronScore>=100) && SEQUENCE.indexOf(id) >= SEQUENCE.length - 1 &&
        <p className="hint">{t('khatm')}</p>}
      <button className={(tasmee?.score ?? 0)>=PASS && quizScore>=PASS && (!pronTest || pronScore>=100) && SEQUENCE.indexOf(id) < SEQUENCE.length - 1 ? 'ghost' : 'primary big'}
        onClick={()=>{ onSession(null); back(); }}>{t('backLevels')}</button>
      <button className="ghost" onClick={()=>{setTasmee(null); setQuizScore(0); setPronScore(0);
        setChunkIdx(0); setChunkGrades([]); setTasmeeDraft(null); setQuizState(null); setPronState(null);
        setRunKey(k=>k+1); setPhase('learn');}}>{t('redoLevel')}</button>
    </section>}
  </div>;
}

function Tasmee({expected, abyat, onGrade, next, sound, label, nextLabel, initial, onState}: any) {
  // ثلاث طرق: تسجيل دون إنترنت (تسمع نفسك وتقارن)، كتابة من الذاكرة بتصحيح
  // تلقائي دون إنترنت، وتصحيح صوتي تلقائي (يحتاج إنترنت غالباً في Chrome).
  const [mode, setMode] = useState<'record'|'type'|'voice'>(
    ['record','type','voice'].includes(initial?.mode) ? initial.mode : (isNative() ? 'voice' : 'record'));
  const [said, setSaid] = useState(initial?.said ?? ''); const [listening, setListening] = useState(false);
  const [grade, setGrade] = useState<any>(initial?.grade ?? null); const recRef = useRef<any>(null);
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  // تسجيل الصوت دون إنترنت
  const [recording, setRecording] = useState(false);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [recErr, setRecErr] = useState(''); const [micDenied, setMicDenied] = useState(false);
  const nativeStopRef = useRef<null | (() => Promise<string>)>(null);
  const mrRef = useRef<any>(null); const chunksRef = useRef<Blob[]>([]);
  const [missed, setMissed] = useState<Set<number>>(new Set(initial?.missed ?? []));
  const [revealed, setRevealed] = useState(!!initial?.revealed);
  useEffect(() => { onState?.({ mode, said, missed: [...missed], revealed, grade }); },
    [mode, said, missed, revealed, grade]);
  const expWords = expected.split(/\s+/).filter(Boolean);
  const baytTexts: string[] = (abyat && abyat.length) ? abyat : [expected];
  const baytCounts = baytTexts.map((b: string) => b.split(/\s+/).filter(Boolean).length);
  const [starting, setStarting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  // توزيع كلمات التسميع على صناديق الأبيات، وما زاد عن أبيات المستوى يُهمل
  const saidByBayt = (text: string) => {
    // عرض محاذى: كل كلمة مسموعة في مكانها من البيت ولو اندمجت أو انفصلت خطأً
    const { slots } = alignSaid(expected, text);
    const out: string[] = []; let at = 0;
    for (const c of baytCounts) { out.push(slots.slice(at, at + c).filter(Boolean).join(' ')); at += c; }
    return out;
  };
  const autoRef = useRef(false); const silenceRef = useRef<any>(null);
  const gradeWith = (text: string) => { const g = gradeTasmee(expected, text);
    setGrade(g); onGrade(g); beep(g.score>=PASS?'good':'bad', sound); };
  const startRec = async () => {
    setRecErr(''); setMicDenied(false); setGrade(null); setRevealed(false); setMissed(new Set());
    autoRef.current = false; setClipUrl(null);
    if (isNative()) {
      // داخل التطبيق: مسجّل أندرويد الأصلي مباشرة، لا مايك المتصفح (WebView)
      try {
        if (!(await ensureMicPermission())) { setMicDenied(true); setRecErr(t('micDeniedApp')); return; }
        let heard = false, lastLoud = Date.now();
        nativeStopRef.current = await nativeRecordStart((level) => {
          if (level > 0.03) { heard = true; lastLoud = Date.now(); }
          else if (heard && Date.now() - lastLoud > 3500 && !autoRef.current) {
            autoRef.current = true; setRevealed(true); stopRec();
          }
        });
        setRecording(true);
      } catch (e) {
        if (voskErrorKind(e) === 'mic') { setMicDenied(true); setRecErr(t('micDeniedApp')); }
        else setRecErr(t('micFailNative'));
      }
      return;
    }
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
    } catch { setRecErr(t('micFail')); }
  };
  const stopRec = async () => {
    if (nativeStopRef.current) {
      const f = nativeStopRef.current; nativeStopRef.current = null;
      try { const wav = await f();
        const bin = atob(wav); const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        setClipUrl(URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })));
      } catch { setRecErr(t('micFailNative')); }
      setRecording(false); return;
    }
    try { mrRef.current?.stop(); } catch { setRecording(false); } };
  const selfGrade = () => {
    const hit = expWords.map((_: string, i: number) => !missed.has(i));
    const g = { score: Math.round(hit.filter(Boolean).length / expWords.length * 100), hit,
      expectedWords: expWords, mistakes: expWords.filter((_: string, i: number) => missed.has(i)) };
    setGrade(g); onGrade(g); beep(g.score >= PASS ? 'good' : 'bad', sound);
  };
  const voskStopRef = useRef<null | (() => Promise<{text:string}>)>(null);
  const start = async () => {
    if (isNative()) {
      setSaid(''); setGrade(null); setRecErr(''); setMicDenied(false);
      if (!(await ensureMicPermission())) { setMicDenied(true); setRecErr(t('micDeniedApp')); return; }
      setListening(true); setStarting(true);
      autoRef.current = false; let lastText = '';
      const finishAuto = async () => { if (autoRef.current) return; autoRef.current = true;
        clearTimeout(silenceRef.current);
        const f = voskStopRef.current; voskStopRef.current = null;
        let text = lastText;
        if (f) { try { const r = await f(); if (r.text.trim()) text = r.text.trim(); } catch { /* */ } }
        setListening(false); setSaid(text); gradeWith(text); };
      try {
        voskStopRef.current = await voskStart(norm(expected).split(' ').filter(Boolean), (t, level, isFinal) => {
          if (typeof level === 'number') setMicLevel(level);
          if (!t.trim()) return;
          // التسميع مقتصر على أبيات المستوى: ما زاد عنها لا يُحتسب ولا يُعرض
          const capped = t.split(/\s+/).filter(Boolean).slice(0, expWords.length).join(' ');
          lastText = capped; setSaid(capped);
          clearTimeout(silenceRef.current);
          // اكتملت أبيات المستوى: إيقاف فوري والانتقال للنتيجة
          if (isFinal || tasmeeComplete(expected, capped)) finishAuto();
          else if (gradeTasmee(expected, capped).hit.slice(-1)[0])
            silenceRef.current = setTimeout(finishAuto, 1500);
          else if (gradeTasmee(expected, capped).score >= PASS)
            silenceRef.current = setTimeout(finishAuto, 6000);
        });
        setStarting(false);
      } catch (e) { setListening(false); setStarting(false);
        const k = voskErrorKind(e);
        if (k === 'mic') setMicDenied(true);
        setRecErr(t(k === 'mic' ? 'micDeniedApp' : k === 'model' ? 'srModelFail' : 'srEngineFail')); }
      return;
    }
    if (!SR) { setMode('type'); return; }
    const rec = new SR(); rec.lang='ar-SA'; rec.interimResults=true; rec.continuous=true;
    let final = '';
    rec.onresult = (e:any)=>{ let interim=''; for (const r of e.results) (r.isFinal? final+=r[0].transcript+' ' : interim+=r[0].transcript);
      const capped = (final+interim).trim().split(/\s+/).filter(Boolean).slice(0, expWords.length).join(' ');
      setSaid(capped);
      if (tasmeeComplete(expected, capped)) { try { rec.stop(); } catch { /* */ } setListening(false); gradeWith(capped); } };
    rec.onend = ()=>setListening(false);
    rec.onerror = ()=>{ setListening(false);
      setRecErr(t('srFail')); };
    recRef.current = rec; setSaid(''); setGrade(null); setRecErr(''); setListening(true); rec.start();
  };
  const stop = async () => {
    if (isNative() && voskStopRef.current) {
      const stopFn = voskStopRef.current; voskStopRef.current = null;
      try { const r = await stopFn(); if (r.text.trim()) setSaid(r.text.trim()); } catch { /* */ }
      setListening(false); return;
    }
    recRef.current?.stop(); setListening(false); };
  const check = () => gradeWith(said);
  return <section className="page">
    <h2>{t('tasmeeTitle')}{label ? ` — ${label}` : ''}</h2>
    <p className="hint">{t('tasmeeHint')}</p>
    <div className="tools">
      <button className={mode==='record'?'on':''} onClick={()=>setMode('record')}>{t('modeRecord')}</button>
      <button className={mode==='type'?'on':''} onClick={()=>setMode('type')}>{t('modeType')}</button>
      <button className={mode==='voice'?'on':''} onClick={()=>setMode('voice')}>{t('modeVoice')}</button>
    </div>
    {recErr && <p className="hint warn">{recErr}</p>}
    {micDenied && isNative() && <button className="primary big" onClick={()=>openMicSettings()}>{t('openMicSettings')}</button>}
    {mode==='record' && <>
      {!recording ? <button className="primary big" onClick={startRec}>{t('startRecord')}</button>
                  : <button className="primary big stop" onClick={stopRec}>{t('stopRecord')}</button>}
      {clipUrl && !recording && <div className="grade">
        <h3>{t('listenCompare')}</h3>
        <audio controls src={clipUrl} style={{width:'100%'}} />
        {!revealed ? <button className="primary big" onClick={()=>setRevealed(true)}>{t('showAbyat')}</button>
        : <>
          <p className="hint">{t('tapMissed')}</p>
          <p className="diff">{expWords.map((w: string, i: number) =>
            <button key={i} className={'wordchip ' + (missed.has(i) ? 'miss' : 'ok')}
              onClick={() => { const m = new Set(missed); m.has(i) ? m.delete(i) : m.add(i); setMissed(m); }}>{w}</button>)}</p>
          <button className="primary big" onClick={selfGrade}>{t('calcResult')}</button>
        </>}
      </div>}
    </>}
    {mode==='voice' && <>
      {!isNative() && !SR && <p className="hint warn">{t('useRecordType')}</p>}
      {isNative() && !listening && !said && <p className="hint">{t('speakClearly')}</p>}
      {!listening ? <button className="primary big" onClick={start} disabled={!isNative() && !SR}>{t('startTasmee')}</button>
                  : <button className="primary big stop" onClick={stop} disabled={starting}>{starting ? t('tasmeeLoading') : t('stopDone')}</button>}
      {listening && !starting && <div className="miclevel"><span>{micLevel > 0.04 ? t('hearingYou') : t('micListening')}</span><span className="track"><i style={{width: Math.min(100, Math.round(micLevel*220))+'%'}}/></span></div>}
      {saidByBayt(said).map((txt: string, bi: number) =>
        <div key={bi} className="baytbox">
          <p className="kind">{baytTexts.length > 2 ? t('baytNumBox', { n: bi + 1 }) : t(baytTexts.length > 1 ? (bi === 0 ? 'firstBaytBox' : 'secondBaytBox') : 'baytBox')}</p>
          <p className="said">{txt || t('yourWordsHere')}</p>
        </div>)}
      <button className="primary big" disabled={!said.trim() || listening} onClick={check}>{t('reviewMyTasmee')}</button>
    </>}
    {mode==='type' && <>
      <textarea rows={4} value={said} onChange={e=>setSaid(e.target.value)} placeholder={t('typePh')}/>
      <button className="primary big" disabled={!said.trim()} onClick={check}>{t('reviewMyTasmee')}</button>
    </>}
    {grade && <div className="grade">
      <h3>{t('yourScore',{n:grade.score,m:grade.score>=PASS?t('passed'):t('need70')})}</h3>
      {(() => { const disp = expWords.length === grade.expectedWords.length ? expWords : grade.expectedWords;
        let at = 0;
        return baytCounts.map((c: number, bi: number) => { const from = at; at += c;
          return <div key={bi} className="baytbox">
            <p className="kind">{baytTexts.length > 2 ? t('baytNumBox', { n: bi + 1 }) : t(baytTexts.length > 1 ? (bi === 0 ? 'firstBaytBox' : 'secondBaytBox') : 'baytBox')}</p>
            <p className="said diff">{disp.slice(from, from + c).map((w: string, k: number) =>
              <span key={k} className={grade.hit[from + k] ? 'ok' : 'miss'}>{w} </span>)}</p>
          </div>; }); })()}
      <p className="hint">{t('redWords')}{grade.score>=PASS?t('redOk'):t('redRetry')}</p>
      {grade.score>=PASS
        ? <button className="primary big" onClick={next}>{nextLabel || t('toMixedQuiz')}</button>
        : <><button className="primary big" disabled>{t('locked70')}</button>
            <button className="ghost" onClick={()=>{setGrade(null); setSaid(''); setClipUrl(null);
              setRevealed(false); setMissed(new Set()); autoRef.current=false;}}>{t('tasmeeAgain')}</button></>}
    </div>}
  </section>;
}


function PronTestScreen({test, onFinish, sound, initial, onState}: any) {
  // الاختبار الثالث: نطق كلمات قرآنية على حكم المستوى، كلمة كلمة.
  // لا انتقال للمستوى التالي إلا بـ100%: الكلمة الخاطئة تُعاد حتى تصح.
  const [mode, setMode] = useState<'voice'|'record'>(isNative() ? 'voice' : 'record');
  const [i, setI] = useState<number>(Math.min(initial?.i ?? 0, test.words.length - 1));
  const [state, setState] = useState<('pending'|'right'|'wrong')[]>(
    test.words.map((_: any, k: number) => ['right','wrong'].includes(initial?.state?.[k]) ? initial.state[k] : 'pending'));
  const [attempts, setAttempts] = useState<number>(initial?.attempts ?? 0);
  const [listening, setListening] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [said, setSaid] = useState('');
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState(''); const [micDenied, setMicDenied] = useState(false);
  const nativeStopRef = useRef<null | (() => Promise<string>)>(null);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [stage, setStage] = useState<'pron'|'hukm'|'why'>(
    ['pron','hukm','why'].includes(initial?.stage) ? initial.stage : 'pron');
  const [pickedOpt, setPickedOpt] = useState<string | null>(initial?.pickedOpt ?? null);
  useEffect(() => { onState?.({ i, state, attempts, stage, pickedOpt }); },
    [i, state, attempts, stage, pickedOpt]);
  const stopRef = useRef<null | (() => Promise<any>)>(null);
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

  // التقاط PCM في الويب لتحليل الغنة/الإخفاء/المد على الجهاز نفسه دون إنترنت
  const captureRef = useRef<any>(null);
  const finishedRef = useRef(false);
  const stableRef = useRef<any>(null);
  const startCapture = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const chunks: Float32Array[] = [];
      proc.onaudioprocess = (e: any) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      src.connect(proc); proc.connect(ctx.destination);
      captureRef.current = { stream, ctx, proc, chunks, sr: ctx.sampleRate };
    } catch { captureRef.current = null; }
  };
  const stopCapture = (): { pcm: Float32Array; sr: number } | null => {
    const c = captureRef.current; captureRef.current = null;
    if (!c) return null;
    try { c.proc.disconnect(); c.stream.getTracks().forEach((t: any) => t.stop()); c.ctx.close(); } catch { /* */ }
    const len = c.chunks.reduce((n: number, x: Float32Array) => n + x.length, 0);
    const pcm = new Float32Array(len); let o = 0;
    for (const x of c.chunks) { pcm.set(x, o); o += x.length; }
    return len ? { pcm, sr: c.sr } : null;
  };
  // الحكم النهائي: الكلمة صحيحة نصاً + الحكم صحيح صوتاً (غنة/إخفاء/مد)
  const finishVoice = (text: string, audio: { pcm: Float32Array; sr: number } | null) => {
    if (finishedRef.current) return; finishedRef.current = true;
    clearTimeout(stableRef.current);
    setListening(false);
    if (text.trim()) setSaid(text.trim());
    if (!checkPron(word, text)) {
      if (gradeTasmee(word.say || word.text, text).score < 40) setErr(t('pronRetry'));
      else { mark(false); setErr(t('pronWrong')); }
      return;
    }
    // تدقيق الحكم على نفس تسجيل Whisper: غنة/إخفاء/إظهار/إدغام/إقلاب/مد.
    // إن لم يصل الصوت للتحليل لا نُنجح حكماً قابلاً للقياس دون تدقيق.
    if (!audio && pronKind(`${test.title} ${word.tag}`) !== 'other') {
      setErr(t('acousticUnclear')); return;
    }
    if (audio) {
      const a = analyzePronunciation(audio.pcm, audio.sr, `${test.title} ${word.tag}`, word.say || word.text);
      if (a.verdict === 'wrong') {
        mark(false);
        setErr(t(a.detail === 'ghunna-missing' ? 'ghunnaMissing'
          : a.detail === 'ghunna-extra' ? 'ghunnaExtra'
          : a.detail === 'ikhfa-clear' ? 'ikhfaClear'
          : a.detail === 'madd-short' ? 'maddShort' : 'maddLong',
          { n: a.maddHarakat }));
        return;
      }
      if (a.verdict === 'uncertain') { setErr(t('acousticUnclear')); return; }
    }
    mark(true);
  };

  const startVoice = async () => {
    setErr(''); setMicDenied(false); setSaid(''); finishedRef.current = false;
    if (isNative()) {
      if (!(await ensureMicPermission())) { setMicDenied(true); setErr(t('micDeniedApp')); return; }
      setListening(true);
      try {
        let last = '';
        const stopAndFinish = async (stopFn: any) => {
          if (stopRef.current !== stopFn) return;
          stopRef.current = null;
          let audio = null, text = last;
          try { const r = await stopFn();
            if (r.text.trim()) text = r.text.trim();
            if (r.pcm) audio = { pcm: pcmFromBase64(r.pcm), sr: r.sampleRate || 16000 };
          } catch { /* */ }
          finishVoice(text, audio);
        };
        const stopFn = await voskStart([...norm(word.say || word.text).split(' ').filter(Boolean), ...wrongHukmForms(word).flatMap(f => f.split(' '))], (t, level, isFinal) => {
          if (typeof level === 'number') setMicLevel(level);
          if (!t.trim()) return;
          last = t; setSaid(t);
          if (isFinal) { stopAndFinish(stopFn); return; }
          if (checkPron(word, t)) {
            // ننتظر استقرار الصوت قليلاً حتى تكتمل الغنة/المد قبل القياس
            clearTimeout(stableRef.current);
            stableRef.current = setTimeout(() => stopAndFinish(stopFn), 700);
          }
        }, norm(word.say || word.text));
        stopRef.current = stopFn;
        setTimeout(() => stopAndFinish(stopFn), 12000);
      } catch (e) { setListening(false);
        const k = voskErrorKind(e);
        if (k === 'mic') setMicDenied(true);
        setErr(t(k === 'mic' ? 'micDeniedApp' : k === 'model' ? 'srModelFail' : 'srEngineFail')); }
      return;
    }
    if (!SR) { setErr(t('useRecordType')); return; }
    await startCapture();
    const rec = new SR(); rec.lang = 'ar-SA'; rec.interimResults = true; rec.continuous = false;
    let final = '';
    rec.onresult = (e: any) => { let interim = '';
      for (const r of e.results) (r.isFinal ? final += r[0].transcript + ' ' : interim += r[0].transcript);
      const text = (final + interim).trim(); setSaid(text);
      if (checkPron(word, text)) {
        clearTimeout(stableRef.current);
        stableRef.current = setTimeout(() => {
          try { rec.stop(); } catch { /* */ }
          finishVoice(text, stopCapture());
        }, 700);
      } };
    rec.onend = () => { if (!finishedRef.current && final.trim()) finishVoice(final.trim(), stopCapture());
      else { stopCapture(); setListening(false); } };
    rec.onerror = () => { stopCapture(); setListening(false);
      if (!finishedRef.current) setErr(t('pronSrFail')); };
    stopRef.current = async () => { try { rec.stop(); } catch { /* */ }
      return { text: final.trim(), audio: stopCapture() }; };
    setListening(true); rec.start();
  };
  const stopVoice = async () => {
    const f = stopRef.current; stopRef.current = null;
    let text = said, audio: any = null;
    if (f) { try { const r = await f();
      if (r?.text?.trim()) text = r.text.trim();
      if (r?.pcm) audio = { pcm: pcmFromBase64(r.pcm), sr: r.sampleRate || 16000 };
      if (r?.audio) audio = r.audio;
    } catch { /* */ } }
    finishVoice(text, audio);
  };

  const startRec = async () => {
    setErr(''); setMicDenied(false); setClipUrl(null);
    if (isNative()) {
      try {
        if (!(await ensureMicPermission())) { setMicDenied(true); setErr(t('micDeniedApp')); return; }
        nativeStopRef.current = await nativeRecordStart(() => {});
        setRecording(true);
      } catch (e) {
        if (voskErrorKind(e) === 'mic') { setMicDenied(true); setErr(t('micDeniedApp')); }
        else setErr(t('pronRecMicFail'));
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream); chunksRef.current = [];
      mr.ondataavailable = (e: any) => { if (e.data.size) chunksRef.current.push(e.data); };
      mr.onstop = () => { stream.getTracks().forEach(t => t.stop());
        setClipUrl(URL.createObjectURL(new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' })));
        setRecording(false); };
      mrRef.current = mr; mr.start(); setRecording(true);
    } catch { setErr(t('pronRecMicFail')); }
  };
  const stopRec = async () => {
    if (nativeStopRef.current) {
      const f = nativeStopRef.current; nativeStopRef.current = null;
      try { const wav = await f();
        const bin = atob(wav); const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        setClipUrl(URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })));
      } catch { setErr(t('pronRecMicFail')); }
      setRecording(false); return;
    }
    try { mrRef.current?.stop(); } catch { setRecording(false); } };

  return <section className="page">
    <h2>{t('pronTitle',{title:test.title})}</h2>
    <p className="hint" dangerouslySetInnerHTML={{__html:t('pronHint',{extra:test.words[0]?.hukm?t('pronHintExtra'):''})}}/>
    {test.note && <p className="hint warn">{getLang()==='en' ? t('maddNote') : test.note}</p>}
    <div className="bar"><i style={{width:(rightCount/test.words.length*100)+'%'}}/></div>
    <p className="kind">{t('pronProgress',{a:rightCount,b:test.words.length,c:attempts})}</p>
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
        <h3>{stage === 'hukm' ? t('hukmQ') : t('whyQ')}</h3>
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
              {stage === 'hukm' ? t('correctWhy') : t('correctNext')}</button>
          : <button className="primary big" onClick={() => setPickedOpt(null)}>
              {t('wrongRetry100')}</button>)}
      </div>}
      {stage === 'pron' && <div className="tools">
        <button className={mode==='voice'?'on':''} onClick={()=>setMode('voice')}>
          {t('modePronVoice')}</button>
        <button className={mode==='record'?'on':''} onClick={()=>setMode('record')}>{t('modePronRecord')}</button>
      </div>}
      {err && <p className="hint errred">{err}</p>}
      {micDenied && isNative() && <button className="primary big" onClick={()=>openMicSettings()}>{t('openMicSettings')}</button>}
      {stage==='pron' && mode==='voice' && <>
        {!listening ? <button className="primary big" onClick={startVoice}>{t('pronounceWord')}</button>
                    : <button className="primary big stop" onClick={stopVoice}>{t('doneReviewPron')}</button>}
        {listening && <div className="miclevel"><span>{micLevel > 0.04 ? t('hearingYou') : t('micListening')}</span><span className="track"><i style={{width: Math.min(100, Math.round(micLevel*220))+'%'}}/></span></div>}
        <p className={"said" + (state[i]==='wrong' ? ' wrong' : '')}>{said || t('pronHere')}</p>
        {state[i]==='wrong' && <p className="hint errred">{t('notYetRight')}</p>}
      </>}
      {stage==='pron' && mode==='record' && <>
        {!recording ? <button className="primary big" onClick={startRec}>{t('recordPron')}</button>
                    : <button className="primary big stop" onClick={stopRec}>{t('stopRecording')}</button>}
        {clipUrl && !recording && <div className="grade">
          <audio controls src={clipUrl} style={{width:'100%'}} />
          <p className="hint">{t('selfCheckPron')}</p>
          <div className="tools">
            <button className="primary" onClick={()=>mark(true)}>{t('saidRight')}</button>
            <button className="ghost" onClick={()=>mark(false)}>{t('saidWrong')}</button>
          </div>
        </div>}
      </>}
    </>}
    {doneAll && <div className="grade center">
      <h3>{t('pronPerfect')}</h3>
      <p className="hint">{t('pronAllRight',{title:test.title,extra:attempts > test.words.length ? t('pronAttempts',{n:attempts}) : t('pronFirstTry')})}</p>
      <button className="primary big" onClick={()=>onFinish(100)}>{t('toResultNext')} {getLang()==='ar'?'‹':'›'}</button>
    </div>}
  </section>;
}

function Quiz({id, onFinish, sound, questions, initial, onState}: any) {
  const [attempt] = useState(()=>Math.floor(Math.random()*1000));
  const qs = useMemo(()=>questions ?? makeQuiz(id, attempt), [id, attempt, questions]);
  const [i, setI] = useState<number>(Math.min(initial?.i ?? 0, qs.length - 1));
  const [picked, setPicked] = useState<string|null>(initial?.picked ?? null);
  const [right, setRight] = useState<number>(initial?.right ?? 0);
  useEffect(() => { onState?.({ questions: qs, i, picked, right }); }, [qs, i, picked, right]);
  const q: Q = qs[i];
  const pick = (o: string) => { if (picked) return; setPicked(o);
    const ok = o===q.answer; if (ok) setRight(right+1); beep(ok?'good':'bad', sound); };
  const nextQ = () => { setPicked(null);
    if (i+1 >= qs.length) onFinish(Math.round(right/qs.length*100)); else setI(i+1); };
  return <section className="page">
    <h2>{t('quizTitle',{a:i+1,b:qs.length})}</h2>
    <div className="bar"><i style={{width:(i/qs.length*100)+'%'}}/></div>
    <p className="kind">{q.kind}</p><p className="prompt">{q.prompt}</p>
    {q.options.map(o=><button key={o} disabled={!!picked}
      className={'opt'+(picked? o===q.answer?' right': o===picked?' wrong':'':'')}
      onClick={()=>pick(o)}>{o}</button>)}
    {picked && <><p className="hint">{picked===q.answer?t('quizRight'):t('quizWrong')}{q.explain}</p>
      <button className="primary big" onClick={nextQ}>{i+1>=qs.length?t('quizResult'):t('nextQuestion')}</button></>}
  </section>;
}
export { ABYAT };
