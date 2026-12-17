// GENERATED COPY - source: packages/shared/src/xiaotao-video-response-format.mjs
// The provider must return both language halves, not a single prose prompt.
// The existing H3 semantic validator remains authoritative after JSON decoding.
export function xiaotaoVideoResponseFormat(mode, timedPerformance = false) {
  const reference=mode==='multi_reference';
  const fields=reference
    ? ['subject_definitions','summary','retention_analysis','detailed_description','overall_soundscape','non_diegetic_music']
    : ['integrated_multimodal_description','overall_soundscape','non_diegetic_music'];
  const half=description=>({type:'object',additionalProperties:false,required:fields,
    properties:Object.fromEntries(fields.map(key=>[key,{type:'string',description}]))});
  const timed=timedPerformance && (mode==='image_video' || mode==='first_last');
  const properties=timed?{}:{modelPrompt:half('English prose for H3. Preserve literal dialogue, quoted on-screen text and resource markers.'),
    displayPrompt:half('Faithful Simplified Chinese translation of modelPrompt. Preserve identical dialogue, shot markers, timing and resource markers.')};
  if (timed) {
    // A single clock for both languages. These rows are folded into one H3
    // shot before the existing language, reference and timeline checks.
    const bilingual=description=>({type:'object',additionalProperties:false,required:['en','zh'],
      properties:{en:{type:'string',description},zh:{type:'string',description:'Natural Simplified Chinese equivalent of en. Translate every verb. Same contacts, timing and direction.'}}});
    const row = {
      endSeconds:{type:'number',description:'Cumulative end in seconds, chosen to fit the effort. Budget contrasting lengths for a quick accent and sustained travel. Do not divide duration evenly by row count by default.'},
      movement:bilingual('English. Lead with a concrete support change and path of the center of mass for whole-body dance. Show the actual foot placement or pivot. Otherwise describe the primary movement at the requested scale. Respect stationary parts.'),
      accent:bilingual('Short sentence showing what makes this motion recognizable. For dance: give an asymmetric silhouette, the exact joint that drives the accent and what stays still against it. Show a change of speed. Empty if the motion has no accent.'),
      acting:bilingual('Brief visible reaction revealing the character’s intention. Time gaze or expression relative to the action. Empty when the face is fixed, unavailable or already covered.'),
      response:bilingual('One short delayed physical consequence in a visible detail of the reference. Give its direction relative to the driving motion. Empty when irrelevant.')
    };
    properties.style=bilingual('The visible rendering medium only, e.g. 3D CG. No shot markers.');
    properties.silhouette=bilingual('One short sentence preserving the defining costume contour in motion. For fitted headwear keep its outer surface smooth and intact. Empty for an uncostumed subject.');
    properties.performance=bilingual('One active sentence naming the exact performance and signature movement. Contrast opening and peak shapes. Include how the two sides of the body move for a dance. Identify by role or pronoun. Omit labels, shot markers and times.');
    properties.phrases={type:'array',items:{type:'object',additionalProperties:false,required:Object.keys(row),properties:row}};
    properties.overall_soundscape=bilingual('One sentence of plausible sounds of this action and its surroundings. Use N/A for requested silence.');
    properties.non_diegetic_music=bilingual('A specific musical pulse and instrumentation serving the performance. Use N/A for requested silence.');
  }
  if(reference)properties.editPolicy={type:'object',additionalProperties:false,
    required:['preserveBackground','preserveMotion','sameShapeAppearanceOnly'],
    properties:Object.fromEntries(['preserveBackground','preserveMotion','sameShapeAppearanceOnly'].map(key=>[key,{type:'boolean'}]))};
  return {type:'json_schema',name:'xiaotao_h3_video',strict:true,
    schema:{type:'object',additionalProperties:false,required:Object.keys(properties),properties}};
}
