import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {crc32} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {FOART_TOOL_SCHEMA,validateFoartPlan,readFoartPlan} from '../../packages/shared/src/foart-tool-plan.mjs';
const source=await readFile(new URL('../../renderer/xiaotao-foart-tools.js',import.meta.url),'utf8');
const effectWorkflowSource=await readFile(new URL('../../renderer/aifx-restyle.workflow.js',import.meta.url),'utf8');
const plan=op=>({schema:FOART_TOOL_SCHEMA,status:'act',reply:'调用对应原生工具',operations:[op]});
function load(){const context={console,Blob,TextEncoder,DataView,Uint8Array,URL,setTimeout,clearTimeout,document:{body:{classList:{contains:()=>false},getAttribute:()=>null},getElementById:id=>String(id).startsWith('novaflow-')?{}:null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){}})}};context.window=context;vm.runInNewContext(source,context);return context;}

test('automatic rigging awaits the original native builder and reports its actual counts without replacing a rig for an ordinary pose edit',async()=>{
 const root=load();let ran=0,completed=false;
 const context={active:true,loaded:true,bones:[{name:'root'}]};
 root.NovaFlowSkeletonEditor={active:()=>true,api:()=>({agentAction(){throw Error('Use original autoRig')},agentContext:()=>context,async autoRig(){ran++;await new Promise(resolve=>setTimeout(resolve,5));completed=true;context.bones.push({name:'native-bone'});return {bones:7,ik:2,layers:1};}})};
 const op={action:'animation',operation:'auto_rig'};
 validateFoartPlan(plan(op),{schema:FOART_TOOL_SCHEMA,controls:[],animation:context});
 await assert.rejects(root.NovaFlowFoartTools.execute(op,{requirements:'把手抬高一点'}),/未要求自动架设/);assert.equal(ran,0);
 await root.NovaFlowFoartTools.execute(op,{requirements:'帮这个角色做骨架生成'});assert.equal(ran,1,'骨架生成 is the button name of 自动架设');ran=0;context.bones.length=1;completed=false;
 const receipt=await root.NovaFlowFoartTools.execute(op,{requirements:'使用自动架设给这个工程建立骨架'});
 assert.equal(completed,true);assert.equal(receipt.bones,7);assert.equal(receipt.ik,2);assert.equal(receipt.layers,1);assert.equal(receipt.context.bones.length,2);
});

test('a native art parameter dialog resumes its existing wrapped generation while generic generation stays blocked',async()=>{
 const root=load();let resolveNative,clicked=0;
 root.crypto={randomUUID:()=> 'angle-task'};root.PointerEvent=root.MouseEvent=class{constructor(type,init){this.type=type;Object.assign(this,init);}};
 const state={source:{fileName:'original.png',dataUrl:'data:image/png;base64,old'},parts:[]};
 root.__NovaFlowArtGenerate={captureContext:()=>({generationSurface:'drawing'}),state:{}};
 root.NovaFlowSpineSplitBridge={getState:()=>state,agentAction:()=>new Promise(resolve=>{resolveNative=resolve;})};
 const geometry={isConnected:true,getBoundingClientRect:()=>({left:0,top:0,width:100,height:30})};
 const modal={...geometry,id:'novaflow-spine-split-mode-dialog',className:'modal',getAttribute:key=>key==='aria-label'?'角度调整':null,matches:()=>false,closest:()=>null,contains:el=>el===submit,querySelectorAll:()=>[submit]};
 const submit={...geometry,tagName:'BUTTON',type:'button',textContent:'开始生成',getAttribute:()=>null,hasAttribute:()=>false,matches:()=>false,closest:selector=>selector.includes('novaflow-spine-split-mode-dialog')||selector.includes('[role="dialog"]')?modal:null,querySelector:()=>null,dispatchEvent:event=>{if(event.type==='click'){clicked++;state.source={fileName:'actual-angle.png',dataUrl:'data:image/png;base64,new'};resolveNative({phase:'completed',sourceChanged:true});}}};
 root.document.querySelectorAll=selector=>selector.includes('[role="dialog"]')?[modal]:[];
 const [button]=root.NovaFlowFoartTools.catalog();
 await assert.rejects(root.NovaFlowFoartTools.execute({action:'activate_control',controlId:button.id}),/对应生成工具/);
 await root.NovaFlowFoartTools.execute({action:'art_action',name:'imageAngleAdjust'});
 const actual=await root.NovaFlowFoartTools.execute({action:'activate_control',controlId:button.id});
 assert.equal(clicked,1);assert.equal(actual.phase,'completed');assert.equal(actual.outputs[0].name,'actual-angle.png');
 const settled=await root.NovaFlowFoartTools.settlePending();assert.equal(settled.name,'imageAngleAdjust');assert.equal(settled.phase,'completed');
});

test('a native split choice dialog yields to the planner even when its buttons lack generic confirm verbs',async()=>{
 const root=load();let resolveNative,clicked=0;
 root.crypto={randomUUID:()=> 'angle-task'};root.PointerEvent=root.MouseEvent=class{constructor(type,init){this.type=type;Object.assign(this,init);}};
 const state={source:{fileName:'original.png',dataUrl:'data:image/png;base64,old'},parts:[]};
 root.__NovaFlowArtGenerate={captureContext:()=>({generationSurface:'drawing'}),state:{}};
 root.NovaFlowSpineSplitBridge={getState:()=>state,agentAction:()=>new Promise(resolve=>{resolveNative=resolve;})};
 const geometry={isConnected:true,getBoundingClientRect:()=>({left:0,top:0,width:100,height:30})};
 const modal={...geometry,id:'novaflow-spine-split-mode-dialog',className:'modal',getAttribute:key=>key==='aria-label'?'选择拆图方式':null,matches:()=>false,closest:()=>null,contains:el=>el===submit,querySelectorAll:()=>[submit]};
 const submit={...geometry,tagName:'BUTTON',type:'button',textContent:'默认拆图（推荐）',getAttribute:()=>null,hasAttribute:()=>false,matches:()=>false,closest:selector=>selector.includes('novaflow-spine-split-mode-dialog')||selector.includes('[role="dialog"]')?modal:null,querySelector:()=>null,dispatchEvent:event=>{if(event.type==='click'){clicked++;state.source={fileName:'actual-angle.png',dataUrl:'data:image/png;base64,new'};resolveNative({phase:'completed',sourceChanged:true});}}};
 root.document.querySelectorAll=selector=>selector.includes('[role="dialog"]')?[modal]:[];
 const [button]=root.NovaFlowFoartTools.catalog();
 await root.NovaFlowFoartTools.execute({action:'art_action',name:'split'});
 const originalTimer=root.setTimeout;root.setTimeout=()=>{throw Error('A pending native choice must yield, never wait for its own click')};assert.equal(await root.NovaFlowFoartTools.settlePending(),null);root.setTimeout=originalTimer;assert.equal(clicked,0);
 const actual=await root.NovaFlowFoartTools.execute({action:'activate_control',controlId:button.id});
 assert.equal(clicked,1);assert.equal(actual.phase,'completed');assert.equal(actual.outputs[0].name,'actual-angle.png');
 const settled=await root.NovaFlowFoartTools.settlePending();assert.equal(settled.name,'split');assert.equal(settled.phase,'completed');
});

test('fresh conversation images retain their full bytes without slot mutation or replacing a later result-bound analysis',async()=>{
 const root=load(),png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
 root.NovaFlowFoartTools.setUploads([{kind:'image',name:'new-reference.png',dataUrl:png}]);
 const fresh=await root.NovaFlowFoartTools.images({requirements:'分析本次上传图片，不修改工作区',preferUploads:true});assert.equal(fresh.length,1);assert.equal(fresh[0].dataUrl,png);assert.equal(fresh[0].role,'attachment');
 root.__NovaFlowArtGenerate={selectedResult:()=>({id:'real-output',name:'actual-result.png',imageUrl:png})};
 const continuation=await root.NovaFlowFoartTools.images({requirements:'检查刚才生成结果'});assert.equal(continuation.length,1);assert.equal(continuation[0].name,'actual-result.png');assert.equal(continuation[0].role,'result');
 root.NovaFlowFoartTools.setUploads([1,2,3].map(i=>({kind:'image',name:i+'.png',dataUrl:png})));
 assert.equal((await root.NovaFlowFoartTools.images({preferUploads:true})).length,3,'New attachment images and workspace previews share the original three-image limit');
});

test('ordinary art result analysis sees the displayed full layer composite before a small generated patch',async()=>{
 const root=load(),composite='data:image/png;base64,Y29tcG9zaXRl',source='data:image/png;base64,b3JpZ2luYWw=';
 root.NovaFlowSpineSplitBridge={getState:()=>({viewMode:'parts',splitPreviewDataUrl:composite,source:{fileName:'source.png',dataUrl:source},parts:[{id:'small-patch',dataUrl:'data:image/png;base64,cGF0Y2g='}]})};
 const images=await root.NovaFlowFoartTools.images({requirements:'看看刚才编辑后的整张图'});
 assert.equal(images[0].dataUrl,composite);assert.equal(images[0].name,'当前美工画板合成预览.png');assert.equal(images[1].dataUrl,source);
});

test('an unapplied mask sends its actual visible live pixels before older source images without applying the mask',async()=>{
 const root=load(),preview='data:image/png;base64,current-live-mask';
 const live={width:326,height:489,isConnected:true,getBoundingClientRect:()=>({width:652,height:978}),closest:()=>null,toDataURL:()=>preview};
 root.document.querySelector=selector=>selector==='canvas[data-novaflow-mask-live-canvas]'?live:null;
 root.NovaFlowSpineSplitBridge={getState:()=>({maskEditor:{active:true},source:{dataUrl:'data:image/png;base64,older-source'}})};
 const images=await root.NovaFlowFoartTools.images({requirements:'检查当前蒙版擦除范围'});
 assert.equal(images[0].dataUrl,preview);assert.equal(images[0].name,'当前蒙版实际预览.png');assert.equal(images[0].role,'result');assert.equal(root.NovaFlowSpineSplitBridge.getState().maskEditor.active,true);
});

test('an initialized native selection layer is not returned as a newly generated image',async()=>{
 const root=load(),state={source:{fileName:'original.png',dataUrl:'data:image/png;base64,original'},parts:[]};root.crypto={randomUUID:()=> 'selection-task'};root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA,FOART_ART_ACTIONS:[]};
 root.__NovaFlowArtGenerate={captureContext:()=>({generationSurface:'drawing'}),state:{}};
 root.NovaFlowSpineSplitBridge={getState:()=>state,async agentAction(){state.parts.push({id:'working',dataUrl:state.source.dataUrl});state.selectionTool={active:true,mode:'inpaint',inpaintMode:'edit'};return {phase:'opened',layersChanged:true};}};
 await root.NovaFlowFoartTools.execute({action:'art_action',name:'inpaintEdit'});
 const receipt=await root.NovaFlowFoartTools.settlePending();assert.equal(receipt.phase,'opened');assert.equal(receipt.outputs,undefined);assert.equal(root.NovaFlowFoartTools.capture().lastOutput,null);assert.equal(root.NovaFlowFoartTools.capture().artEditor.editingAction,'inpaintEdit');
});

