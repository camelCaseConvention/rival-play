import { env } from "cloudflare:workers";
import { handleWrittenRequest } from "./written-arena";
import cs203Bank from "../data/questions.json";
import cs103Bank from "../data/cs103-questions.json";
import { QUESTION_MS, QUESTIONS_PER_ROUND, MATCH_ROUNDS, scoreAnswer, topPlayers, singaporeDay, shuffled, weekStart } from "./quiz-core";
import { validateAuthFields } from "./auth-validation";
type Row=Record<string,any>;
type Question=typeof cs203Bank[number];
type Course="cs203"|"cs103";

// Each course has a closed-over bank and its own tables. Authentication stays shared.
// This avoids mutable request-global mode state when requests run concurrently.
function createQuizHandler(bank:Question[],course:Course){
const questions=new Map(bank.map(q=>[q.id,q]));
const topics=[...new Set(bank.map(q=>q.topic))].map(name=>({name,count:bank.filter(q=>q.topic===name).length}));
const DAY=86_400_000,COOKIE="rival_session";
const themes=[{id:"mint",name:"Fresh mint",xp:0},{id:"coral",name:"Coral club",xp:100},{id:"violet",name:"Violet hour",xp:300},{id:"gold",name:"Golden mind",xp:700}];
const titles=[{name:"Curious mind",xp:0},{name:"Getting warmer",xp:100},{name:"Pattern spotter",xp:300},{name:"Deep thinker",xp:700},{name:"Knowledge keeper",xp:1500},{name:`${course.toUpperCase()} legend`,xp:3000}];
const achievementDefinitions=[
  {id:"first_ten",name:"A bright beginning",description:"Answer 10 distinct questions",metric:"unique",target:10,xp:10,icon:"book"},
  {id:"centurion",name:"The hundred club",description:"Answer 100 distinct questions",metric:"unique",target:100,xp:50,icon:"flag"},
  {id:"quarter_thousand",name:"Finding your stride",description:"Answer 250 distinct questions",metric:"unique",target:250,xp:75,icon:"bolt"},
  {id:"five_hundred",name:"Five hundred strong",description:"Answer 500 distinct questions",metric:"unique",target:500,xp:100,icon:"trophy"},
  {id:"all_topics",name:"Around the syllabus",description:`Explore all ${topics.length} course topics`,metric:"topics",target:topics.length,xp:50,icon:"spark"},
  {id:"sharp_start",name:"A sharp mind",description:"Reach 80% first-attempt accuracy over at least 20 distinct questions",metric:"accuracy",target:80,xp:50,icon:"target"},
  {id:"first_win",name:"Friendly rivalry",description:"Win your first arena match",metric:"wins",target:1,xp:30,icon:"trophy"},
  {id:"memory_maker",name:"Made to last",description:"Master 10 questions across three different days each",metric:"mastered",target:10,xp:100,icon:"heart"},
].filter(def=>def.metric!=="unique"||def.target<=bank.length);
const db=()=>{if(!env.DB)throw new Error("The quiz database is not connected.");return env.DB;};
const courseTables=/\b(accounts|practice_attempts|question_progress|daily_progress|rewards|rooms|room_players|room_answers)\b/g;
const statement=(sql:string,...args:any[])=>db().prepare(course==="cs103"?sql.replace(courseTables,name=>`cs103_${name}`):sql).bind(...args);
async function identityFirst(sql:string,...args:any[]):Promise<Row|null>{return db().prepare(sql).bind(...args).first<Row>();}
async function identityRun(sql:string,...args:any[]){return db().prepare(sql).bind(...args).run();}
async function courseUser(user:Row){
  if(course==="cs203")return user;
  await run("INSERT OR IGNORE INTO accounts(id,username,username_key,created_at) VALUES(?,?,?,?)",user.id,user.username,user.username_key,user.created_at);
  return (await first("SELECT * FROM accounts WHERE id=?",user.id))!;
}
async function first(sql:string,...args:any[]):Promise<Row|null>{return statement(sql,...args).first<Row>();}
async function all(sql:string,...args:any[]):Promise<Row[]>{return (await statement(sql,...args).all<Row>()).results;}
async function run(sql:string,...args:any[]){return statement(sql,...args).run();}
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
function json(value:any,status=200,headers:Record<string,string>={}){return Response.json(value,{status,headers:{"Cache-Control":"no-store",...headers}});}
function hex(bytes:ArrayBuffer|Uint8Array){return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("");}
function randomToken(){return hex(crypto.getRandomValues(new Uint8Array(32)));}
async function digest(s:string){return hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));}
async function passwordHash(password:string,salt:string){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);return hex(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:new TextEncoder().encode(salt),iterations:100000},key,256));}
function equal(a:string,b:string){let x=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)x|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return x===0;}
function safeUser(u:Row){return {id:u.id,username:u.username,xp:u.xp,attempts:u.attempts,correct:u.correct,uniqueAnswered:u.unique_answered,firstCorrect:u.first_correct,pvpWins:u.pvp_wins,pvpMatches:u.pvp_matches,theme:u.theme,title:u.title};}
async function currentUser(req:Request){const token=req.headers.get("cookie")?.split(";").map(s=>s.trim()).find(s=>s.startsWith(COOKIE+"="))?.slice(COOKIE.length+1);if(!token||!/^[a-f0-9]{64}$/.test(token))return null;const user=await identityFirst("SELECT a.* FROM accounts a JOIN sessions s ON s.user_id=a.id WHERE s.token=? AND s.expires_at>?",await digest(token),Date.now());return user?courseUser(user):null;}
async function readBody(req:Request):Promise<Row>{if(Number(req.headers.get("content-length")||0)>12000)fail("Request too large.",413);try{const b=await req.json();if(!b||typeof b!=="object"||Array.isArray(b))fail("Invalid request.");return b;}catch{fail("Invalid request.");}}
async function limit(req:Request,kind:string,key:string,max:number,windowMs:number){const now=Date.now(),ip=req.headers.get("cf-connecting-ip")??"local",bucket=await digest(kind+":"+ip+":"+key+":"+Math.floor(now/windowMs));const row=await first("INSERT INTO throttles(bucket,count,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count",bucket,now+windowMs);if(Number(row?.count)>max)fail("Too many attempts. Please try again in a few minutes.",429);}
async function auth(req:Request,action:string,b:Row){
  if(action==="logout"){const raw=req.headers.get("cookie")?.split(";").map(s=>s.trim()).find(s=>s.startsWith(COOKIE+"="))?.slice(COOKIE.length+1);if(raw)await identityRun("DELETE FROM sessions WHERE token=?",await digest(raw));return json({ok:true},200,{"Set-Cookie":`${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0;${new URL(req.url).protocol==="https:"?" Secure;":""}`});}
  const username=String(b.username??"").trim(),key=username.toLowerCase(),password=String(b.password??"");
  const invalid=validateAuthFields(username,password);
  if(invalid.username||invalid.password)fail(invalid.username||invalid.password!);
  await limit(req,action,key,action==="register"?8:15,15*60*1000);
  let u=await identityFirst("SELECT * FROM accounts WHERE username_key=?",key);
  if(action==="register"){if(u)fail("That username is taken. Sign in or choose another.",409);const salt=randomToken(),id=crypto.randomUUID(),hash=await passwordHash(password,salt);try{await identityRun("INSERT INTO accounts(id,username,username_key,password_hash,salt,created_at) VALUES(?,?,?,?,?,?)",id,username,key,hash,salt,Date.now());}catch(e){if(String(e).includes("UNIQUE"))fail("That username is taken.",409);throw e;}u=await identityFirst("SELECT * FROM accounts WHERE id=?",id);}
  else if(action==="login"){const hash=await passwordHash(password,u?.salt??"missing-user-timing-salt");if(!u||!equal(hash,u.password_hash))fail("Username or password is incorrect.",401);}else fail("Unknown action.",404);
  const token=randomToken();await identityRun("INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)",await digest(token),u!.id,Date.now()+30*DAY);
  return json({user:safeUser(await courseUser(u!))},200,{"Set-Cookie":`${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000;${new URL(req.url).protocol==="https:"?" Secure;":""}`});
}
const publicQuestion=(q:Question)=>({id:q.id,topic:q.topic,statement:q.statement,sourceNumber:q.sourceNumber});
const explanation=(q:Question)=>q.explanation||"";
async function nextPractice(u:Row,params:URLSearchParams){
  const topic=params.get("topic")||"all",mode=params.get("mode")||"mixed",now=Date.now(),pool=bank.filter(q=>topic==="all"||q.topic===topic);if(!pool.length)fail("Choose a valid topic.");
  const progress=await all("SELECT * FROM question_progress WHERE user_id=?",u.id),byId=new Map(progress.map(p=>[p.question_id,p]));
  const pending=await first("SELECT * FROM practice_attempts WHERE user_id=? AND answered_at IS NULL AND created_at>? ORDER BY created_at DESC LIMIT 1",u.id,now-DAY);
  if(pending&&pool.some(q=>q.id===pending.question_id)){const q=questions.get(pending.question_id)!;return json({ticket:pending.id,question:publicQuestion(q),review:byId.has(q.id),mode});}
  const fresh=pool.filter(q=>!byId.has(q.id)),due=pool.filter(q=>byId.has(q.id)&&(byId.get(q.id)!.due_at<=now||!byId.get(q.id)!.last_correct));
  let candidates=mode==="new"?fresh:mode==="review"?due:[...due,...fresh];
  if(mode==="weak"){const stats=topics.map(t=>{const ps=progress.filter(p=>p.topic===t.name);return {name:t.name,accuracy:ps.length?ps.reduce((n,p)=>n+p.first_correct,0)/ps.length:0};});const available=stats.filter(t=>pool.some(q=>q.topic===t.name)).sort((a,b)=>a.accuracy-b.accuracy),weak=available.find(t=>candidates.some(q=>q.topic===t.name));if(weak)candidates=candidates.filter(q=>q.topic===weak.name);}
  if(!candidates.length&&mode!=="new"&&mode!=="review")candidates=pool;
  if(!candidates.length)return json({question:null,message:mode==="new"?"You’ve tried every question in this topic. Switch to mixed practice or review.":"No reviews are due here. Try new questions, or come back later."});
  const q=shuffled(candidates)[0],ticket=crypto.randomUUID();await run("INSERT INTO practice_attempts(id,user_id,question_id,created_at) VALUES(?,?,?,?)",ticket,u.id,q.id,now);return json({ticket,question:publicQuestion(q),review:byId.has(q.id),mode});
}
async function awardQuest(userId:string,kind:string,scope:string,xp:number){const claim=crypto.randomUUID();await db().batch([statement("INSERT OR IGNORE INTO rewards(user_id,kind,scope,claim,created_at) VALUES(?,?,?,?,?)",userId,kind,scope,claim,Date.now()),statement("UPDATE accounts SET xp=xp+? WHERE id=? AND EXISTS(SELECT 1 FROM rewards WHERE user_id=? AND kind=? AND scope=? AND claim=?)",xp,userId,userId,kind,scope,claim)]);}
async function syncAchievements(userId:string){
  const [user,progress,earned]=await Promise.all([
    first("SELECT * FROM accounts WHERE id=?",userId),
    first("SELECT COUNT(DISTINCT topic) AS topics,SUM(CASE WHEN success_days>=3 THEN 1 ELSE 0 END) AS mastered FROM question_progress WHERE user_id=?",userId),
    all("SELECT scope,created_at FROM rewards WHERE user_id=? AND kind='achievement'",userId),
  ]);
  const earnedIds=new Set(earned.map(r=>r.scope)),metrics:Record<string,number>={unique:user!.unique_answered,topics:progress?.topics??0,mastered:progress?.mastered??0,wins:user!.pvp_wins,accuracy:user!.unique_answered>=20?user!.first_correct/user!.unique_answered*100:0};
  const newlyEarned:string[]=[];
  for(const def of achievementDefinitions){if(!earnedIds.has(def.id)&&metrics[def.metric]>=def.target){await awardQuest(userId,"achievement",def.id,def.xp);earnedIds.add(def.id);newlyEarned.push(def.name);}}
  // This permanent record is independent of later bank changes or player activity.
  if(user!.unique_answered>=bank.length&&!earnedIds.has("bank_complete")){
    await awardQuest(userId,"achievement","bank_complete",200);earnedIds.add("bank_complete");newlyEarned.push("Every last question");
  }
  const achievements=achievementDefinitions.map(def=>({...def,progress:Math.min(def.target,Math.floor(metrics[def.metric])),unlocked:earnedIds.has(def.id)}));
  if(earnedIds.has("bank_complete"))achievements.push({id:"bank_complete",name:"Every last question",description:`Answer every one of the ${bank.length} statements`,metric:"unique",target:bank.length,xp:200,icon:"spark",progress:bank.length,unlocked:true});
  return {achievements,newlyEarned};
}
async function answerPractice(u:Row,b:Row){
  if(typeof b.answer!=="boolean")fail("Choose true or false.");const ticket=await first("SELECT * FROM practice_attempts WHERE id=? AND user_id=?",String(b.ticket??""),u.id);if(!ticket)fail("This question has expired. Load a new question.",404);const q=questions.get(ticket.question_id)!;
  if(ticket.answered_at!==null)return json({correct:!!ticket.correct,answer:q.answer,explanation:explanation(q),xp:ticket.reward,alreadyAnswered:true});
  const now=Date.now(),day=singaporeDay(now),correct=b.answer===q.answer?1:0,claim=crypto.randomUUID(),prior=await first("SELECT * FROM question_progress WHERE user_id=? AND question_id=?",u.id,q.id);
  const successDays=(prior?.success_days??0)+(correct&&prior?.last_success_day!==day?1:0),dueAt=now+(correct?(successDays>=3?7:successDays===2?3:1)*DAY:4*60*60*1000),guard="EXISTS(SELECT 1 FROM practice_attempts WHERE id=? AND claim=?)";
  await db().batch([
    statement("UPDATE practice_attempts SET answered_at=?,answer=?,correct=?,claim=?,fresh=CASE WHEN NOT EXISTS(SELECT 1 FROM question_progress WHERE user_id=? AND question_id=?) THEN 1 ELSE 0 END,reward=CASE WHEN ?=1 AND NOT EXISTS(SELECT 1 FROM question_progress WHERE user_id=? AND question_id=? AND last_reward_at>?) THEN 10 ELSE 0 END WHERE id=? AND user_id=? AND answered_at IS NULL",now,b.answer?1:0,correct,claim,u.id,q.id,correct,u.id,q.id,now-DAY,ticket.id,u.id),
    statement(`UPDATE accounts SET attempts=attempts+1,correct=correct+?,xp=xp+(SELECT reward FROM practice_attempts WHERE id=?),unique_answered=unique_answered+(SELECT fresh FROM practice_attempts WHERE id=?),first_correct=first_correct+?*(SELECT fresh FROM practice_attempts WHERE id=?) WHERE id=? AND ${guard}`,correct,ticket.id,ticket.id,correct,ticket.id,u.id,ticket.id,claim),
    statement(`INSERT INTO daily_progress(user_id,day,attempts,correct,fresh_correct,review_correct,first_ten_correct) SELECT ?,?,1,?,?*(SELECT fresh FROM practice_attempts WHERE id=?),CASE WHEN ?=1 AND (SELECT fresh FROM practice_attempts WHERE id=?)=0 AND (SELECT reward FROM practice_attempts WHERE id=?)>0 THEN 1 ELSE 0 END,? WHERE ${guard} ON CONFLICT(user_id,day) DO UPDATE SET attempts=attempts+1,correct=correct+excluded.correct,fresh_correct=fresh_correct+excluded.fresh_correct,review_correct=review_correct+excluded.review_correct,first_ten_correct=first_ten_correct+CASE WHEN attempts<10 THEN excluded.correct ELSE 0 END`,u.id,day,correct,correct,ticket.id,correct,ticket.id,ticket.id,correct,ticket.id,claim),
    statement(`INSERT INTO question_progress(user_id,question_id,topic,attempts,correct,first_correct,last_at,due_at,success_days,last_success_day,last_reward_at,last_correct) SELECT ?,?,?,1,?,?,?, ?,?, ?,CASE WHEN (SELECT reward FROM practice_attempts WHERE id=?)>0 THEN ? ELSE 0 END,? WHERE ${guard} ON CONFLICT(user_id,question_id) DO UPDATE SET attempts=attempts+1,correct=correct+excluded.correct,last_at=excluded.last_at,due_at=excluded.due_at,success_days=success_days+CASE WHEN excluded.last_correct=1 AND (last_success_day IS NULL OR last_success_day!=?) THEN 1 ELSE 0 END,last_success_day=CASE WHEN excluded.last_correct=1 THEN ? ELSE last_success_day END,last_reward_at=CASE WHEN (SELECT reward FROM practice_attempts WHERE id=?)>0 THEN ? ELSE last_reward_at END,last_correct=excluded.last_correct`,u.id,q.id,q.topic,correct,correct,now,dueAt,correct?1:0,correct?day:null,ticket.id,now,correct,ticket.id,claim,day,day,ticket.id,now),
  ]);
  const daily=await first("SELECT * FROM daily_progress WHERE user_id=? AND day=?",u.id,day);if(daily?.fresh_correct>=10)await awardQuest(u.id,"fresh10",day,30);if(daily?.review_correct>=3)await awardQuest(u.id,"review3",day,30);if(Number(daily?.attempts)>=10&&Number(daily?.first_ten_correct)>=8)await awardQuest(u.id,"accuracy8",day,30);
  const recorded=await first("SELECT * FROM practice_attempts WHERE id=?",ticket.id);return json({correct:!!recorded!.correct,answer:q.answer,explanation:explanation(q),xp:recorded!.reward,review:!recorded!.fresh,mastery:Math.min(3,successDays),dueAt});
}
async function dashboard(u:Row){
  const now=Date.now(),day=singaporeDay(now);
  const achievementData=await syncAchievements(u.id);
  const [progress,daily,rewardRows,recent,community,recentRoom,user]=await Promise.all([
    all("SELECT topic,COUNT(*) AS seen,SUM(first_correct) AS first_correct,SUM(CASE WHEN success_days>=3 THEN 1 ELSE 0 END) AS mastered,SUM(CASE WHEN due_at<=? OR last_correct=0 THEN 1 ELSE 0 END) AS due FROM question_progress WHERE user_id=? GROUP BY topic",now,u.id),first("SELECT * FROM daily_progress WHERE user_id=? AND day=?",u.id,day),all("SELECT kind FROM rewards WHERE user_id=? AND scope=?",u.id,day),all("SELECT correct FROM practice_attempts WHERE user_id=? AND answered_at IS NOT NULL AND fresh=1 ORDER BY answered_at DESC LIMIT 60",u.id),first("SELECT COUNT(*) AS total,SUM(CASE WHEN user_id=? THEN 1 ELSE 0 END) AS yours FROM practice_attempts WHERE answered_at>=? AND correct=1 AND reward>0",u.id,weekStart(now)),first("SELECT r.code,r.state FROM rooms r JOIN room_players p ON p.room=r.code WHERE p.user_id=? AND r.expires_at>? ORDER BY r.created_at DESC LIMIT 1",u.id,now),first("SELECT * FROM accounts WHERE id=?",u.id),
  ]);
  const accuracy=(rows:Row[])=>rows.length?Math.round(rows.reduce((s,r)=>s+r.correct,0)/rows.length*100):null;
  const hall=await all("SELECT a.id,a.username,a.theme,a.title,r.created_at AS completedAt FROM rewards r JOIN accounts a ON a.id=r.user_id WHERE r.kind='achievement' AND r.scope='bank_complete' ORDER BY r.created_at,a.username_key");
  return json({course,...achievementData,hall,user:safeUser(user!),topics:topics.map(t=>({...t,...(progress.find(p=>p.topic===t.name)||{seen:0,first_correct:0,mastered:0,due:0})})),bankCount:bank.length,daily:daily??{attempts:0,correct:0,fresh_correct:0,review_correct:0,first_ten_correct:0},claimed:rewardRows.map(r=>r.kind),recentAccuracy:accuracy(recent.slice(0,30)),previousAccuracy:accuracy(recent.slice(30,60)),recentCount:Math.min(30,recent.length),community:{total:community?.total??0,yours:community?.yours??0,target:300},themes,titles,recentRoom:recentRoom&&JSON.parse(recentRoom.state).stage!=="finished"?recentRoom.code:null,day});
}
type RoomState={stage:string;seq:number;round:number;qindex:number;startsAt:number;deadline:number;revealUntil:number;roundUntil:number;ids:string[];roster:string[];rounds:{round:number;scores:{userId:string;score:number}[];winners:string[]}[];winners:string[]};
async function getRoom(code:string):Promise<Row & {config:Row;state:RoomState}>{const row=await first("SELECT * FROM rooms WHERE code=? AND expires_at>?",code,Date.now());if(!row)fail("Room not found or expired. Check the six-character code.",404);return {...row,config:JSON.parse(row.config),state:JSON.parse(row.state) as RoomState};}
async function members(code:string){return all("SELECT p.*,a.username,a.theme,a.title FROM room_players p JOIN accounts a ON a.id=p.user_id WHERE p.room=? ORDER BY p.joined_at,a.id",code);}
async function changeRoom(room:Row,next:RoomState){return first("UPDATE rooms SET state=?,version=version+1 WHERE code=? AND version=? RETURNING code",JSON.stringify(next),room.code,room.version);}
async function roomScores(code:string,lo=0,hi=99){return all("SELECT user_id AS userId,SUM(points) AS score,SUM(correct) AS correct,COUNT(*) AS answered FROM room_answers WHERE room=? AND seq>=? AND seq<? GROUP BY user_id",code,lo,hi);}
async function completeRoom(room:Row){const s:RoomState=room.state,scores=await roomScores(room.code);for(const id of s.roster){const score=scores.find(p=>p.userId===id),win=s.winners.length===1&&s.winners.includes(id)?1:0,claim=crypto.randomUUID();await db().batch([statement("INSERT OR IGNORE INTO rewards(user_id,kind,scope,claim,created_at) VALUES(?,'match',?,?,?)",id,room.code,claim,Date.now()),statement("UPDATE accounts SET pvp_matches=pvp_matches+1,pvp_wins=pvp_wins+?,pvp_points=pvp_points+?,xp=xp+? WHERE id=? AND EXISTS(SELECT 1 FROM rewards WHERE user_id=? AND kind='match' AND scope=? AND claim=?)",win,Math.max(0,score?.score??0),(score?.correct??0)*3+win*20,id,id,room.code,claim)]);}}
// In-progress games from earlier releases keep their original score boundaries.
const roundSize=(room:Row)=>room.config.questionsPerRound===QUESTIONS_PER_ROUND||room.state.stage==="lobby"?QUESTIONS_PER_ROUND:5;
function matchDecided(room:Row){const s:RoomState=room.state;return s.round>=MATCH_ROUNDS-1||(room.config.mode==="duel"&&s.roster.some(id=>s.rounds.filter(r=>r.winners.includes(id)).length>=2));}
async function advanceRoom(code:string){
  let room=await getRoom(code);const s=room.state,now=Date.now();let next:RoomState|null=null;
  if(s.stage==="question"){
    const count=await first("SELECT COUNT(*) AS n FROM room_answers WHERE room=? AND seq=?",code,s.seq);
    if(now>=s.deadline||Number(count?.n)>=s.roster.length){
      next={...s,stage:"reveal",revealUntil:0,roundUntil:0};
      const size=roundSize(room);
      if(s.qindex===size-1){const rows=await roomScores(code,s.round*size,(s.round+1)*size),scores=s.roster.map(userId=>({userId,score:rows.find(p=>p.userId===userId)?.score??0}));next={...next,stage:"round_over",rounds:[...s.rounds,{round:s.round,scores,winners:topPlayers(scores)}]};}
    }
  }
  // Complete a last-question reveal saved by an earlier release without changing its round size.
  if(s.stage==="reveal"&&s.qindex===roundSize(room)-1){const size=roundSize(room),rows=await roomScores(code,s.round*size,(s.round+1)*size),scores=s.roster.map(userId=>({userId,score:rows.find(p=>p.userId===userId)?.score??0}));next={...s,stage:"round_over",roundUntil:0,rounds:s.rounds.some(r=>r.round===s.round)?s.rounds:[...s.rounds,{round:s.round,scores,winners:topPlayers(scores)}]};}
  if(next){await changeRoom(room,next);room=await getRoom(code);}if(room.state.stage==="finished")await completeRoom(room);return room;
}
async function nextRoom(code:string,u:Row,b:Row){
  let room=await getRoom(code);if(room.host_id!==u.id)fail("Only the host can start the next question.",403);
  room=await advanceRoom(code);const s=room.state,now=Date.now();
  if(s.stage==="finished")return json(await publicRoom(code,u));
  if(b.seq!==s.seq)fail("The match has already moved on. Please use the latest question.",409);
  if(s.stage!=="reveal"&&s.stage!=="round_over")fail("Wait for everyone to answer or for the answering time to end.",409);
  let next:RoomState;
  if(s.stage==="round_over"&&matchDecided(room)){
    const victories=s.roster.map(userId=>({userId,score:s.rounds.filter(r=>r.winners.includes(userId)).length}));let winners=topPlayers(victories);
    if(winners.length>1){const totals=await roomScores(code);winners=topPlayers(winners.map(userId=>({userId,score:totals.find(p=>p.userId===userId)?.score??0})));}
    next={...s,stage:"finished",winners};
  }else{
    const newRound=s.stage==="round_over";
    next={...s,stage:"question",round:s.round+(newRound?1:0),qindex:newRound?0:s.qindex+1,seq:s.seq+1,startsAt:now,deadline:now+QUESTION_MS,revealUntil:0,roundUntil:0};
  }
  await changeRoom(room,next);return json(await publicRoom(code,u));
}
async function publicRoom(code:string,u:Row){
  const room=await advanceRoom(code),s=room.state,players=await members(code);if(!players.some(p=>p.user_id===u.id))fail("Join this room first.",403);
  const reveal=["reveal","round_over","finished"].includes(s.stage),visibleHi=reveal?s.seq+1:s.seq;
  const [answers,total,roundScores]=await Promise.all([all("SELECT user_id,answer,correct,points,boost FROM room_answers WHERE room=? AND seq=?",code,s.seq),roomScores(code,0,visibleHi),roomScores(code,s.round*roundSize(room),visibleHi)]),mine=answers.find(a=>a.user_id===u.id),q=s.ids?.[s.seq]?questions.get(s.ids[s.seq]):null;
  const standings=players.map(p=>{const score=roundScores.find(x=>x.userId===p.user_id),sum=total.find(x=>x.userId===p.user_id);return {id:p.user_id,username:p.username,theme:p.theme,title:p.title,boostUsed:!!p.boost_used,answered:answers.some(a=>a.user_id===p.user_id),roundScore:score?.score??0,totalScore:sum?.score??0,correct:sum?.correct??0,roundWins:s.rounds.filter(r=>r.winners.includes(p.user_id)).length};}).sort((a,b)=>b.roundScore-a.roundScore||b.totalScore-a.totalScore||a.username.localeCompare(b.username));
  const index=standings.findIndex(p=>p.id===u.id),rival=index>0?standings[index-1]:standings.length>1?standings[1]:null;
  return {code,version:room.version,hostId:room.host_id,config:room.config,questionsPerRound:roundSize(room),canAdvance:room.host_id===u.id&&["reveal","round_over"].includes(s.stage),nextLabel:s.stage==="round_over"?(matchDecided(room)?"View match results":`Start round ${s.round+2}`):"Next question",stage:s.stage,round:s.round+1,qindex:s.qindex+1,seq:s.seq,serverNow:Date.now(),startsAt:s.startsAt,deadline:s.deadline,revealUntil:s.revealUntil,roundUntil:s.roundUntil,players:standings,question:q&&(reveal||Date.now()>=s.startsAt)?publicQuestion(q):null,answer:reveal&&q?q.answer:null,explanation:reveal&&q?explanation(q):null,myAnswer:mine?{answer:!!mine.answer,...(reveal?{correct:!!mine.correct,points:mine.points}:{}),boost:!!mine.boost}:null,rounds:s.rounds,winners:s.winners,rival:rival?{username:rival.username,gap:Math.abs((standings[index]?.roundScore??0)-rival.roundScore),ahead:index===0}:null};
}
async function createRoom(u:Row,b:Row){
  const now=Date.now(),recent=await first("SELECT COUNT(*) AS n FROM rooms WHERE host_id=? AND created_at>?",u.id,now-60*60*1000);if(Number(recent?.n)>=20)fail("You’ve created several rooms. Please reuse a recent room or try again later.",429);
  const config={course,questionsPerRound:QUESTIONS_PER_ROUND,mode:b.mode==="party"?"party":"duel",topic:topics.some(t=>t.name===b.topic)?b.topic:"all",boosts:b.boosts!==false},alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for(let n=0;n<5;n++){const code=[...crypto.getRandomValues(new Uint8Array(6))].map(x=>alphabet[x%alphabet.length]).join("");try{const state:RoomState={stage:"lobby",seq:0,round:0,qindex:0,startsAt:0,deadline:0,revealUntil:0,roundUntil:0,ids:[],roster:[],rounds:[],winners:[]};await db().batch([statement("INSERT INTO rooms(code,host_id,config,state,created_at,expires_at) VALUES(?,?,?,?,?,?)",code,u.id,JSON.stringify(config),JSON.stringify(state),now,now+DAY),statement("INSERT INTO room_players(room,user_id,joined_at) VALUES(?,?,?)",code,u.id,now)]);return json(await publicRoom(code,u));}catch(e){if(!String(e).includes("UNIQUE"))throw e;}}
  fail("Couldn’t create a room. Please try again.",503);
}
async function joinRoom(code:string,u:Row){const room=await getRoom(code),existing=await first("SELECT * FROM room_players WHERE room=? AND user_id=?",code,u.id);if(existing)return json(await publicRoom(code,u));if(room.state.stage!=="lobby")fail("This match has already started. Ask the host for a new room.",409);const max=room.config.mode==="duel"?2:20;await run("INSERT OR IGNORE INTO room_players(room,user_id,joined_at) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM room_players WHERE room=?)<? AND EXISTS(SELECT 1 FROM rooms WHERE code=? AND version=? AND json_extract(state,'$.stage')='lobby')",code,u.id,Date.now(),code,max,code,room.version);if(!await first("SELECT user_id FROM room_players WHERE room=? AND user_id=?",code,u.id))fail("This room is full or has just started.",409);return json(await publicRoom(code,u));}
async function startRoom(code:string,u:Row){const room=await getRoom(code);if(room.host_id!==u.id)fail("Only the host can start this match.",403);if(room.state.stage!=="lobby")return json(await publicRoom(code,u));const players=await members(code);if(players.length<2)fail("At least two players are needed to start.");const pool=bank.filter(q=>room.config.topic==="all"||q.topic===room.config.topic),ids:string[]=[];while(ids.length<QUESTIONS_PER_ROUND*MATCH_ROUNDS)ids.push(...shuffled(pool).slice(0,QUESTIONS_PER_ROUND*MATCH_ROUNDS-ids.length).map(q=>q.id));const now=Date.now();const nextState={...room.state,stage:"question",ids,roster:[],startsAt:now,deadline:now+QUESTION_MS};await first("UPDATE rooms SET config=?,state=json_set(?, '$.roster', json((SELECT json_group_array(user_id) FROM room_players WHERE room=?))),version=version+1 WHERE code=? AND version=? RETURNING code",JSON.stringify({...room.config,questionsPerRound:QUESTIONS_PER_ROUND}),JSON.stringify(nextState),code,code,room.version);return json(await publicRoom(code,u));}
async function answerRoom(code:string,u:Row,b:Row){
  const room=await advanceRoom(code),s=room.state,now=Date.now();if(!s.roster.includes(u.id))fail("You’re not in this match.",403);if(s.stage!=="question"||b.seq!==s.seq||now<s.startsAt||now>=s.deadline)fail("This question isn’t accepting answers. The next update will appear shortly.",409);if(typeof b.answer!=="boolean")fail("Choose true or false.");
  const player=await first("SELECT * FROM room_players WHERE room=? AND user_id=?",code,u.id),boost=!!b.boost&&!!room.config.boosts;if(boost&&player?.boost_used)fail("You’ve already used your double down.");const q=questions.get(s.ids[s.seq])!,correct=b.answer===q.answer,elapsed=now-s.startsAt,points=scoreAnswer(correct,elapsed,boost),claim=crypto.randomUUID();
  await db().batch([
    statement("INSERT OR IGNORE INTO room_answers(room,seq,user_id,question_id,answer,correct,elapsed,boost,points,claim,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM rooms WHERE code=? AND version=? AND json_extract(state,'$.stage')='question') AND EXISTS(SELECT 1 FROM room_players WHERE room=? AND user_id=? AND (?=0 OR boost_used=0))",code,s.seq,u.id,q.id,b.answer?1:0,correct?1:0,elapsed,boost?1:0,points,claim,now,code,room.version,code,u.id,boost?1:0),
    statement("UPDATE room_players SET boost_used=1 WHERE room=? AND user_id=? AND ?=1 AND EXISTS(SELECT 1 FROM room_answers WHERE room=? AND seq=? AND user_id=? AND claim=?)",code,u.id,boost?1:0,code,s.seq,u.id,claim),
  ]);const accepted=await first("SELECT user_id FROM room_answers WHERE room=? AND seq=? AND user_id=?",code,s.seq,u.id);if(!accepted)fail("That question has just closed. Please wait for the next one.",409);return json(await publicRoom(code,u));
}
async function leaderboard(){return json({practice:await all("SELECT id,username,theme,title,attempts,correct,unique_answered AS uniqueAnswered,first_correct AS firstCorrect,xp FROM accounts WHERE unique_answered>0 ORDER BY CASE WHEN unique_answered>=20 THEN 0 ELSE 1 END,CAST(first_correct AS REAL)/unique_answered DESC,unique_answered DESC,username_key LIMIT 50"),coverage:await all("SELECT id,username,theme,title,attempts,unique_answered AS uniqueAnswered,first_correct AS firstCorrect,xp,RANK() OVER (ORDER BY unique_answered DESC) AS rank FROM accounts WHERE unique_answered>0 ORDER BY unique_answered DESC,username_key LIMIT 50"),pvp:await all("SELECT id,username,theme,title,pvp_wins AS wins,pvp_matches AS matches,pvp_points AS points FROM accounts WHERE pvp_matches>0 ORDER BY pvp_wins DESC,pvp_points DESC,pvp_matches ASC,username_key LIMIT 50"),minimum:20});}
async function handleCourseRequest(req:Request){
  try{const url=new URL(req.url),path=url.pathname.replace(/^\/api\/?/,"").split("/").filter(Boolean),method=req.method;
    if(method==="POST"&&req.headers.get("sec-fetch-site")==="cross-site")fail("Please open the site directly to continue.",403);
    if(path[0]==="meta")return json({course,topics,bankCount:bank.length});if(path[0]==="auth"&&method==="POST")return await auth(req,path[1],await readBody(req));const u=await currentUser(req);if(path[0]==="me")return json({user:u?safeUser(u):null});if(!u)fail("Please sign in to continue.",401);
    if(path[0]==="written"){if(course!=="cs203")fail("The written arena uses the CS203 question bank.",403);return await handleWrittenRequest(req,u,path.slice(1),db());}
    if(path[0]==="dashboard")return await dashboard(u);if(path[0]==="leaderboard")return await leaderboard();if(path[0]==="practice"&&path[1]==="next"&&method==="GET")return await nextPractice(u,url.searchParams);if(path[0]==="practice"&&path[1]==="answer"&&method==="POST")return await answerPractice(u,await readBody(req));
    if(path[0]==="profile"&&method==="POST"){const b=await readBody(req),theme=themes.find(t=>t.id===b.theme&&t.xp<=u.xp),title=titles.find(t=>t.name===b.title&&t.xp<=u.xp);if(!theme||!title)fail("Earn more XP to unlock that style.");await run("UPDATE accounts SET theme=?,title=? WHERE id=?",theme.id,title.name,u.id);return json({ok:true});}
    if(path[0]==="rooms"){if(path.length===1&&method==="POST")return await createRoom(u,await readBody(req));const code=String(path[1]??"").toUpperCase();if(!/^[A-Z2-9]{6}$/.test(code))fail("Enter the six-character room code.");if(path[2]==="join"&&method==="POST")return await joinRoom(code,u);if(path[2]==="start"&&method==="POST")return await startRoom(code,u);if(path[2]==="answer"&&method==="POST")return await answerRoom(code,u,await readBody(req));if(path[2]==="next"&&method==="POST")return await nextRoom(code,u,await readBody(req));if(path.length===2&&method==="GET")return json(await publicRoom(code,u));}fail("Not found.",404);
  }catch(e){const err=e as Error&{status?:number};if(!err.status)console.error("Quiz request failed",err.message,err.stack);return json({error:err.status?err.message:"Something went wrong. Please try again."},err.status??500);}
}
return handleCourseRequest;
}

const handlers={cs203:createQuizHandler(cs203Bank,"cs203"),cs103:createQuizHandler(cs103Bank,"cs103")};
export async function handleQuizRequest(req:Request){
  const requested=req.headers.get("X-Quiz-Course")??new URL(req.url).searchParams.get("course");
  if(requested&&requested!=="cs203"&&requested!=="cs103")return Response.json({error:"Unknown quiz course."},{status:400,headers:{"Cache-Control":"no-store"}});
  return handlers[requested==="cs103"?"cs103":"cs203"](req);
}
