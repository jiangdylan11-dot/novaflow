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
      properties:{en:{type:'string',description},zh:{type:'string',description:'Natural Simplified Chinese equivalent of en. Translate verbs and adjectives fully. Retain the canonical dance name (Breaking, Hip-hop or Popping) when applicable. Translate the movement naturally, keeping other English terms only for proper names. Same contacts, timing and direction.'}}});
    const row = {
      endSeconds:{type:'number',description:'Use the supplied endSeconds list exactly when given. Otherwise choose the cumulative end in seconds to fit the effort. Budget contrasting lengths for a quick accent and sustained travel. Do not divide duration evenly by row count by default.'},
      movement:bilingual('English. Show the impulse coming out of the previous move, the lead joint and its path. For travelling dance name the actual support change or pivot. For isolation or an idle, move the active part against a stable base. Otherwise describe the primary movement at the requested scale. Respect stationary parts.'),
      accent:bilingual('For paired counts, the next distinct action on the second count is mandatory. Otherwise a short sentence showing what makes this motion recognizable. For dance: give an asymmetric silhouette, the exact joint that drives the accent and what stays still against it. Show a change of speed. Empty if the motion has no accent.'),
      acting:bilingual('One compact visible change in attitude with a specific direction. Time it just before the impulse or as a response to it. Choose a visible channel. Only describe an eye movement if a pupil is clearly visible. Otherwise act with head angle or posture. Never add a new costume detail here. Empty when fixed or inapplicable.'),
      response:bilingual('Choose one visible loose detail. Describe how its attachment, material and weight affect its direction and delayed settling on a reversal. Empty when irrelevant.')
    };
    properties.style=bilingual('The visible rendering medium only, e.g. 3D CG. No shot markers.');
    properties.silhouette=bilingual('Look closely at Picture 1. One short sentence about ONE verified item defining the outer contour in motion. Prefer the outermost headwear or garment. Distinguish skin, eyelids, markings and fur from worn objects. Omit ambiguous details around the eyes. Empty for an uncostumed subject.');
    properties.performance=bilingual('One vivid active sentence naming the performance, the character’s attitude and the recognisable movement that expresses it. Show how it develops across the shot. For dance name the moving motif and its contrast. Identify by role or pronoun. Include the total number of dance counts when supplied. Omit labels, shot markers and time codes.');
    properties.phrases={type:'array',items:{type:'object',additionalProperties:false,required:Object.keys(row),properties:row}};
    properties.overall_soundscape=bilingual('One sentence of plausible sounds of this action and its surroundings. Match footfalls to the actual contact surface and footwear visible in the image. Use N/A for requested silence.');
    properties.non_diegetic_music=bilingual('A specific musical pulse and instrumentation serving the performance. Use N/A for requested silence.');
  }
  if(reference)properties.editPolicy={type:'object',additionalProperties:false,
    required:['preserveBackground','preserveMotion','sameShapeAppearanceOnly'],
    properties:Object.fromEntries(['preserveBackground','preserveMotion','sameShapeAppearanceOnly'].map(key=>[key,{type:'boolean'}]))};
  return {type:'json_schema',name:'xiaotao_h3_video',strict:true,
    schema:{type:'object',additionalProperties:false,required:Object.keys(properties),properties}};
}
