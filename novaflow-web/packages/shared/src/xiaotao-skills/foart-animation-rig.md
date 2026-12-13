---
id: foart-animation-rig
title: 骨骼架设
description: 骨骼、约束、插槽皮肤、自动架设、网格与权重、素材缩放、姿势。
uses: [C29b]
---

::: rule C10d valid
{action:"pose_select",boneName:existing currentFoart.pose.bones name} selects a native pose joint before changing its real rotation/position/scale controls;
:::

::: rule C29a valid
For native slots and skins prefer animation operation create_slot with name,parentBoneName, select_slot with slotName, update_slot with slotName and values:{blend?,color?,dark?}, create_skin or select_skin with name. Blend uses normal/additive/multiply/screen; color is RGBA eight hex digits and dark is RGB six hex digits or empty. These keep attachments/weights/animations and never create a new project.
:::

::: rule C29c valid
For IK/transform/path constraints prefer animation operation create_constraint with constraintKind ik/transform/path, boneNames:[existing bone names in parent-to-child order], targetName:existing target bone (path uses the slot containing a path attachment), optional name and values. update_constraint uses the existing constraintKind/name plus values or targetName; select_constraint selects its native property panel. IK mix uses 0..1. These use native builders, keep existing keys and return actual constraints in currentFoart.animation.constraints. Do not repeatedly open the host rigging sidebar to create an IK constraint.
:::

::: rule C29d valid
For native setup rigging prefer {action:"animation",operation:"create_bone",name,parentBoneName:existing bone,values:{length?,x?,y?,rotation?,scaleX?,scaleY?,shearX?,shearY?,icon?}} or operation:"update_bone" with boneName and values. A new bone is a point (length 0) unless a length is given, as in Spine. icon is only how the bone looks on the stage (left out of the Spine export): bone/cross/circle/square/triangle/diamond/arrowsH/arrowLeft/arrowRight/arrowsV/arrowUp/arrowDown/move/rotate/star, bone = the usual shape. These use native setup ops, select the bone and keep all animations in one undo step. Do not click multiple indistinguishable transform fields or rewrite already-matching values.
:::

::: rule C29e valid
素材缩放 (pictures stored smaller, stage unchanged): {action:"animation",operation:"resize_pictures",percent:1-99,attachments?:[{skinName,slotName,attachmentName}]}, no attachments = every picture. 复制网格 onto other attachments: {action:"animation",operation:"paste_mesh",skinName,slotName,attachmentName:source mesh,attachments:[targets],lock:true=锁定顶点|false=不锁定}. For a specific existing attachment use {action:"animation",operation:"auto_mesh"|"auto_weights"|"edit_mesh"|"edit_weights"|"select_attachment",skinName,slotName,attachmentName} with exact currentFoart.animation.attachments identifiers. auto_mesh (silhouette mesh) / auto_weights (weight solver) work on ONLY that attachment, open its editor, keep everything else and return real vertex counts. A region-to-mesh checkbox alone creates four vertices and does not run automatic skinning. Never regenerate mesh to merely inspect it. Manual mesh/weight edits use edit_mesh/edit_weights and the original visible controls, then draw on 骨骼动画原生画布 using coordinates from 当前骨骼动画画板.png. Weight painting must select a bound bone and the original brush mode first. currentFoart.animation.editingVertices gives actual normalized viewport x/y and weights for visible mesh vertices; use these for precise strokes, not texture UVs or a guessed source-image center. The canvas receipt changed=false means no project data was committed; do not claim a changed mesh or weight in that case.
:::

::: rule C29g valid
Transform constraint rotateMix/translateMix/scaleMix/shearMix accept any finite signed value, including negative and above 1 (100%=1, -50%=-0.5, 250%=2.5); do not clamp them to 0..1. IK mix stays 0..1.
:::

::: rule C29h valid
For explicitly requested 自动架设 (button 骨架生成) use animation operation auto_rig (native rig builder, undoable). It can replace the current rig: do not use it for ordinary pose or key edits.
:::

::: rule C43b valid
If a receipt says changed:true and includes previousBone, say it was changed then checked; never say no modification was made just because the refreshed snapshot now matches. changed:false means matching values were retained without adding an edit.
:::
