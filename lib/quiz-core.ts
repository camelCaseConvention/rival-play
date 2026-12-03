export const QUESTION_MS=30_000;
export const QUESTIONS_PER_ROUND=10;
export const MATCH_ROUNDS=3;
export function scoreAnswer(correct:boolean,elapsed:number,boosted=false,duration=QUESTION_MS){
  if(!correct)return boosted?-100:0;
  const speed=Math.max(0,Math.min(20,Math.floor(20*(1-Math.max(0,elapsed)/duration))));
  return (boosted?200:100)+speed;
}
export function topPlayers(scores:{userId:string;score:number}[]){if(!scores.length)return [];const top=Math.max(...scores.map(p=>p.score));return scores.filter(p=>p.score===top).map(p=>p.userId);}
export function singaporeDay(now=Date.now()){return new Date(now+8*60*60*1000).toISOString().slice(0,10);}
export function weekStart(now=Date.now()){const d=new Date(now+8*60*60*1000);d.setUTCHours(0,0,0,0);d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.getTime()-8*60*60*1000;}
export function shuffled<T>(items:T[]){const result=[...items];for(let i=result.length-1;i>0;i--){const n=new Uint32Array(1);crypto.getRandomValues(n);const j=n[0]%(i+1);[result[i],result[j]]=[result[j],result[i]];}return result;}
