"""Prepare and verify one bounded H3 phrase or one explicitly numbered beat. No service calls or generation.

Requires numpy, av, opencv-python and imageio-ffmpeg.
prepare SOURCE.mp4 ORIGINAL.json REVISED.json PHRASE DIRECTORY [--beat N]
    Use paired first_last drafts, numbered from 1. Render shot.json through
    the H3 workflow with the two exported PNGs, the same seed and profile.
prepare-transition SOURCE.mp4 FIRST LAST {entry,exit} ACTION.txt DIRECTORY
    Local development. Protect an observed rotation (zero-based inclusive
    native frame numbers). Render just the adjacent transfer. Join with --match-flat.
join SOURCE.mp4 DIRECTORY RENDER.mp4 [--match-flat] [--preserve-motion | --single-accent {left,right}]
    Write a lossless review copy, verify all untouched decoded frames and
    retain the original audio stream. This checks isolation, not acting.
"""
import argparse
import hashlib
import json
import math
import re
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path

import av
import cv2
import imageio_ffmpeg
import numpy as np


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(path):
    sha = hashlib.sha256()
    with path.open('rb') as file:
        for chunk in iter(lambda: file.read(1048576), b''):
            sha.update(chunk)
    return sha.hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


@contextmanager
def video(path):
    reader = cv2.VideoCapture(str(path))
    try:
        require(reader.isOpened() and abs(reader.get(cv2.CAP_PROP_FPS)-24) < .001, 'Expected 24 fps')
        yield reader
    finally:
        reader.release()


def read_frame(reader):
    ok, frame = reader.read()
    require(ok, 'Missing frame')
    return frame


def local_beat(old, new, phrase, beat):
    """Isolate one numbered movement. Never infer a beat from a phrase index."""
    require(old['actingCues'] == new['actingCues'], '表情或分段已改变')
    cues = old['actingCues']
    duration = old['durationSeconds']

    def clause(text, unit):
        marker = cues[0]['range'] + unit
        require(text.count(marker) == 1, '缺少起始时间')
        start = text.index(marker)
        body = text[start:].split('\n', 1)[0]
        labels = list(re.finditer(r'[（(](\d+)[）)]\s*', body))
        total = len(labels)
        require(1 <= beat <= total <= 16 and
                all(int(m[1]) == n for n, m in enumerate(labels, 1)), '拍号不连续')
        previous = -1
        for i, cue in enumerate(cues):
            key = cue['range'] + unit
            require(body.count(key) == 1, '时间标记不唯一')
            pos = body.index(key)
            left, right = map(float, cue['range'].split('–'))
            require(pos > previous and abs(left - duration*sum(m.start() < pos for m in labels)/total) <= .001,
                    '拍号和分段时间不一致')
            if i == phrase:
                require(left <= duration*(beat-1)/total+.001 and right >= duration*beat/total-.001,
                        '该拍不属于选中段')
            previous = pos
        offset = labels[beat-1].end()
        action = re.match(r'[^.!?()（）\n]+[.!?]' if unit == 's:' else r'[^。！？()（）\n]+[。！？]', body[offset:])
        require(action and not re.search(r'<Picture|@|【|\[Shot|\d–\d', action[0]), '无法独立提取该拍')
        at = start + offset
        return total, text[:at], text[at+len(action[0]):], action[0]

    count = None
    for field, unit in [('displayPrompt', '秒：'), ('modelPrompt', 's:')]:
        before, after = [clause(plan[field], unit) for plan in (old, new)]
        require(before[:3] == after[:3] and before[3] != after[3], '只允许指定拍的动作发生变化')
        require(count is None or count == after[0], '中英文拍数不一致')
        count = after[0]
    return (beat-1)*duration/count, beat*duration/count, after[3]


