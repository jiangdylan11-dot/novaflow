// 桃子技能：packages/shared/src/xiaotao-skills/*.md 是唯一来源，本脚本把它们编译成
// xiaotao-skills.generated.mjs（在线函数、网页、助手都从这里取），并核对旧工具说明里的每一条规则
// 都在某个技能里、原文一字不差（只把连续空白当成一个空格）。--check 只核对不写文件。
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {FOART_TOOL_CHUNKS} from '../packages/shared/src/foart-tool-plan.mjs';

const root=new URL('../',import.meta.url);
const dir=new URL('packages/shared/src/xiaotao-skills/',root);
const destination=new URL('packages/shared/src/xiaotao-skills.generated.mjs',root);
export const SKILL_RULE_STATUSES=Object.freeze(['valid','duplicate','outdated','verify','delete']);
const squash=text=>String(text).replace(/\s+/g,' ').trim();

export function parseSkill(name,source){
  const text=source.replace(/\r\n/g,'\n');
  const head=/^---\n([\s\S]*?)\n---\n/.exec(text);
  if(!head)throw Error(name+': 缺少开头的 --- 信息块');
  const meta={};
  for(const line of head[1].split('\n')){const at=line.indexOf(':');if(at>0)meta[line.slice(0,at).trim()]=line.slice(at+1).trim();}
  const uses=(/^\[(.*)\]$/.exec(meta.uses||'[]')?.[1]||'').split(',').map(s=>s.trim()).filter(Boolean);
  const rules=[];
  const body=text.slice(head[0].length);
  const pattern=/^::: rule (\S+) (\S+)(?: \| ([^\n]*))?\n([\s\S]*?)\n:::$/gm;
  let match,consumed=body;
  while((match=pattern.exec(body))){
    const [, id,status,note,ruleText]=match;
    if(!SKILL_RULE_STATUSES.includes(status))throw Error(name+': 规则 '+id+' 的类别 '+status+' 不认识');
    // 精简：原文保留在上面（核对用），「--- 现行 ---」下面是桃子实际读到的文字；空的表示已并入别的规则或删除。
    const [text,current]=ruleText.split(/\n--- 现行 ---(?:\n|$)/);
    if(current===undefined&&['duplicate','outdated','delete'].includes(status))throw Error(name+': 规则 '+id+' 标成 '+status+'，需要写「--- 现行 ---」');
    if(status==='outdated'&&!current?.trim())throw Error(name+': 规则 '+id+' 过时要写改后的文字');
    if(current?.trim()&&squash(current)===squash(text))throw Error(name+': 规则 '+id+' 现行文字和原文一样');
    rules.push(Object.freeze({id,status,...(note?{note}:{}),text,...(current===undefined?{}:{current:current.trim()})}));
    consumed=consumed.replace(match[0],'');
  }
  if(consumed.trim())throw Error(name+': 有不在 ::: rule 块里的文字：'+consumed.trim().slice(0,80));
  for(const key of ['id','title','description'])if(!meta[key])throw Error(name+': 缺少 '+key);
  if(meta.id+'.md'!==name)throw Error(name+': id 和文件名不一致');
  return Object.freeze({id:meta.id,title:meta.title,description:meta.description,uses:Object.freeze(uses),rules:Object.freeze(rules)});
}

export async function loadSkills(){
  const names=(await readdir(dir)).filter(n=>n.endsWith('.md')).sort((a,b)=>a==='core.md'?-1:b==='core.md'?1:a.localeCompare(b));
  return Promise.all(names.map(async n=>parseSkill(n,await readFile(new URL(n,dir),'utf8'))));
}

// Every old chunk Cn is covered by its pieces Cn / Cna, Cnb… in order, word for word.
export function checkSkills(skills,chunks=FOART_TOOL_CHUNKS){
  const owner=new Map();
  for(const skill of skills)for(const rule of skill.rules){
    if(owner.has(rule.id))throw Error('规则 '+rule.id+' 同时在 '+owner.get(rule.id).skill+' 和 '+skill.id);
    owner.set(rule.id,{skill:skill.id,rule});
  }
  for(const skill of skills)for(const id of skill.uses)if(!owner.has(id))throw Error(skill.id+' 引用了不存在的规则 '+id);
  if(!skills.some(s=>s.id==='core'))throw Error('缺少 core 常驻技能');
  const seen=new Set();
  chunks.forEach(([,text],i)=>{
    const n='C'+(i+1);
    const ids=owner.has(n)?[n]:[...'abcdefghijklmnopqrstuvwxyz'].map(l=>n+l).filter(id=>owner.has(id));
    if(!ids.length)throw Error('旧工具说明 '+n+' 没有放进任何技能');
    const joined=squash(ids.map(id=>owner.get(id).rule.text).join(' '));
    if(joined!==squash(text))throw Error('旧工具说明 '+n+' 搬过去后文字不一致');
    ids.forEach(id=>seen.add(id));
  });
  const extra=[...owner.keys()].filter(id=>/^C\d+[a-z]?$/.test(id)&&!seen.has(id));
  if(extra.length)throw Error('多出来的旧编号：'+extra.join(', '));
  const rules=[...owner.values()].map(o=>o.rule);
  return {skills:skills.length,rules:owner.size,chunks:chunks.length,changed:rules.filter(r=>r.current).length,removed:rules.filter(r=>r.current==='').length};
}

export function renderSkillsModule(skills){
  return '// GENERATED from packages/shared/src/xiaotao-skills/*.md; run tools/build-xiaotao-skills.mjs\n'
    +'export const XIAOTAO_SKILLS = Object.freeze('+JSON.stringify(skills,null,1)+'.map(s=>Object.freeze({...s,uses:Object.freeze(s.uses),rules:Object.freeze(s.rules.map(Object.freeze))})));\n'
    +'export const XIAOTAO_SKILL_IDS = Object.freeze(XIAOTAO_SKILLS.map(s=>s.id));\n'
    +'export function xiaotaoSkill(id){return XIAOTAO_SKILLS.find(s=>s.id===id)||null;}\n';
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const skills=await loadSkills();
  const summary=checkSkills(skills);
  const output=renderSkillsModule(skills);
  if(process.argv.includes('--check')){
    let current='';try{current=await readFile(destination,'utf8');}catch{}
    if(current.replace(/\r\n/g,'\n')!==output)throw Error('xiaotao-skills.generated.mjs 不是最新的，请运行 node tools/build-xiaotao-skills.mjs');
  }else await writeFile(destination,output);
  console.log('桃子技能 '+(process.argv.includes('--check')?'已核对':'已生成')+'：'+summary.skills+' 个技能、'+summary.rules+' 条规则（改写 '+summary.changed+'、删除或并入 '+summary.removed+'），覆盖旧工具说明 '+summary.chunks+' 段');
}