test('the native selection mask canvas is exposed without pen mode and receives a continuous brush stroke',async()=>{
 const root=load(),events=[];root.PointerEvent=class{constructor(type,init){this.type=type;Object.assign(this,init);}};
 root.NovaFlowSpineSplitBridge={getState:()=>({penTool:{active:false},selectionTool:{active:true,mode:'inpaint'}})};
 const scope={isConnected:true,getBoundingClientRect:()=>({width:640,height:512}),matches:()=>false,closest:()=>null,getAttribute:()=>null};
 const canvas={isConnected:true,tagName:'CANVAS',width:640,height:512,getBoundingClientRect:()=>({left:0,top:0,width:640,height:512}),matches:selector=>['canvas[data-novaflow-selection-tool-canvas]','[data-novaflow-selection-tool-canvas]'].includes(selector),closest:selector=>selector==='[data-novaflow-split-canvas-art="1"]'?scope:null,getAttribute:()=>null,hasAttribute:()=>false,dispatchEvent:event=>events.push(event.type)};
 scope.querySelectorAll=()=>[canvas];root.document.querySelectorAll=selector=>selector.startsWith('[data-novaflow-art-drawing-host')?[scope]:[];
 const [control]=root.NovaFlowFoartTools.catalog();assert.equal(control.label,'美工局部选区画布（原图坐标）');assert.equal(control.pointerMode,undefined);
 await root.NovaFlowFoartTools.execute({action:'draw',controlId:control.id,points:[[.05,.05],[.1,.1],[.15,.05]]});assert.deepEqual(events,['pointerdown','pointermove','pointermove','pointerup']);
});

test('the actual skeleton overlay accepts native strokes and reports whether the original editor committed data',async()=>{
 const root=load();let revision='before';const events=[];root.PointerEvent=class{constructor(type,init){this.type=type;Object.assign(this,init);}};
 const frameDoc={querySelectorAll:selector=>selector.startsWith('button,input')?[canvas]:[]};
 const geometry={isConnected:true,getBoundingClientRect:()=>({left:100,top:50,width:500,height:300,right:600,bottom:350})};
 const canvas={...geometry,ownerDocument:frameDoc,tagName:'CANVAS',id:'overlay',width:1000,height:600,getAttribute:()=>null,hasAttribute:()=>false,matches:()=>false,closest:()=>null,querySelector:()=>null,dispatchEvent:event=>{events.push([event.type,event.clientX,event.clientY]);if(event.type==='pointerup')revision='after';}};
 const frame={...geometry,contentDocument:frameDoc};root.document.body.classList.contains=key=>key==='novaflow-primary-target-animation';root.document.querySelector=selector=>selector==='#novaflow-skeleton-editor-frame'?frame:null;
 root.NovaFlowSkeletonEditor={active:()=>true,api:()=>({agentContext:()=>({loaded:true,revision,editingVertices:[{index:0,x:.1,y:.1,weights:[[0,1]]},{index:4,x:revision==='before'?.5:.51,y:.5,weights:revision==='before'?[[0,.5],[1,.5]]:[[0,.25],[1,.75]]}]}),agentPreview:()=> 'data:image/png;base64,dmlldw=='})};
 const [control]=root.NovaFlowFoartTools.catalog();assert.equal(control.surface,'animation');assert.equal(control.kind,'canvas');
 const receipt=await root.NovaFlowFoartTools.execute({action:'draw',controlId:control.id,points:[[.2,.3],[.4,.5]]});assert.equal(receipt.changed,true);assert.equal(receipt.context.revision,'after');assert.deepEqual(JSON.parse(JSON.stringify(receipt.vertexChanges)),[{index:4,before:{x:.5,y:.5},after:{x:.51,y:.5}}]);assert.deepEqual(JSON.parse(JSON.stringify(receipt.weightChanges)),[{index:4,weights:[[0,.25],[1,.75]]}]);assert.deepEqual(events,[['pointerdown',200,140],['pointermove',300,200],['pointerup',300,200]]);
 const image=await root.NovaFlowFoartTools.images();assert.equal(image[0].name,'当前骨骼动画画板.png');assert.equal(image[0].dataUrl,'data:image/png;base64,dmlldw==');
});

test('native weight bone rows are real clickable controls rather than invisible generic labels',async()=>{
 const root=load();let picked=false;root.PointerEvent=root.MouseEvent=class{constructor(type,init){this.type=type;Object.assign(this,init);}};
 const geometry={isConnected:true,getBoundingClientRect:()=>({left:0,top:0,width:100,height:30,right:100,bottom:30})};
 const frameDoc={querySelectorAll:selector=>selector.startsWith('button,input')?[row]:[]};
 const row={...geometry,ownerDocument:frameDoc,tagName:'DIV',textContent:'chest',getAttribute:key=>key==='title'?'「chest」：点一下选中刷它的权重':key==='aria-pressed'?String(picked):null,hasAttribute:key=>key==='aria-pressed',matches:()=>false,closest:()=>null,querySelector:()=>null,dispatchEvent:event=>{if(event.type==='pointerup')picked=true;}};
 root.document.body.classList.contains=key=>key==='novaflow-primary-target-animation';root.document.querySelector=selector=>selector==='#novaflow-skeleton-editor-frame'?{...geometry,contentDocument:frameDoc}:null;
 const [control]=root.NovaFlowFoartTools.catalog();assert.equal(control.kind,'button');assert.match(control.label,/chest/);
 await root.NovaFlowFoartTools.execute({action:'activate_control',controlId:control.id});assert.equal(picked,true);
});

test('animation exports retain native encoder bytes in a recoverable file and do not fabricate a directory or saved state',async()=>{
 const root=load();let calls=0,settings;
 const api={agentAction(){},agentContext:()=>({exportVersion:'4.2'}),exportSelectedProjects:async options=>{calls++;settings=options;await options.write('robot.json',new TextEncoder().encode('{"bones":[{"name":"root"}]}'));await options.write('robot.atlas',new TextEncoder().encode('robot.png\n'));return {projects:[{name:'robot',images:1,missing:[]}]}}};
 root.NovaFlowSkeletonEditor={active:()=>true,api:()=>api};
 const op={action:'animation',operation:'export_project',format:'json',packed:true};
 await assert.rejects(root.NovaFlowFoartTools.execute(op,{requirements:'保留工程，不导出。'}),/未要求导出/);assert.equal(calls,0);
 const receipt=await root.NovaFlowFoartTools.execute(op,{requirements:'导出当前勾选的工程为JSON和图集'});assert.equal(calls,1);assert.equal(settings.version,'4.2');assert.equal(settings.directory,undefined);assert.equal(settings.skel,false);assert.equal(settings.packed,true);
 const output=receipt.outputs[0];assert.equal(output.count,2);assert.equal(output.downloadInitiated,true);assert.equal(output.saved,undefined);assert.ok(output.bytes>0);assert.ok(root.NovaFlowFoartTools.downloadFile(output.downloadId).url);assert.match(receipt.message,/2 个实际文件/);
});

test('animation iframe file inputs dispatch their own native change handler instead of the unrelated viewer',async()=>{
 const root=load(),file=new File(['{"bones":[]}'],'skeleton.json',{type:'application/json'});let changed=0;
 root.setTimeout=fn=>setTimeout(fn,0);root.Event=class{constructor(type){this.type=type;}};
 root.DataTransfer=class{constructor(){this.files=[];this.items={add:file=>this.files.push(file)};}};
 const frameDoc={defaultView:{},querySelectorAll:selector=>selector.startsWith('button,input')?[input]:[]};
 const geometry={isConnected:true,getBoundingClientRect:()=>({left:0,top:0,width:100,height:30}),closest:()=>null,getAttribute:()=>null,hasAttribute:()=>false,matches:()=>false};
 const input={...geometry,tagName:'INPUT',type:'file',accept:'.json',ownerDocument:frameDoc,dispatchEvent:event=>{if(event.type==='change')changed++;}};
 const frame={...geometry,contentDocument:frameDoc};root.document.body.classList.contains=key=>key==='novaflow-primary-target-animation';root.document.querySelector=selector=>selector==='#novaflow-skeleton-editor-frame'?frame:null;
 const control=root.NovaFlowFoartTools.catalog()[0];assert.equal(control.kind,'file');root.NovaFlowFoartTools.setUploads([{file,name:file.name,kind:'tool'}]);
 const receipt=await root.NovaFlowFoartTools.execute({action:'assign_upload',controlId:control.id,uploadId:'upload-0'});
 assert.equal(changed,1);assert.equal(input.files[0],file);assert.equal(receipt.files[0].name,'skeleton.json');assert.equal(receipt.viewer,undefined);
});
test('an open native modal exposes its confirmation and hides covered sidebar actions',()=>{
 const root=load();let modal;
 const node=(text,inside=false)=>({tagName:'BUTTON',textContent:text,isConnected:true,type:'button',getBoundingClientRect:()=>({width:100,height:30}),getAttribute:()=>null,hasAttribute:()=>false,matches:()=>false,closest:selector=>inside&&selector.includes('[role="dialog"]')?modal:null,querySelector:()=>null});
 const sidebar=node('画布扩展'),apply=node('执行扩展',true),scope={...node('编辑'),querySelectorAll:()=>[sidebar]};
 modal={...node('画布扩展'),id:'novaflow-art-dialog',className:'modal',querySelectorAll:()=>[apply],contains:el=>el===apply};
 root.document.querySelectorAll=selector=>selector.includes('[role="dialog"]')?[modal]:selector.startsWith('[data-novaflow-art-drawing-host')?[scope]:[];
 const controls=root.NovaFlowFoartTools.catalog();assert.deepEqual(Array.from(controls,c=>c.label),['执行扩展']);assert.equal(controls[0].dialog,true);
});

test('art mask canvas remains writable without pen mode and receives a real stroke instead of separate pen clicks',async()=>{
 const root=load(),events=[],painted=[];root.PointerEvent=class{constructor(type,init){this.type=type;Object.assign(this,init)}};
 root.NovaFlowSpineSplitBridge={getState:()=>({penTool:{active:false}})};
 const scope={isConnected:true,getBoundingClientRect:()=>({width:512,height:512}),matches:()=>false,closest:()=>null,getAttribute:()=>null};
 const mask={isConnected:true,tagName:'CANVAS',width:512,height:512,getBoundingClientRect:()=>({left:0,top:0,width:512,height:512}),matches:s=>s==='canvas[data-novaflow-mask-tool-canvas]',closest:s=>s==='[data-novaflow-split-canvas-art="1"]'?scope:null,getAttribute:()=>null,hasAttribute:()=>false,dispatchEvent:e=>{events.push(e.type);if(e.type==='pointerdown'||e.type==='pointermove')painted.push([e.clientX,e.clientY]);}};
 const live={...mask,matches:()=>false,preview:true};scope.querySelectorAll=()=>[mask,live];
 root.document.querySelectorAll=s=>s.startsWith('[data-novaflow-art-drawing-host')?[scope]:[];root.getComputedStyle=e=>({pointerEvents:e.preview?'none':'auto'});
 const controls=root.NovaFlowFoartTools.catalog();assert.equal(controls.length,1);assert.equal(controls[0].label,'美工蒙版画布（原图坐标）');assert.equal(controls[0].width,512);assert.equal(controls[0].pointerMode,undefined);
 assert.equal(controls[0].brushSizeUnit,'screen_pixels');assert.equal(controls[0].sourcePixelsPerBrushPixel,1);
 mask.getBoundingClientRect=()=>({left:0,top:0,width:1024,height:1024});const zoomed=root.NovaFlowFoartTools.catalog()[0];assert.equal(zoomed.sourcePixelsPerBrushPixel,.5);assert.equal(zoomed.displayWidth,1024);
 await root.NovaFlowFoartTools.execute({action:'draw',controlId:controls[0].id,points:[[.4,.1],[.6,.1]]});assert.deepEqual(events,['pointerdown','pointermove','pointerup']);assert.deepEqual(painted,[[409.6,102.4],[614.4,102.4]],'The native brush paints on down/move, never on up: a two-point stroke must reach its actual endpoint');
});

