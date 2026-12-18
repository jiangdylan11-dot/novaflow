// 桃子 reads a Photoshop file and a Spine project in the page: the layer tree, one layer's pixels, the project's
// slots and animations, and the planner's two actions for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FOART_TOOL_SCHEMA,FOART_TOOL_SYSTEM,validateFoartPlan} from '../packages/shared/src/foart-tool-plan.mjs';
await import('../renderer/foart-psd-reader.js');
await import('../renderer/xiaotao-project-files.js');
const psd=globalThis.FoartPsd,files=globalThis.FoartXiaotaoFiles;

// ---- a small PSD written by hand: 8×6 RGB, bottom to top: background, [group 按钮: 底板 (RLE), 文字 (raw, hidden)]
const bytes=[];
const u8=v=>bytes.push(v&255),u16=v=>{u8(v>>8);u8(v);},u32=v=>{u16(v>>>16);u16(v);},str=s=>{for(const ch of s)u8(ch.charCodeAt(0));};
const packRow=row=>{const out=[];for(let i=0;i<row.length;){let run=1;while(i+run<row.length&&row[i+run]===row[i]&&run<128)run++;out.push(257-run&255,row[i]);i+=run;}return out;};
function layerRecord({name,box,kind,hidden,section}){
  const start=bytes.length;
  for(const v of box)u32(v>>>0);
  const [top,left,bottom,right]=box,w=right-left,h=bottom-top,chans=w&&h?[-1,0,1,2]:[];
  u16(chans.length);const lengths=[];
  for(const id of chans){u16(id&0xffff);lengths.push(bytes.length);u32(0);}
  str('8BIM');str('norm');u8(255);u8(0);u8(hidden?2:0);u8(0);
  const extraAt=bytes.length;u32(0);
  u32(0);u32(0);                                   // no mask, no blending ranges
  u8(1);str('x');u8(0);u8(0);                      // the short name; the real one is in luni
  str('8BIM');str('luni');u32(4+name.length*2);u32(name.length);for(const ch of name)u16(ch.charCodeAt(0));
  if(section){str('8BIM');str('lsct');u32(4);u32(section);}
  const extra=bytes.length-extraAt-4;bytes[extraAt]=extra>>>24;bytes[extraAt+1]=extra>>16&255;bytes[extraAt+2]=extra>>8&255;bytes[extraAt+3]=extra&255;
  return {lengths,w,h,kind,chans};
}
str('8BPS');u16(1);for(let i=0;i<6;i++)u8(0);u16(3);u32(6);u32(8);u16(8);u16(3);
u32(0);u32(0);
const sectionAt=bytes.length;u32(0);const infoAt=bytes.length;u32(0);
const specs=[
  {name:'背景',box:[0,0,6,8],kind:'raw',color:[10,20,30,255]},
  {name:'</Layer group>',box:[0,0,0,0],section:3},
  {name:'底板',box:[1,2,5,6],kind:'rle',color:[200,100,50,255]},
  {name:'文字',box:[2,3,4,5],kind:'raw',color:[255,255,255,128],hidden:true},
  {name:'按钮',box:[0,0,0,0],section:1},
];
u16(specs.length);
const records=specs.map(spec=>({spec,...layerRecord(spec)}));
for(const record of records){
  for(const [index,id] of record.chans.entries()){
    const value=record.spec.color[id===-1?3:id],start=bytes.length;
    if(record.kind==='raw'){u16(0);for(let i=0;i<record.w*record.h;i++)u8(value);}
    else{u16(1);const row=packRow(new Array(record.w).fill(value));for(let y=0;y<record.h;y++)u16(row.length);for(let y=0;y<record.h;y++)for(const b of row)u8(b);}
    const length=bytes.length-start,at=record.lengths[index];bytes[at]=length>>>24;bytes[at+1]=length>>16&255;bytes[at+2]=length>>8&255;bytes[at+3]=length&255;
  }
}
if((bytes.length-infoAt-4)%2)u8(0);
const put=(at,value)=>{bytes[at]=value>>>24;bytes[at+1]=value>>16&255;bytes[at+2]=value>>8&255;bytes[at+3]=value&255;};
put(infoAt,bytes.length-infoAt-4);put(sectionAt,bytes.length-sectionAt-4);
const file=new File([new Uint8Array(bytes)],'ui.psd');

test('a PSD gives its groups and layers top first, with names, places and visibility',async()=>{
  const doc=await psd.read(file);
  assert.equal(doc.width,8);assert.equal(doc.height,6);
  assert.deepEqual(doc.layers.map(layer=>layer.kind+':'+layer.path),['group:按钮','layer:按钮/文字','layer:按钮/底板','layer:背景']);
  const group=doc.layers[0];
  assert.deepEqual([group.left,group.top,group.width,group.height],[2,1,4,4],'a group is the box around what it holds');
  assert.equal(doc.layers[1].visible,false);assert.equal(doc.layers[2].visible,true);
  const text=psd.summary(doc);
  assert.match(text,/PSD 8×6，1 个组、3 个图层/);assert.match(text,/L1 \[组\] 按钮 4×4@2,1/);assert.match(text,/文字 2×2@3,2 隐藏/);
});

