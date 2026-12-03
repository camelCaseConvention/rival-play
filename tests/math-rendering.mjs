import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import katex from 'katex';

const bank=JSON.parse(readFileSync(new URL('../data/cs103-questions.json',import.meta.url),'utf8'));
let checks=0,expressions=0;
const verify=(value,message)=>{assert.ok(value,message);checks++;};
const extract=text=>[...text.matchAll(/\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/g)].map(m=>({tex:m[1]??m[2],display:m[2]!==undefined}));
verify(bank.length>0&&new Set(bank.map(q=>q.id)).size===bank.length,'Sample question IDs are unique');
verify(bank.every(q=>typeof q.answer==='boolean'),'Sample answers are boolean');
for(const [i,q] of bank.entries()){
  verify(q.id.startsWith('cs103-demo-')&&q.sourceNumber===String(i+1),'Question identity is stable');
  for(const field of ['statement','explanation']){
    const text=q[field],parts=extract(text);
    for(const p of parts){
      assert.doesNotThrow(()=>katex.renderToString(p.tex,{displayMode:p.display,strict:'error',throwOnError:true,trust:false}),`${q.id} ${field}: ${p.tex}`);checks++;expressions++;
    }
    const prose=text.replace(/\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]/g,'');
    verify(!/\\[()[\]]/.test(prose),`${q.id} ${field}: balanced math delimiters`);
    verify(!/[₀-₉₊₋⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿᵀᵐᵏᵢᵣℝℤℂℚλΛθβφ]/u.test(prose),`${q.id} ${field}: no untypeset mathematics`);
    verify(!/\\(?:frac|sqrt|begin|mathbb|operatorname|hat)\b/.test(prose),`${q.id} ${field}: no exposed TeX`);
  }
}
verify(expressions>0,'Demonstration mathematics is typeset');
mkdirSync(new URL('../outputs/',import.meta.url),{recursive:true});
const output=new URL('../outputs/math-rendering-test.mjs',import.meta.url);
await build({entryPoints:[fileURLToPath(new URL('../components/question-markdown.tsx',import.meta.url))],outfile:fileURLToPath(output),bundle:true,format:'esm',platform:'node',jsx:'automatic',packages:'external'});
const {default:QuestionMarkdown}=await import(output.href);
const render=text=>renderToStaticMarkup(React.createElement(QuestionMarkdown,{text}));
const formula=String.raw`For \(A_L^{-1}=(A^{\mathsf T}A)^{-1}A^{\mathsf T}\), \(\hat{x}=\frac{1}{2}\sqrt{x_1^2+x_2^2}\).`;
const html=render(formula);
verify(html.includes('class="katex"')&&html.includes('<math'),'Math emits visual typesetting and accessible MathML');
verify(/<mfrac[ >]/.test(html)&&/<msqrt[ >]/.test(html)&&/<msub(?:sup)?[ >]/.test(html)&&/<msup[ >]/.test(html),'Fractions, roots, subscripts and powers render structurally');
verify(!html.includes('katex-error')&&!html.includes('math-fallback'),'Valid equations never show raw-TeX fallback');
const matrix=render(String.raw`\[\begin{bmatrix}1&0\\0&1\end{bmatrix}\]`);
verify(/<mtable[ >]/.test(matrix)&&matrix.includes('katex-display'),'Matrices render with rows and display layout');
const markdown=render(String.raw`**Important:** \(A * B\) is not *always* \(AB\).`);
verify(markdown.includes('<strong>Important:</strong>')&&markdown.includes('<em>always</em>'),'Markdown and mathematical asterisks coexist');
const protectedCode=render('```java\nString latex = "\\(A_1\\)";\n```\n\nInline `\\(x_2\\)` stays code.');
verify(!protectedCode.includes('class="katex"')&&protectedCode.includes('String latex')&&protectedCode.includes('x_2'),'Inline and fenced CS203 code are protected');
const untrusted=render('<img src=x onerror=alert(1)> '+String.raw`\(\htmlClass{evil}{x}\)`);
verify(!untrusted.includes('<img')&&!untrusted.includes('class="evil"'),'Untrusted text and TeX cannot inject HTML');
const malformed=render(String.raw`Broken \(\frac{1}\) still displays.`);
verify(malformed.includes('still displays.')&&!malformed.includes('katex-error'),'Malformed math leaves the surrounding question readable');
for(const id of bank.map(question=>question.id)){
  const q=bank.find(q=>q.id===id),out=render(q.statement+'\n\n'+q.explanation);
  verify(out.includes('class="katex"')&&!out.includes('katex-error')&&!out.includes('math-fallback'),`${id}: representative notation renders without fallback`);
}
console.log(`${checks} math-rendering checks passed; ${expressions} bank expressions validated.`);