test('continuing the current drawing tool never reactivates generation or discards its active mask',async()=>{
 const root=load(),mask={active:true,partId:'actual-part'};
 root.__NovaFlowArtGenerate={captureContext:()=>({generationSurface:'drawing'}),activate(){throw Error('Must not reactivate generation')}};
 root.NovaFlowSpineSplitBridge={getState:()=>({maskEditor:mask})};root.document.querySelectorAll=()=>{throw Error('Must not re-click navigation')};
 const receipt=await root.NovaFlowFoartTools.open('drawing');assert.equal(receipt.reused,true);assert.equal(mask.active,true);assert.equal(mask.partId,'actual-part');
});

test('continuing the active tools section preserves its existing working files',async()=>{
 const root=load();root.document.body.classList.contains=value=>value==='novaflow-primary-target-tools';
 root.document.querySelectorAll=()=>{throw Error('Must not re-click navigation or clear native files');};
 assert.equal((await root.NovaFlowFoartTools.open('tools')).reused,true);
});

test('multi-reference remove controls name the exact native binding and cannot remove it during unrelated work',async()=>{
 const root=load(),card={getAttribute:key=>key==='aria-label'?'参考视频 2 motion.mp4':null};
 const button={tagName:'BUTTON',textContent:'×',isConnected:true,type:'button',getBoundingClientRect:()=>({width:100,height:30}),getAttribute:()=>null,hasAttribute:()=>false,matches:()=>false,closest:selector=>selector==='[data-novaflow-h3-source-id]'?card:null,querySelector:()=>null};
 const scope={...button,textContent:'多参',closest:()=>null,querySelectorAll:()=>[button]};root.document.querySelectorAll=selector=>selector.startsWith('[data-novaflow-art-drawing-host')?[scope]:[];
 const [control]=root.NovaFlowFoartTools.catalog();assert.equal(control.label,'移除参考视频 2 motion.mp4');
 await assert.rejects(root.NovaFlowFoartTools.execute({action:'activate_control',controlId:control.id},{requirements:'分析一下参考视频的镜头'}),/未要求删除或清空/);
});

test('an animation native menu exposes only its own choices, not the covered mode and new-menu buttons',()=>{
 const root=load();let menu;
 const node=text=>({tagName:'BUTTON',type:'button',textContent:text,isConnected:true,getBoundingClientRect:()=>({width:100,height:30}),getAttribute:()=>null,hasAttribute:()=>false,matches:()=>false,closest:()=>null,querySelector:()=>null});
 const underlying=node('新建…'),choice=node('骨骼');menu={...node('骨骼 插槽'),id:'menu',contains:el=>el===choice};
 const frameDoc={querySelectorAll:selector=>selector.startsWith('button,input')?[underlying,choice]:selector.includes('#menu')?[menu]:[]};
 const frame={...node('frame'),contentDocument:frameDoc};root.document.body.classList.contains=key=>key==='novaflow-primary-target-animation';root.document.querySelector=selector=>selector==='#novaflow-skeleton-editor-frame'?frame:null;
 assert.deepEqual(Array.from(root.NovaFlowFoartTools.catalog(),c=>c.label),['骨骼']);
});

test('the native animation iframe hides covered legacy controls while keeping the real host sidebar',()=>{
 const root=load();const frameDoc={querySelectorAll:selector=>selector.startsWith('button,input')?[native]:[]};
 const node=(text,left,ownerDocument=root.document)=>({ownerDocument,tagName:'BUTTON',type:'button',textContent:text,isConnected:true,getBoundingClientRect:()=>({left,top:10,width:40,height:30,right:left+40,bottom:40}),getAttribute:()=>null,hasAttribute:()=>false,matches:()=>false,closest:()=>null,querySelector:()=>null});
 const hidden=node('旧骨骼树',150),sidebar=node('骨骼架设',10),native=node('新建…',10,frameDoc),scope={...node('panel',0),querySelectorAll:()=>[hidden,sidebar]},frame={...node('frame',100),getBoundingClientRect:()=>({left:100,top:0,width:400,height:500,right:500,bottom:500}),contentDocument:frameDoc};
 root.document.body.classList.contains=key=>key==='novaflow-primary-target-animation';root.document.querySelector=selector=>selector==='#novaflow-skeleton-editor-frame'?frame:null;root.document.querySelectorAll=selector=>selector.startsWith('[data-novaflow-art-drawing-host')?[scope]:[];
 assert.deepEqual(Array.from(root.NovaFlowFoartTools.catalog(),c=>c.label),['骨骼架设','新建…']);
});
test('only existing production surfaces and currently active tools can execute',()=>{
 const ctx={schema:FOART_TOOL_SCHEMA,controls:[],productionTools:[{name:'mp4_compress',active:true,busy:false}],effects:{active:true,busy:false,source:{name:'source.mp4'}}};
 for(const surface of ['tools','effects','particle','animation'])assert.equal(validateFoartPlan(plan({action:'open',surface}),ctx).status,'act');
 for(const surface of ['account'])assert.throws(()=>validateFoartPlan(plan({action:'open',surface}),ctx));
 validateFoartPlan(plan({action:'tool',name:'mp4_compress',operation:'run'}),ctx);
 assert.throws(()=>validateFoartPlan(plan({action:'tool',name:'png_compress',operation:'run'}),ctx));
 assert.throws(()=>validateFoartPlan(plan({action:'effect_generate',prompt:'override compiler'}),ctx));
 assert.throws(()=>validateFoartPlan(plan({action:'effect_export',format:'gif'}),ctx));assert.equal(validateFoartPlan(plan({action:'effect_export',format:'spine'}),ctx).status,'act','动画工程 is an export format');
});
test('native async output is required and a failed rerun cannot claim its cached old output',async()=>{
 const root=load();let items=[{id:'source',name:'a.png',status:'waiting',output:null}],finished=false;
 root.NovaFlowProductionTools={png_compress:{snapshot:()=>({name:'png_compress',active:true,busy:false,items}),run:async()=>{await Promise.resolve();finished=true;items=[{...items[0],status:'done',output:{id:'actual',name:'a.png',bytes:14}}];}}};
 const actual=await root.NovaFlowFoartTools.execute({action:'tool',name:'png_compress',operation:'run'});assert.equal(finished,true);assert.equal(actual.outputs[0].bytes,14);
 root.NovaFlowProductionTools.png_compress.run=async()=>{items[0].status='error';items[0].message='encoder failed';};
 await assert.rejects(root.NovaFlowFoartTools.execute({action:'tool',name:'png_compress',operation:'run'}),/encoder failed/);
});
test('effects require a new candidate and retain native material compiler and display identity',async()=>{
 const root=load(),old={result:{frames:['old']},seed:1},state={source:{fileName:'source.mp4'},sourceFrames:[{}],candidates:[old],isGenerating:false,finalProduct:{source:'result'}};
 root.NovaFlowAifxMvp={isOpen:()=>true,getState:()=>state,runProductionPipeline:async()=>{}};
 await assert.rejects(root.NovaFlowFoartTools.execute({action:'effect_generate'}),/没有返回新结果/);
 root.NovaFlowAifxMvp.runProductionPipeline=async()=>{state.candidates.push({result:{frames:['new1','new2']},seed:2});};
 const receipt=await root.NovaFlowFoartTools.execute({action:'effect_generate'});assert.equal(receipt.outputs.length,1);assert.equal(receipt.outputs[0].frames,2);assert.equal(receipt.displayedSource,'result');
});

test('effects report the three modes; effect_generate switches the mode or refuses by the material in hand',async()=>{
 const root=load();root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA};root.document.getElementById=()=>null;const state={mode:'picture',source:{fileName:'icon_template.mp4'},icon:{fileName:'coin.png',w:338,h:340},motion:null,sourceFrames:[{}],candidates:[],references:[{fileName:'ice.png',materialState:'ready'}],presets:['fire'],supplement:'',isGenerating:false,finalProduct:{source:'result'}};
 const written=[];root.NovaFlowAifxMvp={isOpen:()=>true,getState:()=>state,setSupplement:value=>{state.supplement=value;written.push(value);},setMode:mode=>{state.mode=mode;if(mode!=='picture')state.motion=mode==='video'?{offset:0}:null;return mode;},runProductionPipeline:async()=>{state.candidates.push({result:{frames:['a','b']},seed:state.candidates.length+1});}};
 let actual=root.NovaFlowFoartTools.capture().effects;
 assert.equal(actual.mode,'picture');assert.equal(actual.modeLabel,'图片加特效');assert.equal(actual.sourceKind,'picture');assert.equal(actual.picture.name,'coin.png');assert.deepEqual(actual.references.map(r=>r.name),['ice.png']);assert.equal(actual.styles.length,1);
 await assert.rejects(root.NovaFlowFoartTools.execute({action:'effect_generate',mode:'video'},{requirements:'给这张图加一个被火击中的特效'}),/视频加特效需要一段视频/);
 await assert.rejects(root.NovaFlowFoartTools.execute({action:'effect_generate',mode:'picture'},{requirements:'给这个 PSD 里的购买按钮做一套特效，照旧工程规格导出'}),/「特效描述」还是空的/,'a sentence about files and export is never pasted in as the effect');
 let receipt=await root.NovaFlowFoartTools.execute({action:'effect_generate',mode:'picture'},{requirements:'给这张图加一个被火击中的特效'});
 assert.equal(receipt.mode,'picture');assert.deepEqual(written,['被火击中'],'a picture always needs the sentence, even with a style picked');
 state.icon=null;state.motion={offset:0};state.mode='video';state.supplement='';
 assert.equal(root.NovaFlowFoartTools.capture().effects.sourceKind,'video');
 await assert.rejects(root.NovaFlowFoartTools.execute({action:'effect_generate',mode:'picture'}),/图片加特效需要一张底图/);
 receipt=await root.NovaFlowFoartTools.execute({action:'effect_generate',mode:'restyle'},{requirements:'换成冰的'});
 assert.equal(receipt.mode,'restyle');assert.equal(receipt.modeLabel,'特效换风格');
 state.mode='picture';state.finalProduct={source:'source'};
 await assert.rejects(root.NovaFlowFoartTools.execute({action:'effect_export',format:'seq'},{requirements:'导出序列帧'}),/还没有生成出结果/,'the stand-in clip under a picture is never exported as the effect');
 state.mode='restyle';state.finalProduct={source:'result'};assert.equal(state.supplement,'','a picked style alone keeps 特效描述 empty in 特效换风格');
 const ctx={schema:FOART_TOOL_SCHEMA,controls:[],effects:{active:true,busy:false,source:{name:'source.mp4'}}};
 for(const mode of ['picture','video','restyle'])assert.equal(validateFoartPlan(plan({action:'effect_generate',mode}),ctx).status,'act');
 assert.throws(()=>validateFoartPlan(plan({action:'effect_generate',mode:'material'}),ctx),/特效模式无效/);
 for(const name of ['uiSplitCoarse','uiSplitFine'])assert.equal(validateFoartPlan(plan({action:'art_action',name}),ctx).status,'act','界面拆分 / 对象拆分 are art actions');
});

