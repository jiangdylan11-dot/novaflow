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


def read(path, shape, length, bg=None, previews=None):
    # Use the renderer's sample times. Retain only thumbnails and silhouettes.
    h, w = shape
    size = (max(1, round(192*w/max(shape))), max(1, round(192*h/max(shape))))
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
            if previews is not None:
                preview = cv2.resize(frame, size, interpolation=cv2.INTER_AREA)
                previews.append(cv2.cvtColor(preview, cv2.COLOR_BGR2GRAY))
            small = cv2.resize(frame, (96, 96), interpolation=cv2.INTER_AREA)
            mask = np.max(np.abs(small-np.median(small[:4], axis=(0, 1))), axis=2) > 60
            require(mask.any(), '未取得连续的角色轮廓。')
            masks.append(mask)
        require(not reader.read()[0], '成片帧数与原片不一致。')
    return np.array(track)-track[0], np.array(masks), bg


def compare(original, candidate, kind, *, quiet=None, dense=None):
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
    if quiet is not None:
        return review_quiet(*quiet, kind)
    span = np.ptp(original[:, :2], axis=0)
    primary = int(np.argmax(span))
    if span[primary] >= max(1.5, 1.5*span[1-primary]):
        label = ('横移', '起伏')[primary]
        if not any(change.startswith(label) for change in changed):
            # A real reduction may be smaller than half a 48px sample.
            # Require agreement over the complete motion on both scales.
            if (dense is not None and kind == 'smaller' and
                    np.ptp(candidate[:, primary]) <= .85*span[primary]):
                return review_quiet(*dense, kind, required_axis=primary)
            return False, '原片主要动作的'+label+'没有明显变化'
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


def landmarks(masks):
    """Offsets in image space. The two lower tracks are not joint IDs."""
    y, x = np.where(masks[0, 0])
    floor = y.max()
    band = np.where(masks[0, 0, floor-round(np.ptp(y)*.12):])[1]
    center = round((band.min()+band.max())/2)

    def measure(frame):
        yy, xx = np.where(frame)

        def lower(side):
            sy, sx = np.where(side)
            if not len(sy):
                return (yy.max(), 0)
            bottom = sy.max()
            return (bottom, sx[sy >= bottom-2].mean())

        return (xx.mean(), yy.mean(), np.ptp(xx), yy.min(),
                *lower(frame[:, :center]), *lower(frame[:, center:]))

    points = np.array([[measure(frame) for frame in clip] for clip in masks])
    return points-points[:, :1]


def review_motion(ref, candidate, kind):
    """Reject drift hidden by global projection or sparse preview samples."""
    issues = []
    for axis, name in ((0, '横移'), (1, '起伏'), (2, '展开'), (3, '顶部')):
        x, y = ref[:, axis], candidate[:, axis]
        if np.ptp(x) < (2.4 if axis < 2 else 5):
            continue
        a, b = x-x.mean(), y-y.mean()
        norm = np.linalg.norm(a)*np.linalg.norm(b)
        if not norm or a@b/norm < .70:
            issues.append(name+'的连续节奏偏移')
        elif kind == 'smaller' and np.std(b) > 1.15*np.std(a):
            issues.append(name+'的整体摆幅反增')

    # Short local rises on one side of the bottom contour. The other
    # side must stay down. Ignore shared bobs, noisy edges and still poses.
    def accents(points, side, other):
        offset = points[:, side]-points[:, other]
        baseline = np.median(offset)
        return np.maximum(0., baseline-offset)

    for axis, other, label in ((4, 6, '左'), (6, 4, '右')):
        a, b = accents(ref, axis, other), accents(candidate, axis, other)
        for source, target, status in ((a, b, '缺少'), (b, a, '新增')):
            # A one-pixel excursion can result from mask quantization.
            for i in np.flatnonzero(source >= 2):
                if max(source[max(0, i-1)], source[min(len(a)-1, i+1)]) < 1:
                    continue
                if target[max(0, i-2):i+3].max() < max(1., source[i]*.4):
                    issues.append(f'{status}画面{label}下方第{i+1}帧附近的动作')
                    break
    return issues


