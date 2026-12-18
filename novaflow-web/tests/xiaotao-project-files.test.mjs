// 桃子 reads a Photoshop file and a Spine project in the page: the layer tree, one layer's pixels, the project's
// slots and animations, and the planner's two actions for them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {FOART_TOOL_SCHEMA,FOART_TOOL_SYSTEM,validateFoartPlan,readFoartPlan} from '../packages/shared/src/foart-tool-plan.mjs';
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

test('a dense sheet shows every source label without relaxing decode or readability limits',async()=>{
  const doc=await psd.read(file),sample=doc.layers[2];
  const labels=[];
  const context={fillRect(){},drawImage(){},putImageData(){},fillText(id,x,y){labels.push([id,x,y]);}};
  const previous={document:globalThis.document,ImageData:globalThis.ImageData};
  try{
    globalThis.document={createElement:()=>({getContext:()=>context,toDataURL:()=>'data:image/webp;base64,AA=='})};
    globalThis.ImageData=class {};
    const inventory=n=>{
      const layers=Array.from({length:n},(_,i)=>({...sample,id:'L'+(1+i)}));
      return {...doc,layers,children:layers};
    };
    const sheet=await psd.visualIndex(inventory(67),()=>true);
    assert.equal(sheet.ids.length,67);
    assert.deepEqual(new Set(labels.map(([id])=>id)),new Set(sheet.ids));
    assert.equal(new Set(labels.map(([,x,y])=>x+','+y)).size,67);
    assert.equal(await psd.visualIndex(inventory(101),()=>true),null);
    const huge=inventory(67);huge.layers[0].width=6000;huge.layers[0].height=6000;
    assert.equal(await psd.visualIndex(huge,()=>true),null);
  }finally{
    for(const [key,value] of Object.entries(previous))if(value===undefined)delete globalThis[key];else globalThis[key]=value;
  }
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

test('only an advertised complete import can lend its local IDs to dependent native operations',()=>{
  const sourceId='upload-0';
  const context={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id:sourceId,name:'scene.psd'}],projectImport:{sourceId,layerIds:['L1','L2']}};
  const open={action:'psd',operation:'open',uploadId:sourceId};
  const hide={action:'art_layer',operation:'visibility',layerId:'L1',visible:false};
  const save={action:'art_action',name:'export',format:'png'};
  const check=(ctx,...operations)=>validateFoartPlan({schema:FOART_TOOL_SCHEMA,status:'act',reply:'按原稿图层操作',operations},ctx);
  check(context,open,hide,save);
  check(context,open,{action:'art_layer',operation:'select',layerIds:['L1','L2']});
  for(const ops of [[hide],[open,{...hide,layerId:'L3'}],[{...open,layers:['L1']},hide],
      [open,{...hide,visible:'no'}],[open,save,hide],[open,hide,{...save,name:'merge'}]]){
    assert.throws(()=>check(context,...ops));
  }
  assert.throws(()=>check({...context,projectImport:null},open,hide));
  assert.throws(()=>check({...context,projectImport:{...context.projectImport,sourceId:'upload-2'}},open,hide));
  assert.throws(()=>check({...context,artEditor:{layers:[{id:'L1'}]}},open,hide));
  assert.throws(()=>check({...context,artEditor:{layers:[{id:'native',locked:true}]}},{...hide,layerId:'native'}));
});

test('a pending download for the exact native export is satisfied once, extra work stays pending',()=>{
  const context={schema:FOART_TOOL_SCHEMA,controls:[]};
  const check=text=>validateFoartPlan({schema:FOART_TOOL_SCHEMA,status:'act',reply:'下载预览',
    operations:[{action:'art_action',name:'export',format:'png'}],remainingGoals:[text]},context).remainingGoals;
  assert.deepEqual(check('下载整张原尺寸 PNG 预览'),[]);
  for(const extra of ['下载 PSD 预览','再下载一份 PNG','隐藏图层并下载 PNG','下载另一版 PNG','下载 PNG 后重命名']){
    assert.deepEqual(check(extra),[extra]);
  }
});