test('effects expose the native preset and supplement strength difference without replacing its original rules',()=>{
 const root=load();root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA};vm.runInNewContext(effectWorkflowSource,root);
 const s={sourceFrames:[],candidates:[],attribute:'ice',lifecycle:'once',strength:null,supplement:'',candidateCount:1};root.NovaFlowAifxMvp={isOpen:()=>true,getState:()=>s,detectedShape:()=>({archetype:'ring',lifecycle:'once'})};
 let actual=root.NovaFlowFoartTools.capture().effects;assert.equal(actual.strength,20);assert.equal(actual.presetStrength,20);assert.equal(actual.attributeLabel,'冰霜');assert.equal(actual.shape.archetype,'ring');
 s.supplement='保留原视频运动';actual=root.NovaFlowFoartTools.capture().effects;assert.equal(actual.strength,50);assert.equal(actual.presetStrength,20);
 s.strength=30;assert.equal(root.NovaFlowFoartTools.capture().effects.strength,30,'An explicit native setting stays authoritative');
});

test('effect export names its actual selected candidate and frame count, rejects source substitution and a changed candidate',async()=>{
 const root=load(),state={sourceFrames:[],candidates:[{result:{frames:['first']}},{result:{frames:['second']}}],selectedCandidate:1,finalProduct:{source:'result'}};let exports=0;
 const files=[{name:'frame_0001.png',blob:new Blob(['first actual frame'])},{name:'frame_0002.png',blob:new Blob(['second actual frame'])}];
 root.NovaFlowAifxMvp={isOpen:()=>true,getState:()=>state,agentFiles:async()=>{exports++;return files;}};
 const receipt=await root.NovaFlowFoartTools.execute({action:'effect_export',format:'seq'},{requirements:'导出当前候选，不导出源素材'});
 assert.equal(receipt.exportSource,'result');assert.ok(receipt.candidateId);assert.equal(receipt.outputs[0].count,2);assert.match(receipt.message,/2 张透明 PNG/);
 state.finalProduct.source='source';await assert.rejects(root.NovaFlowFoartTools.execute({action:'effect_export',format:'seq'},{requirements:'导出当前候选，不导出源素材'}),/当前预览是原素材/);assert.equal(exports,1);
 state.finalProduct.source='result';root.NovaFlowAifxMvp.agentFiles=async()=>{state.selectedCandidate=0;return files;};
 await assert.rejects(root.NovaFlowFoartTools.execute({action:'effect_export',format:'seq'},{requirements:'导出当前候选'}),/所选特效已变化/);
});
test('immutable React rerenders replace the adapter and kept-original is a successful native outcome',async()=>{
 const root=load();const before={snapshot:()=>({name:'png_compress',active:true,busy:false,items:[{id:'source',status:'idle'}]}),run:async()=>{root.NovaFlowProductionTools.png_compress={snapshot:()=>({name:'png_compress',active:true,busy:false,items:[{id:'source',status:'done',output:{id:'source',name:'a.png',bytes:20,keptOriginal:true}}]})};}};
 root.NovaFlowProductionTools={png_compress:before};const receipt=await root.NovaFlowFoartTools.execute({action:'tool',name:'png_compress',operation:'run'});assert.equal(receipt.outputs[0].keptOriginal,true);assert.equal(receipt.outputs[0].bytes,20);
});
test('multi-file export contains real UTF-8 names and bytes in a standard ZIP',async()=>{
 const root=load();let archive;root.URL={createObjectURL:b=>{archive=b;return 'blob:proof';},revokeObjectURL(){}};root.setTimeout=()=>0;
 const result=await root.NovaFlowFoartTools.downloadFiles([{name:'角色.atlas',blob:new Blob(['page.webp'])},{name:'page.webp',blob:new Blob([new Uint8Array([1,2,3])])}],'atlas-output');
 assert.equal(result.name,'atlas-output.zip');assert.equal(result.count,2);const bytes=new Uint8Array(await archive.arrayBuffer());assert.equal(new DataView(bytes.buffer).getUint32(0,true),0x04034b50);assert.ok(new TextDecoder().decode(bytes).includes('角色.atlas'));assert.equal(result.bytes,bytes.length);
});
test('batching ZIP reads preserves boundaries, names, offsets and checksums across both limits',async()=>{
 const root=load();let archive;
 root.URL={createObjectURL:b=>{archive=b;return 'blob:archive';},revokeObjectURL(){}};
 const data=Array.from({length:132},(_,i)=>Buffer.alloc(i===129?8*1024*1024+1:i+1,i));
 const files=data.map((buffer,i)=>({name:'帧/'+(i===130?131:i)+'.png',blob:new Blob([buffer])}));
 const {downloadFiles}=root.NovaFlowFoartTools;
 await downloadFiles(files,'frames');
 const raw=Buffer.from(await archive.arrayBuffer());
 let local=0,central=raw.readUInt32LE(raw.length-6);
 for(const [i,body] of data.entries()){
   const label=Buffer.from(i===131?'帧/131 (2).png':files[i].name);
   const offset=local+30+label.length;
   assert.equal(raw.readUInt32LE(local),0x04034b50);
   assert.equal(raw.readUInt32LE(local+14),crc32(body));
   assert.ok(raw.subarray(local+30,offset).equals(label));
   assert.ok(raw.subarray(offset,offset+body.length).equals(body));
   assert.equal(raw.readUInt32LE(central),0x02014b50);
   assert.equal(raw.readUInt32LE(central+42),local);
   assert.equal(raw.readUInt32LE(central+16),crc32(body));
   assert.ok(raw.subarray(central+46,central+46+label.length).equals(label));
   local=offset+body.length;central+=46+label.length;
 }
 assert.equal(central,raw.length-22);
 await assert.rejects(downloadFiles([...files,{name:'empty',blob:new Blob()}],'frames'),/为空/);
});
test('actual download links survive asynchronous completion and evict older native bytes',async()=>{
 const root=load(),revoked=[];let index=0;root.URL={createObjectURL:()=>`blob:actual-${++index}`,revokeObjectURL:url=>revoked.push(url)};
 const first=await root.NovaFlowFoartTools.downloadFiles([{name:'first.png',blob:new Blob(['actual output'])}],'unused');
 assert.equal(root.NovaFlowFoartTools.downloadFile(first.downloadId).url,'blob:actual-1');
 assert.equal(root.NovaFlowFoartTools.downloadFile('invented'),null);
 for(let i=0;i<5;i++)await root.NovaFlowFoartTools.downloadFiles([{name:`${i}.png`,blob:new Blob(['output'])}],'unused');
 assert.equal(root.NovaFlowFoartTools.downloadFile(first.downloadId),null);assert.deepEqual(revoked,['blob:actual-1']);
});
test('single-result continuation never reruns older members of a native batch',async()=>{
 const root=load(),items=[{id:'original',status:'idle'},{id:'new-result',status:'idle'}];let nativeIds;
 root.NovaFlowProductionTools={jpg_compress:{snapshot:()=>({name:'jpg_compress',active:true,busy:false,selectedId:'new-result',items}),run:async ids=>{nativeIds=ids;items[1]={id:'new-result',status:'done',output:{id:'new-result',name:'result.jpg',bytes:9}};}}};
 const receipt=await root.NovaFlowFoartTools.execute({action:'tool',name:'jpg_compress',operation:'run'},{requirements:'请处理刚才的实际结果'});assert.deepEqual(Array.from(nativeIds),['new-result']);assert.equal(receipt.outputs.length,1);assert.equal(items[0].status,'idle');
});

test('cross-tool continuation binds the previous encoded bytes instead of the new tool selected original',async()=>{
 const root=load();root.File=File;root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA};let sequence=0;root.crypto={randomUUID:()=>String(++sequence)};
 const png=new Blob(['PNG!'],{type:'image/png'}),jpg=new Blob(['JPG'],{type:'image/jpeg'});
 const first=[{id:'source',name:'original.png',inputBytes:100,status:'idle'}],second=[{id:'old-original',name:'original.png',inputBytes:100,status:'idle'}];let received,processed;
 root.NovaFlowProductionTools={
  png_compress:{snapshot:()=>({active:true,busy:false,items:first}),run:async()=>{first[0]={...first[0],status:'done',output:{id:'source',name:'compressed.png',bytes:png.size}};},files:()=>[{id:'source',name:'compressed.png',blob:png}]},
  jpg_compress:{snapshot:()=>({active:true,busy:false,selectedId:'old-original',items:second}),async addFiles(files){received=files[0];second.push({id:'actual-previous',name:received.name,inputBytes:received.size,sourceMaterialId:received.__nfFoartMaterialId,status:'idle'});},async run(ids){processed=ids;second[1]={...second[1],status:'done',output:{id:'actual-previous',name:'converted.jpg',bytes:jpg.size}};},files:()=>[{id:'actual-previous',name:'converted.jpg',blob:jpg}]}
 };
 const pngReceipt=await root.NovaFlowFoartTools.execute({action:'tool',name:'png_compress',operation:'run'});
 const snapshot=root.NovaFlowFoartTools.capture();assert.ok(snapshot.uploads.some(item=>item.id===pngReceipt.outputs[0].uploadId));root.NovaFlowFoartTools.capture();
 const receipt=await root.NovaFlowFoartTools.execute({action:'tool',name:'jpg_compress',operation:'run',inputIds:['old-original']},{requirements:'接着刚才实际压缩结果转JPG，不重新使用原图'});
 assert.equal(await received.text(),'PNG!');assert.equal(received.size,4);assert.deepEqual(Array.from(processed),['actual-previous']);assert.equal(second[0].status,'idle');
 assert.equal(receipt.inputs[0].bytes,4);assert.equal(receipt.inputs[0].sourceMaterialId,pngReceipt.outputs[0].uploadId);assert.equal(receipt.outputs[0].name,'converted.jpg');
});

test('native compression upload awaits asynchronous image decode and fresh React adapter before reporting input ready',async()=>{
 const root=load();root.File=File;root.Event=class{constructor(type){this.type=type;}};root.DataTransfer=class{constructor(){this.files=[];this.items={add:file=>this.files.push(file)};}};
 let items=[];const adapter=()=>({snapshot:()=>({name:'jpg_compress',active:true,busy:false,items}),files:()=>[]});root.NovaFlowProductionTools={jpg_compress:adapter()};
 const geometry={isConnected:true,getBoundingClientRect:()=>({left:0,top:0,width:40,height:30})};
 const input={...geometry,tagName:'INPUT',type:'file',accept:'image/png',multiple:true,getAttribute:()=>null,hasAttribute:()=>false,matches:()=>false,closest:()=>null,querySelector:()=>null,dispatchEvent:event=>{if(event.type==='change')setTimeout(()=>{items=[{id:'decoded',name:input.files[0].name,sourceMaterialId:input.files[0].__nfFoartMaterialId,inputBytes:input.files[0].size}];root.NovaFlowProductionTools.jpg_compress=adapter();},140);}};
 const scope={...geometry,matches:()=>false,closest:()=>null,getAttribute:()=>null,querySelectorAll:()=>[input]};input.parentElement=scope;input.ownerDocument=root.document;
 root.document.querySelectorAll=selector=>selector.startsWith('#novaflow-aifx-mvp')?[scope]:[];
 const [control]=root.NovaFlowFoartTools.catalog();root.NovaFlowFoartTools.setUploads([{name:'actual.png',kind:'image',file:new File(['actual output'],'actual.png',{type:'image/png'})}]);
 await root.NovaFlowFoartTools.execute({action:'assign_upload',controlId:control.id,uploadId:'upload-0'});
 assert.equal(root.NovaFlowProductionTools.jpg_compress.snapshot().items[0].sourceMaterialId,'upload-0');
});
test('batch attachment preserves actual files only on an original multiple-file input',()=>{
 const ctx={schema:FOART_TOOL_SCHEMA,controls:[{id:'input',kind:'file',multiple:true}],uploads:[{id:'atlas'},{id:'page'}]};const op={action:'assign_upload',controlId:'input',uploadIds:['atlas','page']};validateFoartPlan(plan(op),ctx);
 assert.throws(()=>validateFoartPlan(plan(op),{...ctx,controls:[{id:'input',kind:'file',multiple:false}]}));assert.throws(()=>validateFoartPlan(plan({...op,uploadId:'atlas'}),ctx));assert.throws(()=>validateFoartPlan(plan({...op,uploadIds:['atlas','invented']}),ctx));
});

