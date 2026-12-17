// GENERATED COPY - source: packages/shared/src/xiaotao-video-response-format.mjs
// The provider must return both language halves, not a single prose prompt.
// The existing H3 semantic validator remains authoritative after JSON decoding.
export function xiaotaoVideoResponseFormat(mode,timedPerformance=false) {
  const reference=mode==='multi_reference';
  const fields=reference
    ? ['subject_definitions','summary','retention_analysis','detailed_description','overall_soundscape','non_diegetic_music']
    : ['integrated_multimodal_description','overall_soundscape','non_diegetic_music'];
  const half=description=>({type:'object',additionalProperties:false,required:fields,
    properties:Object.fromEntries(fields.map(key=>[key,{type:'string',description}]))});
  const properties={modelPrompt:half('English prose for H3. Preserve literal dialogue, quoted on-screen text and resource markers.'),
    displayPrompt:half('Faithful Simplified Chinese translation of modelPrompt. Preserve identical dialogue, shot markers, timing and resource markers.')};
  if(timedPerformance && (mode==='first_last'||mode==='image_video')){
    const str=description=>({type:'string',description});
    const obj=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
    for(const [key,track] of Object.entries(properties)){
      const lang=key==='modelPrompt'?'English':'Simplified Chinese matching each English phrase and time';
      track.properties.integrated_multimodal_description=obj({
        opening:str(lang+'. Begin with [Shot 1], style and picture anchor, visible support and one active sentence with the requested action and attitude.'),
        phrases:{type:'array',description:lang+'. One continuous shot in a few connected time ranges. One range suffices for a simple action. Use final film description.',items:obj({
          movement:str(lang+'. Begin with time range and requested counts. Show the load, path, contrast in speed and release. Enter from the preceding contact. Carry momentum through the next contact. Respect stillness.'),
          accent:str('Short action sentence. Pin the change of speed or pressure to a specific moment within this range and describe the recoil that continues into the next move. Empty when stillness or uniform speed is requested.'),
          expression:str(lang+'. A short visible acting beat timed relative to the motion. Progress from anticipation to effort to release across the shot. Empty if the face is hidden, fixed, irrelevant or outside scope.'),
          response:str(lang+'. A short delayed reaction to the change of force in a visible detail. Empty if inappropriate or disallowed.')
        })},
        ending:str(lang+'. Conclude from the last action into the requested endpoint and composition, including any required final picture mark.')
      });
      track.properties.overall_soundscape.description+=' Use actual contact materials seen in the pictures. Never assume footwear or add objects.';
    }
  }
  if(reference)properties.editPolicy={type:'object',additionalProperties:false,
    required:['preserveBackground','preserveMotion','sameShapeAppearanceOnly'],
    properties:Object.fromEntries(['preserveBackground','preserveMotion','sameShapeAppearanceOnly'].map(key=>[key,{type:'boolean'}]))};
  return {type:'json_schema',name:'xiaotao_h3_video',strict:true,
    schema:{type:'object',additionalProperties:false,required:Object.keys(properties),properties}};
}