test('restated layer changes only count when the exact source ID and visibility are in this export',()=>{
  const sourceId='upload-0',context={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id:sourceId,name:'art.psd'}],projectImport:{sourceId,layerIds:['L8','L81']}};
  const check=text=>validateFoartPlan({schema:FOART_TOOL_SCHEMA,status:'act',reply:'导出',
    operations:[{action:'psd',operation:'open',uploadId:sourceId},
      {action:'art_layer',operation:'visibility',layerId:'L8',visible:false},
      {action:'art_action',name:'export',format:'png'}],remainingGoals:[text]},context).remainingGoals;
  assert.deepEqual(check('隐藏 L8 后导出原尺寸完整 PNG 预览'),[]);
  for(const goal of ['显示 L8 后导出 PNG','隐藏 L81 后导出 PNG','隐藏 L8 后导出 PSD','隐藏 L8 后调整画板并导出 PNG']){
    assert.deepEqual(check(goal),[goal]);
  }
});

test('omitted goals close only an untruncated layer plan with a matching single-file brief',()=>{
  const ctx={schema:FOART_TOOL_SCHEMA,controls:[],projectViews:[{sourceId:'upload-0'}],projectDeliveryFormat:'png',artEditor:{layers:[{id:'title'}]}};
  const plan={schema:FOART_TOOL_SCHEMA,status:'act',reply:'导出预览',operations:[
    {action:'art_layer',operation:'visibility',layerId:'title',visible:false},{action:'art_action',name:'export',format:'png'}]};
  const read=(p,c=ctx)=>readFoartPlan(JSON.stringify(p),c).remainingGoals;
  assert.deepEqual(read(plan),[]);
  assert.equal(read(plan,{...ctx,projectDeliveryFormat:undefined}),undefined);
  assert.equal(read(plan,{...ctx,projectDeliveryFormat:'psd'}),undefined);
  assert.equal(read({...plan,operations:[...plan.operations,plan.operations[0]]}),undefined);
  assert.deepEqual(read({...plan,remainingGoals:['换另一版标题']}),['换另一版标题']);
});

test('a follow-up can repeat a verified source ID without guessing from a layer name or bypassing native guards',()=>{
  const layer={id:'real-1',sourceLayerId:'L4',name:'02'};
  const other={id:'real-2',sourceLayerId:'L9',name:'L4'};
  const hide={action:'art_layer',operation:'visibility',layerId:'L4',visible:false};
  const select={action:'art_layer',operation:'select',layerIds:['real-2','L4']};
  const parse=(layers,op=hide)=>readFoartPlan(JSON.stringify({schema:FOART_TOOL_SCHEMA,status:'act',reply:'收到',operations:[op]}),
    {schema:FOART_TOOL_SCHEMA,controls:[],artEditor:{layers}}).operations[0];
  assert.deepEqual(parse([other,layer]),{...hide,layerId:layer.id});
  assert.deepEqual(parse([other,layer],select).layerIds,[other.id,layer.id]);
  assert.throws(()=>parse([other]));
  assert.throws(()=>parse([{...layer,locked:true},other]));
  assert.throws(()=>parse([layer,{...other,sourceLayerId:'L4'}]));
  assert.throws(()=>parse([layer,{...other,id:'L4'}]));
  assert.throws(()=>parse([layer,other],{...select,layerIds:['real-1','L4']}));
});

