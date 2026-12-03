import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { build } from 'esbuild';
import { gradeWrittenAnswers, validateWrittenGrades, writtenPoints } from '../lib/written-grading.ts';

// Real handlers and SQL; the grading service is deterministic and never uses the network.
const sqlite=new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(name=>name.endsWith('.sql')).sort())sqlite.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
class Bound {
  constructor(sql,args=[]){this.sql=sql;this.args=args;}
  bind(...args){return new Bound(this.sql,args);}
  async first(){return sqlite.prepare(this.sql).get(...this.args)??null;}
  async all(){return {results:sqlite.prepare(this.sql).all(...this.args)};}
  async run(){const result=sqlite.prepare(this.sql).run(...this.args);return {success:true,meta:{changes:Number(result.changes)}};}
}
globalThis.__writtenTestEnv={
  DB:{prepare:sql=>new Bound(sql),async batch(items){sqlite.exec('BEGIN');try{const result=[];for(const item of items)result.push(await item.run());sqlite.exec('COMMIT');return result;}catch(error){sqlite.exec('ROLLBACK');throw error;}}},
  OPENAI_API_KEY:'testkey',OPENAI_GRADING_MODEL:'gpt-6-luna',
};
mkdirSync(new URL('../outputs/',import.meta.url),{recursive:true});
await build({entryPoints:[new URL('../lib/quiz-server.ts',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')],outfile:new URL('../outputs/written-server-test.mjs',import.meta.url).pathname.replace(/^\/(\w:)/,'$1'),bundle:true,platform:'node',format:'esm',plugins:[{name:'test-env',setup(builder){builder.onResolve({filter:/^cloudflare:workers$/},()=>({path:'test-env',namespace:'test-env'}));builder.onLoad({filter:/.*/,namespace:'test-env'},()=>({contents:'export const env = globalThis.__writtenTestEnv;'}));}}]});
const {handleQuizRequest}=await import('../outputs/written-server-test.mjs');
const bank=JSON.parse(readFileSync(new URL('../data/cs203-short-answers.json',import.meta.url),'utf8'));
const realNow=Date.now,realFetch=globalThis.fetch;let clock=realNow();Date.now=()=>clock;
let checks=0,gradingCalls=0,gradingMode='normal',gradingGate=null,lastGradingInput=null;
function check(condition,message){assert.ok(condition,message);checks++;}
async function call(path,body,cookie='',course='cs203'){
  const response=await handleQuizRequest(new Request('http://localhost/api/'+path,{method:body===undefined?'GET':'POST',headers:{'X-Quiz-Course':course,...(cookie?{cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
  return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
async function ok(path,body,cookie,course='cs203'){const result=await call(path,body,cookie,course);assert.equal(result.status,200,JSON.stringify(result.data));checks++;return result.data;}

globalThis.fetch=async(input,options)=>{
  assert.equal(String(input),'https://api.openai.com/v1/responses','Tests must never make a real network request');
  gradingCalls++;
  const body=JSON.parse(options.body),userInput=body.input.find(item=>item.role==='user');
  lastGradingInput=JSON.parse(userInput.content);
  check(!JSON.stringify(lastGradingInput).includes('Written_Alice')&&!JSON.stringify(lastGradingInput).includes('Written_Bob'),'Grader receives anonymous answers');
  check(body.model==='gpt-6-luna','Server selects the configured grading model');
  if(gradingGate)await gradingGate;
  if(gradingMode==='provider-error')return Response.json({error:{message:'Temporary test provider failure'}},{status:503});
  const criteria=lastGradingInput.question.rubric;
  const grades=lastGradingInput.answers.map(answer=>({
    answerId:answer.answerId,
    criteria:criteria.map((criterion,index)=>{
      const maximum=criterion.maxMarks??criterion.marks;
      const earned=answer.text.includes('FULL')?maximum:answer.text.includes('PARTIAL')&&index===0?Math.min(0.5,maximum):0;
      return {id:criterion.id,earnedMarks:gradingMode==='invalid-marks'?maximum+0.5:earned,evidence:earned?(gradingMode==='invalid-evidence'?'This sentence was not submitted':answer.text):'',feedback:earned?'Identifies a rubric point.':'This rubric point is absent.'};
    }),
    summary:'Deterministic grading test feedback.',
  }));
  return Response.json({id:'resp_test',status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({grades})}]}]});
};

try{
  check(bank.length>0&&new Set(bank.map(question=>question.id)).size===bank.length,'Written bank imports every question once');
  check(bank.every(question=>question.rubric.length>0&&question.rubric.reduce((total,criterion)=>total+criterion.maxMarks,0)===question.marks),'Every fixed rubric allocates exactly its question marks');
  const validationQuestion=bank[0],validationAnswers=[{answerId:'test-answer',text:'Exact supporting text'}],validGrade={grades:[{answerId:'test-answer',criteria:validationQuestion.rubric.map(criterion=>({id:criterion.id,earnedMarks:0,evidence:'',feedback:'Point absent.'})),summary:'Missing the required ideas.'}]};
  check(validateWrittenGrades(validationQuestion,validationAnswers,validGrade)[0].earnedMarks===0,'A valid zero-credit rubric response is accepted');
  for(const earnedMarks of [-0.5,0.25,validationQuestion.rubric[0].maxMarks+0.5]){
    const invalid=structuredClone(validGrade);invalid.grades[0].criteria[0].earnedMarks=earnedMarks;invalid.grades[0].criteria[0].evidence=validationAnswers[0].text;
    assert.throws(()=>validateWrittenGrades(validationQuestion,validationAnswers,invalid));checks++;
  }
  for(const alter of [value=>{value.grades[0].criteria[0].id='unknown';},value=>{value.grades[0].criteria[1].id=value.grades[0].criteria[0].id;},value=>{value.grades[0].criteria.pop();},value=>{value.grades[0].answerId='another-answer';},value=>{value.grades[0].criteria[0].earnedMarks=0.5;value.grades[0].criteria[0].evidence='Fabricated evidence';}]){
    const invalid=structuredClone(validGrade);alter(invalid);assert.throws(()=>validateWrittenGrades(validationQuestion,validationAnswers,invalid));checks++;
  }
  check(writtenPoints(0,5,0).totalPoints===0&&writtenPoints(5,5,0).totalPoints===110&&writtenPoints(5,5,300_000).totalPoints===100,'Bonus rewards earned marks and stays between zero and ten percent');
  // Exercise provider selection directly so the arena mock never calls an external service.
  const arenaFetch=globalThis.fetch,providerCalls=[];
  let providerMode='success';
  const providerSettings={OPENAI_API_KEY:'primary-test-key',OPENAI_GRADING_MODEL:'primary-test-model',DEEPSEEK_API_KEY:'backup-test-key',DEEPSEEK_GRADING_MODEL:'backup-test-model'};
  globalThis.fetch=async(input,options)=>{
    const url=String(input),isPrimary=url==='https://api.openai.com/v1/responses';
    assert.ok(isPrimary||url==='https://api.deepseek.com/chat/completions','Provider tests never use real network endpoints');
    providerCalls.push(isPrimary?'OpenAI':'DeepSeek');
    const body=JSON.parse(options.body),payload=JSON.parse(isPrimary?body.input.find(item=>item.role==='user').content:body.messages.find(item=>item.role==='user').content);
    check(payload.question.id===validationQuestion.id&&JSON.stringify(payload.answers)===JSON.stringify(validationAnswers),'Both providers receive the same fixed question and anonymous answers');
    check(body.model===(isPrimary?'primary-test-model':'backup-test-model'),'Each provider uses its own configured model');
    check(options.headers.Authorization===`Bearer ${isPrimary?'primary-test-key':'backup-test-key'}`,'Each provider uses only its matching credential');
    if(isPrimary&&providerMode==='http-error')return Response.json({error:{message:'Primary test outage'}},{status:503});
    const output=structuredClone(validGrade);
    if(isPrimary&&['schema-invalid','both-invalid'].includes(providerMode)||!isPrimary&&providerMode==='both-invalid')output.grades[0].criteria[0].id='invented-criterion';
    if(isPrimary)return Response.json({status:providerMode==='incomplete'?'incomplete':'completed',output:[{content:[{type:'output_text',text:JSON.stringify(output)}]}]});
    return Response.json({choices:[{finish_reason:providerMode==='backup-truncated'?'length':'stop',message:{content:JSON.stringify(output)}}]});
  };
  try{
    let marked=await gradeWrittenAnswers(validationQuestion,validationAnswers,providerSettings);
    check(marked.provider==='OpenAI'&&marked.model==='primary-test-model'&&providerCalls.join(',')==='OpenAI','A successful primary response takes precedence and never calls the backup');
    for(const mode of ['http-error','schema-invalid','incomplete']){
      providerMode=mode;providerCalls.length=0;
      marked=await gradeWrittenAnswers(validationQuestion,validationAnswers,providerSettings);
      check(marked.provider==='DeepSeek fallback'&&marked.model==='backup-test-model'&&marked.grades[0].earnedMarks===0&&providerCalls.join(',')==='OpenAI,DeepSeek',`The backup grades the original answers after a primary ${mode}`);
    }
    providerMode='both-invalid';providerCalls.length=0;
    await assert.rejects(()=>gradeWrittenAnswers(validationQuestion,validationAnswers,providerSettings),/fixed rubric/);checks++;
    check(providerCalls.join(',')==='OpenAI,DeepSeek','A backup schema violation is rejected instead of accepting invalid marks');
    providerMode='success';providerCalls.length=0;
    marked=await gradeWrittenAnswers(validationQuestion,validationAnswers,{DEEPSEEK_API_KEY:'backup-test-key',DEEPSEEK_GRADING_MODEL:'backup-test-model'});
    check(marked.provider==='DeepSeek fallback'&&providerCalls.join(',')==='DeepSeek','A configured backup works when no primary key is set');
    providerMode='backup-truncated';providerCalls.length=0;
    await assert.rejects(()=>gradeWrittenAnswers(validationQuestion,validationAnswers,{DEEPSEEK_API_KEY:'backup-test-key',DEEPSEEK_GRADING_MODEL:'backup-test-model'}),/incomplete/);checks++;
    check(providerCalls.join(',')==='DeepSeek','A truncated backup response cannot award marks');
    providerCalls.length=0;
    await assert.rejects(()=>gradeWrittenAnswers(validationQuestion,validationAnswers,{}),/not configured/);checks++;
    check(providerCalls.length===0,'Missing provider configuration causes no API call');
  }finally{globalThis.fetch=arenaFetch;}
  check((await call('written/meta')).status===401,'Written arena requires a session');
  const alice=await call('auth/register',{username:'Written_Alice',password:'written-test-alice'}),bob=await call('auth/register',{username:'Written_Bob',password:'written-test-bob'}),guest=await call('auth/register',{username:'Written_Guest',password:'written-test-guest'});
  check(alice.status===200&&bob.status===200&&guest.status===200,'Written arena reuses regular accounts');
  const ac=alice.cookie,bc=bob.cookie,gc=guest.cookie,aid=alice.data.user.id,bid=bob.data.user.id;
  check((await call('written/meta',undefined,ac,'cs103')).status===403,'Written CS203 arena is unavailable in the CS103 course');
  check((await call('written/rooms',{questionCount:1},ac,'cs103')).status===403,'Cross-course room creation is rejected');
  const meta=await ok('written/meta',undefined,ac);
  check(meta.bankCount===bank.length&&meta.topics.length>0,'Written arena metadata comes from its own bank');
  check(meta.predictionWeighting===bank.some(question=>(question.selectionWeight??1)>1),'Metadata reports whether a private prediction profile is loaded');
  check((await call('written/rooms',{questionCount:1,selection:'invalid'},ac)).status===400,'Unknown question mixes are rejected');
  check((await call('written/rooms',{mode:'duel',questionCount:2},ac)).status===400,'Unsupported question counts are rejected');
  async function match(questionCount=1,selection){
    const room=await ok('written/rooms',{mode:'duel',topic:'all',questionCount,...(selection?{selection}:{})},ac);
    check(room.config.selection===(selection??'predicted'),'New matches default to exam focus and preserve an explicit equal-chance choice');
    check(/^SA[A-Z2-9]{6}$/.test(room.code),'Written room codes use their own namespace');
    await ok(`written/rooms/${room.code}/join`,{},bc);
    const started=await ok(`written/rooms/${room.code}/start`,{},ac);
    const state=JSON.parse(sqlite.prepare('SELECT state FROM written_rooms WHERE code=?').get(room.code).state);
    check(new Set(state.ids).size===Math.min(bank.length,questionCount),'The chosen sequence has no duplicates before its pool is exhausted');
    clock=Math.max(clock,startTime(started)+1);
    return ok(`written/rooms/${room.code}`,undefined,ac);
  }
  function checkQuestionPrivacy(room){
    check(room.stage==='question'&&typeof room.question.prompt==='string','Players receive a written prompt during the question');
    function hasGradingSecret(value){return value&&typeof value==='object'&&Object.entries(value).some(([key,item])=>['modelAnswer','gradingNotes','rubric','criteria'].includes(key)&&item!=null&&item!==''&&(!Array.isArray(item)||item.length>0)||hasGradingSecret(item));}
    check(!hasGradingSecret(room),'Model answer, rubric and grading notes stay private before grading');
    check(!JSON.stringify(room).includes('selectionWeight'),'Private per-question prediction weights are not sent to clients');
  }
  function startTime(room){return room.startsAt??room.deadline-300_000;}
  function resultFor(room,userId){return room.results.find(result=>result.userId===userId);}
  let room=await match(3),code=room.code;
  checkQuestionPrivacy(room);
  check(room.deadline-startTime(room)===300_000,'Each written question gives exactly five minutes');
  check((await call(`written/rooms/${code}`,undefined,gc)).status===403,'Non-members cannot read a written room');
  check((await call(`written/rooms/${code}/grade`,{},gc)).status===403,'Non-members cannot trigger a paid grading request');
  check((await call(`written/rooms/${code}/next`,{seq:room.seq},bc)).status===403,'Only the host can advance the written room');
  check((await call(`written/rooms/${code}`,undefined,ac,'cs103')).status===403,'Existing written rooms reject cross-course requests');
  clock=startTime(room)+1000;
  check((await call(`written/rooms/${code}/answer`,{seq:room.seq,text:'   '},ac)).status===400,'A blank answer cannot be locked for early credit');
  check((await call(`written/rooms/${code}/answer`,{seq:room.seq,text:'x'.repeat(20001)},ac)).status===400,'Written answers respect the server-side text limit');
  await ok(`written/rooms/${code}/draft`,{seq:room.seq,text:'Private draft from Alice'},ac);
  const ownDraft=await ok(`written/rooms/${code}`,undefined,ac),otherDraft=await ok(`written/rooms/${code}`,undefined,bc);
  check(JSON.stringify(ownDraft).includes('Private draft from Alice')&&!JSON.stringify(otherDraft).includes('Private draft from Alice'),'Autosaved drafts are visible only to their author');
  check(gradingCalls===0,'Autosaving a draft never grades or submits it');
  await ok(`written/rooms/${code}/answer`,{seq:room.seq,text:'PARTIAL Alice evidence'},ac);
  const firstSubmission=await ok(`written/rooms/${code}`,undefined,ac),waiting=await ok(`written/rooms/${code}`,undefined,bc);
  check(waiting.stage==='question'&&gradingCalls===0,'Grading waits until every player submits or time expires');
  check(!JSON.stringify(waiting).includes('PARTIAL Alice evidence'),'An opponent cannot read a submitted answer while still answering');
  await call(`written/rooms/${code}/answer`,{seq:room.seq,text:'FULL replacement attempt'},ac);
  check(!JSON.stringify(await ok(`written/rooms/${code}`,undefined,ac)).includes('FULL replacement attempt'),'A locked answer cannot be replaced by a duplicate submission');
  check((await call(`written/rooms/${code}/next`,{seq:room.seq},ac)).status===409,'The host cannot skip a question before grading');
  clock=startTime(room)+200_000;
  await ok(`written/rooms/${code}/answer`,{seq:room.seq,text:'FULL Bob evidence'},bc);
  room=await ok(`written/rooms/${code}/grade`,{},ac);
  check(room.stage==='reveal'&&gradingCalls===1,'One grading call grades all submitted answers together');
  check(lastGradingInput.answers.some(answer=>answer.text==='PARTIAL Alice evidence')&&!lastGradingInput.answers.some(answer=>answer.text.includes('replacement')),'Grading uses immutable final answers');
  check(lastGradingInput.question.modelAnswer&&lastGradingInput.question.rubric.length>0,'The server sends the specific model answer and weighted rubric to the grader');
  const partial=resultFor(room,aid),full=resultFor(room,bid);
  check(partial.earnedMarks===0.5&&full.earnedMarks===full.maxMarks,'Weighted rubric grading supports partial credit and full credit');
  check(partial.basePoints===Math.round(partial.earnedMarks/partial.maxMarks*100)&&full.basePoints===100,'Each question normalizes rubric marks to 100 base points');
  check(partial.criteria.some(criterion=>criterion.earned===0.5&&criterion.evidence==='PARTIAL Alice evidence'),'Reveal includes grounded criterion-level partial-credit feedback');
  check(room.modelAnswer&&room.results.every(result=>typeof result.summary==='string'),'The reveal includes the model answer and player feedback');
  await ok(`written/rooms/${code}/grade`,{},bc);
  check(gradingCalls===1,'Repeated grading requests do not spend another API call');
  const previousSeq=room.seq;
  room=await ok(`written/rooms/${code}/next`,{seq:previousSeq},ac);
  check(room.stage==='question'&&room.seq===previousSeq+1,'The host can immediately start the next graded question');
  check((await call(`written/rooms/${code}/next`,{seq:previousSeq},ac)).status===409,'A repeated Next request cannot skip another question');
  clock=Math.max(clock,startTime(room)+1);room=await ok(`written/rooms/${code}`,undefined,ac);
  checkQuestionPrivacy(room);
  clock=startTime(room)+1000;
  await ok(`written/rooms/${code}/answer`,{seq:room.seq,text:'FULL early evidence'},ac);
  clock=startTime(room)+299_000;
  await ok(`written/rooms/${code}/answer`,{seq:room.seq,text:'FULL late evidence'},bc);
  room=await ok(`written/rooms/${code}/grade`,{},ac);
  const early=resultFor(room,aid),late=resultFor(room,bid);
  check(early.basePoints===100&&late.basePoints===100&&early.bonusPoints>late.bonusPoints,'Equal-quality earlier answers receive a small extra reward');
  check(early.bonusPoints===Math.round(early.basePoints*Math.max(0,0.1*(1-1000/300_000)))&&late.bonusPoints===Math.round(late.basePoints*Math.max(0,0.1*(1-299_000/300_000))),'Early bonus follows the configured diminishing ten-percent formula');
  room=await ok(`written/rooms/${code}/next`,{seq:room.seq},ac);
  clock=startTime(room)+100;
  await ok(`written/rooms/${code}/answer`,{seq:room.seq,text:'Unrelated zero-credit answer'},ac);
  await ok(`written/rooms/${code}/draft`,{seq:room.seq,text:'FULL draft never submitted'},bc);
  const callsBeforeDeadline=gradingCalls;
  const premature=await call(`written/rooms/${code}/grade`,{},ac);
  check([200,409].includes(premature.status)&&gradingCalls===callsBeforeDeadline,'A draft does not allow premature grading');
  clock=room.deadline+1;
  room=await ok(`written/rooms/${code}/grade`,{},ac);
  const zero=resultFor(room,aid),timeout=resultFor(room,bid);
  check(zero.basePoints===0&&zero.bonusPoints===0&&zero.totalPoints===0,'Submitting nonsense immediately cannot farm early-answer points');
  check(timeout.earnedMarks===0&&timeout.totalPoints===0&&!lastGradingInput.answers.some(answer=>answer.text==='FULL draft never submitted'),'Timeouts score zero and drafts are never graded as final answers');
  check((await call(`written/rooms/${code}/answer`,{seq:room.seq,text:'FULL too late'},bc)).status===409,'Answers cannot be submitted after the deadline');
  room=await ok(`written/rooms/${code}/next`,{seq:room.seq},ac);
  check(room.stage==='finished','The selected number of written questions completes the match');
  const savedProfiles=sqlite.prepare('SELECT * FROM written_profiles ORDER BY user_id').all();
  check(savedProfiles.length===2&&sqlite.prepare('SELECT COUNT(*) AS count FROM written_match_rewards').get().count===2,'A completed match saves one profile and reward record per participant');
  await ok(`written/rooms/${code}`,undefined,ac);
  await ok(`written/rooms/${code}`,undefined,bc);
  await call(`written/rooms/${code}/next`,{seq:room.seq},ac);
  check(JSON.stringify(sqlite.prepare('SELECT * FROM written_profiles ORDER BY user_id').all())===JSON.stringify(savedProfiles),'Finished match statistics and rewards are idempotent');

  // Failures remain visible and require an explicit host retry rather than polling spend.
  room=await match(1,'uniform');code=room.code;clock=startTime(room)+1000;
  await ok(`written/rooms/${code}/answer`,{seq:room.seq,text:'FULL Alice retry evidence'},ac);
  await ok(`written/rooms/${code}/answer`,{seq:room.seq,text:'FULL Bob retry evidence'},bc);
  gradingMode='provider-error';
  const callsBeforeFailure=gradingCalls;
  room=await ok(`written/rooms/${code}/grade`,{},ac);
  check(room.stage==='grading'&&room.gradingError&&gradingCalls===callsBeforeFailure+1,'Provider errors leave recoverable grading state');
  check(room.gradingRetryAt===clock+5000,'A failed marking attempt exposes a short retry cooldown');
  check((await call(`written/rooms/${code}/grade`,{retry:true},ac)).status===429&&gradingCalls===callsBeforeFailure+1,'A rapid retry is paced without another paid call');
  await ok(`written/rooms/${code}/grade`,{},ac);
  await ok(`written/rooms/${code}`,undefined,bc);
  check(gradingCalls===callsBeforeFailure+1,'Normal polling does not automatically retry a failed paid call');
  check((await call(`written/rooms/${code}/grade`,{retry:true},bc)).status===403,'Only the host can authorize a failed grading retry');
  gradingMode='invalid-evidence';
  clock+=5001;
  room=await ok(`written/rooms/${code}/grade`,{retry:true},ac);
  check(room.stage==='grading'&&room.gradingError,'Fabricated supporting evidence cannot earn marks');
  gradingMode='invalid-marks';
  clock+=5001;
  room=await ok(`written/rooms/${code}/grade`,{retry:true},ac);
  check(room.stage==='grading'&&room.gradingError,'Marks exceeding a rubric maximum are rejected');
  gradingMode='normal';
  sqlite.prepare('UPDATE written_rooms SET grading_attempts=5 WHERE code=?').run(code);
  clock+=5001;
  room=await ok(`written/rooms/${code}/grade`,{retry:true},ac);
  check(room.stage==='reveal','A room stuck at the old five-attempt cap can recover after the cooldown');
  check(room.stage==='reveal'&&resultFor(room,aid).basePoints===100,'The host can recover grading without losing submitted answers');

  // Hold the provider response while another caller tries to grade the same question.
  room=await match(1);code=room.code;clock=startTime(room)+1000;
  await ok(`written/rooms/${code}/answer`,{seq:room.seq,text:'FULL lease Alice'},ac);
  await ok(`written/rooms/${code}/answer`,{seq:room.seq,text:'FULL lease Bob'},bc);
  let releaseGrading;gradingGate=new Promise(resolve=>{releaseGrading=resolve;});
  const beforeLease=gradingCalls,firstGrade=call(`written/rooms/${code}/grade`,{},ac);
  for(let attempt=0;attempt<30&&gradingCalls===beforeLease;attempt++)await new Promise(resolve=>setImmediate(resolve));
  check(gradingCalls===beforeLease+1,'The first caller acquires a grading lease');
  const leased=await ok(`written/rooms/${code}/grade`,{},bc);
  check(leased.stage==='grading'&&gradingCalls===beforeLease+1,'A concurrent grader reuses the lease without another API call');
  releaseGrading();gradingGate=null;
  const graded=await firstGrade;
  check(graded.status===200&&graded.data.stage==='reveal'&&gradingCalls===beforeLease+1,'The lease owner publishes one grading result');
  console.log(`PASS: ${checks} written-arena checks covering private drafts, answer locking, timing, rubric scoring, early bonuses, retries, grading leases, and exactly-once match records.`);
}finally{Date.now=realNow;globalThis.fetch=realFetch;sqlite.close();delete globalThis.__writtenTestEnv;}