test('a generated audio resource can be bound to a native audio-reference input using its actual WAV bytes',async()=>{
 const root=load(),wav=new Blob(['actual-mix-wav'],{type:'audio/wav'});root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA};root.File=File;root.Event=class{constructor(type){this.type=type;}};
 root.DataTransfer=class{constructor(){this.files=[];this.items={add:file=>this.files.push(file)}}};
 const geometry={isConnected:true,getBoundingClientRect:()=>({width:100,height:30}),closest:()=>null,getAttribute:()=>null,hasAttribute:()=>false,matches:()=>false};
 let changed=0;const input={...geometry,tagName:'INPUT',type:'file',accept:'.wav',ownerDocument:root.document,dispatchEvent:event=>{if(event.type==='change')changed++;}};
 const scope={...geometry,querySelectorAll:()=>[input]};root.document.querySelectorAll=selector=>selector.startsWith('[data-novaflow-art-drawing-host')?[scope]:[];
 root.NovaFlowAiSequenceAssetBridge={listResources:()=>[{id:'actual-mix',name:'actual_mix.wav'}]};
 root.NovaFlowAiSequenceVideoMergeResourceBridge={createAdapter:options=>{assert.equal(options.allowAudio,true);assert.equal(options.allowImages,true);return {resolveResource:async id=>{assert.equal(id,'actual-mix');return {blob:wav,fileName:'actual_mix.wav',mimeType:'audio/wav'};}};}};
 const snapshot=root.NovaFlowFoartTools.capture();await root.NovaFlowFoartTools.execute({action:'assign_upload',controlId:snapshot.controls[0].id,uploadId:'resource-actual-mix'});
 assert.equal(changed,1);assert.equal(input.files[0].name,'actual_mix.wav');assert.equal(input.files[0].type,'audio/wav');assert.equal(await input.files[0].text(),'actual-mix-wav');
});

test('typed frame opening loads the exact new video, awaits its real frame count and preserves an existing dirty editor',async()=>{
 const root=load(),resources=[{id:'old',name:'original.mp4'},{id:'new',name:'original_edit.mp4'}],loaded=[];root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA};
 root.PointerEvent=root.MouseEvent=class{constructor(type,init){this.type=type;Object.assign(this,init);}};
 let active='old',opened=false,current=null;
 root.NovaFlowAudioStudio={isOpen:()=>true,sub:()=> 'video'};
 root.NovaFlowMediaAgent={capture:()=>({artContext:{active:true,sub:'video',videoResources:resources}})};
 const cards=resources.map(r=>({isConnected:true,getBoundingClientRect:()=>({left:0,top:0,width:100,height:60}),getAttribute:key=>key==='data-novaflow-ai-resource-id'?r.id:key==='data-novaflow-ai-resource-card-active'?(r.id===active?'1':'0'):null,dispatchEvent:event=>{if(event.type==='click'){loaded.push(r.id);active=r.id;}}}));
 let cardReads=0;root.document.querySelectorAll=selector=>selector==='[data-novaflow-ai-resource-card="1"]'?(++cardReads<3?[]:cards):[];
 root.NovaFlowAiSequenceAssetBridge={listResources:()=>resources,loadResource:async()=>{throw Error('The low-level loader bypasses the native board selection')}};
 const heading={isConnected:true,getBoundingClientRect:()=>({left:0,top:0,width:200,height:40}),getAttribute:()=>null,dispatchEvent:event=>{if(event.type==='click'){opened=true;current={sourceName:'original_edit.mp4',frames:40,fps:15,width:256,height:256,dirty:false};}}};
 root.document.querySelector=selector=>selector==='[data-novaflow-ai-tool-heading="frame-edit"]'?heading:null;
 root.NovaFlowVideoFrameEditTool={previewContext:()=>({resourceId:active,ready:true}),isOpen:()=>opened,isBusy:()=>false,canOpen:()=>active==='new',open:async()=>{throw Error('Direct open bypasses the native expanded toolbar')},agentOpen:async()=>{heading.dispatchEvent({type:'click'});return current;},agentContext:()=>current};
 const context=root.NovaFlowFoartTools.capture(),op={action:'frame_open',resourceId:'new'};validateFoartPlan(plan(op),context);
 assert.throws(()=>validateFoartPlan(plan({...op,resourceId:'phantom'}),context),/资源不存在/);
 const prefixed=readFoartPlan(JSON.stringify({...plan(op),operations:[op,{action:'frame_select',startFrame:0,endFrame:5}]}),context);assert.equal(prefixed.operations.length,1,'New frame IDs must come from a refreshed native snapshot');
 const actual=await root.NovaFlowFoartTools.execute(op);assert.deepEqual(loaded,['new']);assert.equal(actual.frames,40);assert.equal(actual.name,'original_edit.mp4');assert.match(actual.message,/40 帧/);
 current.dirty=true;await assert.rejects(root.NovaFlowFoartTools.execute({...op,resourceId:'old'}),/未覆盖当前帧编辑/);assert.deepEqual(loaded,['new']);assert.equal(current.dirty,true);
 const reused=await root.NovaFlowFoartTools.execute(op);assert.equal(reused.frames,40);assert.equal(reused.dirty,true);assert.deepEqual(loaded,['new']);
});
test('ZIP exports preserve relative resource paths and do not overwrite duplicate output names',async()=>{
 const root=load();let archive;root.URL={createObjectURL:b=>{archive=b;return 'blob:proof';},revokeObjectURL(){}};root.setTimeout=()=>0;
 await root.NovaFlowFoartTools.downloadFiles([{name:'images/page.png',blob:new Blob(['one'])},{name:'images/page.png',blob:new Blob(['two'])},{name:'../../outside.txt',blob:new Blob(['safe'])}],'proof');const text=new TextDecoder().decode(await archive.arrayBuffer());assert.ok(text.includes('images/page.png'));assert.ok(text.includes('images/page (2).png'));assert.ok(text.includes('outside.txt'));assert.equal(text.includes('../'),false);
});

test('particle export keeps native authorization and reads dimensions from actual encoded PNG bytes',async()=>{
 const root=load();root.setTimeout=(fn,ms)=>ms>=60000?0:setTimeout(fn,0);
 root.document.body.classList.contains=value=>value==='novaflow-primary-target-particle';root.NovaFlowParticleAgent={snapshot:()=>({config:{}})};
 const modal={isConnected:true,getBoundingClientRect:()=>({width:400,height:300}),closest:()=>null};
 root.document.querySelectorAll=selector=>selector==='[data-novaflow-export-modal-root="1"]'?[modal]:[];
 const settings={fps:30,seconds:1,width:512,height:512};let closed=false;
 root.NovaFlowParticleExportAgent={snapshot:()=>({...settings}),configure:value=>Object.assign(settings,value),sequence:async()=>{const bytes=new Uint8Array(24),view=new DataView(bytes.buffer);view.setUint32(0,0x89504e47);view.setUint32(16,256);view.setUint32(20,256);for(let i=0;i<12;i++)root.NovaFlowAgentExportSession.files.set('frames/'+i+'.png',new Blob([bytes]));},close:()=>{closed=true;}};
 const receipt=await root.NovaFlowFoartTools.execute({action:'particle',operation:'export_sequence',fps:12,seconds:1,width:256,height:256,transparent:true},{requirements:'请导出当前粒子透明序列帧'});
 assert.equal(receipt.frames,12);assert.equal(receipt.seconds,1);assert.equal(receipt.width,256);assert.equal(receipt.height,256);assert.equal(receipt.outputs[0].downloadInitiated,true);assert.equal(closed,true);assert.equal(root.NovaFlowAgentExportSession,null);
 root.document.querySelectorAll=()=>[];await assert.rejects(root.NovaFlowFoartTools.execute({action:'particle',operation:'export_sequence'},{requirements:'导出粒子'}),/原生导出入口/);
 assert.equal(root.NovaFlowAgentExportSession,null);
});
test('particle export parameters remain native, bounded and transparent MP4 is rejected',()=>{
 const ctx={schema:FOART_TOOL_SCHEMA,controls:[],particle:{config:{}}};
 validateFoartPlan(plan({action:'particle',operation:'export_sequence',fps:12,seconds:1,width:256,height:256,transparent:true}),ctx);
 validateFoartPlan(plan({action:'particle',operation:'export_sequence',fileName:'orange-particle'}),ctx);
 for(const fileName of ['../outside','C:\\secret','  padded','..'])assert.throws(()=>validateFoartPlan(plan({action:'particle',operation:'export_sequence',fileName}),ctx));
 for(const op of [{operation:'export_video',width:4096},{operation:'export_video',format:'mp4',transparent:true},{operation:'export_sequence',fps:0},{operation:'export_config',seconds:2}])assert.throws(()=>validateFoartPlan(plan({action:'particle',...op}),ctx));
});

test('media planning omits inactive art prompts/layers and the covered animation editor',()=>{
 const root=load();root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA,FOART_ART_ACTIONS:['split']};
 root.__NovaFlowArtGenerate={state:{provider:'local',prompt:'irrelevant draft'.repeat(10000)},captureContext:()=>({generationSurface:'drawing'}),references:()=>[],selectedResult:()=>null};
 root.NovaFlowSpineSplitBridge={getState:()=>({parts:Array.from({length:60},(_,i)=>({id:'unrelated-'+i,label:'unrelated layer'}))})};
 root.NovaFlowMediaAgent={capture:()=>({artContext:{active:true,sub:'audio',audio:{},audioResources:[],audioSettings:{}}})};
 root.NovaFlowSkeletonEditor={active:()=>true,api:()=>({agentContext:()=>{throw Error('covered editor must not be serialized');}})};
 const context=root.NovaFlowFoartTools.capture();assert.equal(context.art.surface,'inactive');assert.equal(context.art.prompt,undefined);assert.equal(context.artEditor,null);assert.equal(context.animation,null);assert.ok(JSON.stringify(context).length<1800);
});

