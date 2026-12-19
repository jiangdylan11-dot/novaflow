"""Local fl2v correction for a single subject against a uniform backdrop."""
import json
import runpy
import subprocess
import sys
from pathlib import Path

import cv2
import imageio_ffmpeg
import numpy as np

phrase = runpy.run_path(str(Path(__file__).with_name('phrase.py')))
require, video, signature = (phrase[k] for k in ('require', 'video', 'audio_signature'))


def outline(frame, size, background):
    small = cv2.resize(frame, (size, size), interpolation=cv2.INTER_AREA).astype(np.int16)
    diff = np.abs(small - small[0, 0]).max(axis=2)
    require(np.max(np.abs(small[0, 0]-background)) < 24 and
            max(diff[[0, -1]].max(), diff[:, [0, -1]].max()) <= 24,
            '背景不稳定或主体触边，无法核对原动作。')
    mask = diff >= 55
    y, x = np.where(mask)
    require(80 <= len(x)*(48/size)**2 <= 1550 and np.ptp(y) >= 7, '轮廓不清晰，无法核对原动作。')
    return (x.mean(), y.mean(), np.ptp(x)+1)


def read(path, shape, length, bg=None):
    # Use the same preview instants as the renderer. Retain only downsampled
    # silhouettes for guide selection, never a whole full-resolution movie.
    sample = {int((length-.024)*k/22) for k in range(23)}
    masks, track = [], []
    with video(path) as reader:
        for i in range(length):
            ok, frame = reader.read()
            require(ok and frame.shape[:2] == shape, '成片时长或尺寸与原片不一致。')
            if bg is None:
                bg = frame[0, 0].astype(np.int16)
            if i in sample:
                track.append(outline(frame, 48, bg))
            small = cv2.resize(frame, (96, 96), interpolation=cv2.INTER_AREA)
            mask = np.max(np.abs(small-np.median(small[:4], axis=(0, 1))), axis=2) > 60
            require(mask.any(), '未取得连续的角色轮廓。')
            masks.append(mask)
        require(not reader.read()[0], '成片帧数与原片不一致。')
    return np.array(track)-track[0], np.array(masks), bg


def compare(original, candidate, kind):
    # Match reviewAmplitude in xiaotao-media-agent.js. Additional per-side
    # check prevents a larger left swing from hiding a lost right swing.
    changed, issues = [], []
    for i, name in enumerate(('横移', '起伏', '展开')):
        x, y = original[:, i], candidate[:, i]
        noise = 2 if i == 2 else .5
        delta = np.ptp(y)-np.ptp(x)
        if abs(delta) >= max(noise, np.ptp(x)*.15):
            (changed if (delta > 0) == (kind == 'larger') else issues).append(name+('增大' if delta > 0 else '减小'))
        if i == 2 or np.ptp(x) < 1.2:
            continue
        if np.ptp(y) < noise or x@y < .70*np.linalg.norm(x)*np.linalg.norm(y):
            issues.append(name+'节奏或方向偏移')
        for sign in (-1, 1):
            a, b = (x*sign).max(), (y*sign).max()
            if a >= 1 and ((kind == 'larger' and b < a*.75) or (kind == 'smaller' and b > a*1.25)):
                issues.append(name+'单侧幅度反向变化')
    if issues:
        return False, '、'.join(issues)
    if not changed:
        return False, '没有测到明确的幅度变化'
    return True, '、'.join(changed)


def turns(points, count):
    """Keep the bends lost by uniform sampling, including rapid reversals."""
    n = len(points)
    anchors = [0, n-1]
    for _ in range(count):
        times = np.arange(n)
        linear = np.column_stack([np.interp(times, anchors, axis[anchors]) for axis in points.T])
        distance = abs(times[:, None]-anchors).min(axis=1)
        # Cover quiet intervals too. Never select two adjacent video frames.
        score = np.linalg.norm(points-linear, axis=1) + .05*distance
        score[distance < 3] = -1
        if score.max() < 0:
            break
        anchors.append(int(score.argmax()))
        anchors.sort()
    return anchors[1:-1]


