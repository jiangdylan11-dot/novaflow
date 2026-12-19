"""Local review tool for a drifting, already inverted headspin on a flat key.

Usage: python h3-headspin-pivot.py SOURCE.mp4 PLAN.json REVIEW.mp4
Takes native H3 footage. Rigid registration cannot repair a wrong support,
missing turn or malformed anatomy. Review the result before selecting it.
"""
import argparse
import hashlib
import json
import runpy
import subprocess
import tempfile
from pathlib import Path

import av
import cv2
import imageio_ffmpeg
import numpy as np

spin = runpy.run_path(str(Path(__file__).resolve().parents[1]/'worker/src/h3/spin_transition.py'))
video = spin['phrase']
require = video['require']


def interval(source):
    rows, crops = zip(*spin['observe'](source, track_crown=True))
    height, elevation, level, pivot = np.asarray(rows).T
    inverted = (height > .72) & (level > .82) & (elevation > .39)
    ids = np.flatnonzero(np.convolve(inverted, np.ones(3), 'same') >= 2)
    runs = [r for r in np.split(ids, np.flatnonzero(np.diff(ids) > 2)+1) if len(r) >= 16]
    require(len(runs) == 1, '没有唯一可辨的倒置头转')
    start, stop = map(int, runs[0][[0,-1]])
    require(start > 1 and stop+1 < len(rows), '缺少起手或落地参照')
    section = slice(start, stop+1)
    positions = pivot[section]
    require(np.isfinite(positions).mean() >= .85, '头顶位置不清')
    require(np.ptp(np.nanpercentile(positions, [10, 90])) > .18, '没有明显横向漂移')
    require(spin['recurrence'](np.asarray(crops[section], dtype='float32')), '无法确认连续回转')
    return start, stop


def silhouette(frame):
    bg = video['border'](frame)
    mask = (np.max(np.abs(frame.astype('float32')-bg), axis=2) > 58).astype('uint8')
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
    require(n > 1, '主体不可见')
    idx = 1+stats[1:,4].argmax()
    # Match the worker's subject test. Rapid movement can separate a foot
    # from the main contour for a frame. Apply the transform to all pixels.
    require(stats[idx,4] >= .86*mask.sum(), '主体轮廓不连续或背景不干净')
    y, x = np.where(labels == idx)
    require(np.ptp(y) > 0, '主体过小')
    return x, y


def geometry(frame):
    x, y = silhouette(frame)
    h = np.ptp(y)
    level = (y.max()-y)/h
    # A wide footprint at either edge belongs to the push or the catch.
    span = np.ptp(x[level < .045])/h
    cap = level < .14
    trunk = (level > .37) & (level < .76)
    cx, cy = np.median(x[cap]), np.median(y[cap])
    dx, dy = np.median(x[trunk])-cx, cy-np.median(y[trunk])
    angle = .94*np.degrees(np.arctan2(dx, dy))
    matrix = cv2.getRotationMatrix2D((float(cx), float(cy)), float(angle), 1.)
    rx, ry = matrix[:,:2] @ np.array([x,y]) + matrix[:,2:]
    ground = np.percentile(ry, 99.98)
    contact = np.median(rx[ry > ground-h*.024])
    return span, np.median(x), matrix, angle, contact, ground, rx.min(), rx.max(), ry.min()


def transforms(source):
    a, b = interval(source)
    data, floor = {}, []
    with video['video'](source) as reader:
        for i in range(b+2):
            frame = video['read_frame'](reader)
            if i < 4:
                floor.append(silhouette(frame)[1].max())
            if i >= a-1:
                data[i] = geometry(frame)
    while a < b and data[a][0] > .45:
        a += 1
    while a < b and data[b][0] > .45:
        b -= 1
    require(b-a >= 14, '双手尚未离地或旋转太短')
    poses = [data[i] for i in range(a,b+1)]
    require(sum(row[0] > .45 for row in poses) <= .1*len(poses), '无法排除手撑绕行')
    # Balance the observed pivot with the body centres at the two joins.
    target = .5*np.median([p[4] for p in poses]) + .25*(data[a-1][1]+data[b+1][1])
    result = {}
    for i, (_, _, matrix, angle, x, y, left, right, top) in enumerate(poses, a):
        tx, ty = target-x, np.median(floor)-y
        require(abs(angle) < 36 and left+tx > 6 and right+tx < frame.shape[1]-6 and
                top+ty > 6 and np.median(floor) < frame.shape[0]-6, '倾角过大或可能裁切')
        matrix[:,2] += [tx,ty]
        result[i] = matrix
    return result