test('only pre-dispatch failures expose recoverable control and surface markers',async()=>{
  const root=load(),tools=root.NovaFlowFoartTools;
  await assert.rejects(tools.execute({action:'set_control',controlId:'removed',value:50}),{code:'foart-control-stale',dispatched:false});
  await assert.rejects(tools.execute({action:'ui_theme'}),{code:'foart-surface-closed',surface:'ui',dispatched:false});
  let busy=false;
  root.NovaFlowProductionTools={png_compress:{snapshot:()=>({active:false,busy})}};
  const op={action:'tool',name:'png_compress',operation:'run'};
  await assert.rejects(tools.execute(op),{code:'foart-surface-closed',surface:'tools',dispatched:false});
  busy=true;
  await assert.rejects(tools.execute(op),error=>error.dispatched===undefined&&/等待就绪/.test(error.message));
  await assert.rejects(tools.execute({action:'particle',operation:'export_config'}),error=>error.dispatched===undefined&&/未要求导出/.test(error.message));
});

test('approved edits replace only untouched slots belonging to the same chain',async()=>{
  const root=load(),refs=[null,null,null];
  const results=['original','sibling','revision'].map(id=>({id,name:id+'.png',imageUrl:'blob:'+id}));
  let revision=0;
  const rt=root.__NovaFlowArtGenerate={
    state:{results},captureContext:()=>({generationSurface:'drawing',referenceRevision:revision}),
    setMode(){},references:()=>refs,setReference(i,item){refs[i]=item;revision++;},referenceLimit:()=>3
  };
  const chain={};
  const bind=(result,reference,slotGroup=chain)=>root.NovaFlowFoartTools.execute({action:'use_result'},
    {reviewed:{...result,reference,slotGroup}});
  await bind(results[0],results[1]);
  assert.deepEqual(refs.slice(0,2).map(r=>r.sourceResultId),['original','sibling']);
  await assert.rejects(bind(results[2],null,{}),/未覆盖/);
  refs[1].drawingRole='style';
  await assert.rejects(bind(results[2]),/未覆盖/);
  refs[1].drawingRole='reference';
  await bind(results[2]);
  assert.equal(refs[0].sourceResultId,'revision');
  assert.equal(refs[1],null);
  rt.setReference(0,refs[0]);
  await assert.rejects(bind(results[0]),/未覆盖/);
  rt.setReference(1,{dataUrl:'blob:user-upload'});
  await assert.rejects(bind(results[0],results[1]),/未覆盖/);
  assert.equal(refs[1].dataUrl,'blob:user-upload');
});

test('only identical gallery files count as automatic source copies when confirming edits',()=>{
  const root=load(),tools=root.NovaFlowFoartTools;
  root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA};
  root.__NovaFlowArtGenerate={state:{results:[{id:'a',imageUrl:'blob:original'}]}};
  root.NovaFlowSpineSplitBridge={getSourceResources:()=>[
    {id:'copy',fileName:'icon.png',dataUrl:'blob:original'},
    {id:'other',fileName:'icon.png',dataUrl:'blob:user'}
  ]};
  tools.capture();
  assert.equal(tools.isGallerySource('source-copy'),true);
  assert.equal(tools.isGallerySource('source-other'),false);
  assert.equal(tools.isGallerySource('upload-copy'),false);
  root.__NovaFlowArtGenerate.state.results[0].imageUrl='blob:new';
  assert.equal(tools.isGallerySource('source-copy'),false);
});

test('intermediate image handles are scoped to live, unambiguous materials and a compatible native operation',()=>{
 const tool={name:'image_format_convert',active:true,busy:false,settings:{formats:['png','webp']},items:[{id:'native1',sourceMaterialId:'tool-result-1'}]};
 const context={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[1,2].map(i=>({id:'tool-result-'+i,kind:'image'})),productionTools:[tool]};
 const operation={action:'tool',operation:'run',name:tool.name,inputIds:['tool-result-1','tool-result-2'],targetFormat:'webp'};
 const parse=change=>readFoartPlan(JSON.stringify(plan({...operation,...change})),context);
 assert.deepEqual(parse({}).operations[0],operation);
 for(const change of [{targetFormat:'psd'},{operation:'export'},{inputIds:['upload-0']},{inputIds:['native1','tool-result-1']},{inputIds:['tool-result-3']},{inputIds:['a.png']},
   {operation:'export',targetFormat:undefined,inputIds:['tool-result-2']}])assert.throws(()=>parse(change));
 tool.items.push({id:'duplicate',sourceMaterialId:'tool-result-1'});
 assert.throws(()=>parse({}));
 assert.equal(parse({inputIds:['native1']}).operations[0].inputIds[0],'native1');
});

test('cross-tool batch keeps encoded siblings distinct, ignores a selected old file, and rejects an incomplete export',async()=>{
 const root=load();root.File=File;root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA};
 let seq=0;root.crypto={randomUUID:()=>String(++seq)};
 const input=['a','b'].map(id=>({id,name:id+'.png',status:'idle'}));
 const transferred=[],clicked=[],second=[{id:'old',name:'a.png',status:'idle',inputBytes:1}];
 let format='png';
 root.NovaFlowProductionTools={
  png_compress:{snapshot:()=>({name:'png_compress',active:true,items:input}),run:async()=>input.forEach(i=>Object.assign(i,{status:'done',output:{id:i.id,name:i.name,bytes:1}})),
   files:()=>input.map(i=>({id:i.id,name:i.name,blob:new Blob([i.id],{type:'image/png'})}))},
  image_format_convert:{snapshot:()=>({name:'image_format_convert',active:true,selectedId:'old',settings:{format,formats:['png','webp']},items:second}),
   setFormat:f=>{format=f;},bindsMaterialBatch:true,addFiles:async files=>{
    assert.equal(files.length,2);
    for(const file of files){transferred.push(await file.text());second.unshift({id:file.name,name:file.name,sourceMaterialId:file.__nfFoartMaterialId,inputBytes:1});}
   },
   run:async ids=>{clicked.push(...ids);for(const item of second.filter(i=>ids.includes(i.id)))Object.assign(item,{status:'done',output:{id:item.id,name:item.id+'.webp',format,bytes:9}});},files:()=>[]}
 };
 const api=root.NovaFlowFoartTools;
 const first=await api.execute({action:'tool',name:'png_compress',operation:'run'});
 const [a,b]=first.outputs.map(o=>o.uploadId);
 assert.ok(a&&b&&a!==b);
 assert.equal(api.capture().lastToolOutput,null);
 const command={action:'tool',name:'image_format_convert',operation:'run',inputIds:[b,a],targetFormat:'webp'};
 const result=await api.execute(command);
 assert.deepEqual(transferred,['b','a']);
 assert.deepEqual(clicked,['b.png','a.png']);
 assert.equal(format,'webp');
 assert.equal(second.find(item=>item.id==='old').status,'idle');
 assert.equal(result.outputs.length,2);
 await assert.rejects(api.execute({...command,operation:'export',targetFormat:undefined},{requirements:'请导出文件'}),/不完整下载/);
 await assert.rejects(api.execute({...command,inputIds:['tool-result-missing']}),/没有唯一/);
 assert.equal(clicked.length,2);
});

test('calling a closed tool needs live intermediate inputs and a matching transfer capability',()=>{
 const id='tool-result-9';
 const context={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id,kind:'image'}],
   transferTools:[{name:'image_format_convert',formats:['png','webp']}],productionTools:[]};
 const run={action:'tool',name:'image_format_convert',operation:'run',inputIds:[id],targetFormat:'webp'};
 const valid=(change,ctx={})=>validateFoartPlan(plan({...run,...change}),{...context,...ctx});
 const nav={action:'open',surface:'tools'};
 const read=(ops,ctx=context)=>readFoartPlan(JSON.stringify({...plan(run),remainingGoals:[],operations:ops}),ctx);
 assert.deepEqual(read([nav,run]).operations,[run]);
 assert.deepEqual(read([nav,run],{...context,transferTools:[]}).operations,[nav]);
 assert.deepEqual(read([nav,{...run,inputIds:['future']}]).operations,[nav]);
 assert.throws(()=>read([nav,{...run,targetFormat:'jpg'}]));
 const second={...run,targetFormat:'png'};
 const independent=read([run,second]);
 assert.deepEqual(independent.operations,[run,second],'both formats bind to a verified input');
 assert.throws(()=>read([run,{...second,inputIds:['tool-result-missing']}]));
 const partial=read([run,{action:'open',surface:'drawing'}]);
 assert.deepEqual(partial.operations,[run]);
 assert.equal(partial.remainingGoals,undefined);
 valid({});
 for(const change of [{operation:'export'},{inputIds:undefined},{inputIds:['upload-0']},{inputIds:['unrelated']},
   {targetFormat:'jpg'},{name:'png_remove_black'}])assert.throws(()=>valid(change));
 for(const ctx of [{transferTools:[]},{uploads:[]},{productionTools:[{name:run.name,active:true,busy:true}]}])
   assert.throws(()=>valid({},ctx));
});

test('a model can choose a download with real outputs only when the current user requested it',async()=>{
 const root=load();root.File=File;root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA};
 root.crypto={randomUUID:()=>crypto.randomUUID()};let runs=0,clicks=0;
 root.document.createElement=()=>({click(){clicks++}});
 const items=[{id:'a',name:'one.png',status:'idle'},{id:'b',name:'two.png',status:'idle'}];
 root.NovaFlowProductionTools={image_format_convert:{
   snapshot:()=>({active:true,name:'image_format_convert',items,settings:{format:'png',formats:['png','webp']}}),
   run:async ids=>{runs++;for(const row of items.filter(i=>ids.includes(i.id)))Object.assign(row,{status:'done',output:{id:row.id,name:row.name,bytes:1,format:'png'}})},
   files:()=>items.map(i=>({id:i.id,name:i.name,blob:new Blob([i.id],{type:'image/png'})}))
 }};
 const op={action:'tool',name:'image_format_convert',operation:'run',inputIds:['a'],download:true};
 for(const requirements of ['先别导出','不要分别下载','取消下载','别单独保存','输出 PNG 就好','先导出。\n本次最新要求优先，替换与它冲突的旧描述：不要下载。'])
   await assert.rejects(root.NovaFlowFoartTools.execute(op,{requirements}),/未授权下载/);
 assert.equal(runs,0);assert.equal(clicks,0);
 const receipt=await root.NovaFlowFoartTools.execute(op,{requirements:'请按要求分别下载'});
 assert.equal(runs,1);assert.equal(clicks,1);
 const result=receipt.outputs.at(-1);
 assert.equal(result.name,'one.png');
 assert.equal(result.count,1);assert.equal(result.downloadInitiated,true);
 assert.equal(items[1].status,'idle');
});

test('only a singleton of the exact tool protocol constant can be unwrapped',()=>{
 const ctx={schema:FOART_TOOL_SCHEMA,controls:[]};
 const parse=schema=>readFoartPlan(JSON.stringify({schema,status:'done',reply:'已处理',operations:[]}),ctx);
 assert.equal(parse([FOART_TOOL_SCHEMA]).schema,FOART_TOOL_SCHEMA);
 assert.throws(()=>parse(['unknown']));assert.throws(()=>parse([FOART_TOOL_SCHEMA,FOART_TOOL_SCHEMA]));
});