test('composition warning uses touching alpha silhouettes and rejects ordinary overlaps or ambiguous stacks',()=>{
  const a={kind:'layer',shown:true,opacity:255,blend:'norm',id:'L9',left:45,top:10,width:40,height:70};
  const b={...a,id:'L5',left:20};
  const doc={width:100,height:100,layers:[a,b]};
  const mask=fn=>{
    const data=new Uint8ClampedArray(4*40*70);
    for(let i=0;i<data.length/4;i++)data[4*i+3]=fn(i%40)?255:0;
    return data;
  };
  const contact=psd.layerContact(doc);
  contact.sample(b,mask(x=>x<30));contact.sample(a,mask(x=>x>=5));
  assert.equal(contact.result().shared,0);
  assert.equal(contact.result().front,'L9');
  assert.equal(contact.result().back,'L5');
  for(const start of [0,10]){
    const other=psd.layerContact(doc);
    other.sample(b,mask(x=>x<30));other.sample(a,mask(x=>x>=start));
    assert.equal(other.result(),undefined);
  }
  for(const extra of [{...a,id:'L8',left:35},{...a,clipping:true}])
    assert.equal(psd.layerContact({...doc,layers:[a,b,extra]}),null);
});

test('a download described by one visibility change needs the matching board name, source ID, final format and state',()=>{
  const context={schema:FOART_TOOL_SCHEMA,controls:[],projectDeliveryFormat:'png',artEditor:{layers:[{id:'board',sourceLayerId:'L6',name:'tile_03'}]}};
  const plan={schema:FOART_TOOL_SCHEMA,status:'act',reply:'左侧标题对应图层“tile_03”（L6），保留其他内容。',
    operations:[{action:'art_layer',operation:'visibility',layerId:'board',visible:false},{action:'art_action',name:'export',format:'png'}]};
  const goal='下载隐藏标题后的原尺寸完整 PNG 预览';
  const check=(p=plan,g=goal,c=context)=>readFoartPlan(JSON.stringify({...p,remainingGoals:[g]}),c).remainingGoals;
  assert.deepEqual(check(),[]);
  for(const reply of ['左侧标题（L6）','左侧标题对应 tile_03（L62）','左侧标题对应 tile_03（L6）和 L7']){
    assert.deepEqual(check({...plan,reply}),[goal]);
  }
  for(const other of [goal.replace('隐藏','显示'),goal.replace('标题','背景'),goal.replace('PNG','PSD'),goal+'再保存工程'])
    assert.deepEqual(check(plan,other),[other]);
  assert.deepEqual(check(plan,goal,{...context,projectDeliveryFormat:undefined}),[goal]);
});

test('source layout and tone changes require a verified full import, then a new check against the live canvas',()=>{
  const sourceId='upload-0',open={action:'psd',operation:'open',uploadId:sourceId};
  const place={action:'art_layer',operation:'place',layerId:'L4',x:60,y:30};
  const tone={action:'art_layer',operation:'tone',layerIds:['L4','L8'],lightness:-16,contrast:26};
  const board={sourceId,layerIds:['L4','L8'],rects:{L4:[40,30,135,48],L8:[90,60,65,30]},size:{width:200,height:140},canTone:true};
  const context={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id:sourceId,name:'field.psd'}],projectImport:board};
  const check=(ctx,...operations)=>validateFoartPlan({schema:FOART_TOOL_SCHEMA,status:'act',reply:'调整画面',operations},ctx);
  check(context,open,place,tone);
  for(const op of [{...place,x:66},{...place,layerId:'L6'},{...tone,layerIds:['L8','L8']},
      {...tone,layerIds:['L5']},{...tone,contrast:90},{...tone,lightness:0,contrast:0},{...tone,name:'unexpected'},
      {...place,lightness:3},tone]){
    assert.throws(()=>op===tone?check(context,op):check(context,open,op));
  }
  assert.throws(()=>check({...context,projectImport:{...board,rects:undefined}},open,place));
  assert.throws(()=>check(context,{...open,layers:['L4']},tone));
  const artEditor={canTone:true,layers:[{id:'native',visible:true,tone:null}]};
  const live={...context,projectImport:undefined,artEditor};
  const apply=()=>check(live,{...tone,layerIds:['native']});
  apply();artEditor.layers[0].locked=true;assert.throws(apply);
  artEditor.layers[0].locked=false;artEditor.layers[0].visible=false;assert.throws(apply);
  artEditor.layers[0].visible=true;delete artEditor.layers[0].tone;assert.throws(apply);
});

