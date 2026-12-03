import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { build } from 'esbuild';

// Exercise the real request handler and SQL, using an in-memory SQLite D1 adapter.
const sqlite=new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(name=>name.endsWith('.sql')).sort())sqlite.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
class Bound {
  constructor(sql,args=[]){this.sql=sql;this.args=args;}
  bind(...args){return new Bound(this.sql,args);}
  async first(){return sqlite.prepare(this.sql).get(...this.args)??null;}
  async all(){return {results:sqlite.prepare(this.sql).all(...this.args)};}
  async run(){const r=sqlite.prepare(this.sql).run(...this.args);return {success:true,meta:{changes:Number(r.changes)}};}
}
globalThis.__quizTestEnv={DB:{prepare:sql=>new Bound(sql),async batch(items){sqlite.exec('BEGIN');try{const out=[];for(const item of items)out.push(await item.run());sqlite.exec('COMMIT');return out;}catch(e){sqlite.exec('ROLLBACK');throw e;}}}};
mkdirSync(new URL('../outputs/',import.meta.url),{recursive:true});
await build({entryPoints:[new URL('../lib/quiz-server.ts',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')],outfile:new URL('../outputs/server-test.mjs',import.meta.url).pathname.replace(/^\/(\w:)/,'$1'),bundle:true,platform:'node',format:'esm',plugins:[{name:'test-env',setup(b){b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'test-env',namespace:'test-env'}));b.onLoad({filter:/.*/,namespace:'test-env'},()=>({contents:'export const env = globalThis.__quizTestEnv;'}));}}]});
const {handleQuizRequest}=await import('../outputs/server-test.mjs');
const {scoreAnswer,singaporeDay,weekStart}=await import('../lib/quiz-core.ts');
const bank=JSON.parse(readFileSync(new URL('../data/questions.json',import.meta.url),'utf8')),byId=new Map(bank.map(q=>[q.id,q]));
const DAY_MS=86_400_000; const realNow=Date.now;let clock=realNow();Date.now=()=>clock;
let checks=0;
function check(condition,message){assert.ok(condition,message);checks++;}
async function call(path,body,cookie='',course='cs203'){
  const r=await handleQuizRequest(new Request('http://localhost/api/'+path,{method:body===undefined?'GET':'POST',headers:{'X-Quiz-Course':course,...(cookie?{cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
  const data=await r.json();return {status:r.status,data,cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
async function ok(path,body,cookie,course='cs203'){const r=await call(path,body,cookie,course);assert.equal(r.status,200,JSON.stringify(r.data));checks++;return r.data;}
try{
  check(bank.length>0&&new Set(bank.map(q=>q.id)).size===bank.length,'Demo bank has unique IDs');
  check(scoreAnswer(true,0)===120&&scoreAnswer(false,0,true)===-100,'Scoring and Double Down follow the game rules');
  check((await call('practice/next')).status===401,'Practice requires a session');
  const alice=await call('auth/register',{username:'Demo_Alice',password:'demo-only-alice'}),bob=await call('auth/register',{username:'Demo_Bob',password:'demo-only-bob'}),guest=await call('auth/register',{username:'Demo_Guest',password:'demo-only-guest'});
  check(alice.status===200&&bob.status===200&&guest.status===200,'Demo accounts register');
  const ac=alice.cookie,bc=bob.cookie,gc=guest.cookie;
  check((await call('auth/login',{username:'Demo_Alice',password:'incorrect'})).status===401,'Incorrect passwords are rejected');
  check((await call('auth/register',{username:'has space',password:'demo-password'})).status===400,'Usernames with spaces are rejected');
  const meta=await ok('meta',undefined,ac);check(meta.bankCount===bank.length,'Metadata counts the supplied bank');
  const next=await ok('practice/next',undefined,ac),q=byId.get(next.question.id);
  check(!('answer' in next.question)&&!('explanation' in next.question),'Practice hides the answer key');
  const answer=await ok('practice/answer',{ticket:next.ticket,answer:q.answer},ac);check(answer.correct,'Practice grades the submitted answer');
  await ok('practice/answer',{ticket:next.ticket,answer:q.answer},ac);
  const dash=await ok('dashboard',undefined,ac);check(dash.user.attempts===1&&dash.user.uniqueAnswered===1,'Duplicate answers cannot inflate progress');
  const created=await ok('rooms',{mode:'duel',boosts:true},ac),code=created.code;
  check((await call('rooms/'+code,undefined,gc)).status===403,'Nonmembers cannot inspect the room');
  await ok('rooms/'+code+'/join',{},bc);
  check((await call('rooms/'+code+'/start',{},bc)).status===403,'Only the host can start the match');
  let room=await ok('rooms/'+code+'/start',{},ac);
  check(room.stage==='question'&&room.startsAt===clock&&room.questionsPerRound===10,'The first question starts immediately');
  for(let index=0;index<20;index++){
    clock=room.startsAt+1000;
    const correct=byId.get(room.question.id).answer,seq=room.seq;
    check((await call('rooms/'+code+'/next',{seq},ac)).status===409,'Host cannot skip unanswered questions');
    await ok('rooms/'+code+'/answer',{seq,answer:correct,boost:index===0},ac);
    const hidden=await ok('rooms/'+code,undefined,bc);check(hidden.answer===null&&hidden.myAnswer===null,'Opponent answer stays private until reveal');
    await ok('rooms/'+code+'/answer',{seq,answer:!correct,boost:index===0},bc);
    room=await ok('rooms/'+code,undefined,ac);check(room.answer===correct&&room.canAdvance,'Host advances only after reveal');
    check((await call('rooms/'+code+'/next',{seq},bc)).status===403,'Guests cannot advance the match');
    room=await ok('rooms/'+code+'/next',{seq},ac);
  }
  check(room.stage==='finished'&&room.winners.includes(alice.data.user.id),'Two winning rounds complete the match');
  const algebra=await ok('meta',undefined,ac,'cs103');check(algebra.course==='cs103'&&algebra.bankCount>0,'The other course has independent sample metadata');
  const isolated=await ok('dashboard',undefined,ac,'cs103');check(isolated.user.attempts===0,'Course progress stays isolated');
  console.log('PASS: '+checks+' demo integration checks covering accounts, privacy, practice, scoring and host-controlled PvP.');
}finally{Date.now=realNow;sqlite.close();delete globalThis.__quizTestEnv;}
