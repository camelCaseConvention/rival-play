"use client";
import { memo } from "react";
import type { ReactNode } from "react";
import { renderToString } from "katex";
import { tokenizeMathText, type MathTextPart } from "../lib/math-text";

const MathFragment=memo(function MathFragment({source,display=false}:{source:string;display?:boolean}){
  try{
    const html=renderToString(source,{displayMode:display,output:"htmlAndMathml",trust:false,strict:"error",throwOnError:true,maxExpand:1000,maxSize:12});
    return display?<div className="question-math question-math-display" dangerouslySetInnerHTML={{__html:html}}/>:<span className="question-math question-math-inline" dangerouslySetInnerHTML={{__html:html}}/>;
  }catch{
    // React escapes the source; a malformed expression remains readable and cannot break a quiz.
    return display?<div className="question-math-fallback question-math-display">{source}</div>:<span className="question-math-fallback">{source}</span>;
  }
});

type InlinePart=MathTextPart|{kind:"marker";text:string};
function inline(parts:MathTextPart[]):ReactNode[]{
  const tokens:InlinePart[]=parts.flatMap(part=>part.kind!=="text"?[part]:part.text.split(/(\*\*|\*)/g).filter(Boolean).map(text=>({kind:text==="*"||text==="**"?"marker":"text",text} as InlinePart)));
  function render(sequence:InlinePart[],prefix:string):ReactNode[]{
    const nodes:ReactNode[]=[];
    for(let i=0;i<sequence.length;i++){
      const part=sequence[i],key=prefix+"-"+i;
      if(part.kind==="marker"){
        const end=sequence.findIndex((candidate,j)=>j>i&&candidate.kind==="marker"&&candidate.text===part.text);
        if(end!==-1){const children=render(sequence.slice(i+1,end),key);nodes.push(part.text==="**"?<strong key={key}>{children}</strong>:<em key={key}>{children}</em>);i=end;continue;}
      }
      if(part.kind==="code")nodes.push(<code key={key}>{part.text}</code>);
      else if(part.kind==="math")nodes.push(<MathFragment key={key} source={part.text}/>);
      else nodes.push(part.text);
    }
    return nodes;
  }
  return render(tokens,"inline");
}

function linesOf(parts:MathTextPart[]):MathTextPart[][]{
  const lines:MathTextPart[][]=[[]];
  for(const part of parts){
    if(part.kind!=="text"){lines[lines.length-1].push(part);continue;}
    const chunks=part.text.split("\n");
    chunks.forEach((chunk,index)=>{if(index)lines.push([]);if(chunk)lines[lines.length-1].push({kind:"text",text:chunk});});
  }
  return lines;
}

function tableCells(line:MathTextPart[]):MathTextPart[][]|null{
  const literal=line.map(part=>part.kind==="text"?part.text:"\uFFFC").join("").trim();
  if(!literal.includes("|"))return null;
  const cells:MathTextPart[][]=[[]];
  for(const part of line){
    if(part.kind!=="text"){cells[cells.length-1].push(part);continue;}
    let content="";
    function flush(){if(content)cells[cells.length-1].push({kind:"text",text:content});content="";}
    for(let index=0;index<part.text.length;index++){
      const char=part.text[index];
      if(char==="\\"&&part.text[index+1]==="|"){content+="|";index++;}
      else if(char==="|"){flush();cells.push([]);}
      else content+=char;
    }
    flush();
  }
  if(literal.startsWith("|"))cells.shift();
  if(literal.endsWith("|")&&!literal.endsWith("\\|"))cells.pop();
  return cells.map(cell=>cell.map((part,index)=>part.kind!=="text"?part:{...part,text:part.text.slice(index===0?part.text.length-part.text.trimStart().length:0,index===cell.length-1?part.text.trimEnd().length:undefined)}));
}

function tableAlignment(cells:MathTextPart[][]|null){
  if(!cells?.length)return null;
  const alignments:("left"|"center"|"right")[]=[];
  for(const cell of cells){
    if(cell.some(part=>part.kind!=="text"))return null;
    const value=cell.map(part=>part.text).join("").trim();
    if(!/^:?-{3,}:?$/.test(value))return null;
    alignments.push(value.startsWith(":")&&value.endsWith(":")?"center":value.endsWith(":")?"right":"left");
  }
  return alignments;
}

function renderBlocks(text:string){
  const nodes:ReactNode[]=[],parts=tokenizeMathText(text);
  let paragraph:MathTextPart[]=[];
  function flush(){
    const lines=linesOf(paragraph);let prose:MathTextPart[]=[];
    function flushProse(){if(prose.some(part=>part.kind!=="text"||part.text.trim()))nodes.push(<p key={nodes.length}>{inline(prose)}</p>);prose=[];}
    for(let index=0;index<lines.length;index++){
      const header=tableCells(lines[index]),alignment=index+1<lines.length?tableAlignment(tableCells(lines[index+1])):null;
      if(header&&header.length>0&&alignment&&alignment.length===header.length){
        flushProse();const rows:MathTextPart[][][]=[];index++;
        while(index+1<lines.length){const row=tableCells(lines[index+1]);if(!row||row.length!==header.length)break;rows.push(row);index++;}
        nodes.push(<div key={nodes.length} className="question-table-scroll" role="region" aria-label="Question table" tabIndex={0}><table className="question-table"><thead><tr>{header.map((cell,column)=><th key={column} scope="col" style={{textAlign:alignment[column]}}>{inline(cell)}</th>)}</tr></thead><tbody>{rows.map((row,rowIndex)=><tr key={rowIndex}>{row.map((cell,column)=><td key={column} style={{textAlign:alignment[column]}}>{inline(cell)}</td>)}</tr>)}</tbody></table></div>);
      }else{if(prose.length)prose.push({kind:"text",text:"\n"});prose.push(...lines[index]);}
    }
    flushProse();
    paragraph=[];
  }
  for(const part of parts){
    if(part.kind==="fence"){
      flush();nodes.push(<pre key={nodes.length} tabIndex={0} aria-label={part.language?`${part.language} source code`:"Source code"}><code className={part.language?`language-${part.language}`:undefined}>{part.text}</code></pre>);
    }else if(part.kind==="math"&&part.display){
      flush();nodes.push(<MathFragment key={nodes.length} source={part.text} display/>);
    }else if(part.kind==="text"){
      for(const chunk of part.text.split(/(\n[ \t]*\n(?:[ \t]*\n)*)/g)){
        if(/^\n[ \t]*\n/.test(chunk))flush();
        else if(chunk)paragraph.push({kind:"text",text:chunk});
      }
    }else paragraph.push(part);
  }
  flush();return nodes;
}

const QuestionMarkdown=memo(function QuestionMarkdown({text}:{text:string}){
  return <div className="markdown question-markdown">{renderBlocks(text)}</div>;
});
export default QuestionMarkdown;