test('a delegated group move can preserve a verified common edge but never conceal a bad target or numeric request',()=>{
  const layers=[
    {id:'a',sourceLayerId:'L8',x:200,y:20,width:90,height:35,visible:true,movable:true},
    {id:'b',sourceLayerId:'L4',x:168,y:260,width:122,height:44,visible:true,movable:true}
  ];
  const ctx={schema:FOART_TOOL_SCHEMA,controls:[],artEditor:{canPlace:true,fitGroupEdges:true,layers,size:{width:300,height:320}}};
  const op=(id,x,y)=>({action:'art_layer',operation:'place',layerId:id,x,y});
  const read=(...operations)=>readFoartPlan(JSON.stringify({schema:FOART_TOOL_SCHEMA,status:'act',reply:'同组靠拢',operations}),ctx);
  const apply=()=>read(op('L8',200,20),op('L4',200,64));
  assert.deepEqual(apply().operations,[op('b',168,64)]);
  assert.throws(()=>read(op('a',200,20),op('b',168,260)),/相同/);
  ctx.artEditor.fitGroupEdges=false;
  assert.throws(apply,/画板/);
  ctx.artEditor.fitGroupEdges=true;
  layers[1].x=152;assert.throws(apply,/画板/);layers[1].x=168;
  layers[0].locked=true;assert.throws(apply,/画板/);
});

test('independent local handoffs keep the model’s chosen batches and verify every source before allowing a grouped job',async()=>{
  const {completeProjectEdit}=await import('../packages/shared/src/xiaotao-operation-v3-foart-journal.mjs');
  const sourceId='upload-0',context={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id:sourceId,name:'test.psd'}],
    projectImport:{sourceId,layerIds:['L1','L2','L5']},projectTools:[{name:'image_format_convert',formats:['webp','png']},{name:'png_compress'}]};
  const one={action:'psd',uploadId:sourceId,operation:'extract',layers:['L1','L2'],nextTool:'image_format_convert',targetFormat:'webp',download:true};
  const two={...one,layers:['L5'],nextTool:'png_compress'};delete two.targetFormat;
  const read=(...operations)=>readFoartPlan(JSON.stringify({schema:FOART_TOOL_SCHEMA,status:'act',reply:'按用途分开交稿',operations,remainingGoals:[]}),context);
  const plan=read(one,two);
  assert.deepEqual(plan.operations,[one,two]);assert.ok(completeProjectEdit(plan,context));
  assert.equal(completeProjectEdit({...plan,remainingGoals:['还需原稿']},context),false);
  assert.equal(completeProjectEdit(read(one,{...two,download:false}),context),false);
  for(const bad of [one,{...one,layers:['L2','L5']},{...two,layers:['L12']},{...two,nextTool:'video_compress'},
                    {...two,uploadId:'wrong'},{...one,operation:'open'},{...two,targetFormat:'jpg'}])assert.throws(()=>read(one,bad));
  const ids=['tool-result-a','tool-result-b'];
  context.uploads=ids.map(id=>({id,kind:'image'}));context.transferTools=context.projectTools;
  const tool={action:'tool',operation:'run',name:'image_format_convert',inputIds:[ids[0]],targetFormat:'webp',download:true};
  const other={action:'tool',operation:'run',name:'png_compress',inputIds:[ids[1]],download:true};
  assert.deepEqual(read(tool,other).operations,[tool,other]);
  assert.throws(()=>read(tool,tool));assert.throws(()=>read(tool,{...other,inputIds:['tool-result-stale']}));
});

