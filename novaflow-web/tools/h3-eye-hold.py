"""Offline evaluation of an eye hold against existing H3 frames.

The visual reviewer supplies a box on the opening foreground (0..100) and
classifies a sequence of frames. Only use for a short blink in a single frontal take.
Never infer a different gaze from a box or publish this diagnostic as a retake.
"""
import argparse
import hashlib
import json
import os
import runpy
import subprocess
import tempfile
from pathlib import Path

import av
import cv2
import imageio_ffmpeg
import numpy as np

media = runpy.run_path(str(Path(__file__).resolve().parents[1]/'worker/src/h3/phrase.py'))
require = media['require']


def blink_window(selection):
    """Bracket one contiguous gap with confirmed open eyes, or decline."""
    require(isinstance(selection, dict), '缺少时间定位')
    issue, usable = (selection.get(key) for key in ('issue', 'usable'))
    require(isinstance(issue, list) and issue and isinstance(usable, list) and
            all(type(f) is int and f in range(0, 32, 2) for f in issue+usable) and
            len(set(issue+usable)) == len(issue+usable), '取样帧缺失、重复或越界')
    lo, hi = min(issue)-2, max(issue)+2
    require(0 in usable and lo in usable and hi in usable and
            sorted(issue) == list(range(lo+2, hi, 2)) and hi-lo <= 12,
            '需要可用的开场姿态和一次有明确前后边界的短暂闭眼')
    return lo, hi


def region(image, observation):
    require(isinstance(observation, dict), '缺少眼部位置')
    box = np.asarray(observation.get('box'), dtype=float)
    eyes = np.asarray([observation.get('left'), observation.get('right')], dtype=float)
    require(box.shape == (4,) and eyes.shape == (2, 2) and np.all((box > 0) & (box < 100)), '眼部坐标无效')
    left, top, right, bottom = box
    require(left < eyes[0, 0] < eyes[1, 0] < right and
            np.all((eyes[:, 1] > top) & (eyes[:, 1] < bottom)) and
            6 < right-left <= 45 and 2 < bottom-top <= 18, '两只眼睛未落在合理区域')
    y, x = np.where(np.max(abs(image.astype('float32')-media['border'](image)), axis=2) > 60)
    require(x.size > 100, '不能定位角色')
    w, h = np.ptp(x)+1, np.ptp(y)+1
    bounds = box*[w, h, w, h]/100 + [x.min(), y.min(), x.min(), y.min()]
    require(bounds[2]-bounds[0] >= 18 and bounds[3]-bounds[1] >= 8, '眼部太小')
    return bounds


def advance(prev, gray, mask, matrix):
    h, w = gray.shape
    zone = cv2.warpAffine(mask, matrix[:2], (w,h), flags=cv2.INTER_NEAREST)
    pts = cv2.goodFeaturesToTrack(prev, 140, .002, 3, mask=zone)
    require(pts is not None and len(pts) >= 6, '眼周纹理不足')
    args = dict(winSize=(13,13), maxLevel=3)
    nxt, status, _ = cv2.calcOpticalFlowPyrLK(prev, gray, pts, None, **args)
    back, reverse, _ = cv2.calcOpticalFlowPyrLK(gray, prev, nxt, None, **args)
    ok = (status & reverse).ravel().astype(bool) & (np.linalg.norm((back-pts)[:,0],axis=1) < 1.4)
    require(ok.sum() >= 6, '眼周运动无法跟踪')
    step, good = cv2.estimateAffinePartial2D(pts[ok], nxt[ok], ransacReprojThreshold=2)
    require(step is not None and good.sum() >= max(5, ok.sum()*.50), '眼周运动不一致')
    pose = np.vstack([step,[0,0,1]]) @ matrix
    require(.83 <= np.linalg.norm(pose[:2,0]) <= 1.18 and abs(pose[0,1]) <= .38, '头部变化超出可修范围')
    return pose


def restore(source, target, observation, lo, hi):
    require(type(lo) is int and type(hi) is int and 0 <= lo < hi <= 36 and 3 <= hi-lo <= 12,
            '仅支持开场附近有前后锚点的短暂闭眼')
    require(not target.exists(), '不能覆盖已有文件')
    with tempfile.TemporaryDirectory(dir=target.parent) as folder:
        verified = Path(folder)/'verified.mp4'
        metrics = _render(source, verified, observation, lo, hi)
        os.link(verified, target)
        return metrics


