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
    const dance=characterStudy==='dance'||characterStudy==='freestyle'||characterStudy==='rework';
    if(dance){
      properties.performance=bilingual('One sentence on the dancer, key outfit cues and the entire combination: dance style, musical energy and attitude. No list of body parts, specific poses, gestures or rendering details.');
    }else if(!characterStudy||characterStudy==='reaction'){
      properties.performance=bilingual('One short sentence establishing the subject, situation, purpose and overall energy. Keep the original occasion in a revision unless changed by the user. Name the style of performance and requested count when relevant. Leave body mechanics, gestures and transitions to the timed phrases. No rendering details or shot labels.');
    }
    if(characterStudy){
      // Elicit a production design, not a rationale or a sequence of moves.
      const fields={
        portrait:'从眼神、站姿和造型读出当下的心理活动。怎样一个下意识的小动作能让观众猜到他的心思？',
        mechanics:'选最适合这个身体的表演，写出快慢、松紧和力量怎样沿身体传递。舞蹈说清所选舞步的辨识特点。',
        silhouette:'从相邻姿势的反差设计最有味道的一瞬。动作怎样进入它，又怎样借势离开？'
      };
      if(characterStudy==='freestyle'||characterStudy==='rework'){
        if(characterStudy==='rework'){
          fields.mechanics='像舞者一样，在心里走完这段舞。选出能体现舞种和这个角色的核心律动，用清晰的画面方位说明发力的一侧、接住重心后的上身反应及如何接到下一动作。再设计一次节奏变奏。把这条完整的动作关系写进实际 action。';
        }else delete fields.mechanics;
        fields.silhouette='像看完整支舞一样写出最鲜明的反差。前一瞬如何把它带出来，它怎样顺势发展出新的变化？';
      }
      if(characterStudy==='dance'){
        fields.mechanics='从这个角色的体型和活动范围出发，写清舞种的核心发力。哪个支点接住上一步的重量，怎样借势转入下一步？';
        fields.silhouette='前后舞句怎样形成对比？从当前视角看，最容易被遮住或误认的动作靠什么轮廓变化辨认？在 action 中写出它。';
      }
      if(characterStudy==='reaction'){
        fields.portrait='从图中判断角色原本的气质、这次想让谁读懂什么，以及可用的表演部位。';
        fields.mechanics='在需求内比较两个观众能看出差异的演法。用不同的动作路径和时机，不靠换形容词。用户指定的动作必须保留。';
        fields.silhouette='哪个演法容易读成另一种情绪？选更准确的一种，把关键变化完整写进 action，另一种不写进成片。';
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
      properties.performance=bilingual('One short sentence on the dancer, floor dance style, energy and attitude. Reserve the supports, weight shifts, moves and ending for the timed actions.');
      row.action=bilingual('Phrase the motion around the dancer’s pulse. Describe the changing effort, the visible support, the path of the free limbs and the rebound into the next movement. The central dance phrase happens down on the ground.');
    }else if(dance){
      properties.silhouette=bilingual('Name the setting only, leaving the dancer out.');
      row.action=bilingual('Dance the whole phrase in order. Show the changing support, path of the free limbs and counteraction of the torso as one connected rhythm. Keep the signature contact visible. Carry the last impulse into the next move.');
    }else if(characterStudy==='listen'){
      properties.support=bilingual('Identify the distinctive outer contour and existing setting. State which resting contacts stay planted through the entire loop, including the rebound. Keep the pictured orientation unless directed otherwise.');
      properties.performance=bilingual('One short sentence on the character, situation, rhythm and attitude. Reserve gestures and the ending for the timed actions.');
      row.action=bilingual('Play the feeling through a small rhythmic contrast in one flowing line. Include what carries on moving after the impulse softens. Keep the resting support. Avoid listing motionless parts.');
    }else{
      properties.silhouette=bilingual('State the visible setting briefly. If Picture 1 has a solid key backdrop to preserve, name its actual flat color throughout. Keep at most one verified contour cue such as fitted headwear. Distinguish facial markings from accessories. Omit ambiguous details around the eyes. Never invent scenery from the occasion.');
    }
    const clock=characterStudy==='dance'||characterStudy==='floor'
      ? {endBeat:{type:'integer',description:'Cumulative last count of this phrase. Group the requested pulse around this dancer’s material. End exactly at the total count.'}}
      : {endSeconds:row.endSeconds};
    const phrase=characterStudy?{...clock,action:row.action,acting:row.acting}:row;
    properties.phrases={type:'array',items:{type:'object',additionalProperties:false,required:Object.keys(phrase),properties:phrase}};
    properties.overall_soundscape=bilingual('One sentence of plausible sounds. Check every contact sound against the timed action. A planted stance stays quiet under the beat. Only a new foot landing makes a footfall. Keep percussion in the music. Respect the user’s audio directions. Use N/A for requested silence.');
    properties.non_diegetic_music=bilingual('A specific musical pulse and instrumentation serving the performance. Use N/A for requested silence.');
  }
  if(reference)properties.editPolicy={type:'object',additionalProperties:false,
    required:['preserveBackground','preserveMotion','sameShapeAppearanceOnly'],
    properties:Object.fromEntries(['preserveBackground','preserveMotion','sameShapeAppearanceOnly'].map(key=>[key,{type:'boolean'}]))};
  return {type:'json_schema',name:'xiaotao_h3_video',strict:true,
    schema:{type:'object',additionalProperties:false,required:Object.keys(properties),properties}};
}