test('a long reversible edit is validated and delivered as one plan instead of losing the export after six operations',()=>{
  const layers=Array.from({length:9},(_,i)=>({id:'item'+i,visible:true,movable:true,width:20,height:10,x:i*20,y:30}));
  const context={schema:FOART_TOOL_SCHEMA,controls:[],artEditor:{size:{width:200,height:100},canPlace:true,layers}};
  const steps=layers.map(p=>({action:'art_layer',operation:'place',layerId:p.id,x:p.x,y:60}));
  const save={action:'art_action',name:'export',format:'png'};
  const read=operations=>readFoartPlan(JSON.stringify({schema:FOART_TOOL_SCHEMA,status:'act',reply:'改排版',operations,remainingGoals:[]}),context);
  assert.deepEqual(read([...steps,save]).operations,[...steps,save]);
  layers[8].locked=true;assert.throws(()=>read([...steps,save]),/画板/);
  assert.throws(()=>validateFoartPlan({schema:FOART_TOOL_SCHEMA,status:'act',reply:'打开',operations:Array(7).fill({action:'open',surface:'drawing'})},context),/数量/);
});

test('a measured visible subset can be edited directly, but the project inventory never grants access outside the selected set',()=>{
  const sourceId='upload-0',source={sourceId,layerIds:['L1','L3','L5'],size:{width:90,height:100},
    rects:{L1:[0,0,15,15],L3:[20,0,15,15],L5:[40,0,15,15]}};
  const context={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id:sourceId,name:'pic.psd'}],projectImport:source};
  const open={action:'psd',operation:'open',uploadId:sourceId,layers:['L3','L1']};
  const move={action:'art_layer',operation:'place',layerId:'L3',x:32,y:50};
  const select={action:'art_layer',operation:'select',layerIds:['L3','L1']};
  const read=(first,step)=>readFoartPlan(JSON.stringify({schema:FOART_TOOL_SCHEMA,status:'act',reply:'做新稿',operations:[first,step]}),context);
  for(const op of [move,select])assert.deepEqual(read(open,op).operations,[open,op]);
  for(const layers of [['L1','L1'],['L1','L7'],['L1','L3','group'],['L1','L3','L3']])
    assert.throws(()=>read({...open,layers},move));
  for(const op of [{...move,layerId:'L5'},{...select,layerIds:['L3','L5']}])assert.throws(()=>read(open,op),/选区外/);
  source.rects.L1=[10,10,0,15];assert.throws(()=>read(open,move));
});

test('the planner can center independent measured groups without affecting other targets or relative spacing',()=>{
  const layers=[{id:'a',width:10},{id:'b',width:20},{id:'c',width:15}].map(l=>({...l,height:20,visible:true,movable:true,x:0,y:0}));
  const size={width:120,height:100},context={schema:FOART_TOOL_SCHEMA,controls:[],artEditor:{canPlace:true,layers,size}};
  const moves=layers.map(({id},i)=>({action:'art_layer',operation:'place',layerId:id,x:i*25,y:i===2?55:15,
    centerX:i===2?'other':'row',centerY:'set'}));
  const read=(operations,ctx=context)=>readFoartPlan(JSON.stringify({schema:FOART_TOOL_SCHEMA,status:'act',reply:'对齐',operations}),ctx).operations;
  const expected=[[38,20],[63,20],[53,60]];
  assert.deepEqual(read(moves).map(p=>[p.x,p.y]),expected);
  const rows=moves.map((m,i)=>({...m,centerY:m.centerX,x:i===2?0:m.x}));
  assert.deepEqual(read(rows).map(p=>[p.x,p.y]),expected,'separate groups must not land on top of each other');
  const columns=rows.map(m=>({...m,x:m.y,y:m.x}));
  const aligned=read(columns);
  assert.equal(aligned[2].x-aligned[0].x,40);
  assert.throws(()=>read([{...moves[0],x:0},{action:'art_layer',operation:'place',layerId:'b',x:55,y:40}]),/重叠/);
  assert.ok(read(moves).every(p=>!('centerX' in p)&&!('centerY' in p)));
  assert.throws(()=>read([...moves,moves[0]]));assert.throws(()=>read([{...moves[0],centerX:42}]));
  assert.throws(()=>read([{...moves[0],x:-1}]));
  const sourceId='upload-1',ids=['L4','L6','L8'],projectImport={sourceId,layerIds:ids,size,
    rects:Object.fromEntries(layers.map((l,i)=>[ids[i],[0,0,l.width,l.height]]))};
  const open={action:'psd',operation:'open',uploadId:sourceId,layers:ids};
  const ctx={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id:sourceId,name:'work.psd'}],projectImport};
  assert.deepEqual(read([open,...moves.map((m,i)=>({...m,layerId:ids[i]}))],ctx).slice(1).map(p=>[p.x,p.y]),expected);
  layers[1].locked=true;assert.throws(()=>read(moves));
});

