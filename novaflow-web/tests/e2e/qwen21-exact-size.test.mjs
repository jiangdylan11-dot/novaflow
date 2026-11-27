// W / H are the finished size on every Qwen-Image 2.1 route of 美工: the canvas is padded up to the
// 32 grid, a reference is never stretched, the pad is cut off again, and only a canvas over the
// model's pixel limit is reduced first and scaled back.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkflowHost} from '../../worker/src/comfy/workflow-host.mjs';

const io=(...names)=>Object.fromEntries(names.map(n=>[n,['*']]));
const info={
 LoadImage:{input:{required:{image:[['a.png']]}}},
 UNETLoader:{input:{required:{unet_name:[['Qwen-Image-2.1-Turbo-INT8-ConvRot-comfy.safetensors']],weight_dtype:[['default']]}}},
 CLIPLoader:{input:{required:{clip_name:[['qwen3vl_8b_bf16_heretic.safetensors']],type:[['qwen_image']]},optional:{device:[['default']]}}},
 VAELoader:{input:{required:{vae_name:[['qwen_image_2.1_vae_bf16.safetensors']]}}},
 TextEncodeQwenImage21:{input:{required:{...io('clip','prompt','negative_prompt'),resolution:['INT',{default:1024}],images:['COMFY_AUTOGROW_V3',{}]},optional:io('vae')}},
 KSampler:{input:{required:{...io('model','positive','negative','latent_image','seed','steps','cfg','denoise'),sampler_name:[['euler']],scheduler:[['simple']]}}},
 VAEDecode:{input:{required:io('samples','vae')}},SplitImageWithAlpha:{input:{required:io('image')}},
 ImageScale:{input:{required:{...io('image','width','height'),upscale_method:[['lanczos']],crop:[['disabled','center']]}}},
 ImageScaleToTotalPixels:{input:{required:{...io('image','megapixels','resolution_steps'),upscale_method:[['lanczos']]}}},
 ImagePadForOutpaint:{input:{required:io('image','left','top','right','bottom','feathering')}},ImageCrop:{input:{required:io('image','width','height','x','y')}},
 EmptyLatentImage:{input:{required:io('width','height','batch_size')}},SaveImage:{input:{required:io('images','filename_prefix')}}
};
const host=await createWorkflowHost({rendererDir:new URL('../../worker-renderer/',import.meta.url).pathname.replace(/^\/([A-Z]:)/,'$1'),objectInfo:info});
const base={provider:'local',seed:7,randomSeed:false,localDrawEngine:'qwen-2.1'};
async function build(mode,names,sizes,state,opts={}){return JSON.parse(JSON.stringify(await host.buildGraph({module:'novaflow-brand-runtime',method:'buildArtGenerateRunWorkflow',options:{__args:['local',mode,names,'NF_size','画一张图','','test',sizes,{...base,mode,...state},10,opts]}})));}
const saved=g=>Object.values(g).find(n=>n.class_type==='SaveImage').inputs.images[0];
const stretches=g=>Object.values(g).filter(n=>n.class_type==='ImageScale'&&n.inputs.crop==='disabled');

test('文生图 576x1250: sampled at 576x1280 and cut back, nothing resized',async()=>{
 const g=await build('txt2img',[],[],{width:576,height:1250});
 const latent=Object.values(g).find(n=>n.class_type==='EmptyLatentImage').inputs;
 assert.deepEqual([latent.width,latent.height],[576,1280]);
 assert.deepEqual(g[saved(g)].class_type,'ImageCrop');
 assert.deepEqual(g[saved(g)].inputs,{image:['8',0],width:576,height:1250,x:0,y:15});
 assert.equal(stretches(g).length,0);
 const aligned=await build('txt2img',[],[],{width:1024,height:1024});
 assert.equal(Object.values(aligned).some(n=>n.class_type==='ImageCrop'||n.class_type==='ImageScale'),false,'a size on the grid is sampled as it is');
});

test('图生图 576x1250 on its own reference: the reference is padded, never scaled, and the result cut back',async()=>{
 const g=await build('img2img',['a.png'],[{width:576,height:1250}],{width:576,height:1250});
 assert.deepEqual(g['300'].inputs,{image:['100',0],left:0,top:15,right:0,bottom:15,feathering:0});
 assert.deepEqual(g['5'].inputs['images.image_1'],['300',0]);
 assert.equal(g['200'],undefined);
 assert.deepEqual(g[saved(g)].inputs,{image:['8',0],width:576,height:1250,x:0,y:15});
 assert.equal(stretches(g).length,0);
});

test('图生图 over the pixel limit: reduced in proportion, padded, cut, then scaled back to W / H',async()=>{
 const g=await build('img2img',['a.png'],[{width:1500,height:2000}],{width:1500,height:2000});
 const crop=Object.values(g).find(n=>n.class_type==='ImageCrop').inputs;
 assert.ok(Math.abs(crop.width/crop.height-0.75)<0.002,'the reduced picture keeps the aspect');
 const pad=g['300'].inputs,canvas=[crop.width+pad.left+pad.right,crop.height+pad.top+pad.bottom];
 assert.ok(canvas[0]%32===0&&canvas[1]%32===0&&canvas[0]*canvas[1]<=1300000);
 assert.deepEqual([crop.x,crop.y],[pad.left,pad.top]);
 assert.deepEqual([g['200'].inputs.width,g['200'].inputs.height,g['200'].inputs.crop],[crop.width,crop.height,'center']);
 const final=g[saved(g)];
 assert.deepEqual([final.class_type,final.inputs.width,final.inputs.height],['ImageScale',1500,2000]);
});

test('UI 设计 576x1250 keeps the layout screen unscaled on a 576x1280 canvas',async()=>{
 const g=await build('img2img',['a.png'],[{width:576,height:1250}],{width:576,height:1250,localUiEngine:'qwen-2.1',uiPreserveLayout:true,uiLayoutMode:'preserve',uiRunIntent:'redesign',uiNativeEditPrompt:true},{taskProfile:'ui-design',referenceRoles:[{index:0,role:'layout',sourceId:'a'}]});
 assert.deepEqual(g['300'].inputs,{image:['100',0],left:0,top:15,right:0,bottom:15,feathering:0});
 assert.deepEqual([g['6'].inputs.width,g['6'].inputs.height],[576,1280]);
 assert.deepEqual(g['12'].inputs,{image:['9',0],width:576,height:1250,x:0,y:15});
 assert.deepEqual(g['11'].inputs.images,['12',0]);
 assert.equal(stretches(g).length,0);
});