def local_action(old, new, number, beat=None):
    require(old['h3Mode'] == new['h3Mode'] == 'first_last' and
            old['durationSeconds'] == new['durationSeconds'], 'Mode or duration changed')
    cues = old['actingCues']
    k = number - 1
    if beat is None:
        require(len(cues)>1 and 0 <= k < len(cues), '原片缺少可单独修改的动作段')
    else:
        require(0 <= k < len(cues), '拍号对应段不存在')
    require(len(new['actingCues']) == len(cues), 'Phrase count changed')
    end = 0
    for i, cue in enumerate(cues):
        other = new['actingCues'][i]
        require(other['range'] == cue['range'] and (k == i or cue == other), 'Cue drift')
        start, stop = map(float, cue['range'].split('–'))
        require(start == end and stop > start, 'Non-contiguous timeline')
        end = stop
    require(end == old['durationSeconds'], 'Incomplete timeline')
    if beat is not None:
        return local_beat(old, new, k, beat)

    def bodies(field, unit):
        left = cues[k]['range']+unit
        right = cues[k+1]['range']+unit if k+1 < len(cues) else None
        parts = []
        for plan in (old, new):
            text = plan[field]
            require(text.count(left) == 1 and (not right or text.count(right) == 1), 'Ambiguous markers')
            head, rest = text.split(left)
            if right:
                require(right in rest, 'Unordered markers')
                middle, tail = rest.split(right)
            else:
                # Protect the loop contract, camera and both sound tracks.
                suffix = re.search(r'，最终落定在|。结束时平滑|。镜头固定|, settling into the pose|\. The camera holds|\n',rest,re.I)
                require(suffix is not None, '无法确认收尾动作边界')
                middle, tail = rest[:suffix.start()], rest[suffix.start():]
            require(middle.strip() and not re.search(r'\d–\d',middle),'动作段边界不清')
            parts.append((head, middle.strip(), tail))
        require(parts[0][::2] == parts[1][::2], 'Other phrases changed')
        return parts[0][1], parts[1][1]

    prev, cur = bodies('displayPrompt', '秒：')
    before, after = bodies('modelPrompt', 's:')
    require(prev != cur and before != after, 'No bilingual change in this phrase')
    # Use the accepted Chinese wording to distinguish a real change from
    # retranslation of the same step. Do not drop ambiguous sentence pairs.
    zh = [s.strip() for s in re.split(r'[。！？]', cur) if s.strip()]
    original = [s.strip() for s in re.split(r'[。！？]', prev) if s.strip()]
    en = re.split(r'(?<=[.!?])\s+', after)
    # A whole phrase render replaces every frame between its two anchors.
    # Even unchanged counts have to be performed. Only a beat retake above
    # has the narrower time window that permits a single count as its prompt.
    counts = lambda s: re.findall(r'[（(](\d+)[）)]',s)
    labels = counts(before)
    if labels:
        require(counts(after) == labels == counts(cur) == counts(prev), '原段拍号未保留')
    elif len(zh) == len(en):
        changed = [e for i, e in enumerate(en) if i >= len(original) or original[i] != zh[i]]
        if changed:
            after = ' '.join(changed)
    require(after and not re.search(r'\n|<Picture|\[Shot|\bPicture \d', after), 'Unexpected resource or cut')
    # A very short replacement loses the previous expression when only
    # the changed body verbs survive. Carry a standalone, sustained eye
    # expression, never a whole adjacent action or an explicit facial edit.
    expression = str(cues[k-1].get('en','')).strip() if k else ''
    if (re.fullmatch(r'(?:\w+ )?(?:eyes?|gaze|eyelids?|brows?) (?:stay |remain |hold )?'
                     r'(?:narrow\w*|focus\w*|sharp\w*|soft\w*|lower\w*|squint\w*|steady)'
                     r'(?: [a-z-]+){0,6}\.?',expression,re.I) and
            not re.search(r'\b(?:and|while|before|after|then|as|when|until|beat|kick|step|turn)\b',expression,re.I) and
            not re.search(r'\b(?:eye\w*|gaze|glanc\w*|look\w*|brow\w*|face|mouth|blink\w*|smil\w*|laugh\w*|shout\w*|grin\w*|surpris\w*|express\w*)\b',cur+' '+before+' '+after,re.I) and
            not re.search(r'眼|眉|嘴|喙|目光|表情|脸|笑|怒|惊|喊',cur)):
        after += ' Keep the attitude from Picture 1 through the accent. ' + expression.rstrip('.') + '.'
    return (*map(float, cues[k]['range'].split('–')), after)