test('alignment can use locked reference bounds, never edits them or silently substitutes the board',()=>{
  const layers=['a','b','c','d'].map((id,i)=>({id,x:i*25+20,y:i<2?10:80,width:10,height:10,visible:true,locked:i<2,movable:i>1}));
  const ctx={schema:FOART_TOOL_SCHEMA,controls:[],artEditor:{canPlace:true,size:{width:160,height:120},layers}};
  const steps=layers.slice(2).map(p=>({action:'art_layer',operation:'place',layerId:p.id,x:p.x,y:38,centerX:['a','b']}));
  const read=operations=>readFoartPlan(JSON.stringify({schema:FOART_TOOL_SCHEMA,status:'act',reply:'对齐',operations}),ctx).operations;
  assert.deepEqual(read(steps).map(op=>[op.layerId,op.x,op.y]),[['c',20,38],['d',45,38]]);
  for(const centerX of [['a','a'],['c'],[],['z'],['d']])assert.throws(()=>read([{...steps[0],centerX},steps[1]]));
  const swapped=steps.map(({centerX,...p},i)=>({...p,x:10+i*25,centerY:centerX}));
  assert.deepEqual(read(swapped).map(p=>[p.x,p.y]),[[20,38],[45,38]],'do not collapse the gap on the only separating axis');
  assert.throws(()=>read(swapped.map(p=>({...p,y:10}))),/保留间隔/);
  assert.throws(()=>read(swapped.map(p=>({...p,centerX:'canvas'}))),/方向冲突/);
  layers[0].visible=false;assert.throws(()=>read(steps));
});

test('a board-only correction can complete from its edits, without repeating the previous file delivery',async()=>{
 const {completeProjectEdit}=await import('../packages/shared/src/xiaotao-operation-v3-foart-journal.mjs');
 const layer={id:'live',sourceLayerId:'L1',name:'drawing'};
 const context={schema:FOART_TOOL_SCHEMA,controls:[],artEditor:{revisionScope:'canvas',layers:[layer]},
   uploads:[{id:'source',name:'sample.psd',summary:'source'}],projectViews:[{sourceId:'source',layers:[{id:'L1'}]}]};
 const hide={action:'art_layer',operation:'visibility',layerId:'live',visible:false};
 const file={action:'art_action',name:'export',format:'png'};
 const read=(ops,goals=[])=>readFoartPlan(JSON.stringify({schema:FOART_TOOL_SCHEMA,status:'act',reply:'调整后下载 PNG',operations:ops,remainingGoals:goals}),context);
 const edited=read([hide,file]);
 assert.deepEqual(edited.operations,[hide]);
 assert.doesNotMatch(edited.reply,/下载/);
 assert.equal(completeProjectEdit(edited,context),true);
 assert.equal(completeProjectEdit({...edited,remainingGoals:['something else']},context),false);
 assert.equal(completeProjectEdit(edited,{...context,projectViews:[]}),false);
 assert.equal(completeProjectEdit(edited,{...context,artEditor:{...context.artEditor,layers:[]}}),false);
 assert.throws(()=>read([{...hide,layerId:'other'},file]));
 assert.deepEqual(read([hide,file],['还要制作其他稿件']).operations,[hide,file]);
 context.artEditor.revisionScope='board';
 assert.deepEqual(read([hide,file]).operations,[hide,file]);
 assert.equal(completeProjectEdit(edited,context),false);
});
