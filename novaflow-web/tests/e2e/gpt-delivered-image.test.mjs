import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../../renderer/novaflow-brand-runtime.js',import.meta.url),'utf8'),start=source.indexOf('  async function resolveGptDeliveredImage('),end=source.indexOf('\n  function parseJsonOrRawText',start),body=source.slice(start,end);
function load(width,height){let resized=false;const root={loadNovaflowArtExportImage:async()=>({naturalWidth:width,naturalHeight:height}),document:{createElement:()=>({getContext:()=>({drawImage(){resized=true;}}),toDataURL:()=> 'data:image/png;base64,resized'})}};vm.runInNewContext(body+'\nthis.deliver=resolveGptDeliveredImage;',root);return {root,resized:()=>resized};}
test('custom dimensions resample a matching provider tier without changing composition',async()=>{const e=load(1024,1024),result=await e.root.deliver('actual-provider-image',{gptSize:'Custom',gptCustomWidth:512,gptCustomHeight:512});assert.equal(result.width,512);assert.equal(result.height,512);assert.equal(result.customSizeApplied,true);assert.equal(e.resized(),true);});
test('an unsupported aspect remains truthful and is never silently stretched',async()=>{const e=load(1024,768),result=await e.root.deliver('actual-provider-image',{gptSize:'Custom',gptCustomWidth:512,gptCustomHeight:512});assert.equal(result.width,1024);assert.equal(result.height,768);assert.equal(result.customSizeApplied,false);assert.equal(result.requestedWidth,512);assert.equal(e.resized(),false);});

test('approved edits restore the source size only when it matches the fixed preset',async()=>{
  const e=load(1254,1254),original={width:1024,height:1024};
  const output=await e.root.deliver('provider',{gptSize:'1024x1024'},original);
  assert.deepEqual([output.width,output.height],[1024,1024]);
  assert.equal(e.resized(),true);
  const custom=await e.root.deliver('provider',{gptSize:'Custom',gptCustomWidth:768,gptCustomHeight:768},original);
  assert.equal(custom.width,768);
  for(const [w,h,gptSize,size] of [[1254,1254,'auto',original],[1254,1254,'1024x1024',null],
    [1254,1254,'768x768',original],[1254,940,'1024x1024',original],[768,768,'1024x1024',original]]){
    const page=load(w,h),file=await page.root.deliver('provider',{gptSize},size);
    assert.equal(page.resized(),false);
    assert.deepEqual([file.width,file.height],[w,h]);
  }
});
test('replacing a reference keeps gallery object URLs readable',()=>{
  const revoked=[];
  const context={ART_GENERATE_STATE:{results:[{imageUrl:'blob:work'}]},URL:{revokeObjectURL:url=>revoked.push(url)}};
  vm.runInNewContext(source.slice(source.indexOf('  function releaseArtReferenceObjectUrl('),source.indexOf('  function setArtGenerateReference(')),context);
  context.releaseArtReferenceObjectUrl({dataUrl:'blob:work'});
  context.releaseArtReferenceObjectUrl({dataUrl:'blob:temporary'});
  assert.deepEqual(revoked,['blob:temporary']);
});
