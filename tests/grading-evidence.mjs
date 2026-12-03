import assert from 'node:assert/strict';
import {validateWrittenGrades} from '../lib/written-grading.ts';

const question={id:'demo',marks:1,rubric:[{id:'c1',label:'Demonstrated idea',maxMarks:1}]};
const answer='The sample system accepts queued jobs. Extra details appear here. A developer still reviews the result.';
const response=evidence=>({grades:[{answerId:'student',criteria:[{id:'c1',earnedMarks:.5,evidence,feedback:'Partial idea demonstrated.'}],summary:'One part is missing.'}]});
const grade=(quote,text=answer)=>validateWrittenGrades(question,[{answerId:'student',text}],response(quote))[0];
let checks=0;
for(const quote of [answer,'The sample system accepts queued jobs. ... A developer still reviews the result.','The sample system accepts queued jobs. \u2026 A developer still reviews the result.']){
  const result=grade(quote);assert.equal(result.earnedMarks,.5);assert.equal(result.criteria[0].evidence,answer);checks+=2;
}
for(const quote of ['', '...', 'The sample system invents jobs. ... A developer still reviews the result.','A developer still reviews the result. ... The sample system accepts queued jobs.','The sample system accepts pending jobs.']){assert.throws(()=>grade(quote),/evidence/);checks++;}
const repeated='first fact. filler. first fact. final fact.';
assert.equal(grade('first fact. ... final fact.',repeated).criteria[0].evidence,repeated);checks++;
const long='Start of a supported claim. '+'context '.repeat(300)+'End of the supported claim.';
const shortQuote='Start of a supported claim. ... End of the supported claim.';
const grounded=grade(shortQuote,long).criteria[0].evidence;
assert.ok(grounded.length<1500&&grounded.includes('\u2026')&&grounded.split(' \u2026 ').every(fragment=>long.includes(fragment)));checks++;
const bad=response('The sample system accepts queued jobs.');bad.grades[0].criteria[0].earnedMarks=1.5;
assert.throws(()=>validateWrittenGrades(question,[{answerId:'student',text:answer}],bad),/rubric/);checks++;
console.log(`PASS: ${checks} citation-regression checks; exact fragments remain grounded and fabricated evidence is rejected.`);
