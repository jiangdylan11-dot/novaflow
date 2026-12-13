import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadSkills,checkSkills,renderSkillsModule,parseSkill} from '../tools/build-xiaotao-skills.mjs';
import {XIAOTAO_SKILLS} from '../packages/shared/src/xiaotao-skills.generated.mjs';
import {FOART_TOOL_CHUNKS} from '../packages/shared/src/foart-tool-plan.mjs';

test('每一段旧工具说明都原样搬进了技能', async()=>{
  const skills=await loadSkills();
  const summary=checkSkills(skills);
  assert.equal(summary.chunks,FOART_TOOL_CHUNKS.length);
});

test('生成的技能模块是最新的', async()=>{
  const skills=await loadSkills();
  const current=await readFile(new URL('../packages/shared/src/xiaotao-skills.generated.mjs',import.meta.url),'utf8');
  assert.equal(current.replace(/\r\n/g,'\n'),renderSkillsModule(skills));
  assert.equal(XIAOTAO_SKILLS[0].id,'core');
});

test('少一句或改一个字都会被发现', async()=>{
  const skills=await loadSkills();
  const cut=skills.map(s=>s.id!=='foart-tools'?s:{...s,rules:s.rules.map(r=>r.id!=='C40'?r:{...r,text:r.text.slice(0,-20)})});
  assert.throws(()=>checkSkills(cut),/C40/);
  const gone=skills.map(s=>s.id!=='foart-particle'?s:{...s,rules:s.rules.filter(r=>r.id!=='C41')});
  assert.throws(()=>checkSkills(gone),/C41/);
});

test('技能文件格式错误会报出文件名', ()=>{
  assert.throws(()=>parseSkill('x.md','---\nid: x\ntitle: t\ndescription: d\n---\n多余文字\n'),/x\.md/);
  assert.throws(()=>parseSkill('x.md','---\nid: x\ntitle: t\ndescription: d\n---\n\n::: rule C1 maybe\nabc\n:::\n'),/maybe/);
});
