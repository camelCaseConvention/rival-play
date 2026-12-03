import assert from 'node:assert/strict';
import {selectQuestions} from '../lib/question-selection.ts';

let checks=0;
const check=(condition,message)=>{assert.ok(condition,message);checks++;};
const items=[{id:'high',weight:12},{id:'medium',weight:4},{id:'other',weight:1}];
const original=structuredClone(items),byWeight=item=>item.weight;
check(selectQuestions([],0).length===0,'An empty zero-length draw is valid');
for(const count of [-1,1.5,NaN,Infinity]){assert.throws(()=>selectQuestions(items,count));checks++;}
assert.throws(()=>selectQuestions([],1));checks++;
for(const value of [0,-1,NaN,Infinity]){assert.throws(()=>selectQuestions(items,1,()=>value));checks++;}
for(const value of [-1,1,NaN,Infinity]){assert.throws(()=>selectQuestions(items,1,byWeight,()=>value));checks++;}
check(selectQuestions(items,1,byWeight,()=>0)[0].id==='high','The beginning of the cumulative range selects the first question');
check(selectQuestions(items,1,byWeight,()=>.99999999)[0].id==='other','Even the lowest-weight question has a nonzero chance');
check(new Set(selectQuestions(items,3,byWeight).map(item=>item.id)).size===3,'A batch cannot repeat before the pool is exhausted');
const repeated=selectQuestions(items,8,byWeight,()=>0);
for(let start=0;start<repeated.length;start+=items.length)check(new Set(repeated.slice(start,start+items.length).map(item=>item.id)).size===Math.min(items.length,repeated.length-start),'Small topics exhaust all questions before refilling');
assert.deepEqual(items,original,'Selection never mutates the bank');checks++;
const topicPool=items.filter(item=>item.id!=='medium');
check(selectQuestions(topicPool,5,byWeight).every(item=>item.id!=='medium'),'A selected topic cannot draw questions outside its pool');
function seeded(seed){return()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/0x1_0000_0000;};}
const draws=120_000,counts={high:0,medium:0,other:0},random=seeded(203);
for(let index=0;index<draws;index++)counts[selectQuestions(items,1,byWeight,random)[0].id]++;
for(const item of items)check(Math.abs(counts[item.id]/draws-item.weight/17)<.005,'Measured weighted probability matches '+item.id);
const uniform={high:0,medium:0,other:0},uniformRandom=seeded(103);
for(let index=0;index<draws;index++)uniform[selectQuestions(items,1,()=>1,uniformRandom)[0].id]++;
for(const item of items)check(Math.abs(uniform[item.id]/draws-1/3)<.005,'Equal-chance selection ignores priority for '+item.id);
console.log(`PASS: ${checks} question-selection checks, including ${draws*2} simulated draws, pool isolation and duplicate prevention.`);
