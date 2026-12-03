import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const files=['questions.json','cs103-questions.json','cs203-short-answers.json'];
// Private material is supplied locally, never fetched with credentials at build time.
export function prepareQuestionBanks(privateCheckout){
const bankRoot=privateCheckout?resolve(privateCheckout):null;
const source=bankRoot?join(bankRoot,'data'):join(root,'data','demo');
const prepared=files.map(file=>{
  const text=readFileSync(join(source,file),'utf8'),bank=JSON.parse(text);
  if(!Array.isArray(bank)||!bank.length)throw new Error(`Invalid question bank: ${file}`);
  return {file,text,count:bank.length};
});
for(const {file,text} of prepared){const target=join(root,'data',file);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,text);}
console.log(`${bankRoot?'Private':'Demo'} banks prepared (${prepared.map(item=>item.count).join(', ')} questions). Generated bank files are ignored by Git.`);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))prepareQuestionBanks(process.argv[2]);
