"""Offline QA for one interior H3 phrase. No service calls or generation.

Requires numpy, opencv-python and imageio-ffmpeg.
prepare SOURCE.mp4 ORIGINAL.json REVISED.json PHRASE DIRECTORY
    Use paired first_last drafts, numbered from 1. Render shot.json through
    the H3 workflow with the two exported PNGs, the same seed and profile.
join SOURCE.mp4 DIRECTORY RENDER.mp4 [--match-flat]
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


def local_action(old, new, number):
    require(old['h3Mode'] == new['h3Mode'] == 'first_last' and
            old['durationSeconds'] == new['durationSeconds'], 'Mode or duration changed')
    cues = old['actingCues']
    k = number - 1
    require(0 < k < len(cues)-1, 'Choose a phrase between two other phrases')
    require(len(new['actingCues']) == len(cues), 'Phrase count changed')
    end = 0
    for i, cue in enumerate(cues):
        other = new['actingCues'][i]
        require(other['range'] == cue['range'] and (k == i or cue == other), 'Cue drift')
        start, stop = map(float, cue['range'].split('–'))
        require(start == end and stop > start, 'Non-contiguous timeline')
        end = stop
    require(end == old['durationSeconds'], 'Incomplete timeline')

    def bodies(field, unit):
        left, right = (cues[n]['range']+unit for n in (k, k+1))
        parts = []
        for plan in (old, new):
            text = plan[field]
            require(text.count(left) == text.count(right) == 1, 'Ambiguous markers')
            head, rest = text.split(left)
            middle, tail = rest.split(right)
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
    if len(zh) == len(en):
        changed = [e for i, e in enumerate(en) if i >= len(original) or original[i] != zh[i]]
        if changed:
            after = ' '.join(changed)
    require(after and not re.search(r'\n|<Picture|\[Shot|\bPicture \d', after), 'Unexpected resource or cut')
    return (*map(float, cues[k]['range'].split('–')), after)


def prepare(source, original, revision, number, directory):
    old = read_json(original)
    start, end, action = local_action(old, read_json(revision), number)
    anchors = []
    with video(source) as reader:
        count = int(reader.get(cv2.CAP_PROP_FRAME_COUNT))
        lo, hi = [round(t*(count-1)/old['durationSeconds']) for t in (start, end)]
        require(0 < lo < hi < count-1 and hi-lo >= 2, 'Invalid frame interval')
        for i in range(hi+1):
            frame = read_frame(reader)
            if i in (lo, hi):
                anchors.append(frame)
    seconds = (hi-lo)/24
    prompt = (
        'How the reference pictures align with the target video — Picture 1 (from Shot 1) '
        'aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) '
        f'aligns with the {seconds:.2f}-second mark of the target video.\n\n'
        'integrated_multimodal_description: [Shot 1] One continuous move from Picture 1 to Picture 2 '
        f'with a single strong accent at the midpoint. {action} Carry the momentum into the exact '
        'final pose of Picture 2. Lock camera, framing, scale and background color.\n\n'
        'overall_soundscape: N/A\n\nnon_diegetic_music: N/A'
    )
    height, width = anchors[0].shape[:2]
    images = ['start.png', 'end.png']
    job = dict(mode='fl2v', images=images, width=width, height=height, fps=24, length=hi-lo+1, prompt=prompt)
    manifest = dict(source=digest(source), frames=count, lo=lo, hi=hi, width=width, height=height)
    directory.mkdir()
    for filename, frame in zip(images, anchors):
        require(cv2.imwrite(str(directory/filename), frame), 'Cannot save anchor')
    for file, value in [('shot.json', job), ('source.json', manifest)]:
        (directory/file).write_text(json.dumps(value, indent=2, ensure_ascii=False), encoding='utf8')


def border(frame):
    pixels = np.concatenate([a.reshape(-1, 3) for a in (frame[:5], frame[-5:], frame[:, :5], frame[:, -5:])])
    color = np.median(pixels, axis=0).astype('float32')
    require(np.percentile(np.abs(pixels-color), 99) < 8, 'Background is not flat')
    return color


def match_flat(frame, reference):
    old, new = border(frame), border(reference)
    require(np.max(abs(old-new)) < 32, 'Background colors do not match')
    pixels = frame.astype('float32')
    distance = np.max(abs(pixels-old), axis=2)
    weight = np.clip((85-distance)/62, 0, 1)
    return np.clip(pixels+weight[:, :, None]*(new-old), 0, 255).round().astype('uint8')


def join(source, directory, render, flat):
    target = directory/'review.mp4'
    require(not target.exists(), 'Review already exists')
    # A late anchor mismatch must never leave a plausible review behind.
    with tempfile.TemporaryDirectory(dir=directory) as temp:
        result = Path(temp)/target.name
        encode(source, directory, render, flat, result)
        result.rename(target)


def encode(source, directory, render, flat, result):
    meta = read_json(directory/'source.json')
    require(meta['source'] == digest(source), 'Source file changed')
    lo, hi, count = meta['lo'], meta['hi'], meta['frames']
    width, height = meta['width'], meta['height']
    require(0 < lo < hi < count-1 and hi-lo >= 2, 'Invalid frame interval')
    # H3 returns the next legal 17n+5 frame count including both anchors.
    length = 17*math.ceil((hi-lo+1-5)/17)+5
    outputs = np.rint(np.linspace(0, length-1, hi-lo+1)).astype(int)
    cmd = [imageio_ffmpeg.get_ffmpeg_exe(), '-n', '-v', 'error', '-f', 'rawvideo',
           '-s', f'{width}x{height}', '-pix_fmt', 'bgr24', '-r', '24', '-i', 'pipe:0',
           '-i', str(source), '-map', '0:v', '-map', '1:a?', '-c:v', 'libx264rgb',
           '-crf', '0', '-threads', '2', '-c:a', 'copy', str(result)]
    expected = hashlib.sha256()
    with video(source) as a, video(render) as b:
        require(int(a.get(cv2.CAP_PROP_FRAME_COUNT)) == count and
                int(b.get(cv2.CAP_PROP_FRAME_COUNT)) == length, 'Wrong frame count')
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as encoder:
            pos = -1
            for i in range(count):
                frame = read_frame(a)
                require(frame.shape[:2] == (height, width), 'Wrong source dimensions')
                if lo <= i <= hi:
                    while pos < outputs[i-lo]:
                        replacement = read_frame(b)
                        pos += 1
                    require(frame.shape == replacement.shape, 'Wrong render dimensions')
                    if i in (lo, hi):
                        diff = cv2.absdiff(frame, replacement).max(axis=2)
                        require(np.mean(diff > 48) < .035, 'Render does not match anchor')
                    else:
                        frame = match_flat(replacement, frame) if flat else replacement
                expected.update(frame)
                encoder.stdin.write(frame)
            encoder.stdin.close()
            require(encoder.wait() == 0, 'Encoding failed')
    actual = hashlib.sha256()
    with video(result) as check:
        for _ in range(count):
            actual.update(read_frame(check))
        require(not check.read()[0] and expected.digest() == actual.digest(), 'Lossless check failed')
    print(f'{count-(hi-lo-1)}/{count} source frames retained, including anchors {lo} and {hi}.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest='command', required=True)
    prep = commands.add_parser('prepare')
    for name in ('source', 'original', 'revision', 'number', 'directory'):
        prep.add_argument(name, type=int if name == 'number' else Path)
    splice = commands.add_parser('join')
    for name in ('source', 'directory', 'render'):
        splice.add_argument(name, type=Path)
    splice.add_argument('--match-flat', dest='flat', action='store_true')
    args = vars(parser.parse_args())
    run = prepare if args.pop('command') == 'prepare' else join
    run(**args)
