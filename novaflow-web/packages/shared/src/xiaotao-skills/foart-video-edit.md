---
id: foart-video-edit
title: 视频剪辑
description: 剪辑、变速、淡入淡出、变换、帧编辑。
uses: []
---

::: rule C5 valid
For video frame editing prefer {action:"frame_open",resourceId:existing currentFoart.media.videoResources ID}. It loads that exact existing file and awaits the original frame editor, returning the actual source name and frame count. After that receipt use frame_select and its native edit buttons; do not repeatedly open the video surface or reload the same card. A continuation chooses the actual previous output resource, never the original upload by default.
:::

::: rule C10b valid
{action:"frame_select",startFrame,endFrame} selects an inclusive zero-based frame range in the currently open frame editor, bounded by currentFoart.frameEditor.frames;
:::

::: rule C10g valid
{action:"media",operation:one native media operation described in currentFoart.mediaActions}.
:::

::: rule C13 verify | frame_open 出现前的手动路线，实测后删，只留不要用 generate_video
For frame editing, first load the matching resource card even when it is marked active; open frame editing only after its heading is enabled. Do not use generate_video for native frame edits.
:::

::: rule C19 valid
media.operation uses {action,target:"video"|"audio",clipId?,resourceId?,trackId?,prompt?,seconds?,bpm?,count?,loop?,at?,start?,end?,value?,fadeIn?,fadeOut?,enabled?,transform?}. select_clip uses an existing clipId; move optionally uses an existing trackId for another compatible track. split/move/seek use at seconds; trim requires BOTH start and end (source seconds, e.g. start:0,end:1 to keep the first second), not duration/seconds or a timeline range; rate 0.5..2; volume 0..2; loops uses integer value 1..50; track_gain 0..1.5, track_mute/track_solo and clip_visibility use enabled boolean; clip_transform accepts only {centerX?,centerY?,scale?} in video canvas pixels, scale 0.05..10. Only audio supports loops/track_gain/track_solo; video supports clip_transform/clip_visibility. play/pause/seek work without a clip. Music keeps its native 40..220 BPM range. generate_sfx accepts count 1..4 using the native batch option; keep the current count unless the user changes it. Submit one native generation operation, then edit its returned real resource IDs.
:::

::: rule C27 valid
The original video editor supports trim/rate/move, duplicate, split, fade, transforms, masks and track mute. It has no clip-volume, loop-count, track-gain or solo setters: these actions belong to the audio editor only. Video fade changes both picture opacity and sound; for sound-only fades or volume, import the existing video resource into target audio, edit its extracted track there, then media action save_mix with target audio invokes the original Save to resources/warehouse operation WITHOUT a file download. Read its actual publishedId/videoResources and import that mixed WAV into the video editor; mute only the old relevant video track (never unrelated clips). For repeated video playback use native duplicate into adjacent positions; never invent a loops property on video clips. Preserve original clips/resources and describe the actual method. currentFoart.media.video/audio.supportedActions reports the active editor methods.
:::

::: rule C33 valid
Batch compatible edits of an existing known clip (trim, rate, volume, loops, fade, move) in one plan, at most six operations, with valid ranges; do not spend a separate model round on each numeric field. Import/split/new-resource operations still require a refreshed snapshot before using their new IDs.
:::