def choose(masks, kind):
    """Match nearby poses by silhouette and offset. No retiming or image warps."""
    def measure(mask):
        y, x = np.where(mask)
        return (x.mean(), y.mean(), np.ptp(x)*.18, np.ptp(y)*.18)

    points = np.array([[measure(m) for m in clip] for clip in masks])
    rel = points-points[:, :1]
    n = len(masks[0])
    scale = .63 if kind == 'smaller' else 1.45
    axis_span = np.ptp(rel[:, :, :2], axis=1)
    dominant = np.argmax(axis_span[0])
    # If both available takes overshoot, favour a smaller excursion from
    # the same phase instead of copying the source peak unchanged.
    overshoot = scale < 1 and axis_span[1, dominant] > axis_span[0, dominant]
    peak = np.abs(rel[0, :, :2]).max()
    # Leave space around extremes to expand, anchor the transfers instead.
    chosen = {}
    # Keep transfer spacing near a quarter second at 24 fps, even for a
    # longer performance. Cap the number of full-resolution VAE guides.
    step = max(6, (n-3)//16)
    adaptive = n > 56 and scale < 1
    instants = turns(rel[0], min(16, n//6)) if adaptive else range(step, n-3, step)
    for i in instants:
        if scale > 1 and max(abs(rel[0, i, :2])) > peak*.62:
            # The first render can exaggerate one excursion and suppress
            # its return. Protect the missing side instead of freeing both.
            axis = np.argmax(abs(rel[0, i, :2]))
            if rel[1, i, axis]/rel[0, i, axis] >= 1:
                continue

        def score(pair):
            k, j = pair
            delta = rel[k, j]-scale*rel[0, i]
            if adaptive:
                # A nearby pose can reverse a fast hit. Keep both the side
                # and the up/down phase of each selected change of direction.
                if (rel[0, i, :2]*rel[k, j, :2] < -.08).any():
                    return float('inf')
            if overshoot:
                delta[dominant] = 3*(rel[k, j, dominant]-.50*rel[0, i, dominant])
            a, b = masks[0, i], masks[k, j]
            overlap = (a & b).sum()/(a | b).sum()
            return delta@delta + .055*(i-j)**2 + 1.5*(1-overlap) + 16*max(0, .72-overlap)

        candidates = [(k, j) for k in (0, 1) for j in range(max(1, i-3), min(i+4, n-1))]
        if adaptive:
            candidates = [(k, j) for k, j in candidates if abs(i-j) <= 1]
        chosen[i] = min(candidates, key=score)
        if len(chosen) == 16:
            break
    return chosen


def check(source, work, kind, width, height, length, stage):
    shape = (height, width)
    original, before, bg = read(source, shape, length)
    require(np.ptp(original[:, :2], axis=0).max() >= 1.2, '原片运动范围过小，无法可靠核对节奏。')
    if stage == 'source':
        return {'ready': True}
    render = work/(stage+'.mp4')
    track, after, _ = read(render, shape, length, bg)
    passed, reason = compare(original, track, kind)
    if not passed and stage == 'candidate':
        selected = choose(np.stack((before, after)), kind)
        for k, file in enumerate((source, render)):
            with video(file) as reader:
                for j in range(length):
                    frame = phrase['read_frame'](reader)
                    for i, origin in selected.items():
                        if origin == (k, j):
                            require(cv2.imwrite(str(work/f'{i}.png'), frame), '参考姿态保存失败。')
        return {'reason': reason, 'frames': list(selected), 'origins': selected}
    if not passed:
        return {'accepted': False, 'reason': '自动纠正后仍未通过。'+reason}
    output = work/'verified.mp4'
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-nostdin', '-n',
                    '-i', str(render), '-i', str(source), '-map', '0:v:0', '-map', '1:a?',
                    '-c', 'copy', str(output)], check=True, timeout=45)
    audio = signature(source)
    require(audio == signature(output), '原声或音轨时间发生变化。')
    return {'accepted': True, 'metrics': {'measured': reason, 'audioPackets': audio[0]}}


if __name__ == '__main__':
    cv2.setNumThreads(1)
    src, folder, direction, w, h, count, attempt = sys.argv[1:]
    print(json.dumps(check(Path(src), Path(folder), direction, int(w), int(h), int(count), attempt)))
