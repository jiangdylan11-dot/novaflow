// GENERATED COPY - source: packages/shared/src/xiaotao-video-response-format.mjs
// The provider must return both language halves, not a single prose prompt.
// The existing H3 semantic validator remains authoritative after JSON decoding.
export function xiaotaoVideoResponseFormat(mode, timedPerformance = false, characterStudy = false) {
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
      acting:bilingual('One independently editable facial cue, timed to the impulse. Use a visible feature and a motivated target. Only describe an eye movement if a pupil is clearly visible. Put head angles, posture and body motion in movement or accent, even when they express attitude. Keep this field empty for a hidden or fixed face.'),
      response:bilingual('Choose one visible loose detail. Describe how its attachment, material and weight affect its direction and delayed settling on a reversal. Empty when irrelevant.')
    };
    if(characterStudy){
      // Elicit a production design, not a rationale or a sequence of moves.
      const fields={
        portrait:'从眼神、站姿和造型读出当下的心理活动。怎样一个下意识的小动作能让观众猜到他的心思？',
        mechanics:'选最适合这个身体的表演，写出快慢、松紧和力量怎样沿身体传递。舞蹈说清所选舞步的辨识特点。',
        silhouette:'从相邻姿势的反差设计最有味道的一瞬。动作怎样进入它，又怎样借势离开？'
      };
      if(characterStudy==='freestyle'){
        delete fields.mechanics;
        fields.silhouette='像看完整支舞一样写出最鲜明的反差。前一瞬如何把它带出来，它怎样顺势发展出新的变化？';
      }
      if(characterStudy==='dance'){
        fields.mechanics='为这个造型选一个一看就能认出舞种的核心动作。去掉音乐、服装和舞种名后，仍然能凭哪些支撑、身体轨迹和用力节奏认出来？只写选定的表演。';
        fields.silhouette='用相邻的姿势说明这个动作最鲜明的轮廓，角色如何用自己的个性处理重拍，再借余势接着跳。';
      }
      properties.study={type:'object',additionalProperties:false,required:Object.keys(fields),
        properties:Object.fromEntries(Object.entries(fields).map(([key,description])=>[key,{type:'string',description}]))};
      // One choreographic sentence may contain several actions. A change
      // of expression stays independently editable; no mandatory hit or prop.
      row.action=bilingual('A connected physical phrase in real time, in plain camera-visible terms. Include the key mechanics that actually distinguish it. Let momentum carry across the boundary. Weave any visible follow-through into its cause. No list of body parts.');
      row.acting=bilingual('Empty unless there is a visible expressive change at this moment. Only mention eye direction if a pupil is clearly visible. Avoid describing a constant expression over and over.');
    }
    properties.style=bilingual('The visible rendering medium only, e.g. 3D CG. No shot markers.');
    if(characterStudy==='floor'){
      properties.silhouette=bilingual('Keep the recognizable costume, anatomy and setting from the picture. Do not lock the torso in the opening pose.');
      properties.performance=bilingual('Describe the signature floor move and the characteristic groove running through it. Name the requested style, the physical support, where the weight travels and how the accent feels.');
      row.action=bilingual('Phrase the motion around the dancer’s pulse. Describe the changing effort, the visible support, the path of the free limbs and the rebound into the next movement. The central dance phrase happens down on the ground.');
    }else if(characterStudy==='freestyle'){
      properties.silhouette=bilingual('One short sentence identifying the visible costume and setting. No posture instructions.');
      properties.performance=bilingual('Lead with one active sentence: who dances, what style and distinctive combination they perform, and how they ride the beat with their whole body. Keep it vivid and concise.');
      row.action=bilingual('Write a concrete burst of choreography. Make the stepping pattern, the path of the torso and the dancer’s individual arm phrasing legible. Follow the energy into a contrasting shape. Give each phrase a new development.');
    }else if(characterStudy==='dance'){
      properties.silhouette=bilingual('A short continuity cue for the outer contour, accessory and setting. No constraints on the moving parts or footwork.');
      properties.performance=bilingual('One vivid sentence naming the requested dance form, its signature physical idea and this performer’s attitude. No reset, timings or camera notes.');
    }else if(characterStudy==='listen'){
      properties.support=bilingual('Keep the starting contacts and orientation as pictured. Identify the most distinctive outer contour and existing setting. No inferred directions.');
      properties.performance=bilingual('The characteristic listening habit in one vivid, economical sentence. Express the character through the distinctive quality of a physical gesture. Do not list extra movements or describe the ending here.');
      row.action=bilingual('Play the habit through a small rhythmic contrast in one flowing line. Include what carries on moving after the impulse softens. Keep the resting support. Avoid listing motionless parts.');
    }else{
      properties.silhouette=bilingual('Look closely at Picture 1. One short sentence about ONE verified item defining the outer contour in motion. Prefer the outermost headwear or garment. Distinguish skin, eyelids, markings and fur from worn objects. Omit ambiguous details around the eyes. Empty for an uncostumed subject.');
      properties.performance=bilingual('One vivid active sentence naming the performance, the character’s attitude and the recognisable movement that expresses it. Show how it develops across the shot. For dance name the moving motif and its contrast. Identify by role or pronoun. Include the total number of dance counts when supplied. Omit labels, shot markers and time codes.');
    }
    const clock=characterStudy==='dance'||characterStudy==='floor'
      ? {endBeat:{type:'integer',description:'Cumulative last count of this phrase. Group the requested pulse around this dancer’s material. End exactly at the total count.'}}
      : {endSeconds:row.endSeconds};
    const phrase=characterStudy?{...clock,action:row.action,acting:row.acting}:row;
    properties.phrases={type:'array',items:{type:'object',additionalProperties:false,required:Object.keys(phrase),properties:phrase}};
    properties.overall_soundscape=bilingual('One sentence of plausible sounds of this action and its surroundings. Match footfalls to the actual contact surface and footwear visible in the image. Use N/A for requested silence.');
    properties.non_diegetic_music=bilingual('A specific musical pulse and instrumentation serving the performance. Use N/A for requested silence.');
  }
  if(reference)properties.editPolicy={type:'object',additionalProperties:false,
    required:['preserveBackground','preserveMotion','sameShapeAppearanceOnly'],
    properties:Object.fromEntries(['preserveBackground','preserveMotion','sameShapeAppearanceOnly'].map(key=>[key,{type:'boolean'}]))};
  return {type:'json_schema',name:'xiaotao_h3_video',strict:true,
    schema:{type:'object',additionalProperties:false,required:Object.keys(properties),properties}};
}