def register(raw, matrix):
    h, w = raw.shape[0]*2//3, raw.shape[1]
    u, v = raw[h:].reshape(2,h//2,w//2)
    # Keep native luma and subsampled chroma. No RGB round trip or scaling.
    for plane in (raw[:h], u, v):
        mat = matrix.copy()
        if plane.shape[1] != w:
            mat[:,2] = (mat[:,2] + mat[:,:2] @ [0.,.5] - [0.,.5])*.5
        plane[:] = cv2.warpAffine(plane, mat, plane.shape[::-1], flags=cv2.INTER_CUBIC,
                                  borderValue=float(np.median(plane[:4])))


def audio(path):
    with av.open(str(path)) as f:
        return [(p.pts*p.time_base, hashlib.sha256(bytes(p)).digest())
                for p in f.demux(audio=0) if p.size] if f.streams.audio else []


def check_contact(source, candidate, moves):
    """Measure registration separately from detecting the original turn."""
    start, stop = min(moves), max(moves)
    contact = []
    with video['video'](source) as original, video['video'](candidate) as fixed:
        for i in range(stop+2):
            before, after = video['read_frame'](original), video['read_frame'](fixed)
            if i < start-1:
                continue
            if i in moves:
                x, y = silhouette(after)
                # Inspect a thinner strip than the one used to fit the pivot.
                contact.append((np.median(x[y > y.max()-.012*np.ptp(y)]), y.max()))
            masks = [np.max(abs(f.astype('float32')-video['border'](f)),axis=2) > 60
                     for f in (before,after)]
            if i in (start, stop+1):
                # The original fast turn may itself have very low overlap.
                # Reject a registration that makes either join discontinuous.
                old, new = [np.count_nonzero(a & b)/np.count_nonzero(a | b)
                            for a,b in zip(previous,masks)]
                require(new >= old-.01, '支点校正使动作衔接变差')
            previous = masks
    require(np.ptp(contact, axis=0).max() <= .035*np.ptp(y), '校正后接地点仍不稳定')


def render(source, dest, moves):
    require(not dest.exists(), '目标文件已存在')
    expected = []
    with av.open(str(source)) as f:
        stream = f.streams.video[0]
        w,h = stream.width,stream.height
        require(video['native_format'](stream) == (1,1,1,13), '仅支持原生 H3 色彩格式')
        meta = ['-color_range','1','-colorspace','1','-color_primaries','1','-color_trc','13']
        cmd = [imageio_ffmpeg.get_ffmpeg_exe(), '-n','-v','error','-f','rawvideo','-s',f'{w}x{h}',
               '-pix_fmt','yuv420p','-r','24',*meta,'-i','pipe:0','-i',str(source),
               '-map','0:v','-map','1:a?','-c:v','libx264','-qp','0','-threads','3',*meta,
               '-x264-params','colorprim=bt709:transfer=iec61966-2-1:colormatrix=bt709:range=tv',
               '-c:a','copy','-movflags','+faststart',str(dest)]
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as enc:
            for i, frame in enumerate(f.decode(video=0)):
                raw = frame.to_ndarray().copy()
                if i in moves:
                    register(raw, moves[i])
                expected.append((frame.pts*frame.time_base, hashlib.sha256(raw).digest()))
                enc.stdin.write(raw)
            enc.stdin.close()
            require(enc.wait() == 0, '视频编码失败')
    with av.open(str(dest)) as f:
        actual = [(frame.pts*frame.time_base, hashlib.sha256(frame.to_ndarray()).digest())
                  for frame in f.decode(video=0)]
    require(expected == actual and audio(source) == audio(dest), '画面、时间戳或原声校验失败')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('source', 'plan', 'output'):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    require(not args.output.exists() and args.output.suffix.lower()=='.mp4', '请指定新的 MP4 路径')
    require(spin['technique'](video['read_json'](args.plan)) == 'head', '仅适用头转')
    moves = transforms(args.source)
    with tempfile.TemporaryDirectory(dir=args.output.parent) as tmp:
        candidate = Path(tmp)/'candidate.mp4'
        render(args.source, candidate, moves)
        check_contact(args.source, candidate, moves)
        with args.output.open('xb') as out:
            out.write(candidate.read_bytes())
    print(json.dumps(dict(first=min(moves), last=max(moves), frames=len(moves))))


if __name__ == '__main__':
    main()