def lost_detail(before, after, mask):
    """Check for sustained loss of interior patterns, allowing the subject to move.

    The silhouette alone cannot distinguish two blinks from one long closure.
    Only count detail that remained visible in the source during the same window.
    """
    window = 10
    if len(before) < window:
        return False
    h, w = before[0].shape
    inside = cv2.resize(mask.astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST)
    patches = []
    for y in range(0, h-10, 5):
        for x in range(0, w-10, 5):
            if inside[y:y+11, x:x+11].all():
                contrast = before[0][y:y+11, x:x+11].std()
                if contrast > 32:
                    patches.append((contrast, y, x))
    missing = np.zeros(len(before)-window+1, dtype=int)
    for _, y, x in sorted(patches, reverse=True)[:64]:
        template = before[0][y:y+11, x:x+11]

        def similarity(clip):
            scores = [cv2.matchTemplate(frame[max(0, y-20):y+31, max(0, x-20):x+31],
                                         template, cv2.TM_CCOEFF_NORMED).max() for frame in clip]
            return np.convolve(scores, np.ones(window)/window, mode='valid')

        old, new = similarity(before), similarity(after)
        missing += (old > .70) & (new < .60) & (old-new > .18)
        if missing.max() >= 2:
            return True
    return False


def grounded_sway(points):
    """Direction of a single held lean that returns over the same support."""
    xy = points[:, :2]
    if (len(points) > 56 or np.ptp(xy[:, 0]) < 2 or
            np.ptp(xy[:, 1]) >= 1.5*np.ptp(xy[:, 0]) or
            np.ptp(points[:, 4::2], axis=0).max() >= 2 or
            np.ptp(points[:, 5::2], axis=0).max() > 2):
        return None
    far = xy[np.argmax(np.linalg.norm(xy, axis=1))]
    direction = far/np.linalg.norm(far)
    path = xy@direction
    peak = path.max()
    crest = np.flatnonzero(path >= .75*peak)
    if (len(crest) < max(5, len(points)//4) or np.max(np.diff(crest), initial=0) > 2 or
            np.min(path) < -.2*peak or abs(path[-1]) > .2*peak or
            np.linalg.norm(xy-path[:, None]*direction, axis=1).max() > .3*peak):
        return None
    return direction


def compact_poses(masks, direction=None):
    """Borrow only matching poses. The original frame is always eligible.

    Feature order is x/y centre, width, top, then bottom and horizontal
    location on each side. Encourage a smaller gesture without making
    the supporting extremities follow the torso toward the centre.
    """
    rel = landmarks(masks)
    weights = np.array([2.1, 1.4, .46, .49, .9, .32, .9, .49])
    n = len(masks[0])
    instants = turns(rel[0]*[1., 1., .19, .32, .9, .4, .9, .4], min(24, n//4))
    chosen = {}
    # At a held extreme all frames within three frames may be equally
    # deep. For a single grounded rise/dip, search its own incoming or
    # outgoing slope for a smaller pose. Keep the guide's time unchanged.
    axis = np.array([0., 1.]) if direction is None else direction
    perpendicular = np.array([axis[1], -axis[0]])
    path = rel[0, :, :2]@axis
    small = n <= 56 and np.linalg.norm(rel[0, :, :2], axis=1).max() < 2
    peak = np.max(abs(path))
    excursion = path*np.sign(path[np.argmax(abs(path))])
    crest = np.flatnonzero(excursion >= peak*.75)
    single = direction is not None or (n <= 56 and peak >= 2 and np.ptp(path) >= 1.5*np.ptp(rel[0, :, 0])
              and np.min(excursion) > -.6*peak and np.max(np.diff(crest), initial=0) <= 2
              and len(crest) >= 5 and quiet_track(masks[0]) is not None)
    # With a long, one-way plateau a nearby pose can be almost as deep as
    # the original. Search farther along the same slope, keeping the time
    # of the guide and the original support. Leave countermovements alone.
    sustained = single and len(crest) >= n//4 and excursion.min() > -.2*peak
    for i in instants:
        held = single and excursion[i] >= peak*.7
        goal = rel[0, i]*[.37, .46, .39, .5, .85, .64, .85, .64]

        def score(pair):
            k, j = pair
            d = rel[k, j]
            if not held and np.any(d[:2]*rel[0, i, :2] < -.08):
                return float('inf')
            if np.any((rel[0, i, 4::2] <= -2) & (d[4::2] > -2)):
                return float('inf')
            a, b = masks[0, i], masks[k, j]
            overlap = (a & b).sum()/(a | b).sum()
            delta = (d-goal)*weights
            if np.any(abs(d[5::2]-rel[0, i, 5::2]) > 2):
                return float('inf')
            if d[3]*rel[0, i, 3] < -2 or (not held and d[2]*rel[0, i, 2] < -2):
                return float('inf')
            # Keep the same extremity by requiring similar lower contour
            # and body profile if we borrow from a repeated pose.
            if held:
                incoming = i <= (crest[0]+crest[-1])/2
                reach, limit = (n//3, .55) if sustained else (n//5, .70)
                # A lean can change the face and silhouette independently.
                # Never stretch a transient pose across the middle of the hold.
                if direction is not None:
                    reach, limit = 4, .50
                extent = d[:2]@axis
                if abs(i-j) > reach or not (.24 <= extent/path[i] <= limit):
                    return float('inf')
                if (j > i if incoming else j < i) or np.min(excursion[min(i,j):max(i,j)+1]) < .1*peak:
                    return float('inf')
                drift = (d[:2]-rel[0, i, :2])@perpendicular
                # Lateral travel also lowers the raw silhouette overlap.
                min_overlap = .65 if direction is not None else .70
                if overlap < min_overlap or abs(drift) > 1.5 or abs(d[2]-rel[0, i, 2]) > 5:
                    return float('inf')
                target, distance = (.40, .004) if sustained else (.48, .012)
                return delta@delta + 9*(extent-target*path[i])**2 + distance*(i-j)**2 + 2*(1-overlap)
            if np.any((rel[0, i, 4::2] > -2) & (d[4::2] < -2)):
                return float('inf')
            if small and abs(i-j) <= 4:
                # A shallower nod must not introduce a larger lean, or vice versa.
                # Half a silhouette cell allows for sampling noise at rest.
                if overlap < .70 or np.any(abs(d[:2]) > np.maximum(.5, abs(rel[0, i, :2])*.85)):
                    return float('inf')
                return delta@delta + .02*(i-j)**2 + 2*(1-overlap)
            if abs(i-j) > 3:
                if n <= 56:
                    return float('inf')
                if k != 0 or overlap < .74 or abs(j-i) < 8 or abs(d[3]-rel[0, i, 3]) > 1:
                    return float('inf')
                # A still pose is ambiguous. Check momentum into and out of
                # the hit, and keep lifts in their original support interval.
                if np.min(rel[0, i-2:i+3, 4::2]) <= -2 or j < 3 or j+3 >= n:
                    return float('inf')
                for offset in (-3, 3):
                    v = rel[0, i+offset, :2]-rel[0, i, :2]
                    u = rel[k, j+offset, :2]-d[:2]
                    if np.linalg.norm(v) > .8 and u@v <= 0:
                        return float('inf')
            if overlap < .68:
                return float('inf')
            return delta@delta + min(.04*(i-j)**2, .7) + 3*(1-overlap) + 16*max(0, .78-overlap)

        best = min(((k, j) for k in (0, 1) for j in range(1, n-1)), key=score)
        if (held or small) and (not np.isfinite(score(best)) or best in chosen.values()):
            continue
        if n <= 56:
            # During a plateau both clips may be at full extension. Pinning
            # those frames reproduces the very excursion we need to reduce.
            # Let H3 connect the last compact pose to the next one instead.
            old = rel[0, i, :2]
            if old@old >= 4 and rel[best][:2]@old >= .85*(old@old):
                continue
        chosen[i] = best
    return chosen


def choose(masks, kind):
    """Match nearby poses by silhouette and offset. No retiming or image warps."""
    if len(masks[0]) > 56 and kind == 'smaller':
        return compact_poses(masks)
    # A fixed step can miss an entire dip and constrain the following rise.
    # Use the reversals of the upper outline for a grounded, short gesture.
    direction = grounded_sway(landmarks(masks[:1])[0]) if kind == 'smaller' else None
    if kind == 'smaller' and (direction is not None or quiet_track(masks[0]) is not None):
        compact = compact_poses(masks, direction)
        if len(compact) >= 3:
            return compact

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
    for i in range(step, n-3, step):
        if scale > 1 and max(abs(rel[0, i, :2])) > peak*.62:
            # The first render can exaggerate one excursion and suppress
            # its return. Protect the missing side instead of freeing both.
            axis = np.argmax(abs(rel[0, i, :2]))
            if rel[1, i, axis]/rel[0, i, axis] >= 1:
                continue

        def score(pair):
            k, j = pair
            delta = rel[k, j]-scale*rel[0, i]
            if overshoot:
                delta[dominant] = 3*(rel[k, j, dominant]-.50*rel[0, i, dominant])
            a, b = masks[0, i], masks[k, j]
            overlap = (a & b).sum()/(a | b).sum()
            return delta@delta + .055*(i-j)**2 + 1.5*(1-overlap) + 16*max(0, .72-overlap)

        candidates = [(k, j) for k in (0, 1) for j in range(max(1, i-3), min(i+4, n-1))]
        chosen[i] = min(candidates, key=score)
        if len(chosen) == 16:
            break
    return chosen


def quiet_track(masks, *, reduced=False):
    """Measure subtle movement against a stable base at native frame times.

    A small nod can move the upper outline while the centroid barely
    moves. Reject isolated edge flicker and large shifts of the lower edge.
    """
    track = []
    for mask in masks:
        y, x = np.where(mask)
        track.append((x.mean(), y.mean(), np.ptp(x), np.percentile(y, 2), y.max()))
    series = np.array(track)
    if np.ptp(series[:, 4]) > 2:
        return None
    smooth = np.median(np.lib.stride_tricks.sliding_window_view(series, 3, axis=0), axis=-1)
    floor = .5 if reduced else 1.
    if np.ptp(smooth[:, 3]) < 4*floor or np.ptp(smooth[:, :2], axis=0).max() < 1.5*floor:
        return None
    return smooth - smooth[0]


def review_quiet(detail, candidate, kind, *, required_axis=None):
    """Compare the outline and body motion when sparse centre samples are inconclusive."""
    if candidate is None:
        return False, '无法确认原有支撑和起伏'
    gains = []
    for axis in (0, 1, 3):
        x, y = detail[:, axis], candidate[:, axis]
        if np.ptp(x) < 1.5:
            continue
        a, b = x-x.mean(), y-y.mean()
        if a@b <= .70*np.linalg.norm(a)*np.linalg.norm(b):
            return False, '小幅动作的方向或时机改变'
        gain = np.linalg.norm(b)/np.linalg.norm(a)
        if kind == 'smaller':
            if gain < .25 or gain > 1.15:
                return False, '小幅动作消失或反向放大'
            if gain <= .85 and np.ptp(y) <= .85*np.ptp(x):
                gains.append(axis)
            continue
        if gain < .85:
            return False, '小幅动作收缩'
        # Require a sustained gain as well as a larger range. A single
        # higher tip, a wider elbow or a shift of origin cannot pass alone.
        if gain >= 1.20 and np.ptp(y) >= 1.20*np.ptp(x):
            gains.append(axis)
    if 3 in gains and len(gains) >= 2 and (required_axis is None or required_axis in gains):
        return True, '上缘起伏和身体摆幅同步' + ('减小' if kind == 'smaller' else '增大')
    return False, '没有测到明确的幅度变化'


def check(source, work, kind, width, height, length, stage):
    shape = (height, width)
    previews = [] if length <= 56 and kind == 'smaller' and stage != 'source' else None
    original, before, bg = read(source, shape, length, previews=previews)
    subtle = np.ptp(original[:, :2], axis=0).max() < 1.2
    detail = quiet_track(before) if length <= 56 and (subtle or kind == 'smaller') else None
    if subtle:
        require(detail is not None, '原片运动范围过小，无法可靠核对节奏。')
    if stage == 'source':
        return {'ready': True}
    render = work/(stage+'.mp4')
    revised = [] if previews and grounded_sway(landmarks(before[None])[0]) is not None else None
    track, after, _ = read(render, shape, length, bg, revised)
    dense = (detail, quiet_track(after, reduced=kind == 'smaller')) if detail is not None else None
    passed, reason = compare(original, track, kind, quiet=dense if subtle else None, dense=dense)
    if length > 56 or revised or (dense is not None and kind == 'smaller'):
        issues = review_motion(*landmarks(np.stack((before, after))), kind)
        if issues:
            passed, reason = False, '、'.join(issues)
    if passed and revised and lost_detail(previews, revised, before[0]):
        passed, reason = False, '原片中持续可见的局部细节丢失'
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
    return deliver(render, source, work, reason)


def deliver(render, source, work, reason):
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
    source, work = Path(src), Path(folder)
    if attempt in ('validate', 'deliver'):
        # A lack of measurable body travel is not a file error. Expressions
        # and small prop movements can occur inside a stationary silhouette.
        clip = source if attempt == 'validate' else work/'candidate.mp4'
        with video(clip) as reader:
            for _ in range(int(count)):
                ok, frame = reader.read()
                require(ok and frame.shape[:2] == (int(h), int(w)), '视频帧数或尺寸与任务不符。')
            require(not reader.read()[0], '视频帧数与任务不符。')
        result = {'ready': True} if attempt == 'validate' else deliver(clip, source, work, '已保留原声')
    else:
        result = check(source, work, direction, int(w), int(h), int(count), attempt)
    print(json.dumps(result))