test('only an authorized previously opened project is discoverable, and the guard is rechecked at execution',async()=>{
 const root=load(),tools=root.NovaFlowFoartTools;
 root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA};
 root.document.getElementById=()=>null;
 const source={name:'shop.psd',file:{},summary:'PSD 2 layers',kind:'tool'};
 let current=true;
 tools.setConversationInputs([source,{...source,name:'other.psd'},{kind:'image',name:'raw.png'}],item=>current&&item===source);
 assert.deepEqual(Array.from(tools.capture().uploads,u=>u.name),['shop.psd']);
 current=false;
 assert.equal(tools.capture().uploads.length,0);
 root.FoartPsd={read(){throw Error('old source was read')}};
 await assert.rejects(tools.execute({action:'psd',operation:'extract',uploadId:'conversation-0',layers:['L1']}),/会话已变化/);
 tools.setConversationInputs([source]);
 assert.equal(tools.capture().uploads.length,0);
});

test('an exact project handoff cannot fall back to similarly named artwork',async()=>{
 const root=load(),tools=root.NovaFlowFoartTools;
 root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA};
 tools.setUploads([{name:'icons.psd',kind:'tool',file:{},summary:'PSD'}]);
 root.FoartPsd={read:async()=>({layers:[]}),find:()=>[{name:'L8 backup',id:'L1'}]};
 await assert.rejects(tools.execute({action:'psd',operation:'extract',uploadId:'upload-0',layers:['L8'],nextTool:'png_compress'}),/图层编号不匹配/);
});

test('a project layer reference belongs to exactly one verified import and cannot address a later board',async()=>{
 for(const change of ['none','moved','switched','reused','selected','different','hidden']){
   const root=load(),t=root.NovaFlowFoartTools;
   const source={id:'L3',name:'label',path:'label',kind:'layer',shown:true,width:6,height:8,left:7,top:10};
   const state={activeSplitSetId:'fresh',parts:[]};
   root.__NovaFlowArtGenerate={captureContext:()=>({generationSurface:'drawing'}),state:{active:true}};
   root.NovaFlowUiSplitV2={projectFrom:(_,layers)=>layers};
   root.FoartPsd={find:()=>[source],render:async()=>({canvas:{toDataURL:()=>''}})};
   root.NovaFlowSpineSplitBridge={getState:()=>state,importUiLayerProject:async layers=>{
     state.parts=layers.map(l=>({...l,id:'native-layer',x:change==='moved'?8:l.x,visible:true}));
     return {setId:'fresh'};
   }};
   t.setUploads([{name:'input.psd',file:{},psd:{layers:[source],width:20,height:20}}]);
   if(change==='hidden')source.shown=false;
   const chosen=['selected','different','hidden'].includes(change)?{layers:[change==='different'?'label':'L3']}:{};
   const receipt=await t.execute({action:'psd',operation:'open',uploadId:'upload-0',...chosen},{onStatus:()=>{}});
   if(change==='switched')state.activeSplitSetId='other';
   const bind=()=>t.bindImportedLayers(receipt,[{action:'art_layer',operation:'visibility',layerId:'L3',visible:false},
     {action:'art_layer',operation:'visibility',layerIds:['L3'],visible:false}]);
   if(change==='reused')bind();
   if(change==='none'||change==='selected'){
     const [single,batch]=bind();
     assert.equal(single.layerId,'native-layer');
     assert.deepEqual([...batch.layerIds],['native-layer']);
   }
   else assert.throws(bind,/未核实/);
 }
});

test('tight PNG output requires a clear request and cannot change any other export or action',()=>{
 const t=load().NovaFlowFoartTools;
 for(const goal of ['去掉四周透明边，交付可编辑稿','导出紧贴内容的图','按主体裁边','crop to content']){
   assert.equal(t.contentFrameRequested(goal),true,goal);
 }
 for(const goal of ['导出透明图','保留原画布，去掉透明边','画面要紧贴主体，先别裁','要不要去掉透明边？',
   '按可见内容裁切到 50×80','去掉透明边。本次最新要求优先，替换与它冲突的旧描述：保持原有比例，只改标题']){
   assert.equal(t.contentFrameRequested(goal),false,goal);
 }
 const exportPng={action:'art_action',name:'export',format:'png',fitVisible:true};
 const validate=op=>validateFoartPlan(plan(op),{schema:FOART_TOOL_SCHEMA,controls:[]});
 assert.equal(validate(exportPng).operations[0].fitVisible,true);
 for(const bad of [{format:'psd'},{format:'json'},{name:'canvasResize'},{fitVisible:'true'}])
   assert.throws(()=>validate({...exportPng,...bad}),/仅 PNG/);
});

test('project measurement includes faint pixels, refuses empty boards and checks its revision',async()=>{
 const root=load(),t=root.NovaFlowFoartTools;
 const layer={id:'L3',name:'art',path:'art',kind:'layer',shown:true,width:80,height:90,left:4,top:2};
 const doc={layers:[layer],width:100,height:100};
 const state={activeSplitSetId:'current',parts:[]};
 const data=new Uint8ClampedArray(4*100*100);
 data[4*(100*5+7)+3]=1;data[4*(100*91+80)+3]=255;
 let current=true;
 root.__NovaFlowArtGenerate={captureContext:()=>({generationSurface:'drawing'}),state:{active:true}};
 root.NovaFlowUiSplitV2={projectFrom:(_,layers)=>layers};
 root.FoartPsd={find:()=>[layer],render:async()=>({canvas:{toDataURL:()=>''}})};
 root.NovaFlowSpineSplitBridge={
   getState:()=>state,captureUiLayerRevision:()=>({matches:()=>current}),getUiLayerExport:async()=>({dataUrl:'local'}),
   importUiLayerProject:async layers=>{state.parts=layers.map(l=>({...l,id:'live',visible:true}));return {setId:'current'};}
 };
 t.setUploads([{name:'input.psd',file:{},psd:doc}]);
 assert.equal(await t.inspectProjectFrame(doc),null);
 await t.execute({action:'psd',operation:'open',uploadId:'upload-0'});
 root.createImageBitmap=async()=>({width:100,height:100,close(){}});
 root.fetch=async()=>({blob:async()=>new Blob()});
 root.document.createElement=()=>({getContext:()=>({drawImage(){},getImageData:()=>({width:100,height:100,data})})});
 const result=await t.inspectProjectFrame(doc);
 assert.deepEqual([...result.visible],[7,5,74,87]);
 current=false;await assert.rejects(t.inspectProjectFrame(doc),/画板在测量时已变化/);
 current=true;data.fill(0);await assert.rejects(t.inspectProjectFrame(doc),/完全透明/);
 state.activeSplitSetId='other';assert.equal(await t.inspectProjectFrame(doc),null);
});

test('exporting a confirmed drawing leaves the edit panel collapsed and waits for its own receipt',async()=>{
 const root=load(),state={source:{dataUrl:'data:image/png;base64,board'},parts:[]};
 root.crypto={randomUUID:()=> 'board-export'};
 root.__NovaFlowArtGenerate={captureContext:()=>({generationSurface:'drawing'}),state:{}};
 let calls=0;
 root.document.querySelector=selector=>selector.includes('split-control-category')
   ?{getAttribute:()=> '0',querySelector(){assert.fail('export must not open the edit tools');}}:null;
 root.NovaFlowSpineSplitBridge={
   getState:()=>state,
   async agentAction(name,options){
     calls++;
     assert.equal(name,'export');
     assert.equal(options.format,'png');
     return {phase:'completed',fileName:'preview.png',downloadInitiated:true};
   }
 };
 const tools=root.NovaFlowFoartTools;
 const op={action:'art_action',name:'export',format:'png'};
 for(const requirements of ['看下构图','给我看看 PNG 预览','给我 PNG 预览，先别下载','不用导出 PNG','只看建议，给我 PNG 预览']){
   await assert.rejects(tools.execute(op,{requirements}),/未额外导出/);
 }
 await tools.execute(op,{requirements:'导出整张 PNG'});
 const receipt=await tools.settlePending();
 assert.equal(receipt.fileName,'preview.png');
 assert.equal(receipt.phase,'completed');
 assert.equal(await tools.settlePending(),null);
 assert.equal(calls,1);
});

test('batch visibility preserves explicit targets and a following export before the step limit',()=>{
 const layerIds=Array.from({length:9},(_,i)=>'L'+(i+1));
 const context={schema:FOART_TOOL_SCHEMA,controls:[],uploads:[{id:'upload-0',name:'art.psd',kind:'file'}],
   projectImport:{sourceId:'upload-0',layerIds},projectDeliveryFormat:'png'};
 const open={action:'psd',operation:'open',uploadId:'upload-0'};
 const hide={action:'art_layer',operation:'visibility',visible:false};
 const write={action:'art_action',name:'export',format:'png'};
 const parse=(operations,ctx=context)=>readFoartPlan(JSON.stringify({...plan(open),operations,remainingGoals:[]}),ctx);
 const raw=layerIds.map(layerId=>({...hide,layerId}));
 assert.deepEqual(parse([open,...raw,write]).operations,[open,{...hide,layerIds},write]);
 assert.throws(()=>parse([open,...raw,raw[2],write]),/批量显隐/);
 for(const bad of [{layerIds:[]},{layerIds:['L10']},{layerIds:['L7','L7']},{layerIds,layerId:'L1'},{layerIds,visible:'false'},{layerIds,x:4}]){
   assert.throws(()=>parse([open,{...hide,...bad},write]));
 }
 const two=[open,{...hide,layerIds},{...write,format:'psd'},write];
 assert.deepEqual(parse(two).operations,[open,{...hide,layerIds},write]);
 const multi=parse(two,{...context,projectDeliveryFormat:undefined});
 assert.equal(parse(two,{...context,projectDeliveryFormat:'json'}).remainingGoals,undefined);
 assert.equal(parse([...two.slice(0,-1),{...hide,layerIds},write]).remainingGoals,undefined);
 assert.equal(multi.operations.at(-1).format,'psd');
 assert.equal(multi.remainingGoals,undefined);
});

test('a named preview needs delivery intent, not a mention of a file or a review request',()=>{
 const tools=load().NovaFlowFoartTools;
 assert.equal(tools.requestedProjectPreview('给我可继续编辑的版本和一张原尺寸整图 PNG 预览，原工程别动。'),true);
 for(const s of ['这张 PNG 预览有点暗','直接给我 PNG 预览可以吗？','别给我 PNG 预览','只看建议，给我 PNG 预览','给我 PNG 预览，先不要导出','给我 PNG 预览\n本次最新要求优先，替换与它冲突的旧描述：先别下载']){
   assert.equal(tools.requestedProjectPreview(s),false,s);
 }
});

function liveBoard(){
 const root=load(),tools=root.NovaFlowFoartTools;
 const state={activeSplitSetId:'board',sourceSize:{width:500,height:400},source:{dataUrl:'data:image/png;base64,AA'},
   parts:['foreground','floor','item'].map((id,i)=>({id,name:id,metadata:{kind:'legacy-ui-project'},visible:true,
   x:i*85,y:60,width:80,height:40,dataUrl:'data:image/png;base64,AA'}))};
 const calls=[];
 root.NovaFlowFoartToolContract={FOART_TOOL_SCHEMA,FOART_ART_ACTIONS:[]};
 root.__NovaFlowArtGenerate={captureContext:()=>({generationSurface:'drawing'}),state:{active:true}};
 root.NovaFlowSpineSplitBridge={
   getState:()=>state,agentLayerAction:()=>assert.fail('no scalar fallback'),
   agentLayerVisibility(ids,visible){calls.push([...ids]);for(const p of state.parts)if(ids.includes(p.id))p.visible=visible;return ids.length;},
   patchUiLayer(id,patch){calls.push([id,{...patch}]);Object.assign(state.parts.find(p=>p.id===id),patch);}
 };
 return {root,tools,state,calls};
}

