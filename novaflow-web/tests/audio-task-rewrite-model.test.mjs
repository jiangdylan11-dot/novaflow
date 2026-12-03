import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorker} from '../worker/src/worker-core.mjs';
import {businessAssistantSelection} from '../worker/src/local-model-selection.mjs';

// Manual 音频 开始生成 sends reprompt:true; the node rewrites the caption on its own
// local 9B inside the task. That request named no model, so the business route refused
// it and every manual audio task failed at 6% (live 2.0.544).
test('the audio task rewrite names the node local 9B so the business route accepts it',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'foart-audio-rewrite-'));
 const requests=[];
 const assistant={status:()=>({localModels:[]}),rewriteAudioPrompt:async()=>({ok:false}),runForTask:async(taskId,method,request)=>{
  requests.push({taskId,method,request});
  return {ok:true,prompt:'Bright coin pickup chime',resourcesReleased:true,generationReady:true};
 }};
 const worker=createWorker({controlUrl:'http://127.0.0.1:19182',comfyImageUrl:'http://127.0.0.1:19181',
  dataDir:dir,configPath:join(dir,'identity.json'),workflowDir:dir,rendererDir:dir,gatewayPort:0,gatewayHost:'127.0.0.1',
  tunnel:false,registrationProfile:'compute-only',promptAssistant:()=>assistant,logger:()=>{}});
 try{
  const reply=await worker.rewriteAudioPrompt({kind:'sfx',text:'coin pickup',seconds:2},{taskId:'task-1',isCancelled:()=>false});
  assert.equal(reply.ok,true,JSON.stringify(reply));
  assert.equal(requests.length,1);
  assert.equal(requests[0].method,'rewriteAudioPrompt');
  assert.equal(businessAssistantSelection(requests[0].request,{qwenBridgeEnabled:true}).kind,'qwen');
 }finally{await rm(dir,{recursive:true,force:true});}
});