def prepare(source, original, revision, number, directory, beat=None, correction=None, anchors=None):
    old = read_json(original)
    start, end, action = local_action(old, read_json(revision), number, beat)
    if correction is not None:
        require(beat is None and re.fullmatch(r"[a-zA-Z][a-zA-Z .,;:!?'’()–-]{32,480}", correction),
                '纠正动作描述无效')
        action = correction
    duration = old['durationSeconds']
    require(1 <= duration <= 10, '原片时长或帧数与动作稿不一致')
    count = 17*math.ceil((round(duration*24)-5)/17)+5
    lo, hi = [round(t*(count-1)/duration) for t in (start, end)]
    if anchors is not None:
        # Visual inspection may narrow an approved phrase, never rewrite its clock.
        left, right = anchors
        require(beat is None and lo <= left < right <= hi and 4 <= right-left <= 72,
                '成片定位越过原动作分段')
        lo, hi = left, right
    prepare_frames(source, directory, action, count, lo, hi)


def prepare_transition(source, first, last, side, action, directory):
    # One native 22-frame shot, with two unchanged anchors. If the transfer
    # does not fit, never borrow frames from the working spin.
    with video(source) as reader:
        count = int(reader.get(cv2.CAP_PROP_FRAME_COUNT))
    require(22 <= count <= 243 and (count-5) % 17 == 0, '需要原生 H3 帧序')
    require(0 <= first < last < count and side in ('entry','exit'), '旋转保护区间无效')
    lo, hi = (first-21, first) if side == 'entry' else (last, last+21)
    require(0 <= lo < hi < count, '衔接空间不足，已保留原片')
    text = action.read_text(encoding='utf-8-sig').strip()
    require(0 < len(text) <= 2000 and not re.search(r'[\r\n]|<Picture|\[Shot|\bPicture \d', text),
            '仅支持单段衔接动作')
    prepare_frames(source, directory, text, count, lo, hi, (first, last))


def prepare_frames(source, directory, action, count, lo, hi, protected=None):
    with av.open(str(source)) as movie:
        require(len(movie.streams.video)==1,'原片必须包含一条视频轨')
        native_format(movie.streams.video[0])
    anchors = []
    with video(source) as reader:
        require(int(reader.get(cv2.CAP_PROP_FRAME_COUNT)) == count, '原片时长或帧数与动作稿不一致')
        require(0 < reader.get(cv2.CAP_PROP_FRAME_WIDTH) <= 2048 and
                0 < reader.get(cv2.CAP_PROP_FRAME_HEIGHT) <= 2048, '原片尺寸不支持局部重拍')
        require(0 <= lo < hi <= count-1 and hi-lo >= 4, '片段过短，无法单独重拍')
        for i in range(hi+1):
            frame = read_frame(reader)
            if i in (lo, hi):
                anchors.append(frame)
    seconds = (hi-lo)/24
    prompt = (
        'How the reference pictures align with the target video — Picture 1 (from Shot 1) '
        'aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) '
        f'aligns with the {seconds:.2f}-second mark of the target video.\n\n'
        'integrated_multimodal_description: [Shot 1] Continue the movement from Picture 1 to Picture 2 '
        f'with the timing of the revised phrase. {action} Carry the momentum into the exact '
        'final pose of Picture 2. Lock camera, framing, scale and background color.\n\n'
        'overall_soundscape: N/A\n\nnon_diegetic_music: N/A'
    )
    height, width = anchors[0].shape[:2]
    require(np.max(np.abs(border(anchors[0])-border(anchors[1]))) <= 8, '两端背景颜色不一致')
    images = ['start.png', 'end.png']
    job = dict(mode='fl2v', images=images, width=width, height=height, fps=24, length=hi-lo+1, prompt=prompt)
    manifest = dict(source=digest(source), frames=count, lo=lo, hi=hi, width=width, height=height)
    if protected:
        manifest['protected'] = protected
    directory.mkdir()
    for filename, frame in zip(images, anchors):
        require(cv2.imwrite(str(directory/filename), frame), 'Cannot save anchor')
    for file, value in [('shot.json', job), ('source.json', manifest)]:
        (directory/file).write_text(json.dumps(value, indent=2, ensure_ascii=False), encoding='utf8')