test('batch visibility checks all targets before one reversible native edit, then verifies the result',async()=>{
 const {root,tools,state,calls}=liveBoard();
 const op={action:'art_layer',operation:'visibility',layerIds:['floor','item'],visible:false};
 const snap=()=>tools.capture();
 const apply=()=>tools.execute(op,{snapshot:snap()});
 state.parts[2].locked=true;
 assert.throws(()=>validateFoartPlan(plan(op),snap()),/批量显隐/);
 await assert.rejects(apply(),/没有批量/);
 assert.equal(calls.length,0);
 state.parts[2].locked=false;
 validateFoartPlan(plan(op),snap());
 assert.equal((await apply()).changed,2);
 assert.deepEqual(calls,[['floor','item']]);
 assert.deepEqual(state.parts.map(p=>p.visible),[true,false,false]);
 root.NovaFlowSpineSplitBridge.agentLayerVisibility=()=>2;
 op.visible=true;
 await assert.rejects(apply(),/未能核实/);
});

test('placement respects the actual canvas, current brief, locked layers and unchanged dimensions',async()=>{
 const {root,tools,state,calls}=liveBoard();
 const snapshot=tools.capture();
 const op={action:'art_layer',operation:'place',layerId:'item',x:302,y:174};
 const apply=(requirements='把这个入口往右靠近一点')=>tools.execute(op,{snapshot,requirements});
 validateFoartPlan(plan(op),snapshot);
 for(const bad of [{x:-1},{y:361},{x:421},{y:3.5},{visible:false},{width:120},{layerId:'absent'}]){
   assert.throws(()=>validateFoartPlan(plan({...op,...bad}),snapshot));
 }
 for(const requirements of ['这张比较暗','位置别动','保留位置，只改字','别改入口的位置'])await assert.rejects(apply(requirements),/未移动/);
 const layer=state.parts[2];
 for(const flag of ['locked','visible']){
   layer[flag]=flag==='locked';
   assert.throws(()=>validateFoartPlan(plan(op),tools.capture()));
   await assert.rejects(apply(),/没有移动/);
   layer[flag]=flag==='visible';
 }
 layer.x++;
 await assert.rejects(apply(),/没有移动/);
 layer.x--;
 assert.equal(calls.length,0);
 root.NovaFlowSpineSplitBridge.patchUiLayer=()=>{};
 await assert.rejects(apply(),/无法核对/);
 const fresh=liveBoard(),before=fresh.tools.capture();
 const result=await fresh.tools.execute(op,{snapshot:before,requirements:'调整一下排版'});
 assert.equal(result.phase,'applied');
 assert.deepEqual(fresh.calls,[['item',{x:302,y:174}]]);
 assert.equal(fresh.state.parts[2].width,80);
 assert.match(result.message,/向右132 像素、向下114 像素/);
});

test('a design pass renders compatible tone edits once and rejects scope conflicts, duplicates and stale targets',async()=>{
 const {root,tools,state}=liveBoard(),calls=[];
 for(const part of state.parts)part.metadata.legacyUiLayer={type:'image'};
 root.NovaFlowSpineSplitBridge.adjustUiLayerTone=async(edits,current)=>{
   assert.equal(current(),true);
   calls.push(edits.map(e=>e.id).join(','));
   for(const {id,lightness,contrast} of edits)
     state.parts.find(p=>p.id===id).metadata.legacyUiLayer.toneAdjustment={lightness,contrast};
   return edits.length;
 };
 const a={action:'art_layer',operation:'tone',layerIds:['floor'],lightness:-10,contrast:12};
 const b={...a,layerIds:['item'],lightness:6};
 const snapshot=tools.capture(),apply=(requirements='优化这张界面，给我可编辑成稿',toneBatch=[a,b])=>
   tools.execute(a,{snapshot,requirements,toneBatch});
 for(const brief of ['只调整位置','只调整这一组的位置，让主体更突出','优化整体画面但颜色别动'])
   await assert.rejects(apply(brief),/未应用/);
 await assert.rejects(apply('调整画面的明暗',[a,a]),/参数/);
 state.parts[2].locked=true;
 await assert.rejects(apply(),/已变化/);
 state.parts[2].locked=false;
 assert.equal((await apply()).changed,2);
 assert.deepEqual(calls,['floor,item']);
 assert.equal(state.parts[0].metadata.legacyUiLayer.toneAdjustment,undefined);
 assert.equal(state.parts[2].metadata.legacyUiLayer.toneAdjustment.lightness,6);
});

test('only a requested visual check on a verified, stalled layout may refine approved targets once',()=>{
 const tools=load().NovaFlowFoartTools;
 const brief='把它们排成一组，整体居中。交付前自己检查一下，有问题自行修正。给我透明 PNG。';
 const board={canPlace:true,size:{width:400,height:220},layers:['a','b'].map((id,i)=>({
   id,x:12+i*200,y:11,width:70,height:60,movable:true,visible:true,locked:false}))};
 const ids=new Map([['L8','a'],['L22','b']]);
 const steps=board.layers.map(({id,x,y})=>({action:'art_layer',operation:'place',layerId:id,x,y}));
 const stage=(s=brief,ops=steps,refs=ids)=>tools.stalledLayout(s,ops,board,refs);
 for(const s of [brief.replace('自己检查一下','确认'),brief.replace('自行修正','告诉我'),brief+'不要移动',brief+'禁止上传',brief+'别下载',brief.replace('给我透明 PNG','先给我建议')])
   assert.equal(stage(s),undefined,s);
 assert.equal(stage(brief,[{...steps[0],x:14}]),undefined);
 assert.equal(stage(brief,steps,new Map([['L8','a']])),undefined);
 const review=stage(),good=[['L8',80,11],['L22',170,11]];
 const read=(positions=good,patch={})=>tools.checkedLayout(JSON.stringify({decision:'revise',reason:'间隔太松',positions,...patch}),review,board);
 assert.deepEqual(Array.from(read().edits,p=>[p.layerId,p.x,p.y]),[['a',120,80],['b',210,80]]);
 for(const rows of [[],[['L3',30,80]],[[...good[0]],[...good[0]]],[['L8',-1,6]],[['L8',399,4]],[['L8',10.2,3]],[['L8',184,11]]])
   assert.throws(()=>read(rows),/未导出/);
 assert.throws(()=>read(good,{action:'open'}),/未导出/);
 assert.equal(read([],{decision:'ask',reason:'需要保留哪组信息？'}).question,'需要保留哪组信息？');
 board.layers[1].locked=true;assert.throws(()=>read(),/未导出/);assert.equal(stage(),undefined);
});

test('a package request gives a local ZIP link even for one file and never auto-downloads it',async()=>{
 const root=load(),tools=root.NovaFlowFoartTools;
 let clicks=0,archive;
 root.document.createElement=()=>({click(){clicks++}});
 root.URL={createObjectURL:b=>{archive=b;return 'blob:proof';},revokeObjectURL(){}};
 for(const s of ['两组分别给我一个压缩包','需要两个包','请打包','分开打包给我'])
   assert.equal(tools.requestedArchive(s),true,s);
 for(const s of ['请先分析怎么做压缩包','给我压缩包可以吗？','不用打包','先不打包给我','给我两张图，不要压缩包','请打包。本次最新要求优先，替换与它冲突的旧描述：不必生成压缩包'])
   assert.equal(tools.requestedArchive(s),false,s);
 const result=await tools.downloadFiles([{name:'one.png',blob:new Blob(['png'])}],'local',{archive:true,offerOnly:true});
 assert.equal(clicks,0);assert.equal(result.linkReady,true);assert.equal(result.downloadInitiated,false);
 assert.equal(result.name,'local.zip');assert.equal(result.count,1);
 assert.equal(Buffer.from(await archive.arrayBuffer()).readUInt32LE(0),0x04034b50);
 assert.equal(tools.includeDraft('只要 PNG，不要分层稿',true),false);
 assert.equal(tools.includeDraft('给我分层稿和透明 PNG 预览'),true);
});

test('only explicit whole-board version commands select a saved draft, leaving the edit itself to the planner',()=>{
 const tools=load().NovaFlowFoartTools,parse=tools.layerRevisionRequest;
 assert.equal(parse('记住这版。').action,'approve');
 assert.equal(parse('回到上一版').back,1);
 assert.equal(parse('请回到第三版，再把标题放大。').rest,'再把标题放大');
 assert.equal(parse('回到第三版').index,3);
 assert.equal(parse('回到第十二版').index,12);
 assert.equal(parse('回到第十版，上排保留，改下面。').rest,'上排保留，改下面');
 assert.equal(parse('回到第一版，还是第二版').action,'choose');
 assert.equal(parse('对比上一版').action,'compare');
 assert.equal(parse('还是回到刚才确认的那版，只改标题。').rest,'只改标题');
 for(const text of ['回到第一版的标题颜色','别回到第一版','能回到第二版吗？','回到第一版，先别动','我说的是第一版的背景','只要建议','这版不要了','按上一版的颜色做','先看看能不能回到上一版'])
   assert.equal(parse(text),null,text);
 const view={sourceId:'psd',layers:[{id:'A'},{id:'B'}]};
 const context={controls:[{id:'other'}],uploads:[{id:'psd',summary:'source'},{id:'layer-A'}],artEditor:{layers:[{sourceLayerId:'B'}]}};
 const selected=tools.focusLayerRevision(context,view,true);
 assert.equal(context.artEditor.revisionScope,'canvas');
 assert.deepEqual(selected.layers,[view.layers[1]]);
 assert.equal(view.layers.length,2);
 assert.equal(context.uploads.length,1);
 assert.equal(context.controls.length,0);
});

test('relative corrections may ease a previous native adjustment on the same live layer only',async()=>{
 const {root,tools,state}=liveBoard();
 const before={lightness:-20,contrast:10};
 for(const p of state.parts)p.metadata.legacyUiLayer={type:'image',toneAdjustment:{...before}};
 const previousAdjustments=new Map([['floor',before]]);
 const bridge=root.NovaFlowSpineSplitBridge;
 let count=0;
 bridge.adjustUiLayerTone=async([edit],current)=>{
   assert.equal(current(),true);count++;
   state.parts[1].metadata.legacyUiLayer.toneAdjustment={lightness:edit.lightness,contrast:edit.contrast};
   return 1;
 };
 const snapshot=tools.capture();
 const apply=(patch,requirements='做过头了，稍微往回收一点。')=>tools.execute({
   action:'art_layer',operation:'tone',layerIds:['floor'],lightness:-9,contrast:4,...patch
 },{snapshot,requirements,previousAdjustments});
 for(const bad of [{layerIds:['foreground']},{layerIds:['floor','item']},{lightness:1},{lightness:-30},{contrast:-2}])
   await assert.rejects(apply(bad),/未应用/);
 for(const text of ['只移动位置，稍微往回收一点','验收文件','过头了，亮度别动','怎么往回收？','保持原样，只隐藏最下面的图层'])
   await assert.rejects(apply({},text),/未应用/);
 assert.equal(count,0);
 assert.equal((await apply({})).changed,1);
 await assert.rejects(apply({}),/已变化/);
 assert.equal(count,1);
});
