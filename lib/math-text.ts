export type MathTextPart = {
  kind: "text" | "code" | "fence" | "math";
  text: string;
  display?: boolean;
  language?: string;
};

function escaped(text:string,index:number){
  let slashes=0;
  while(index>0&&text[--index]==="\\")slashes++;
  return slashes%2===1;
}

function closing(text:string,delimiter:string,start:number,singleDollar=false){
  let index=text.indexOf(delimiter,start);
  while(index!==-1){
    if(!escaped(text,index)){
      // Do not skip a currency-like closing sign and swallow later equations.
      if(singleDollar&&(/\s/.test(text[index-1]||"")||/[\d$]/.test(text[index+1]||"")||text[index-1]==="$"))return -1;
      return index;
    }
    index=text.indexOf(delimiter,index+delimiter.length);
  }
  return -1;
}

/** Extract code and explicit mathematics before Markdown can consume TeX stars. */
export function tokenizeMathText(input:string):MathTextPart[]{
  const text=input.replace(/\r\n?/g,"\n"),parts:MathTextPart[]=[];
  let index=0,plain=0;
  function emit(part:MathTextPart,end:number){
    if(index>plain)parts.push({kind:"text",text:text.slice(plain,index)});
    parts.push(part);index=end;plain=end;
  }
  while(index<text.length){
    if(index===0||text[index-1]==="\n"){
      const fence=/^ {0,3}(`{3,}|~{3,})([^\n]*)\n/.exec(text.slice(index));
      if(fence){
        const start=index+fence[0].length,mark=fence[1][0],length=fence[1].length;
        const endPattern=new RegExp("^ {0,3}"+mark+"{"+length+",}[ \\t]*(?:\\n|$)","gm");
        endPattern.lastIndex=start;
        const end=endPattern.exec(text);
        emit({kind:"fence",text:text.slice(start,end?.index??text.length),language:fence[2].trim().split(/\s/)[0]},end?end.index+end[0].length:text.length);
        continue;
      }
    }
    if(text[index]==="`"&&!escaped(text,index)){
      const ticks=/^`+/.exec(text.slice(index))![0];
      let end=text.indexOf(ticks,index+ticks.length);
      while(end!==-1&&(text[end-1]==="`"||text[end+ticks.length]==="`"))end=text.indexOf(ticks,end+ticks.length);
      if(end!==-1){emit({kind:"code",text:text.slice(index+ticks.length,end)},end+ticks.length);continue;}
    }
    if(!escaped(text,index)){
      let open="",close="",display=false;
      if(text.startsWith("\\(",index)){open="\\(";close="\\)";}
      else if(text.startsWith("\\[",index)){open="\\[";close="\\]";display=true;}
      else if(text.startsWith("$$",index)){open="$$";close="$$";display=true;}
      else if(text[index]==="$"&&text[index-1]!=="$"&&!/\s/.test(text[index+1]||" ")){open="$";close="$";}
      if(open){
        const end=closing(text,close,index+open.length,open==="$");
        if(end!==-1){
          const source=text.slice(index+open.length,end);
          // Single dollar signs must not turn prices across lines into equations.
          if(source.trim()&&(open!=="$"||!source.includes("\n"))){emit({kind:"math",text:source,display},end+close.length);continue;}
        }
      }
    }
    index++;
  }
  if(plain<text.length)parts.push({kind:"text",text:text.slice(plain)});
  return parts;
}