def _render(source, target, observation, lo, hi):
    with av.open(str(source)) as movie:
        stream = movie.streams.video[0]
        require(stream.average_rate == 24, '只支持 24 帧原片')
        colors = media['native_format'](stream)
        width, height, count = stream.width, stream.height, stream.frames
        require(hi < count and width*height <= 2048*1152, '片段越界')
        lines = [str(v) for v in colors]
        args = [arg for k,v in zip(['-color_range','-colorspace','-color_primaries','-color_trc'],lines)
                for arg in (k,v)]
        cmd = [imageio_ffmpeg.get_ffmpeg_exe(),'-n','-v','error','-f','rawvideo','-s',f'{width}x{height}',
               '-pix_fmt','yuv420p','-r','24',*args,'-i','pipe:0','-i',str(source),'-map','0:v:0',
               '-map','1:a?','-c:v','libx264','-threads','2','-qp','0',*args,'-c:a','copy',str(target)]
        expected = hashlib.sha256()
        changed = 0
        frames = movie.decode(video=0)
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
            for i in range(count):
                raw = media['native_frame'](frames,width,height)
                if i < hi:
                    gray = raw[:height].copy()
                    if not i:
                        rect = region(cv2.cvtColor(raw,cv2.COLOR_YUV2BGR_I420), observation)
                        left, top, right, bottom = rect
                        w,h = right-left,bottom-top
                        gy,gx = np.mgrid[:height,:width]
                        dx,dy = abs(gx-(left+right)/2),abs(gy-(top+bottom)/2)
                        mask = np.clip(np.minimum((.61-dx/w)*6,(.60-dy/h)*4.5),0,1).astype('float32')
                        surround = ((dx < w*.8) & (dy < w*.48) &
                                    ~((dx < w*.6) & (dy < h*.57))).astype('uint8')*255
                        matrix = np.eye(3)
                        donor = raw.copy()
                    else:
                        matrix = advance(previous, gray, surround, matrix)
                    previous = gray
                if lo < i < hi:
                    raw = raw.copy()
                    for size, scale, src, dest in [
                        ((width,height),1,donor[:height],raw[:height]),
                        *[((width//2,height//2),.5,u,v) for u,v in zip(
                            donor[height:].reshape(2,height//2,width//2),
                            raw[height:].reshape(2,height//2,width//2))]]:
                        move = matrix[:2].copy()
                        move[:,2] *= scale
                        alpha = cv2.warpAffine(cv2.resize(mask,size,interpolation=cv2.INTER_AREA),move,size)
                        part = cv2.warpAffine(src,move,size,flags=cv2.INTER_CUBIC)
                        dest[:] = np.rint(dest+(part.astype('float32')-dest)*alpha).astype('uint8')
                    changed += int(not np.array_equal(raw[:height],gray))
                expected.update(raw)
                encoder.stdin.write(raw)
            encoder.stdin.close()
            require(encoder.wait()==0 and next(frames,None) is None, '眼部候选写入失败')
    with av.open(str(target)) as check:
        require(media['native_format'](check.streams.video[0])==colors, '色彩空间改变')
        decoded = check.decode(video=0)
        actual = hashlib.sha256()
        for _ in range(count):
            actual.update(media['native_frame'](decoded,width,height))
        require(next(decoded,None) is None and expected.digest()==actual.digest(), '保护区核验失败')
    audio = media['audio_signature'](source)
    require(audio == media['audio_signature'](target) and changed==hi-lo-1, '音轨或修改范围不匹配')
    return dict(anchors=[lo,hi],retained=count-changed,total=count,changed=changed,audioPackets=audio[0])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('observation', type=Path, help='JSON: box [x1,y1,x2,y2], left [x,y], right [x,y]')
    parser.add_argument('selection', type=Path, help='JSON: issue and usable arrays of even frame numbers 0..30')
    parser.add_argument('target', type=Path)
    args = parser.parse_args()
    anchors = blink_window(json.loads(args.selection.read_text('utf8')))
    print(json.dumps(restore(args.source, args.target, json.loads(args.observation.read_text('utf8')),
                             *anchors)))
