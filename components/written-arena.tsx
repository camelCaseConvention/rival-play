"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import QuestionMarkdown from "./question-markdown";

type Data=Record<string,any>;
type Props={user:Data;course:string;onError:(message:string)=>void};
const WRITING_MS=5*60*1000;
async function request(path:string,body?:Data):Promise<Data>{
  const response=await fetch(`/api/written/${path}`,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",headers:{"X-Quiz-Course":"cs203",...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  let data:Data;try{data=await response.json();}catch{throw new Error("Couldn’t reach the written arena. Please try again.");}
  if(!response.ok)throw new Error(data.error||"Please try again.");
  return data;
}
function savedDraft(key:string){try{return localStorage.getItem(key);}catch{return null;}}
function saveDraft(key:string,value:string){try{localStorage.setItem(key,value);}catch{}}
function text(value:unknown):string{return typeof value==="string"?value:value==null?"":Array.isArray(value)?value.map(text).join("\n"):JSON.stringify(value,null,2);}
function points(value:unknown){return Number(value??0).toLocaleString("en-SG",{maximumFractionDigits:2});}
function timer(ms:number){const seconds=Math.max(0,Math.ceil(ms/1000));return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,"0")}`;}
function Initials({player}:{player:Data}){return <span className={`avatar small theme-${player.theme||"mint"}`}>{String(player.username||"?").slice(0,2).toUpperCase()}</span>;}
function Marking({result}:{result:Data}){
  return <div className="written-marking">{result.summary&&<p className="written-grading-summary">{text(result.summary)}</p>}
    {Array.isArray(result.criteria)&&result.criteria.length>0&&<ol className="written-criteria">{result.criteria.map((criterion:Data,index:number)=><li key={criterion.id||index}>
      <div><strong>{criterion.label||`Criterion ${index+1}`}</strong><b>{points(criterion.earned)} / {points(criterion.maxMarks)}</b></div>
      {criterion.evidence&&text(criterion.evidence).trim()&&<blockquote>{text(criterion.evidence)}</blockquote>}
      {criterion.feedback&&<p>{text(criterion.feedback)}</p>}
    </li>)}</ol>}
  </div>;
}

export default function WrittenArena({user,course,onError}:Props){
  const [meta,setMeta]=useState<Data|null>(null),[room,setRoom]=useState<Data|null>(null),[roomCode,setRoomCode]=useState(""),[mode,setMode]=useState("duel"),[topic,setTopic]=useState("all"),[questionCount,setQuestionCount]=useState(3),[selection,setSelection]=useState("predicted");
  const [draft,setDraft]=useState(""),[draftContext,setDraftContext]=useState(""),[busy,setBusy]=useState(false),[connection,setConnection]=useState(""),[copied,setCopied]=useState(false),[now,setNow]=useState(Date.now()),[offset,setOffset]=useState(0),[gradingBusy,setGradingBusy]=useState(false),[gradingFailure,setGradingFailure]=useState("");
  const abandoned=useRef(new Set<string>()),alive=useRef(true),report=useRef(onError),joined=useRef(""),submitting=useRef(false),loadedDraft=useRef(""),attemptedGrades=useRef(new Set<string>()),failedGrades=useRef(new Set<string>()),runningGrades=useRef(new Set<string>());
  const acceptedRoom=useRef<{code:string;version:number;serverNow:number}|null>(null);
  report.current=onError;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const receive=useCallback((value:Data,allowDifferentRoom=false)=>{
    if(!alive.current||abandoned.current.has(value.code))return;
    const version=Number(value.version),serverNow=Number(value.serverNow),current=acceptedRoom.current;
    if(!Number.isFinite(version)||!Number.isFinite(serverNow))return;
    if(current){
      if(current.code!==value.code&&!allowDifferentRoom)return;
      if(current.code===value.code&&(version<current.version||(version===current.version&&serverNow<=current.serverNow)))return;
    }
    acceptedRoom.current={code:value.code,version,serverNow};
    setRoom(value);setOffset(serverNow-Date.now());setConnection("");
    const url=new URL(window.location.href);url.searchParams.set("view","live");url.searchParams.set("format","written");url.searchParams.set("course","cs203");url.searchParams.set("writtenRoom",value.code);url.searchParams.delete("room");window.history.replaceState({},"",url);
  },[]);
  async function action(task:()=>Promise<void>){
    setBusy(true);try{await task();}catch(error){report.current((error as Error).message);}finally{if(alive.current)setBusy(false);}
  }
  useEffect(()=>{
    if(course!=="cs203")return;
    let cancelled=false;
    request("meta").then(value=>{if(!cancelled)setMeta(value);}).catch(error=>{if(!cancelled)report.current(error.message);});
    const code=new URL(window.location.href).searchParams.get("writtenRoom")?.toUpperCase();
    if(code&&/^[A-Z2-9]{8}$/.test(code)&&joined.current!==code){joined.current=code;setRoomCode(code);setBusy(true);request(`rooms/${code}/join`,{}).then(value=>{if(!cancelled)receive(value);}).catch(error=>{if(!cancelled)report.current(error.message);}).finally(()=>{if(!cancelled)setBusy(false);});}
    return()=>{cancelled=true;};
  },[course,user.id,receive]);
  useEffect(()=>{
    if(!room?.code||room.stage==="finished")return;
    let stopped=false,timeout:ReturnType<typeof setTimeout>;
    async function poll(){
      try{const value=await request(`rooms/${room!.code}`);if(!stopped)receive(value);}
      catch{if(!stopped)setConnection("Connection interrupted. Your saved answer stays here. Reconnecting…");}
      finally{if(!stopped)timeout=setTimeout(poll,room!.stage==="grading"?1000:1500);}
    }
    timeout=setTimeout(poll,room.stage==="grading"?1000:1500);
    return()=>{stopped=true;clearTimeout(timeout);};
  },[room?.code,room?.stage,receive]);
  useEffect(()=>{if(!room)return;setNow(Date.now());const interval=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(interval);},[room?.code]);
  const draftKey=room?`rival-written-draft:${user.id}:${room.code}:${room.seq}`:"";
  useEffect(()=>{
    if(!room||loadedDraft.current===draftKey)return;
    loadedDraft.current=draftKey;setDraftContext(draftKey);setDraft(room.myAnswer?.text??savedDraft(draftKey)??room.draft??"");setGradingFailure("");
  },[draftKey,room]);
  useEffect(()=>{
    if(!room||room.stage!=="question"||room.myAnswer||draftContext!==draftKey)return;
    saveDraft(draftKey,draft);
    if(Date.now()+offset>=room.deadline)return;
    const timeout=setTimeout(()=>{request(`rooms/${room.code}/draft`,{seq:room.seq,text:draft}).catch(()=>{});},800);
    return()=>clearTimeout(timeout);
  },[draft,draftKey,draftContext,room?.stage,room?.myAnswer,room?.deadline]);
  async function grade(retry=false){
    if(!room||room.stage!=="grading")return;
    const key=`${room.code}:${room.seq}`,versionKey=`${key}:${room.version}`;
    if(runningGrades.current.has(key))return;
    if(!retry&&(failedGrades.current.has(key)||attemptedGrades.current.has(versionKey)||room.gradingError))return;
    if(retry)failedGrades.current.delete(key);
    attemptedGrades.current.add(versionKey);runningGrades.current.add(key);setGradingBusy(true);setGradingFailure("");
    try{const value=await request(`rooms/${room.code}/grade`,{retry});if(value.gradingError){failedGrades.current.add(key);if(alive.current)setGradingFailure(value.gradingError);}receive(value);}
    catch(error){failedGrades.current.add(key);if(alive.current)setGradingFailure((error as Error).message);}
    finally{runningGrades.current.delete(key);if(alive.current)setGradingBusy(false);}
  }
  useEffect(()=>{if(room?.stage==="grading"&&meta?.gradingReady!==false)void grade();},[room?.code,room?.seq,room?.version,room?.stage,meta?.gradingReady]);
  async function create(){await action(async()=>receive(await request("rooms",{mode,topic,questionCount,selection}),true));}
  async function join(event?:FormEvent){event?.preventDefault();const code=roomCode.trim().toUpperCase();abandoned.current.delete(code);await action(async()=>receive(await request(`rooms/${code}/join`,{})));}
  async function submit(){
    if(submitting.current||busy||draftContext!==draftKey||!room||room.stage!=="question"||room.myAnswer||!draft.trim()||Date.now()+offset<room.startsAt||Date.now()+offset>=room.deadline)return;
    submitting.current=true;
    try{await action(async()=>receive(await request(`rooms/${room.code}/answer`,{seq:room.seq,text:draft})));}finally{submitting.current=false;}
  }
  async function copy(){
    if(!room)return;
    const url=new URL(window.location.origin);url.searchParams.set("course","cs203");url.searchParams.set("format","written");url.searchParams.set("view","live");url.searchParams.set("writtenRoom",room.code);
    try{await navigator.clipboard.writeText(url.toString());setCopied(true);setTimeout(()=>{if(alive.current)setCopied(false);},2000);}catch{report.current("Copy the room code and send it to your friend.");}
  }
  function exit(){if(room)abandoned.current.add(room.code);acceptedRoom.current=null;setRoom(null);setConnection("");joined.current="";loadedDraft.current="";const url=new URL(window.location.href);url.searchParams.delete("writtenRoom");window.history.replaceState({},"",url);}
  if(course!=="cs203")return null;
  const clock=now+offset,remaining=room?Math.max(0,room.deadline-clock):WRITING_MS,countdown=room?.stage==="question"&&clock<room.startsAt,isHost=room?.hostId===user.id;
  const bonus=Math.max(0,Math.min(10,remaining/WRITING_MS*10)),bonusLabel=bonus.toFixed(1).replace(/\.0$/,"");
  const revealed=room?.stage==="reveal"||room?.stage==="finished",codeQuestion=/code|java|program/i.test(String(room?.question?.kind||""));
  const results:Data[]=Array.isArray(room?.results)?room.results:[];
  const failure=gradingFailure||room?.gradingError||"";
  const retrySeconds=Math.max(0,Math.ceil((Number(room?.gradingRetryAt??0)-clock)/1000));
  return <div className="written-arena">
    <div className="written-intro"><div><span className="eyebrow">THINK IT THROUGH. WRITE IT DOWN.</span><h2>{room?room.stage==="lobby"?"Your writing room.":room.stage==="finished"?"Good thinking, everyone.":"Show what you know.":"A different kind of rivalry."}</h2><p>{room?"Five minutes per question. Marks for understanding; a small bonus for early answers.":"Write short answers, compare your reasoning, and earn marks against the answer key."}</p></div>{room&&<button className="button secondary" disabled={busy} onClick={exit}>Back to written arena</button>}</div>
    {!room?<><div className="written-setup"><section className="panel written-host"><span className="pill">CS203 · WRITTEN QUESTIONS</span><h3>Set the challenge.</h3><p className="muted">{meta?`${meta.bankCount} questions in the written bank.`:"Loading the written question bank…"}</p>
      <div className="segmented"><button className={mode==="duel"?"active":""} onClick={()=>setMode("duel")}>1v1 duel</button><button className={mode==="party"?"active":""} onClick={()=>setMode("party")}>Group game</button></div>
      <label>Question topic<select value={topic} onChange={event=>setTopic(event.target.value)}><option value="all">The whole written bank</option>{meta?.topics?.map((item:Data)=><option key={item.name} value={item.name}>{item.name} · {item.count}</option>)}</select></label>
      <label>Question mix<select value={selection} onChange={event=>setSelection(event.target.value)}><option value="predicted">Exam focus · weighted predictions</option><option value="uniform">All questions · equal chance</option></select></label>
      <p className="muted">{selection==='uniform'?"Every question in the selected topic has an equal chance.":meta?.predictionWeighting===false?"This demo has equal weights. Private prediction weights can be loaded by the maintainer.":"Higher-ranked questions appear more often. Every question stays eligible, with no repeats until the selected pool is exhausted."}</p>
      <label>Questions<select value={questionCount} onChange={event=>setQuestionCount(Number(event.target.value))}>{[1,3,5,10].map(count=><option key={count} value={count}>{count} question{count===1?"":"s"} · up to {count*5} min writing</option>)}</select></label>
      <div className="written-format-note"><strong>Accuracy earns the points.</strong><p>AI grades against the answer key. Submit early for up to 10% extra on the points you earn. Read everyone’s feedback before the host moves on.</p></div>
      {meta?.gradingReady===false&&<p className="written-service-note" role="status">{meta.gradingMessage||"Written grading is not ready yet."}</p>}
      <button className="button primary wide" disabled={busy||!meta} onClick={create}>{busy?"Opening room…":"Create a written room"}</button>
    </section><section className="panel written-join"><span className="eyebrow">GOT A ROOM CODE?</span><h3>Bring your reasoning.</h3><p>Join with your existing username. Written room codes start with SA.</p><form onSubmit={join}><label htmlFor="written-room-code">Written room code<input id="written-room-code" value={roomCode} onChange={event=>setRoomCode(event.target.value.toUpperCase().replace(/[^A-Z2-9]/g,"").slice(0,8))} placeholder="SAABC234" minLength={8} maxLength={8} required autoComplete="off"/></label><button className="button dark wide" disabled={busy||roomCode.length!==8}>Join written room</button></form></section></div><div className="written-rules"><p><strong>5 minutes</strong><span>Per question, for every player.</span></p><p><strong>Earned marks first</strong><span>Partial credit follows the marking criteria.</span></p><p><strong>A shared review</strong><span>Answers stay hidden until grading ends.</span></p></div></>:
      room.stage==="lobby"?<div className="written-lobby panel"><span className="eyebrow">INVITE YOUR RIVALS</span><button className="written-room-code" onClick={copy} aria-label={`Copy invitation for ${room.code}`}>{room.code}</button><button className="text-button" onClick={copy}>{copied?"Invite link copied":"Copy invitation link"}</button><p className="written-room-settings">{room.config.mode==="duel"?"1v1 duel":"Group game"} · {room.config.questionCount} question{room.config.questionCount===1?"":"s"} · 5 min each<br/>{room.config.topic==="all"?"The whole written bank":room.config.topic}<br/>{room.config.selection==="predicted"?"Exam focus · weighted predictions":"All questions · equal chance"}</p><div className="written-lobby-players">{room.players.map((player:Data)=><div key={player.id}><Initials player={player}/><strong>{player.username}{player.id===user.id?" (you)":""}</strong><span>{player.id===room.hostId?"Host":"Ready"}</span></div>)}</div>{room.players.length<2&&<p className="muted">Waiting for another player…</p>}{meta?.gradingReady===false&&<div className="written-service-note" role="status"><p>{meta.gradingMessage||"Written grading is not ready yet."}</p><button className="text-button" disabled={busy} onClick={()=>action(async()=>setMeta(await request("meta")))}>Check grading availability</button></div>}{isHost?<button className="button primary" disabled={busy||room.players.length<2||meta?.gradingReady!==true} onClick={()=>action(async()=>receive(await request(`rooms/${room.code}/start`,{})))}>Start written match</button>:<p className="written-waiting"><span className="loading-dot"/> The host will start the match.</p>}{connection&&<p className="written-service-note" role="status">{connection}</p>}</div>:
      <><div className="written-match-bar"><span className="pill">ROOM {room.code}</span><strong>Question {room.qindex} / {room.questionCount||room.config.questionCount}</strong><span>{room.stage==="question"?"Writing time":room.stage==="grading"?"Answers locked · grading":room.stage==="finished"?"Match complete":"Answers revealed"}</span></div>{connection&&<p className="written-service-note" role="status">{connection}</p>}
      {room.stage==="finished"&&<section className="written-final panel"><span className="eyebrow">THE FINAL RESULT</span><h2>{room.winners?.length===1?`${room.players.find((player:Data)=>player.id===room.winners[0])?.username||"Your rival"} takes the win.`:"A match of equals."}</h2><p>Your marks and early bonuses are shown separately below.</p><button className="button primary" disabled={busy} onClick={()=>action(async()=>receive(await request("rooms",room.config),true))}>Host a rematch</button></section>}
      <div className="written-match-layout"><section className="written-question-column"><article className="panel written-question"><div className="written-question-meta"><span className="pill">{room.question?.topic||"Written question"}</span><span>{room.question?.marks} mark{room.question?.marks===1?"":"s"}</span></div>{room.question?<QuestionMarkdown text={text(room.question.prompt)}/>:<p className="muted">Getting the question ready…</p>}{room.question?.answerGuidance&&<div className="written-guidance"><strong>In your answer</strong><QuestionMarkdown text={text(room.question.answerGuidance)}/></div>}</article>
      {room.stage==="question"?<section className="panel written-editor-panel"><div className="written-writing-heading"><h3>Your answer</h3><span className={`written-timer ${remaining<=30000&&!countdown?"urgent":""}`} role="timer" aria-label={countdown?"Question starting":"Time remaining"}>{countdown?`Starts in ${timer(room.startsAt-clock)}`:timer(remaining)}</span></div><p className="written-editor-hint">{room.myAnswer?"Your answer is locked. Other answers stay hidden until grading is complete.":countdown?"Get ready. The writing timer starts with the question.":"Write freely. Enter starts a new line; use the button to lock your final answer."}</p><label className="sr-only" htmlFor="written-answer">Your written answer</label><textarea id="written-answer" className={codeQuestion?"written-answer-input is-code":"written-answer-input"} value={room.myAnswer?.text??(draftContext===draftKey?draft:"")} onChange={event=>setDraft(event.target.value)} readOnly={!!room.myAnswer} disabled={countdown||remaining<=0||busy} placeholder={codeQuestion?"Write your code and explanation here…":"Explain your answer in your own words…"} spellCheck={!codeQuestion} autoCapitalize={codeQuestion?"off":"sentences"} maxLength={20000}/><div className="written-submit-row">{room.myAnswer?<div className="written-locked"><strong>Answer locked.</strong><span>Early bonus: +{points(Number(room.myAnswer.bonusRate??0)*100)}% on earned points.</span></div>:<><div><strong>{remaining>0?`Submit now: +${bonusLabel}% early bonus`:"Time’s up."}</strong><span>{remaining>0?"Draft saved. Lock your answer before time ends to submit it.":"Unsubmitted drafts receive zero marks. Waiting for grading."}</span></div><button className="button primary" disabled={busy||countdown||remaining<=0||draftContext!==draftKey||!draft.trim()} onClick={submit}>{busy?"Locking answer…":`Lock answer · +${bonusLabel}% bonus`}</button></>}</div><p className="written-answer-count">{room.myAnswer?.text?.length??draft.length} / 20,000 characters · {room.players.filter((player:Data)=>player.answered).length} / {room.players.length} players locked in</p></section>:
      room.stage==="grading"?<section className="panel written-grading" aria-live="polite" aria-busy={!failure}><span className="loading-dot"/><h3>{failure?"Grading needs another try.":"Answers in. Thinking caps off."}</h3><p>{failure?failure:"AI is checking each answer against the marking criteria. The answer key and everyone’s work will appear together."}</p>{failure&&isHost&&<button className="button primary" disabled={gradingBusy||retrySeconds>0} onClick={()=>void grade(true)}>{gradingBusy?"Retrying grading…":retrySeconds>0?`Retry in ${retrySeconds}s`:"Retry grading"}</button>}{failure&&!isHost&&<p className="muted">The host can retry grading.</p>}{room.myAnswer?.text&&<details><summary>Your locked answer</summary><div className={`written-answer-text ${codeQuestion?"is-code":""}`}>{room.myAnswer.text}</div></details>}</section>:null}
      {revealed&&<><section className="panel written-results"><div className="section-title"><h3>Everyone’s answers</h3><span className="pill">Question {room.qindex}</span></div>{room.gradingProvider&&<p className="muted">Marked by {room.gradingProvider}</p>}{results.length?results.map(result=><details key={result.userId} className="written-result" open={result.userId===user.id}><summary><span>{result.username}{result.userId===user.id?" (you)":""}</span><span><strong>{points(result.earnedMarks)} / {points(result.maxMarks)} marks</strong><small>{points(result.basePoints)} + {points(result.bonusPoints)} bonus = {points(result.totalPoints)} pts</small></span></summary><div className={`written-answer-text ${codeQuestion?"is-code":""}`}>{room.question?.kind==="table"?<QuestionMarkdown text={result.text||"No answer submitted."}/>:result.text||"No answer submitted."}</div><Marking result={result}/></details>):<p className="muted">No submitted answers for this question.</p>}</section>{room.modelAnswer&&<section className="panel written-model-answer"><span className="eyebrow">FROM THE ANSWER KEY</span><h3>A model answer</h3><QuestionMarkdown text={text(room.modelAnswer)}/></section>}{room.stage==="reveal"&&<div className="written-advance">{isHost?<button className="button primary" disabled={busy||!room.canAdvance} onClick={()=>action(async()=>receive(await request(`rooms/${room.code}/next`,{seq:room.seq})))}>{busy?"One moment…":room.nextLabel||"Next question"}</button>:<p className="written-waiting"><span className="loading-dot"/> Read the feedback. The host will move on when everyone is ready.</p>}</div>}</>}
      </section><aside className="panel written-scoreboard"><div className="section-title"><h3>Match standings</h3><span className="pill">Points</span></div>{[...room.players].sort((a:Data,b:Data)=>Number(b.totalScore)-Number(a.totalScore)).map((player:Data,index:number)=><div key={player.id} className={`written-standing ${player.id===user.id?"you":""}`}><span className="written-rank">{index+1}</span><Initials player={player}/><div><strong>{player.username}{player.id===user.id?" (you)":""}</strong><span>{points(player.basePoints)} earned + {points(player.bonusPoints)} bonus</span>{room.stage==="question"&&<small>{player.answered?"Locked in":"Writing"}</small>}</div><b>{points(player.totalScore)}</b></div>)}<p className="written-scoring-note">Marks determine your base points. The early bonus adds up to 10% of those points; the bonus is calculated only from marks earned.</p>{room.stage!=="finished"&&<button className="text-button" onClick={copy}>{copied?"Invite copied":"Copy room link"}</button>}</aside></div></>}
  </div>;
}