def border(frame):
    pixels = np.concatenate([a.reshape(-1, 3) for a in (frame[:5], frame[-5:], frame[:, :5], frame[:, -5:])])
    color = np.median(pixels, axis=0).astype('float32')
    require(np.percentile(np.abs(pixels-color), 99) < 8, '只支持边缘为纯色的原片和重拍段')
    return color


def match_flat(raw, target, frame, reference):
    old, new = border(frame), border(reference)
    require(np.max(abs(old-new)) < 32, '重拍段和原片的背景色差过大')
    distance = np.max(abs(frame.astype('float32')-old), axis=2)
    weight = np.clip((85-distance)/62, 0, 1)
    h, w = weight.shape
    half = cv2.resize(weight, (w//2, h//2), interpolation=cv2.INTER_AREA)
    def planes(pixels):
        chroma = pixels[h:].reshape(2,h//2,w//2)
        return pixels[:h], chroma[0], chroma[1]

    def edge(plane):
        return np.median(np.concatenate((plane[:2],plane[-2:])))

    result = raw.copy()
    for channel, goal, alpha in zip(planes(result), planes(target), [weight,half,half]):
        delta = edge(goal)-edge(channel)
        require(abs(delta)<=32, '重拍段和原片的背景色差过大')
        channel[:] = np.clip(channel + delta*alpha,0,255).round().astype('uint8')
    return result


def native_format(stream):
    # Re-encoding OpenCV's decoded BGR as lossless RGB matched in OpenCV but
    # changed the key in Chromium. Keep the native planes and colour metadata.
    ctx = stream.codec_context
    require(ctx.pix_fmt=='yuv420p' and stream.average_rate==24, '需要 24 FPS 的原生 H3 YUV420P 成片')
    return (ctx.color_range,ctx.colorspace,ctx.color_primaries,ctx.color_trc)


def native_frame(iterator, width, height):
    frame = next(iterator,None)
    require(frame is not None and frame.width==width and frame.height==height and
            frame.format.name=='yuv420p','原片或重拍片段的尺寸、帧数或格式不符')
    return frame.to_ndarray()


def audio_signature(path):
    """Compare encoded packet bytes and presentation times across remuxing."""
    h = hashlib.sha256()
    packets = 0
    with av.open(str(path)) as movie:
        h.update(str(len(movie.streams.audio)).encode())
        for stream in movie.streams.audio:
            h.update(stream.codec_context.name.encode())
        if movie.streams.audio:
            for p in movie.demux(audio=list(range(len(movie.streams.audio)))):
                if not p.size:
                    continue
                h.update(str((p.stream.index, p.pts*p.time_base if p.pts is not None else None,
                              p.duration*p.time_base if p.duration is not None else None, p.size)).encode())
                h.update(bytes(p))
                packets += 1
    return packets, h.digest()


def seam(a, b, before, after):
    def outline(frame):
        bg = border(frame)
        mask = np.max(np.abs(frame.astype('float32')-bg), axis=2) > 60
        require(.01 < mask.mean() < .75, '接缝处无法辨认主体')
        return bg, mask

    def change(x, y):
        return float(1 - np.count_nonzero(x & y)/np.count_nonzero(x | y))

    left, x = outline(a)
    right, y = outline(b)
    gap = float(np.max(np.abs(left-right)))
    jump = change(x, y)
    reference = change(outline(before)[1], outline(after)[1])
    require(gap <= 8, '接缝处背景跳色')
    require(jump <= min(.4, max(.20, reference*1.8)), '接缝处动作跳变过大')
    return {'colorDelta':gap,'silhouetteChange':round(jump, 4),'originalChange':round(reference, 4)}


def select_motion_frames(steps, count):
    """Subsample monotonically, preserving both seams and bounded timing."""
    n = len(steps)
    uniform = np.linspace(0, n-1, count)
    if count < 5 or n <= count:
        return np.rint(uniform).astype(int)
    # Combining two substantial frame changes creates a jump, even if they
    # cancel in the final pose. Penalize that more than skipping quiet frames.
    scale = max(.5, float(np.percentile(steps, 75)))
    states = {0: (0., [0])}
    stride = max(2, math.ceil(uniform[1]))
    for j, desired in enumerate(uniform[1:], 1):
        choices = {}
        indices = range(max(j, math.ceil(desired-2)), min(n-count+j, math.floor(desired+2))+1)
        if j in (1, count-2, count-1):
            indices = [round(desired)]
        for k in indices:
            for i, (cost, path) in states.items():
                if not i < k <= i+stride:
                    continue
                travel = steps[i+1:k+1]
                jump = (travel.sum()**2 - (travel**2).sum()) / scale**2
                score = cost + jump + .1*(k-desired)**2
                if k not in choices or choices[k][0] > score:
                    choices[k] = (score, path+[k])
        states = choices
    return np.asarray(states[n-1][1], dtype=int)


def motion_frames(render, length, count):
    steps = np.zeros(length)
    with video(render) as reader:
        for i in range(length):
            frame = cv2.resize(read_frame(reader), (128,128), interpolation=cv2.INTER_AREA)
            if i:
                delta = cv2.absdiff(frame, previous).max(axis=2).astype('int16')
                steps[i] = np.clip(delta-10, 0, 70).mean()
            previous = frame
    return select_motion_frames(steps, count)


def single_accent_frames(render, length, count, side):
    """Use excess native frames to remove one complete, unwanted lead-in.
    Keep both ends at source speed. Never drop part of the requested accent.
    """
    extra = length-count
    require(side in ('left', 'right') and extra >= 3, '没有足够的冗余帧可去除重复动作')
    frames, masks, reach = [], [], []
    with video(render) as reader:
        for _ in range(length):
            frame = cv2.resize(read_frame(reader), (160,160), interpolation=cv2.INTER_AREA)
            mask = np.max(np.abs(frame.astype('float32')-border(frame)), axis=2) > 60
            require(.01 < mask.mean() < .75, '无法辨认主体轮廓')
            x = np.nonzero(mask)[1]
            edge = x if side == 'right' else 159-x
            reach.append(np.percentile(edge,99.5))
            frames.append(frame)
            masks.append(mask)
    reach = np.asarray(reach)
    neutral = max(reach[0],reach[-1])
    threshold = neutral + max(8., .55*(reach.max()-neutral))
    # A valid deletion has one excursion on each side of the cut, a
    # matching return pose, and an intact main hit near the new midpoint.
    above = reach > threshold
    peaks = np.flatnonzero(np.diff(np.r_[False,above].astype(int)) == 1)
    candidates = []
    for i in range(1, length//2-extra):
        j = i+extra+1
        if max(reach[i],reach[j]) > neutral+3:
            continue
        if len(peaks)!=2 or not (i < peaks[0] < j < peaks[1]):
            continue
        if above[i+1:j].sum()<2 or above[j:].sum()<2:
            continue
        center = j + np.argmax(reach[j:]) - extra
        if not .3 <= center/(count-1) <= .7:
            continue
        union = masks[i]|masks[j]
        jump = np.count_nonzero(masks[i]^masks[j])/np.count_nonzero(union)
        change = cv2.absdiff(frames[i],frames[j])[union].mean()
        if jump <= .10 and change <= 16:
            candidates.append((jump+change/255,i))
    require(candidates, '无安全的单次动作切点，保留原片')
    _,i = min(candidates)
    return np.r_[0:i+1, i+extra+1:length]


def settle_index(path, lo, hi):
    """First frame that stays close to the locked endpoint on a flat background."""
    with video(path) as reader:
        require(int(reader.get(cv2.CAP_PROP_FRAME_COUNT)) == hi+1, '收势核对必须以原片末帧结束')
        reader.set(cv2.CAP_PROP_POS_FRAMES, lo)
        outlines = []
        for _ in range(lo,hi+1):
            frame = cv2.resize(read_frame(reader),(128,128),interpolation=cv2.INTER_AREA)
            mask = np.max(np.abs(frame.astype('float32')-border(frame)),axis=2)>60
            require(.01 < mask.mean() < .75, '无法可靠识别收尾轮廓，已保留原片')
            outlines.append(mask)
    for i in range(len(outlines)-2,-1,-1):
        a,b = outlines[i],outlines[-1]
        if np.count_nonzero(a & b) < .95*np.count_nonzero(a | b):
            return lo+i+1
    return lo


def join(source, directory, render, flat, preserve_motion=False, single_accent=None, motion_indices=None,
         settle_earlier=False):
    target = directory/'review.mp4'
    require(not target.exists(), 'Review already exists')
    # A late anchor mismatch must never leave a plausible review behind.
    with tempfile.TemporaryDirectory(dir=directory) as temp:
        result = Path(temp)/target.name
        metrics = encode(source, directory, render, flat, result, preserve_motion, single_accent, motion_indices)
        if settle_earlier:
            lo,hi = metrics['anchors']
            before = settle_index(source,lo,hi)
            after = settle_index(result,lo,hi)
            require(after < before,'未检测到更早落定的收势，已保留原片')
            metrics['settledFramesEarlier'] = before-after
        result.rename(target)
        return metrics


def encode(source, directory, render, flat, result, preserve_motion=False, single_accent=None, motion_indices=None):
    meta = read_json(directory/'source.json')
    require(meta['source'] == digest(source), 'Source file changed')
    lo, hi, count = meta['lo'], meta['hi'], meta['frames']
    width, height = meta['width'], meta['height']
    require(0 <= lo < hi <= count-1 and hi-lo >= 2, 'Invalid frame interval')
    if 'protected' in meta:
        first, last = meta['protected']
        require(0 <= first < last < count and hi-lo == 21 and (hi == first or lo == last),
                '衔接片段不能覆盖旋转区间')
        require(flat and not (single_accent or preserve_motion or motion_indices is not None),
                '保护旋转时必须核对接缝，不支持变速或选帧')
    # H3 returns the next legal 17n+5 frame count including both anchors.
    length = 17*math.ceil((hi-lo+1-5)/17)+5
    outputs = np.rint(np.linspace(0, length-1, hi-lo+1)).astype(int)
    expected = hashlib.sha256()
    seams = []
    changed = 0
    with av.open(str(source)) as a, av.open(str(render)) as b:
        require(a.streams.video[0].frames == count and b.streams.video[0].frames == length, 'Wrong frame count')
        if motion_indices is not None:
            require(flat and preserve_motion and single_accent is None and
                    len(motion_indices)==hi-lo+1 and all(type(v) is int for v in motion_indices) and
                    motion_indices[0]==0 and motion_indices[-1]==length-1 and
                    all(i<j for i,j in zip(motion_indices,motion_indices[1:])),
                    '局部动作采样帧越界或乱序')
            outputs = np.asarray(motion_indices)
        elif single_accent:
            require(flat and not preserve_motion, '单次发力仅用于纯色背景，不能与其他抽帧策略混用')
            outputs = single_accent_frames(render, length, hi-lo+1, single_accent)
        elif preserve_motion:
            outputs = motion_frames(render, length, hi-lo+1)
        colors = native_format(a.streams.video[0])
        require(colors==native_format(b.streams.video[0]), '原片与重拍片段的色彩空间不一致')
        meta_args = [item for k,v in zip(['-color_range','-colorspace','-color_primaries','-color_trc'],colors)
                     for item in (k,str(v))]
        input_args = meta_args.copy()
        if colors == (1,1,1,13):
            # The runtime's FFmpeg drops transfer and primaries on raw input
            # unless x264 also writes them to the bitstream.
            meta_args += ['-x264-params','colorprim=bt709:transfer=iec61966-2-1:colormatrix=bt709:range=tv']
        cmd = [imageio_ffmpeg.get_ffmpeg_exe(), '-n', '-v', 'error', '-f', 'rawvideo',
               '-s', f'{width}x{height}', '-pix_fmt', 'yuv420p', '-r', '24', *input_args, '-i', 'pipe:0',
               '-i', str(source), '-map', '0:v', '-map', '1:a?', '-c:v', 'libx264',
               '-qp', '0', '-threads', '2', *meta_args, '-c:a', 'copy', str(result)]
        original_frames, new_frames = a.decode(video=0), b.decode(video=0)
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
            pos = -1
            for i in range(count):
                raw = native_frame(original_frames,width,height)
                if lo <= i <= hi:
                    original = cv2.cvtColor(raw,cv2.COLOR_YUV2BGR_I420)
                    while pos < outputs[i-lo]:
                        candidate = native_frame(new_frames,width,height)
                        pos += 1
                    replacement = cv2.cvtColor(candidate,cv2.COLOR_YUV2BGR_I420)
                    if i in (lo, hi):
                        diff = cv2.absdiff(original, replacement).max(axis=2)
                        require(np.mean(diff > 48) < .035, 'Render does not match anchor')
                    else:
                        selected = match_flat(candidate,raw,replacement,original) if flat else candidate
                        changed += int(not np.array_equal(raw, selected))
                        raw = selected
                    frame = cv2.cvtColor(raw,cv2.COLOR_YUV2BGR_I420)
                    if flat and i in (lo+1, hi):
                        seams.append(seam(previous, frame, previous_original, original))
                    previous, previous_original = frame, original
                expected.update(raw)
                encoder.stdin.write(raw)
            encoder.stdin.close()
            require(encoder.wait() == 0, 'Encoding failed')
    actual = hashlib.sha256()
    with av.open(str(result)) as check:
        require(native_format(check.streams.video[0])==colors, '导出色彩空间发生变化')
        decoded = check.decode(video=0)
        for _ in range(count):
            actual.update(native_frame(decoded,width,height))
        require(next(decoded,None) is None and expected.digest() == actual.digest(), 'Lossless check failed')
    require(changed > 0, '指定段落没有改变')
    audio = audio_signature(source)
    require(audio == audio_signature(result),'音轨内容或时间发生变化，已保留原片')
    return {'anchors':[lo, hi], 'retained':count-(hi-lo-1), 'total':count,
            'audioPackets':audio[0],
            'changed':changed, 'seams':seams, **({'sampled':outputs.tolist()} if preserve_motion or single_accent else {})}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest='command', required=True)
    prep = commands.add_parser('prepare')
    prep.add_argument('--beat', type=int)
    prep.add_argument('--correction')
    prep.add_argument('--anchors', nargs=2, type=int)
    transition = commands.add_parser('prepare-transition')
    transition.add_argument('source', type=Path)
    transition.add_argument('first', type=int)
    transition.add_argument('last', type=int)
    transition.add_argument('side', choices=['entry','exit'])
    transition.add_argument('action', type=Path)
    transition.add_argument('directory', type=Path)
    for name in ('source', 'original', 'revision', 'number', 'directory'):
        prep.add_argument(name, type=int if name == 'number' else Path)
    splice = commands.add_parser('join')
    for name in ('source', 'directory', 'render'):
        splice.add_argument(name, type=Path)
    splice.add_argument('--match-flat', dest='flat', action='store_true')
    timing = splice.add_mutually_exclusive_group()
    timing.add_argument('--settle-earlier', action='store_true')
    timing.add_argument('--preserve-motion', action='store_true')
    timing.add_argument('--single-accent', choices=['left','right'])
    args = vars(parser.parse_args())
    run = {'prepare':prepare, 'prepare-transition':prepare_transition, 'join':join}[args.pop('command')]
    result = run(**args)
    if result:
        print(json.dumps(result))


if __name__ == '__main__':
    main()
