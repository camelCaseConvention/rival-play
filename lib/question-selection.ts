function secureRandom(){const value=new Uint32Array(1);crypto.getRandomValues(value);return value[0]/0x1_0000_0000;}

/** Weighted draws without replacement. Refill only if a small topic pool is exhausted. */
export function selectQuestions<T>(items:readonly T[],count:number,weight:(item:T)=>number=()=>1,random:()=>number=secureRandom):T[]{
  if(!Number.isSafeInteger(count)||count<0)throw new Error('Question count must be a non-negative integer.');
  if(count&&!items.length)throw new Error('There are no questions in this pool.');
  const original=items.map(item=>{const value=weight(item);if(!Number.isFinite(value)||value<=0)throw new Error('Question weights must be positive and finite.');return {item,weight:value};});
  const available=[...original],selected:T[]=[];
  while(selected.length<count){
    if(!available.length)available.push(...original);
    const total=available.reduce((sum,entry)=>sum+entry.weight,0),draw=random();
    if(!Number.isFinite(total)||!Number.isFinite(draw)||draw<0||draw>=1)throw new Error('Invalid question-selection random draw.');
    let cursor=draw*total,index=available.length-1;
    for(let i=0;i<available.length;i++){cursor-=available[i].weight;if(cursor<0){index=i;break;}}
    selected.push(available.splice(index,1)[0].item);
  }
  return selected;
}