test('one layer comes out with its own pixels, RLE or raw, and a name finds it',async()=>{
  const doc=await psd.read(file);
  const plate=psd.find(doc,'底板');assert.equal(plate.length,1);
  const pixels=await psd.layerRgba(doc,plate[0].id);
  assert.deepEqual([pixels.width,pixels.height,pixels.left,pixels.top],[4,4,2,1]);
  assert.deepEqual([...pixels.data.slice(0,4)],[200,100,50,255]);assert.deepEqual([...pixels.data.slice(-4)],[200,100,50,255]);
  const word=await psd.layerRgba(doc,psd.find(doc,'文字')[0].id);
  assert.deepEqual([...word.data.slice(0,4)],[255,255,255,128]);
  assert.equal(psd.find(doc,'按钮')[0].kind,'group');assert.equal(psd.find(doc,'L4')[0].name,'背景');
  assert.equal(psd.find(doc,'没有这个').length,0);
});

test('a file that is not a PSD is refused in plain words',async()=>{
  await assert.rejects(psd.read(new File([new Uint8Array(64)],'x.psd')),/不是 Photoshop 文件/);
});

test('a Spine project is described by its slots, skins, animations and frame sequences',()=>{
  const frames=n=>Array.from({length:n},(_,i)=>({time:i/15,name:'bar_'+i}));
  const json=JSON.stringify({skeleton:{spine:'4.2.19',width:300,height:120},bones:[{name:'root'},{name:'b'}],slots:[{name:'bar_l',bone:'b',blend:'additive'},{name:'par',bone:'root'}],
    skins:[{name:'default'},{name:'lv1'}],animations:{loop:{slots:{bar_l:{attachment:frames(16)}}},win:{bones:{b:{rotate:[{time:0},{time:0.5}]}}}}});
  const read=files.spineSummary(json,'bar.jpg\nsize:1024,1024\nbar_0\n  bounds:0,0,10,10\nbar_1\n  bounds:0,0,10,10\n\nbar_2.jpg\nsize:1024,1024\nbar_2\n  bounds:0,0,10,10\n');
  assert.equal(read.ok,true);
  assert.match(read.text,/版本 4\.2\.19，画面 300×120）：2 根骨骼、2 个插槽、皮肤 default \/ lv1；图集 2 页、3 张小图/);
  assert.match(read.text,/bar_l\(additive\)、par/);assert.match(read.text,/动画 loop：1 秒，序列帧 bar_l 16 帧/);assert.match(read.text,/动画 win：0\.5 秒/);
  assert.equal(files.spineSummary('{"layers":[]}','').ok,false,'a JSON that is not a Spine project is left alone');
});

test('the planner may extract PSD layers and open a Spine project only from files really handed over',()=>{
  const context={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id:'upload-0',name:'ui.psd',kind:'tool',summary:'PSD 8×6'},{id:'upload-1',name:'bar.json',kind:'tool'},{id:'upload-2',name:'bar.atlas',kind:'tool'}]};
  const plan=op=>({schema:FOART_TOOL_SCHEMA,status:'act',reply:'好',operations:[op]});
  assert.equal(validateFoartPlan(plan({action:'psd',uploadId:'upload-0',operation:'extract',layers:['购买按钮','SCATTER']}),context).status,'act');
  assert.equal(validateFoartPlan(plan({action:'psd',uploadId:'upload-0',operation:'open'}),context).status,'act');
  assert.equal(validateFoartPlan(plan({action:'spine_open',uploadIds:['upload-1','upload-2']}),context).status,'act');
  assert.throws(()=>validateFoartPlan(plan({action:'psd',uploadId:'upload-1',operation:'extract'}),context),/PSD 操作无效/);
  assert.throws(()=>validateFoartPlan(plan({action:'psd',uploadId:'upload-0',operation:'delete'}),context),/PSD 操作无效/);
  assert.throws(()=>validateFoartPlan(plan({action:'spine_open',uploadIds:['upload-2']}),context),/Spine 工程文件无效/);
  assert.match(FOART_TOOL_SYSTEM,/action:"psd"/);assert.match(FOART_TOOL_SYSTEM,/action:"spine_open"/);
});

test('visual indexing distinguishes repeated visible layers from specific names and skips hidden groups',async()=>{
  const item=name=>({name,kind:'layer',width:10,height:10,left:0,top:0,visible:true});
  const doc={width:200,height:200,children:[item('gold'),item('silver'),{kind:'group',visible:false,children:[item('tile_1'),item('tile_2'),item('tile_3')]}]};
  assert.equal(psd.needsVisualIndex(doc,'导出银币'),false);
  assert.equal(psd.needsVisualIndex(doc,'图案有什么区别'),true);
  doc.children.push(item('01-元素-1'),item('02-元素-2'));
  assert.equal(psd.needsVisualIndex(doc,'哪个入口是交任务的'),true);
  assert.equal(psd.needsVisualIndex(doc,'只列图层，不用看图'),false);
  assert.equal(psd.needsVisualIndex(doc,'取 L3 层'),false);
  assert.equal(await psd.visualIndex({...doc,width:90000},()=>true),null);
  assert.equal(await psd.visualIndex({...doc,layers:[]},()=>false),null);
});

test('source coordinates determine alignment independent of stack order and spanning background',()=>{
  const tile=(id,left,top,width=22,height=18)=>({id,kind:'layer',left,top,width,height,visible:true});
  const row=[tile('L1',177,7),tile('L2',72,5),tile('L3',5,5),tile('L4',110,5)];
  const column=[tile('L5',155,121),tile('L6',155,33),tile('L7',156,74)];
  const doc={width:240,height:160,children:[...row,...column,tile('L8',0,0,240,160)]};
  assert.deepEqual(psd.alignment(doc),{leftToRight:[['L3','L2','L4','L1']],topToBottom:[['L6','L7','L5']]});
  doc.children.reverse();
  assert.deepEqual(psd.alignment(doc).leftToRight[0],['L3','L2','L4','L1']);
});
