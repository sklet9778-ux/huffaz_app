import { useEffect, useMemo, useRef, useState } from 'react';
import { ABYAT, COMING, LEVELS, SOURCE } from './data';
import { gradeTasmee, levelPoints, makeQuiz, PASS, starsFor, type Q } from './logic';

interface LevelState { tasmee: number; quiz: number; done: boolean; lastReview?: string }
interface Profile { name: string; points: number }
interface State {
  name: string; levels: Record<number, LevelState>; points: number;
  streak: number; lastDay: string; mistakes: string[]; sound: boolean;
  profiles: Profile[]; badges: string[]; dailyGoal: number; todayCount: number; today: string;
}
const KEY = 'huffaz-v1';
const todayStr = () => new Date().toISOString().slice(0, 10);
const fresh = (): State => ({ name: '', levels: {}, points: 0, streak: 0, lastDay: '', mistakes: [],
  sound: true, profiles: [], badges: [], dailyGoal: 1, todayCount: 0, today: todayStr() });
const load = (): State => { try { return { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return fresh(); } };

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
const speak = (text: string, rate = .85) => {
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ar-SA'; u.rate = rate; speechSynthesis.speak(u); } catch { /* */ }
};

export default function App() {
  const [st, setSt] = useState<State>(load);
  const [tab, setTab] = useState<'home'|'progress'|'me'>('home');
  const [level, setLevel] = useState<number | null>(null);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(st)); }, [st]);
  const doneCount = LEVELS.filter(l => st.levels[l.id]?.done).length;
  const pct = Math.round(doneCount / LEVELS.length * 100);
  const current = LEVELS.find(l => !st.levels[l.id]?.done)?.id ?? LEVELS.length;
  const unlocked = (id: number) => id === 1 || !!st.levels[id-1]?.done;

  const saveResult = (id: number, tasmee: number, quiz: number, mistakes: string[]) => {
    setSt(prev => {
      const old = prev.levels[id]; const done = tasmee >= PASS && quiz >= PASS;
      const best = { tasmee: Math.max(old?.tasmee ?? 0, tasmee), quiz: Math.max(old?.quiz ?? 0, quiz),
                     done: (old?.done ?? false) || done, lastReview: todayStr() };
      const gained = Math.max(0, levelPoints(best.tasmee, best.quiz) - levelPoints(old?.tasmee ?? 0, old?.quiz ?? 0));
      const points = prev.points + gained;
      const t = todayStr();
      const streak = prev.lastDay === t ? prev.streak
        : prev.lastDay === new Date(Date.now()-864e5).toISOString().slice(0,10) ? prev.streak+1 : 1;
      const badges = [...prev.badges];
      const add = (b: string, cond: boolean) => { if (cond && !badges.includes(b)) badges.push(b); };
      add('أول مستوى', done); add('خمسة مستويات', LEVELS.filter(l=>l.id===id?best.done:prev.levels[l.id]?.done).length>=5);
      add('تسميع متقن 100%', tasmee>=100); add('سلسلة 3 أيام', streak>=3); add('ختم التحفة', done && id===LEVELS.length);
      const profiles = [...prev.profiles];
      if (prev.name) { const p = profiles.find(p=>p.name===prev.name);
        if (p) p.points = points; else profiles.push({name: prev.name, points}); }
      return { ...prev, levels: { ...prev.levels, [id]: best }, points, streak, lastDay: t, badges, profiles,
        mistakes: [...new Set([...mistakes, ...prev.mistakes])].slice(0, 60),
        todayCount: prev.today === t ? prev.todayCount + (done && !old?.done ? 1 : 0) : (done ? 1 : 0), today: t };
    });
  };

  if (level) return <LevelScreen id={level} st={st} back={() => setLevel(null)}
    onDone={(t:number,q:number,m:string[])=>saveResult(level,t,q,m)} sound={st.sound} />;

  return (
    <div className="app">
      <header>
        <button className="gear" aria-label="الإعدادات" onClick={()=>setTab('me')}>⚙</button>
        <div className="title"><h1>حُفَّاظ المُتون</h1><p>احفظ المتون خطوة بخطوة</p></div>
        <div className="logo">📖</div>
      </header>

      {tab === 'home' && <>
        <section className="hero">
          <div className="ring" style={{'--p': pct} as any}><b>{pct}%</b><span>أنجزت</span></div>
          <div><small>تقدّمك الكلي في تحفة الأطفال</small>
            <h2>{doneCount} من {LEVELS.length} مستوى</h2>
            <p>{doneCount===0 ? 'ابدأ بالمستوى الأول، بيتين فقط اليوم 🌱' : 'استمر، أنت على الطريق الصحيح'}</p>
            <p className="chips">⭐ {st.points} نقطة &nbsp; 🔥 {st.streak} يوم &nbsp; 🎯 هدف اليوم: {st.today===todayStr()?st.todayCount:0}/{st.dailyGoal}</p>
          </div>
          <div className="bar"><i style={{width: pct+'%'}}/></div>
        </section>

        <div className="rowhead"><h3>متن تحفة الأطفال</h3><span>{LEVELS.length} مستوى • كل مستوى بيتان</span></div>
        {LEVELS.map(l => {
          const s = st.levels[l.id]; const open = unlocked(l.id); const isCur = l.id === current && open;
          return <button key={l.id} className={'card'+(isCur?' cur':'')} disabled={!open}
            onClick={()=>{beep('tap',st.sound); setLevel(l.id);}}>
            <span className="num">{l.id}</span>
            <span className="grow"><b>المستوى {l.id} — {l.bab}</b>
              <small>البيتان {(l.id-1)*2+1}–{(l.id-1)*2+l.abyat.length} • تسميع + اختبار، النجاح 70% في كلٍّ منهما
              {s ? ` • تسميع ${s.tasmee}% • اختبار ${s.quiz}% ${'★'.repeat(starsFor(s.tasmee,s.quiz))}` : ''}</small></span>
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
      {tab === 'me' && <Me st={st} setSt={setSt} />}

      <nav>
        <button className={tab==='home'?'on':''} onClick={()=>setTab('home')}>⌂<span>الرئيسية</span></button>
        <button className={tab==='progress'?'on':''} onClick={()=>setTab('progress')}>📊<span>تقدّمي</span></button>
        <button className={tab==='me'?'on':''} onClick={()=>setTab('me')}>👤<span>حسابي</span></button>
      </nav>
    </div>
  );
}

function Progress({st, setSt, openLevel, unlocked}: any) {
  const top = [...st.profiles].sort((a,b)=>b.points-a.points).slice(0,10);
  const due = LEVELS.filter(l => st.levels[l.id]?.done &&
    (!st.levels[l.id].lastReview || (Date.now()-Date.parse(st.levels[l.id].lastReview!)) > 2*864e5));
  return <section className="page">
    <h2>🏆 لوحة التقدم — أعلى 10</h2>
    {!st.name && <p className="hint">اكتب اسمك في «حسابي» عشان تظهر نقاطك في اللوحة.</p>}
    {top.length===0 ? <p className="hint">لسه ما في نقاط مسجلة — أكمل أول مستوى وابدأ اللوحة بنفسك 🤍</p> :
      <ol className="board">{top.map((p,i)=><li key={p.name}><span>{['🥇','🥈','🥉'][i]||`${i+1}.`} {p.name}</span><b>{p.points} نقطة</b></li>)}</ol>}
    <p className="hint">اللوحة حالياً محفوظة في هذا الجهاز (لك ولمن يشاركك الجهاز). الترتيب العام بين كل الطلاب يحتاج خادماً وقاعدة بيانات، ويُضاف لاحقاً — ما بنختلق أسماء وهمية.</p>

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
  return <section className="page">
    <h2>👤 حسابي</h2>
    <label>اسمك (يظهر في لوحة التقدم)<input value={name} onChange={e=>setName(e.target.value)} placeholder="مثال: أمّ أوّاب"/></label>
    <button className="primary" onClick={()=>setSt({...st, name: name.trim()})}>حفظ الاسم</button>
    <label className="switch"><input type="checkbox" checked={st.sound}
      onChange={e=>setSt({...st, sound:e.target.checked})}/> المؤثرات الصوتية (بدون موسيقى)</label>
    <label>هدفك اليومي (مستويات)
      <select value={st.dailyGoal} onChange={e=>setSt({...st, dailyGoal:+e.target.value})}>
        {[1,2,3].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
    <p className="hint">تقدمك محفوظ في تلفونك ويعمل دون إنترنت بعد التثبيت. التسميع الصوتي يستخدم خدمة التعرف على الكلام في متصفحك (Chrome) وقد يرسل الصوت لخدمة المتصفح للمعالجة؛ لو ما داير، استخدم وضع الكتابة من الذاكرة.</p>
    <button className="ghost danger" onClick={()=>{ if(confirm('مسح كل التقدم؟')) { localStorage.removeItem(KEY); location.reload(); }}}>تصفير التقدم</button>
    <p className="src">{SOURCE}</p>
  </section>;
}

function LevelScreen({id, st, back, onDone, sound}: any) {
  const lv = LEVELS[id-1];
  const [phase, setPhase] = useState<'learn'|'tasmee'|'quiz'|'result'>('learn');
  const [hide, setHide] = useState(0); // 0 كامل،1 إخفاء كلمات،2 أوائل،3 مخفي
  const [tasmee, setTasmee] = useState<any>(null);
  const [quizScore, setQuizScore] = useState(0);
  const expected = lv.abyat.map(b=>`${b.sadr} ${b.ajuz}`).join(' ');
  const mask = (line: string) => {
    const w = line.split(' ');
    if (hide===0) return line;
    if (hide===3) return '• • • • •';
    return w.map((x,i)=> hide===2 ? x.replace(/[\u064B-\u065F]/g,'')[0]+'…' : (i%2? '____' : x)).join(' ');
  };
  return <div className="app">
    <header><button className="gear" onClick={back}>›</button>
      <div className="title"><h1>المستوى {id}</h1><p>{lv.bab} — تحفة الأطفال</p></div><div className="logo">📖</div></header>

    {phase==='learn' && <section className="page">
      {lv.abyat.map((b,i)=><div key={i} className="bayt">
        <p className="verse">{mask(b.sadr)}<br/>{mask(b.ajuz)}</p>
        <p className="sharh">💡 {b.sharh}</p></div>)}
      <div className="tools">
        <button onClick={()=>speak(expected)}>🔊 استمع</button>
        <button onClick={()=>speak(expected,.6)}>🐢 استمع ببطء</button>
        <button onClick={()=>setHide((hide+1)%4)}>🙈 إخفاء تدريجي ({['كامل','كلمة وكلمة','أوائل الكلمات','مخفي تماماً'][hide]})</button>
      </div>
      <p className="hint">كرّر بصوت عالٍ 5 مرات، ثم أخفِ الكلمات تدريجياً حتى تسمع من ذاكرتك. بعدها التسميع ثم اختبار خليط — لازم 70% في كل واحد عشان يفتح المستوى البعديهو.</p>
      <button className="primary big" onClick={()=>setPhase('tasmee')}>🎙️ ابدأ التسميع</button>
    </section>}

    {phase==='tasmee' && <Tasmee expected={expected} sound={sound}
      onGrade={(g:any)=>{ setTasmee(g); }} next={()=>setPhase('quiz')} />}

    {phase==='quiz' && <Quiz id={id} sound={sound} onFinish={(score:number)=>{
      setQuizScore(score); onDone(tasmee.score, score, tasmee.mistakes); setPhase('result'); }} />}

    {phase==='result' && <section className="page center">
      <h2>{tasmee.score>=PASS && quizScore>=PASS ? '🎉 أحسنت! فتحت المستوى التالي' : '💪 قريب! راجع وحاول تاني'}</h2>
      <p className="bigscore">التسميع {tasmee.score}% {tasmee.score>=PASS?'✓':'✗'}<br/>الاختبار {quizScore}% {quizScore>=PASS?'✓':'✗'}</p>
      <p>{'★'.repeat(starsFor(tasmee.score,quizScore))}{'☆'.repeat(3-starsFor(tasmee.score,quizScore))}
         &nbsp; +{levelPoints(tasmee.score,quizScore)} نقطة كحد أقصى للمستوى</p>
      {tasmee.mistakes.length>0 && <><h3>كلمات تحتاج مراجعة</h3>
        <p className="mistakes">{tasmee.mistakes.map((m:string)=><span key={m}>{m}</span>)}</p></>}
      <button className="primary big" onClick={back}>رجوع للمستويات</button>
      <button className="ghost" onClick={()=>{setPhase('learn'); setTasmee(null);}}>إعادة المستوى</button>
    </section>}
  </div>;
}

function Tasmee({expected, onGrade, next, sound}: any) {
  const [mode, setMode] = useState<'voice'|'type'>('voice');
  const [said, setSaid] = useState(''); const [listening, setListening] = useState(false);
  const [grade, setGrade] = useState<any>(null); const recRef = useRef<any>(null);
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  const start = () => {
    if (!SR) { setMode('type'); return; }
    const rec = new SR(); rec.lang='ar-SA'; rec.interimResults=true; rec.continuous=true;
    let final = '';
    rec.onresult = (e:any)=>{ let interim=''; for (const r of e.results) (r.isFinal? final+=r[0].transcript+' ' : interim+=r[0].transcript);
      setSaid((final+interim).trim()); };
    rec.onend = ()=>setListening(false); rec.onerror = ()=>{ setListening(false); };
    recRef.current = rec; setSaid(''); setGrade(null); setListening(true); rec.start();
  };
  const stop = () => { recRef.current?.stop(); setListening(false); };
  const check = () => { const g = gradeTasmee(expected, said); setGrade(g); onGrade(g);
    beep(g.score>=PASS?'good':'bad', sound); };
  return <section className="page">
    <h2>🎙️ التسميع</h2>
    <p className="hint">سمّع البيتين من ذاكرتك بصوت واضح. التطبيق يقارن كلمة كلمة ويوريك الأغلاط في النهاية.</p>
    <div className="tools">
      <button className={mode==='voice'?'on':''} onClick={()=>setMode('voice')}>بالصوت</button>
      <button className={mode==='type'?'on':''} onClick={()=>setMode('type')}>بالكتابة من الذاكرة</button>
    </div>
    {!SR && mode==='voice' && <p className="hint warn">التعرف الصوتي غير متاح في هذا المتصفح — استخدم Chrome في أندرويد، أو وضع الكتابة.</p>}
    {mode==='voice' ? <>
      {!listening ? <button className="primary big" onClick={start} disabled={!SR}>🎙️ ابدأ التسجيل</button>
                  : <button className="primary big stop" onClick={stop}>⏹️ أوقف — خلصت</button>}
      <p className="said">{said || '… كلامك حيظهر هنا'}</p>
    </> : <textarea rows={4} value={said} onChange={e=>setSaid(e.target.value)} placeholder="اكتب البيتين من ذاكرتك…"/>}
    <button className="primary big" disabled={!said.trim() || listening} onClick={check}>راجع تسميعي</button>
    {grade && <div className="grade">
      <h3>نتيجتك: {grade.score}% {grade.score>=PASS?'✓ ناجح':'— تحتاج 70%'}</h3>
      <p className="diff">{grade.expectedWords.map((w:string,i:number)=>
        <span key={i} className={grade.hit[i]?'ok':'miss'}>{w} </span>)}</p>
      <p className="hint">الكلمات الحمراء فاتتك أو اختلفت. {grade.score>=PASS?'تقدر تكمل للاختبار.':'راجعها وسمّع تاني، أو أكمل ورجع للمستوى لاحقاً.'}</p>
      <button className="primary big" onClick={next}>📝 إلى الاختبار الخليط</button>
    </div>}
  </section>;
}

function Quiz({id, onFinish, sound}: any) {
  const [attempt] = useState(()=>Math.floor(Math.random()*1000));
  const qs = useMemo(()=>makeQuiz(id, attempt), [id, attempt]);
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
