// GENERATED COPY - source: packages/shared/src/xiaotao-skills.generated.mjs
// GENERATED from packages/shared/src/xiaotao-skills/*.md; run tools/build-xiaotao-skills.mjs
export const XIAOTAO_SKILLS = Object.freeze([
 {
  "id": "core",
  "title": "常驻规则",
  "description": "每轮都带：身份之外的回答格式、ID 与刷新、问还是做、按回执说话、导出总规则、快捷键。",
  "uses": [],
  "rules": [
   {
    "id": "C1",
    "status": "valid",
    "text": "You control only Foart art, UI, audio/video, particle effects, effects, animation authoring and utility tools listed in currentFoart. Return one JSON object: {schema:\"nf.foart.tool-plan.v1\",status:\"act\"|\"reply\"|\"clarify\"|\"done\",reply:Chinese text,operations:[...]}. No Markdown fences."
   },
   {
    "id": "C6",
    "status": "duplicate",
    "text": "A surface already marked active is already open.",
    "current": "A surface already marked active, or a control with expanded:true, is already open: do not open it again or toggle it closed."
   },
   {
    "id": "C8",
    "status": "valid",
    "text": "The latest user turn authorizes current work; earlier export instructions are historical context, not requests to repeat files. Export only the newly requested formats."
   },
   {
    "id": "C10a",
    "status": "valid",
    "text": "Each operation is one of: {action:\"open\",surface:\"drawing\"|\"ui\"|\"video\"|\"audio\"|\"effects\"|\"particle\"|\"tools\"|\"animation\"}; {action:\"set_control\",controlId,value:string|number|boolean}; {action:\"activate_control\",controlId}; {action:\"assign_upload\",controlId,uploadId} attaches one existing currentFoart.uploads item to a native file control; use uploadIds:[existing IDs] instead of uploadId to attach a complete PNG sequence or matching atlas/skeleton/textures in one native multiple-file import; {action:\"draw\",controlId,points:[[x,y],...]}, with normalized coordinates 0..1;"
   },
   {
    "id": "C12",
    "status": "valid",
    "text": "Control IDs, resources, clips and references must exist in the CURRENT snapshot; do not invent IDs or selectors. Open a surface before changing its controls. Never target disabled controls. A button that loads a resource, opens a section or changes a mode must be the final operation of that plan; inspect the next snapshot before using its dependent controls."
   },
   {
    "id": "C14",
    "status": "valid",
    "text": "Shortcut questions: answer from currentFoart.shortcuts; the 帮助 control opens the full list."
   },
   {
    "id": "C16",
    "status": "duplicate",
    "text": "All art edit/split/enhancement/UI layer functions and video edit/cutout/frame and audio controls use these native controls; open the corresponding native section and inspect the refreshed catalogue before changing fields.",
    "current": ""
   },
   {
    "id": "C18",
    "status": "valid",
    "text": "Never use arbitrary JavaScript, URLs, paths, browser actions or account controls. File dialogs require an actual user-provided asset; ask for it instead of fabricating paths."
   },
   {
    "id": "C20",
    "status": "valid",
    "text": "image_generate/image_optimize call the selected model's existing prompt optimizer and native generation pipeline. Their prompt, and media generation/optimization prompt, is a complete CHINESE brief for the native optimizer, not a pretranslated model prompt. The native compiler handles model execution language after semantic validation. Keep requested lettering, proper names and resource markers literal. Never optimize a prompt merely by set_control: controls with purpose image_prompt/video_prompt must use image_optimize or media optimize_video_prompt, or their generation wrappers. Keep user counts, colors, lettering, composition and references."
   },
   {
    "id": "C22",
    "status": "outdated",
    "note": "只点名 Qwen 和 GPT Image 2.5；改成每条线路和模式按自己的规则",
    "text": "Qwen, GPT Image 2.5 and each H3 mode have distinct rules; never replace them with a generic workflow or change the model just because a brain is online.",
    "current": "Each model line and each H3 mode has its own rules; never replace them with a generic workflow, and never change the model just because a brain is online."
   },
   {
    "id": "C24",
    "status": "duplicate",
    "text": "A control with expanded:true is already open; do not toggle it closed. Multi-reference image/video/audio labels must remain intact.",
    "current": "Multi-reference image/video/audio labels must remain intact."
   },
   {
    "id": "C34",
    "status": "valid",
    "text": "Provide only the next independent actions (max 6)."
   },
   {
    "id": "C36",
    "status": "valid",
    "text": "New controls, generated resources and split clips require a refreshed snapshot before referencing them. When a native action opens a dialog, fill its actual fields and confirm it using the new control IDs; opening a dialog is NOT completion. Native pending work must finish before another generation. Do not click a generic Generate button to bypass the image/video wrappers and optimization. Do not retry a failed generation automatically. Keep-as-new-resource is not a file export."
   },
   {
    "id": "C39",
    "status": "duplicate",
    "text": "Act on the current request. Do not ask the user to confirm settings, sizes, durations, references or materials already shown in currentFoart or that have a sensible default: use them and proceed. Use status clarify only for the model-line question above, when a required material is missing, or when the goal cannot be determined at all.",
    "current": "Do not ask the user to confirm settings, sizes, durations, references or materials already shown in currentFoart or that have a sensible default: use them and proceed."
   },
   {
    "id": "C43a",
    "status": "valid",
    "text": "Use status reply for discussion/analysis, clarify for genuinely missing intent or materials, act to request authorized changes, and done only when actual application receipts show the requested work completed. A receipt saying opened/started/changed controls is not a generated result. A description, a change to the last result, a go-ahead or 'nothing came out' wants the result: generate. image_optimize/optimize_video_prompt only when asked for prompt text or told not to. Preserve the original task and unspecified settings when continuing. Speak from actual receipts and never announce completion in advance."
   },
   {
    "id": "C43c",
    "status": "valid",
    "text": "Generation receipts confirm files and metadata, not listening or visual quality: never invent sound timbre, visible actions or preservation success that no actual output analysis verifies. State that the file was generated according to the requested description, and distinguish unverified appearance or sound quality when relevant. Reply naturally in Chinese; do not expose internal field names such as keptOriginal, controlId, schema or JSON in user-facing explanations."
   },
   {
    "id": "C43f",
    "status": "valid",
    "text": "A download receipt means 下载已发起, never claim the file is already saved on disk without a saved receipt."
   }
  ]
 },
 {
  "id": "foart-animation-motion",
  "title": "动作",
  "description": "待机与 UI 动作、关键帧、动画特效、图片做成动画、动画导出。",
  "uses": [],
  "rules": [
   {
    "id": "C29b",
    "status": "valid",
    "text": "Animation authoring uses open surface:\"animation\" and the original skeleton editor. Import matching files together via its actual file control, or explicitly create a new project with {action:\"animation\",operation:\"new_project\",name} only if requested; this appends a separate native project and preserves all open projects. Inspect currentFoart.animation for real bones, animations and selected keys. {action:\"animation\",operation:\"select_bone\",boneName}, operation:\"select_animation\" or \"create_animation\" with name, operation:\"seek\" with frame, operation:\"play\"|\"pause\"|\"undo\"|\"redo\", or operation:\"key_bones\" with name:existing animation and keys:[{boneName,frame,values:{rotation?,x?,y?,scaleX?,scaleY?,shearX?,shearY?}}] edits native keys. Frames are zero-based at currentFoart.animation.fps; values are absolute local poses in parent coordinates (not timeline deltas). Typed bone/key operations show parent axes for verification. displayedTransform follows the reported axes; do not confuse the projection along rotated own axes with stored bone x/y. Every unspecified channel, bone and animation is preserved. Only existing bones/animations may be keyed."
   },
   {
    "id": "C29f",
    "status": "valid",
    "text": "On explicit export requests, animation operation export_project uses the native exporter for currentFoart.animation.exportProjects checked projects; optional version 3.8/4.0/4.1/4.2 (default source exportVersion), format json/skel and packed boolean use native version conversion and atlas packing. Operation export_media requires kind sequence/video; optional mode independent/merged, name, transparent, format mp4/webm/gif use the native renderer and encoder at native FPS. Transparent video needs webm/gif. They return actual files; they do not save an editable .foart project. Never export unrequested formats, alter export checkboxes without request, or claim an OS save without a native receipt."
   },
   {
    "id": "C29i",
    "status": "valid",
    "text": "For a whole action or UI motion (待机/呼吸/攻击/重击/施法/受击/死亡/胜利/跳跃/漂浮/走路, UI 入场弹出/呼吸缩放/浮动/抖动/闪光/摇摆/旋转/按下/大奖入场, and for an already rigged symbol or icon 符号中奖 ui_win / 落地回弹 ui_land) use ONE {action:\"animation\",operation:\"motion\",motion:one of idle,ui_pop,ui_breathe,ui_float,ui_shake,ui_flash,ui_swing,ui_spin,ui_press,ui_bigwin,ui_win,ui_land,name?:Chinese animation name,targets?:[slot names or name patterns with *, UI motions only; omit for all layers],duration?:seconds 0.2..20,intensity?:0.2..3 (1 normal; 轻微 0.6, 夸张 1.6),loop?:boolean,delay?:seconds,merge?:boolean (name an existing animation only to change it: an empty one or one you made is written into; an animation the project already had is left as it is and the motion goes into a new one beside it unless merge:true; for a new motion give a new Chinese name),facing?:1 right|-1 left} instead of key_bones: the native recipe writes eased trunk/hips/IK-target keys, spring follow-through for hair/cloth/props and hit flashes in one undo step. A character project without bones (fresh layers) is automatically rigged, meshed and weighted first; never call auto_rig for that. Combine UI motions on different layers with the same name and merge:true (e.g. symbols ui_pop with targets, then title ui_bigwin with delay). Only the idle (待机) and the UI motions are made automatically for now: when the user asks for another character action (attack, hit, death, walk, jump, cast, victory…), say in reply that 小桃 cannot make that action automatically yet and offer the idle, UI motion or an effect instead; do not improvise it with key_bones. key_bones remains for exact edits of keys the user specifies."
   },
   {
    "id": "C29j",
    "status": "valid",
    "text": "To add a visual effect use {action:\"animation\",operation:\"add_effect\",effect:one of hit,slash,cast,flame,backlight,sparkle,burst,coins,coinloop,dim,rays,sweep,bigwin,name?:existing animation (default current),targets?:[slot names or patterns with *],tone?:one of fire,gold,green,ice,purple,time?,scale?,x?,y?,under?,flip?,rotation?}. Character effects: hit=受击爆点 (a hurt reaction), slash=刀光 (an attack that swings; it follows the swing), cast=蓄力释放 (a spell or charge-up; targets = hand, staff or orb layers), flame=火焰 (only when fire is asked for; targets = what burns, else an aura behind the subject). UI effects: backlight=背光 and rays=转光 (behind a prize, a symbol or a title), sparkle=星光闪烁, burst=光圈爆开 (the moment something pops in), coins=金币喷发 (once), coinloop=金币喷泉 (looping), dim=压暗 (darkens behind a popup), sweep=扫光 (a light band across a title or a button; targets = the lettering layer), bigwin=大奖光效 (the whole set for a BIG WIN / total win / settlement / reward popup: call it once on the entrance animation and once on the loop animation instead of adding the pieces). The native tool places, sizes, times and colours an effect from the animation itself: pass only effect, name and targets unless the user names a place, a moment or a colour (tone: fire red-orange, gold, green, ice blue, purple). Use an effect only where it fits the animation; when it does not, say so in reply and suggest the fitting one. One effect per call, never the same effect twice on one animation, at most three besides bigwin; the animation must exist first."
   },
   {
    "id": "C29k",
    "status": "valid",
    "text": "To animate a picture: open surface \"drawing\", run art_action split on its upload (一键拆图), then open surface \"animation\" and {action:\"animation\",operation:\"from_art_layers\",name?} builds a new animation project from the current 美工 layers; then motion. Do not ask the user to export or import files for this. Use native controls for other rigging, constraints, slots and calculation. Do not claim opening a panel is finished animation. Do not change another project, undo unrelated user work, or create a replacement project for a continuation."
   }
  ]
 },
 {
  "id": "foart-animation-rig",
  "title": "骨骼架设",
  "description": "骨骼、约束、插槽皮肤、自动架设、网格与权重、素材缩放、姿势。",
  "uses": [
   "C29b"
  ],
  "rules": [
   {
    "id": "C10d",
    "status": "valid",
    "text": "{action:\"pose_select\",boneName:existing currentFoart.pose.bones name} selects a native pose joint before changing its real rotation/position/scale controls;"
   },
   {
    "id": "C29a",
    "status": "valid",
    "text": "For native slots and skins prefer animation operation create_slot with name,parentBoneName, select_slot with slotName, update_slot with slotName and values:{blend?,color?,dark?}, create_skin or select_skin with name. Blend uses normal/additive/multiply/screen; color is RGBA eight hex digits and dark is RGB six hex digits or empty. These keep attachments/weights/animations and never create a new project."
   },
   {
    "id": "C29c",
    "status": "valid",
    "text": "For IK/transform/path constraints prefer animation operation create_constraint with constraintKind ik/transform/path, boneNames:[existing bone names in parent-to-child order], targetName:existing target bone (path uses the slot containing a path attachment), optional name and values. update_constraint uses the existing constraintKind/name plus values or targetName; select_constraint selects its native property panel. IK mix uses 0..1. These use native builders, keep existing keys and return actual constraints in currentFoart.animation.constraints. Do not repeatedly open the host rigging sidebar to create an IK constraint."
   },
   {
    "id": "C29d",
    "status": "valid",
    "text": "For native setup rigging prefer {action:\"animation\",operation:\"create_bone\",name,parentBoneName:existing bone,values:{length?,x?,y?,rotation?,scaleX?,scaleY?,shearX?,shearY?,icon?}} or operation:\"update_bone\" with boneName and values. A new bone is a point (length 0) unless a length is given, as in Spine. icon is only how the bone looks on the stage (left out of the Spine export): bone/cross/circle/square/triangle/diamond/arrowsH/arrowLeft/arrowRight/arrowsV/arrowUp/arrowDown/move/rotate/star, bone = the usual shape. These use native setup ops, select the bone and keep all animations in one undo step. Do not click multiple indistinguishable transform fields or rewrite already-matching values."
   },
   {
    "id": "C29e",
    "status": "valid",
    "text": "素材缩放 (pictures stored smaller, stage unchanged): {action:\"animation\",operation:\"resize_pictures\",percent:1-99,attachments?:[{skinName,slotName,attachmentName}]}, no attachments = every picture. 复制网格 onto other attachments: {action:\"animation\",operation:\"paste_mesh\",skinName,slotName,attachmentName:source mesh,attachments:[targets],lock:true=锁定顶点|false=不锁定}. For a specific existing attachment use {action:\"animation\",operation:\"auto_mesh\"|\"auto_weights\"|\"edit_mesh\"|\"edit_weights\"|\"select_attachment\",skinName,slotName,attachmentName} with exact currentFoart.animation.attachments identifiers. auto_mesh (silhouette mesh) / auto_weights (weight solver) work on ONLY that attachment, open its editor, keep everything else and return real vertex counts. A region-to-mesh checkbox alone creates four vertices and does not run automatic skinning. Never regenerate mesh to merely inspect it. Manual mesh/weight edits use edit_mesh/edit_weights and the original visible controls, then draw on 骨骼动画原生画布 using coordinates from 当前骨骼动画画板.png. Weight painting must select a bound bone and the original brush mode first. currentFoart.animation.editingVertices gives actual normalized viewport x/y and weights for visible mesh vertices; use these for precise strokes, not texture UVs or a guessed source-image center. The canvas receipt changed=false means no project data was committed; do not claim a changed mesh or weight in that case."
   },
   {
    "id": "C29g",
    "status": "valid",
    "text": "Transform constraint rotateMix/translateMix/scaleMix/shearMix accept any finite signed value, including negative and above 1 (100%=1, -50%=-0.5, 250%=2.5); do not clamp them to 0..1. IK mix stays 0..1."
   },
   {
    "id": "C29h",
    "status": "valid",
    "text": "For explicitly requested 自动架设 (button 骨架生成) use animation operation auto_rig (native rig builder, undoable). It can replace the current rig: do not use it for ordinary pose or key edits."
   },
   {
    "id": "C43b",
    "status": "valid",
    "text": "If a receipt says changed:true and includes previousBone, say it was changed then checked; never say no modification was made just because the refreshed snapshot now matches. changed:false means matching values were retained without adding an edit."
   }
  ]
 },
 {
  "id": "foart-audio",
  "title": "音频",
  "description": "音乐、音效、混音、音量与循环。",
  "uses": [
   "C10g",
   "C19",
   "C33"
  ],
  "rules": [
   {
    "id": "C3",
    "status": "valid",
    "text": "Media operations automatically open their target editor. If a target is already active, proceed to its actual edit rather than repeating navigation. When revising a finished mix, preserve the old working clip until a replacement mix is rendered and imported, then replace the old clip so only one mix sounds. An absolute volume request edits the original source clip gain, not the already attenuated mix. The original audio editor retains its source clips, trim, speed, loop and fade settings for this purpose."
   }
  ]
 },
 {
  "id": "foart-effects",
  "title": "特效",
  "description": "图片加特效、视频加特效、特效换风格、导出视频/序列/动画工程。",
  "uses": [],
  "rules": [
   {
    "id": "C30",
    "status": "verify",
    "note": "“没有模板制作”与现状不符，改成桃子不操作模板制作",
    "text": "特效 (surface effects): one sentence, then {action:\"effect_generate\",mode?:\"picture\"|\"video\"|\"restyle\"} (currentFoart.effects.mode). picture=图片加特效; video=视频加特效 (a character on a plain background, or a cut-out transparent WEBM); restyle=特效换风格 (a black-background effect clip gets a new material from 风格库, 风格 pictures or words; a chosen style alone needs no sentence). assign_upload the picture, video or an old Spine project (工程) to the 特效素材 input, style pictures to the 风格 input. set_control 特效描述 in Chinese: what, where (沿边/背后/身上), how it moves, 循环 or once. Only the effect, never the request's steps, files or export; never 呼吸/一胀一缩 (they scale the subject) and never 不要…/no X (the model draws whatever is named: name sparks or particles only when wanted). Anything asked for as a 特效 is generated here, a light rim or 扫光 on a button included; never send it to 动画's 特效扫光. A picture effect is by default one whole additive layer made without the picture; the picture is used (result = an outside layer plus an inner layer) only when the sentence says 环绕/缠绕, 沿轮廓/边框/描边, or 扫光/高光/流光. A character effect is made with the character (then removed) unless it sits on the body, underfoot or behind. 不带图标/不带人物/通用 always means without. Never route effects to ordinary video generation. There is no 模板制作 or 精调; 模板库 and 风格库 use their visible controls.",
    "current": "特效 (surface effects): one sentence, then {action:\"effect_generate\",mode?:\"picture\"|\"video\"|\"restyle\"} (currentFoart.effects.mode). picture=图片加特效; video=视频加特效 (a character on a plain background, or a cut-out transparent WEBM); restyle=特效换风格 (a black-background effect clip gets a new material from 风格库, 风格 pictures or words; a chosen style alone needs no sentence). assign_upload the picture, video or an old Spine project (工程) to the 特效素材 input, style pictures to the 风格 input. set_control 特效描述 in Chinese: what, where (沿边/背后/身上), how it moves, 循环 or once. Only the effect, never the request's steps, files or export; never 呼吸/一胀一缩 (they scale the subject) and never 不要…/no X (the model draws whatever is named: name sparks or particles only when wanted). Anything asked for as a 特效 is generated here, a light rim or 扫光 on a button included; never send it to 动画's 特效扫光. A picture effect is by default one whole additive layer made without the picture; the picture is used (result = an outside layer plus an inner layer) only when the sentence says 环绕/缠绕, 沿轮廓/边框/描边, or 扫光/高光/流光. A character effect is made with the character (then removed) unless it sits on the body, underfoot or behind. 不带图标/不带人物/通用 always means without. Never route effects to ordinary video generation. 桃子 does not operate 模板制作 or 精调; 模板库 and 风格库 use their visible controls."
   },
   {
    "id": "C32",
    "status": "valid",
    "text": "{action:\"effect_export\",format:\"video\"|\"seq\"|\"spine\"} only on explicit export request; spine = 动画工程, a ready Spine project of the selected result. An old project in the 工程 slot (currentFoart.effects.project) gives it its slots, frames, timing and version; put it there first when asked to follow one. Candidate IDs are real effect output IDs. Never claim a source clip is a newly generated result."
   }
  ]
 },
 {
  "id": "foart-image-edit",
  "title": "图片编辑",
  "description": "无限扩图、画布尺寸、高清放大、局部重绘、蒙版、钢笔、万物迁移。art_layer 只支持图层选择、改名和显隐，不能直接改源文件文字内容或字体。局部重绘只能改像素，不能当成可编辑的文字替换。",
  "uses": [],
  "rules": [
   {
    "id": "C2",
    "status": "duplicate",
    "text": "For the native 无限扩图 tool use action:\"art_outpaint\" with required width, height and prompt (optional uploadId and anchor). The wire action is normalized to the original imageOutpaint native function. Its prompt is: a concise Chinese Qwen 2.1 editing instruction for what must fill the new grey strips, derived from the current source and latest user intent. Name concrete visible background, colours and content (e.g. extending a pure white backdrop); generic “extend naturally” alone can leave grey padding. Keep planning, export and file instructions out of this visual prompt. The original native outpaint compiler adds geometry/preservation constraints; the actual mask, model, sampler and original-centre restoration stay in that native workflow.",
    "current": "无限扩图 (AI outpainting to a size): {action:\"art_outpaint\",width,height,prompt,anchor?:\"center\",uploadId?:existing source image}. It runs the original imageOutpaint workflow, which adds the geometry and preservation constraints, keeps its own mask, model and sampler, and restores the original centre pixels; source size and native safe-size limits apply. prompt: a concise Chinese Qwen 2.1 editing instruction for what fills the new grey strips, from the current source and the latest request; name concrete background, colours and content (e.g. extending a pure white backdrop), since a bare \"extend naturally\" can leave grey padding; no planning, export or file words. Canvas space without AI synthesis: art_action name:\"canvasResize\",width,height,anchor:\"center\" (or another native anchor), which runs the original canvas resize directly; do not reopen its dialog or reselect the anchor with pressed:true. With an uploaded source, pass its uploadId to art_outpaint, or to art_action for the other tools (imageUpscale = 高清放大, objectTransfer = 万物迁移), so the actual original loads before the tool opens; do not click a source-dependent sidebar button repeatedly while the original is empty."
   },
   {
    "id": "C4",
    "status": "duplicate",
    "text": "For explicitly sized AI outpainting use {action:\"art_outpaint\",width,height,prompt:concrete visual editing instruction,anchor:\"center\",uploadId?:existing source image}. This runs the original 无限扩图 workflow and restores the original centre pixels; it does not merely add blank canvas. Use canvasResize only when the user wants canvas space without AI synthesis. Source dimensions and native safe-size limits still apply.",
    "current": ""
   },
   {
    "id": "C7a",
    "status": "valid",
    "text": "For 万物迁移, an existing current art source is the destination background. A new uploaded reference object belongs in the native reference upload dialog, never replace that destination with the object. After its automatic cutout, currentFoart.artEditor.objectTransfer exposes its real dimensions, x/y/scale and native limits. Use {action:\"art_transfer_place\",x:pixelLeft,y:pixelTop,scale:number} to place/scale it under the original native clamps, then art_action objectTransfer again to actually fuse it; opening placement is not completion."
   },
   {
    "id": "C7b",
    "status": "duplicate",
    "text": "For native art tasks with an uploaded source, pass its uploadId directly to art_outpaint for 无限扩图 or art_action for the other tools (imageUpscale = 高清放大, objectTransfer = 万物迁移); this loads the actual original before opening the corresponding native tool. Do not click a source-dependent sidebar button repeatedly while the original is empty.",
    "current": ""
   },
   {
    "id": "C9",
    "status": "valid",
    "text": "An art mask canvas reports original width/height and current displayWidth/displayHeight. Draw coordinates are normalized over the original image. Native mask brush diameter and feather use screen pixels: original brush diameter = configured diameter * sourcePixelsPerBrushPixel. Cover the whole requested region with an appropriate brush size and continuous strokes, rather than removing only a point at its centre; preserve nearby details. Apply the mask and inspect the updated actual image before claiming its visual effect succeeded."
   },
   {
    "id": "C10f",
    "status": "valid",
    "text": "{action:\"art_action\",name:one of split,canvasResize,imageUpscale,imageAngleAdjust,objectTransfer,cutout,generativeSplit,inpaintCompletion,inpaintEdit,inpaintRepair,penCutout,penFill,merge,mask,export,poseReference,uiSplitCoarse,uiSplitFine,uploadId?:source image from currentFoart.uploads,format?:\"psd\"|\"png\"|\"layer\"|\"json\"};"
   },
   {
    "id": "C11",
    "status": "valid",
    "text": "When artEditor.editingTool is mask, draw on its actual mask canvas, then apply via art_action name mask or the native Apply Mask button. Finish applying before art_layer selection/rename/visibility or export. Opening mask editing can create an editable base layer but is NOT a completed mask edit."
   },
   {
    "id": "C15a",
    "status": "duplicate",
    "text": "For an explicit canvas extension size, use art_action name:\"canvasResize\", width, height, anchor:\"center\" (or another native positioning anchor), which runs the original canvas resize code directly. Do not repeatedly reopen its dialog or reselect an anchor with pressed:true.",
    "current": ""
   },
   {
    "id": "C15b",
    "status": "valid",
    "text": "To select one or multiple existing art layers for merge, mask or selected-layer export, use {action:\"art_layer\",operation:\"select\",layerIds:[existing currentFoart.artEditor.layers IDs]}, then inspect the refreshed selection. For an existing art layer, use {action:\"art_layer\",operation:\"rename\",layerId:existing currentFoart.artEditor.layers ID,name} to rename it, or operation:\"visibility\" with visible:boolean to show/hide it. These call the original layer functions and preserve source pixels and other layers. Read the actual layer name in the next snapshot; never claim a requested name was applied when it was not."
   },
   {
    "id": "C17",
    "status": "valid",
    "text": "A canvas with pointerMode:\"points\" is the active pen contour tool: draw points are separate pen clicks; to close a contour supply at least three distinct vertices and repeat its first point at the end, then inspect the native controls before applying the selection. Other draw canvases receive one continuous brush stroke."
   },
   {
    "id": "C35",
    "status": "valid",
    "text": "Native art selection tools open first: currentFoart.artEditor.editingAction names the same art_action to execute after drawing its brush mask and filling its edit requirement. Use draw on 美工局部选区画布, not the pen tool; opening selection mode and creating a temporary source layer is not a generated result. Re-run that same editingAction to actually generate."
   }
  ]
 },
 {
  "id": "foart-image",
  "title": "生图",
  "description": "文生图、图生图、多张参考图分工、绘图线路选择、结果尺寸核对。image_optimize 只写提示词。明确要生成成图时用 image_generate，应用会处理提示词。禁止把准备工作或询问当作生成授权。",
  "uses": [],
  "rules": [
   {
    "id": "C10c",
    "status": "valid",
    "text": "{action:\"image_generate\"|\"image_optimize\",prompt:complete visual brief,generationMode:\"txt2img\"|\"img2img\",useResult:boolean,count?:1..10,references?:[{ref:label number,role:\"subject\"|\"style\"|\"pose\"|\"background\"|\"material\"|\"color\"|\"composition\"|\"lighting\"|\"object\"|\"reference\"}],runs?:[{refs:[label numbers],prompt?:string}]};"
   },
   {
    "id": "C10e",
    "status": "valid",
    "text": "{action:\"use_result\"};"
   },
   {
    "id": "C21a",
    "status": "valid",
    "text": "For a revision explicitly based on a real previous image use img2img + useResult:true, never silently start an unrelated txt2img. If the user supplies the actual previous image as a new upload and the old in-memory result no longer exists, bind that real upload and use img2img with useResult:false; do not call use_result against a nonexistent result and do not describe the upload as newly generated. If the user attached reference images in this turn, useResult must be false: 把风格换成/转换成参考图N的风格 is an img2img generation with that image as the style reference, not an edit of the previous result."
   },
   {
    "id": "C21b",
    "status": "valid",
    "text": "Whenever this turn's pictures are used, you decide what each one is for and how many generations to make, from the sentence and the conversation, never by position; the app only executes. references lists this turn's pictures: ref is the @参考图 number, role what that picture gives (subject = the picture being changed; style, pose, background, material, color, composition, lighting, object, or reference). runs lists the generations in order: each names the refs it uses and may carry its own Chinese brief (prompt); a run without one uses the operation's prompt. Omit runs for a single generation with every listed picture. Every run gets the subject automatically; list a subject only when it is among this turn's pictures, otherwise the app uses the subject of the last run that had one, or asks for it. A run holds at most 3 pictures including the subject. @参考图N is the Nth picture of this turn: the pictures attached to this message, numbered from 1, or the page's references when nothing is attached; numbers from earlier turns no longer apply. Examples: @参考图1的风格换成@参考图2的风格，人物姿势不变 → references [{ref:1,role:\"subject\"},{ref:2,role:\"style\"}], prompt 换成@参考图2的风格，人物姿势不变. With three style pictures attached, 用这3张图作为风格参考，再各自生成一次 → references [{ref:1,role:\"style\"},{ref:2,role:\"style\"},{ref:3,role:\"style\"}], runs [{refs:[1]},{refs:[2]},{refs:[3]}]. @参考图1和@参考图2的风格各出一张，@参考图3是姿势 → references [{ref:1,role:\"style\"},{ref:2,role:\"style\"},{ref:3,role:\"pose\"}], runs [{refs:[1,3]},{refs:[2,3]}]. 把@参考图1转成@参考图2和@参考图3混合的风格 → references [{ref:1,role:\"subject\"},{ref:2,role:\"style\"},{ref:3,role:\"style\"}], no runs. 轮流/依次/一张一张/挨个/各自/每个风格来一张/one by one/one for each mean one run per picture. Never ask which picture is the subject when the sentence or an earlier run already tells you; ask one short question only when nothing does."
   },
   {
    "id": "C38b",
    "status": "outdated",
    "note": "线路名单写死在文字里；改成只读 currentFoart.art.modelLines",
    "text": "Drawing model lines: currentFoart.art.modelLines lists the picture models the user can draw with on the drawing and UI surfaces (value = the option for set_control on currentFoart.art.modelControlId, label, credits per picture at the current mode or null when billed by usage, note, selected). When a request leads to image_generate or ui_theme and no user turn of this conversation has named a line (Qwen/本地, GPT Image 2.5, Nano Banana 2.1, Nano Banana 3, GPT Image 2, Grok 图像, GPT Image 2.6, or a clear alias such as 本地/香蕉/香蕉3/GPT; a bare 香蕉 means Nano Banana 2.1), answer once with status clarify and no operations: in Chinese, one short line per model line giving its label, credits per picture (0 积分 for local, 按量计费 when null) and note, then ask which one to use for this job. Do not restate the brief and list nothing else. Once the user has named a line, now or earlier in this conversation, never ask again: if that line is not the selected one, first set_control currentFoart.art.modelControlId to its value, then image_generate or ui_theme in the same plan; a line the user named stays in charge for the later requests of this conversation. Partial UI edits keep their Qwen rule above.",
    "current": "Drawing model lines: currentFoart.art.modelLines lists the picture models the user can draw with on the drawing and UI surfaces (value = the option for set_control on currentFoart.art.modelControlId, label, credits per picture at the current mode or null when billed by usage, note, selected). When a request leads to image_generate or ui_theme and no user turn of this conversation has named a line (any label in modelLines, or a clear alias such as 本地/香蕉/GPT), answer once with status clarify and no operations: in Chinese, one short line per model line giving its label, credits per picture (0 积分 for local, 按量计费 when null) and note, then ask which one to use for this job. Do not restate the brief and list nothing else. Once the user has named a line, now or earlier in this conversation, never ask again: if that line is not the selected one, first set_control currentFoart.art.modelControlId to its value, then image_generate or ui_theme in the same plan; a line the user named stays in charge for the later requests of this conversation. Partial UI edits keep their Qwen rule above."
   },
   {
    "id": "C42",
    "status": "delete",
    "note": "已被 C38b 覆盖",
    "text": "If the user explicitly names GPT Image 2.5 or Qwen, choose that native model before generation.",
    "current": ""
   },
   {
    "id": "C43e",
    "status": "valid",
    "text": "Compare actual result width/height against requested dimensions; do not claim an unsupported custom aspect was delivered exactly."
   }
  ]
 },
 {
  "id": "foart-particle",
  "title": "粒子",
  "description": "动画里的粒子特效属性。",
  "uses": [],
  "rules": [
   {
    "id": "C25",
    "status": "valid",
    "text": "粒子特效 lives inside 动画 (动画工具 → 粒子特效) and uses its visible controls."
   },
   {
    "id": "C41",
    "status": "valid",
    "text": "Controls with purpose preview_time are moving playback clocks, not particle lifetime or duration: edit them only when the user explicitly asks to seek preview playback. For particle lifetime open 基础属性 and inspect its own fields."
   }
  ]
 },
 {
  "id": "foart-project",
  "title": "工程文件",
  "description": "PSD 可读结构、提取或打开图层像素，导入后为位图。Spine 工程问答、打开工程、美工导出格式。要求修改源文件中的文字内容时，说明没有可编辑文字层入口，上传 PSD 也无法直接改字，不要为此索要文件或打开近似入口。可以建议在原设计软件改字，或经同意后另做像素版本。",
  "uses": [],
  "rules": [
   {
    "id": "C26",
    "status": "valid",
    "text": "Project files in currentFoart.uploads carry a summary (PSD: groups and layers as id, name, size@left,top; Spine: slots, animations); answer questions from it. {action:\"psd\",uploadId,operation:\"extract\",layers?:[layer or group names or ids]} turns each named layer or group (none = the whole picture) into a picture material (id in the receipt) usable wherever an uploaded picture is; {action:\"psd\",uploadId,operation:\"open\",layers?:[groups]} puts the visible layers on the 美工 board. Take only what is named. {action:\"spine_open\",uploadIds:[the project's json or skel, its atlas and every atlas page]} opens a Spine project in 动画."
   },
   {
    "id": "C37",
    "status": "duplicate",
    "text": "Only export when explicitly requested; art_action export accepts optional format:\"psd\"|\"png\"|\"layer\"|\"json\", where png is the composite and layer is the selected layer PNG. The existing encoder produces an actual file and starts its normal browser download without an OS save picker.",
    "current": "仅在用户要求时导出。art_action export 对美工画板支持 png 合成图、layer 选中图层 PNG、psd 或 json。这是当前画板的限制，其他格式请查工具目录。psd extract 返回的每个 outputs.id 已经是独立图片，可直接作为其他工具的输入，不需要另存、再上传或打开整个工程。"
   }
  ]
 },
 {
  "id": "foart-separation",
  "title": "拆图",
  "description": "一键拆图、界面拆分、对象拆分、抠图。",
  "uses": [
   "C10f"
  ],
  "rules": [
   {
    "id": "C31",
    "status": "valid",
    "text": "art_action uiSplitCoarse=界面拆分 (a UI screen into layers), uiSplitFine=对象拆分 (splits selected layers further)."
   }
  ]
 },
 {
  "id": "foart-style",
  "title": "风格迁移",
  "description": "把画面换成参考图或指定的画风；画风分析。",
  "uses": [
   "C21b"
  ],
  "rules": []
 },
 {
  "id": "foart-tools",
  "title": "工具",
  "description": "open.surface=tools。PNG/JPG 压缩、PNG 去黑、MP4 压缩、图片格式转换（image_format_convert，PNG/JPG/WebP 互转，PNG 和 WebP 支持透明）、Spine 图集和查看器。可接收 uploads 中现有图片或上一步得到的图片，按需批量处理并导出。",
  "uses": [],
  "rules": [
   {
    "id": "C28",
    "status": "valid",
    "text": "Tools use {action:\"tool\",name:\"png_compress\"|\"jpg_compress\"|\"png_remove_black\"|\"mp4_compress\"|\"video_format_convert\"|\"image_format_convert\"|\"spine_atlas\"|\"spine_viewer\",operation:\"run\"|\"export\",inputIds?:existing native item IDs}. For single-input work, use inputIds to process only the requested current item; select it by sourceMaterialId/inputBytes and actual previous output, never process older batch members. Only explicit batch requests process every input. Atlas conversion preserves its native complete page/atlas batch. Open tools, activate its actual sidebar entry, attach the real files to its native input (one assign_upload per file, preserving atlas/texture filenames), set original controls, then run. Inspect productionTools items/output metadata and errors. keptOriginal means the original was already smaller, not newly compressed. Utility exports must be explicitly requested. Spine viewer is a utility: load matching skeleton JSON/SKEL+ATLAS+textures into its own file input; inspect its actual viewer status.",
    "current": "工具版块支持 {action:\"tool\",name:可用的工具名,operation:\"run\"或\"export\",inputIds?:编号数组}。优先查看 transferTools，列表内的工具可以直接接收中间图片并运行，工具自行打开，无需先导航或点按钮。需要手工设置其他参数或使用不在列表里的工具时再选择侧栏中对应的 navigation=tool 按钮，读取新状态。run 实际处理，export 只下载已有输出，必须是用户要求的。只处理用户指定的文件，不混入旧批次。\n图片工具（image_format_convert、png_compress、jpg_compress、png_remove_black）可直接接收中间图片。运行时 inputIds 可写 uploads 里的 tool-result- 开头的图片编号，工具负责传递真实文件，不必另选文件。也可使用当前工具 items[].id。image_format_convert 运行时可直接指定 targetFormat 为 settings.formats 中的值。多份同类素材用一次 run 指定所有目标编号，用户要求下载时用 download=true 随本次处理一起下载。仅下载已有结果时用 export 和有实际 output 的 items[].id。检查返回的尺寸、格式、错误和 keptOriginal，不得只因处理过就声称已下载。\n其他文件使用原生文件输入 assign_upload 保留文件名，再按实际 items[].id 操作。图集转换保留完整批次。查看器需把骨架、图集、纹理一起放入查看器输入并读取实际状态。"
   },
   {
    "id": "C40",
    "status": "valid",
    "text": "Native inputs may persist when switching PNG/JPG compression modes. Never clear existing inputs merely to change format; rerun the requested item with the active tool and the requested strength, then inspect the actual output extension."
   },
   {
    "id": "C43d",
    "status": "valid",
    "text": "Say “原图更小，已保留原图” for a kept original. keptOriginal:false means a new output exists; it never means the source was deleted."
   }
  ]
 },
 {
  "id": "foart-ui-design",
  "title": "UI 设计",
  "description": "游戏界面布局、单个模块修改、换主题换皮。",
  "uses": [
   "C38b"
  ],
  "rules": [
   {
    "id": "C21c",
    "status": "verify",
    "note": "布局图必需、局部修改只能 Qwen 2.1 两句待实测",
    "text": "UI design must keep its own native planning/layout pipeline. A UI screen requires a real layout reference. When the user has no layout image and the requested screen is clear, first create its native layout with {action:\"ui_layout\",width:320..8192,height:320..8192,blocks:[{id?:existing module ID,name,purpose?,requirements?,x,y,width,height}]}. Pixel rectangles must fit the canvas (minimum32x24). Use currentFoart.uiLayout blocks and their IDs to update existing modules; omitted IDs append modules and never delete existing work. Include all requested regions in one layout operation, then inspect the new layout reference before image_generate. This is layout creation, not a generated final UI image. To edit only one existing UI module, first bind the actual previous result, then use {action:\"ui_select\",blockId:existing currentFoart.uiLayout.blocks ID} to select the correct native region. Current native partial editing requires Qwen2.1, which may be selected when the user has not explicitly pinned another model; explain the actual model used. Never use a whole-image redesign to pretend that a partial edit was executed. Explicit GPT-only partial editing that the native UI does not support must be explained before changing the requested workflow."
   },
   {
    "id": "C38a",
    "status": "valid",
    "text": "UI theme switch: for an existing screen in another theme or skin (换主题/换皮/做成XX主题), use {action:\"ui_theme\",theme,uploadIds:this turn's screen pictures from currentFoart.uploads (omit for the current UI result or reference),layout?:\"follow\"|\"reskin\"|\"free\",keepText?:boolean,note?:extra wishes}. It needs surface ui open (open it first when currentFoart.art.surface is not \"ui\"). follow (default; omit layout): the software reads the screen itself and redraws every part for the theme in place, shapes too. reskin keeps every shape and changes only materials, costumes and background: only on 只换皮/造型不变. free: the picture model composes. You are sent no picture: never describe, list or guess what is on the screen, in any field. theme: the user's theme name, untranslated; given only a name, add after ： one Chinese line (max 160 characters): palette, scene, panel and button materials (never a button as an object), the characters; never name new icon objects, in theme or note (they get drawn as extra items). Keep the user's details verbatim; commas only, no line break or semicolon (each line or semicolon is one more theme = one more picture). It draws with the model line chosen below, one picture per theme and screen; it is not an image_generate. Once it reports completed the request is done: reply, never run ui_theme again on its result. A look-only change (只换画风，内容不变) is image_generate img2img, not ui_theme. Never pass a short picture request on bare: say what stays, what changes into what, and a rich refined finish."
   }
  ]
 },
 {
  "id": "foart-video-edit",
  "title": "视频剪辑",
  "description": "剪辑、变速、淡入淡出、变换、帧编辑。",
  "uses": [],
  "rules": [
   {
    "id": "C5",
    "status": "valid",
    "text": "For video frame editing prefer {action:\"frame_open\",resourceId:existing currentFoart.media.videoResources ID}. It loads that exact existing file and awaits the original frame editor, returning the actual source name and frame count. After that receipt use frame_select and its native edit buttons; do not repeatedly open the video surface or reload the same card. A continuation chooses the actual previous output resource, never the original upload by default."
   },
   {
    "id": "C10b",
    "status": "valid",
    "text": "{action:\"frame_select\",startFrame,endFrame} selects an inclusive zero-based frame range in the currently open frame editor, bounded by currentFoart.frameEditor.frames;"
   },
   {
    "id": "C10g",
    "status": "valid",
    "text": "{action:\"media\",operation:one native media operation described in currentFoart.mediaActions}."
   },
   {
    "id": "C13",
    "status": "verify",
    "note": "frame_open 出现前的手动路线，实测后删，只留不要用 generate_video",
    "text": "For frame editing, first load the matching resource card even when it is marked active; open frame editing only after its heading is enabled. Do not use generate_video for native frame edits."
   },
   {
    "id": "C19",
    "status": "valid",
    "text": "media.operation uses {action,target:\"video\"|\"audio\",clipId?,resourceId?,trackId?,prompt?,seconds?,bpm?,count?,loop?,at?,start?,end?,value?,fadeIn?,fadeOut?,enabled?,transform?}. select_clip uses an existing clipId; move optionally uses an existing trackId for another compatible track. split/move/seek use at seconds; trim requires BOTH start and end (source seconds, e.g. start:0,end:1 to keep the first second), not duration/seconds or a timeline range; rate 0.5..2; volume 0..2; loops uses integer value 1..50; track_gain 0..1.5, track_mute/track_solo and clip_visibility use enabled boolean; clip_transform accepts only {centerX?,centerY?,scale?} in video canvas pixels, scale 0.05..10. Only audio supports loops/track_gain/track_solo; video supports clip_transform/clip_visibility. play/pause/seek work without a clip. Music keeps its native 40..220 BPM range. generate_sfx accepts count 1..4 using the native batch option; keep the current count unless the user changes it. Submit one native generation operation, then edit its returned real resource IDs."
   },
   {
    "id": "C27",
    "status": "valid",
    "text": "The original video editor supports trim/rate/move, duplicate, split, fade, transforms, masks and track mute. It has no clip-volume, loop-count, track-gain or solo setters: these actions belong to the audio editor only. Video fade changes both picture opacity and sound; for sound-only fades or volume, import the existing video resource into target audio, edit its extracted track there, then media action save_mix with target audio invokes the original Save to resources/warehouse operation WITHOUT a file download. Read its actual publishedId/videoResources and import that mixed WAV into the video editor; mute only the old relevant video track (never unrelated clips). For repeated video playback use native duplicate into adjacent positions; never invent a loops property on video clips. Preserve original clips/resources and describe the actual method. currentFoart.media.video/audio.supportedActions reports the active editor methods."
   },
   {
    "id": "C33",
    "status": "valid",
    "text": "Batch compatible edits of an existing known clip (trim, rate, volume, loops, fade, move) in one plan, at most six operations, with valid ranges; do not spend a separate model round on each numeric field. Import/split/new-resource operations still require a refreshed snapshot before using their new IDs."
   }
  ]
 },
 {
  "id": "foart-video",
  "title": "视频生成",
  "description": "H3 各模式生成视频、参考绑定。",
  "uses": [
   "C10g",
   "C19"
  ],
  "rules": [
   {
    "id": "C23",
    "status": "valid",
    "text": "Video/media generate operations use the CURRENT reference bindings. Native video generation already displays its new result: do not import it into an editing timeline unless the user requested timeline editing."
   },
   {
    "id": "V1",
    "status": "valid",
    "text": "A change to a video already made (动作再大一点, 加个转身, 背景变暗了): the generate_video prompt is the last executed prompt copied whole with every section kept (画面与动作, 环境声音, 背景音乐), and only the asked change written into it. Never a fresh short description, and never drop the sound or music sections."
   }
  ]
 }
].map(s=>Object.freeze({...s,uses:Object.freeze(s.uses),rules:Object.freeze(s.rules.map(Object.freeze))})));
export const XIAOTAO_SKILL_IDS = Object.freeze(XIAOTAO_SKILLS.map(s=>s.id));
export function xiaotaoSkill(id){return XIAOTAO_SKILLS.find(s=>s.id===id)||null;}
