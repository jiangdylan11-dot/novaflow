"""Locate a single repeated floor spin in native H3 footage before a local edit.

The supplied plans identify the technique and the words for the transfer.
Only decoded frames determine the protected interval. A visual recurrence is
not a turn counter or proof of a correct hand/neck contact.
"""
import argparse
import json
import re
import runpy
import sys
from pathlib import Path

import cv2
import numpy as np

phrase = runpy.run_path(str(Path(__file__).with_name('phrase.py')))
require = phrase['require']


def technique(plan):
    text = plan['modelPrompt'].split('overall_soundscape')[0] + '\n' + plan['displayPrompt'].split('【环境声音】')[0]
    names = {
        'back': r'\bback[- ]?spin[s]?\b|背转|背旋',
        'head': r'\bhead[- ]?spin[s]?\b|头转|头顶旋转',
        'hands': r'\b(?:1990|2000|handstand spins?|planted-(?:wing|hand) spins?)\b|(?:单手|双手|叠掌)倒立|倒立(?:单手|双手)',
    }
    kinds = [name for name, pattern in names.items() if re.search(pattern, text, re.I)]
    require(len(kinds) == 1, '需明确原稿中唯一的头转、背转或倒立转')
    return kinds[0]


def observe(source, track_crown=False):
    with phrase['video'](source) as reader:
        count = int(reader.get(cv2.CAP_PROP_FRAME_COUNT))
        require(22 <= count <= 243 and (count-5) % 17 == 0, '需要原生 H3 帧序')
        require(max(reader.get(cv2.CAP_PROP_FRAME_WIDTH), reader.get(cv2.CAP_PROP_FRAME_HEIGHT)) <= 2048,
                '原片尺寸不支持局部重拍')
        for i in range(count):
            image = cv2.resize(phrase['read_frame'](reader), (192, 192), interpolation=cv2.INTER_AREA)
            bg = phrase['border'](image)
            mask = (np.linalg.norm(image-bg, axis=2) > 70).astype('uint8')
            n, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
            require(n > 1, '缺少可追踪的主体')
            index = 1 + stats[1:, 4].argmax()
            x, y, w, h, area = stats[index]
            require(area > 250 and area >= .86 * mask.sum(), '主体过小、分离或不唯一')
            row, col = np.where(labels == index)
            # Learn distinctive colours from the top of the opening pose.
            # Do not assume any particular costume, animal or background hue.
            bins = (image[row, col].astype(int)//32) @ np.array([64, 8, 1])
            if not i:
                height, ground = h, y+h
                top = (row-y) < .22*h
                a = np.bincount(bins[top], minlength=512)
                b = np.bincount(bins[~top], minlength=512)
                palette = (a > max(3, area*.002)) & (a > 2*b)
                require(a[palette].sum() > .025*area, '首帧上部特征不足')
            hits = palette[bins]
            level = (row[hits].mean()-y)/h if hits.sum() > .012*area else -1.
            pivot = np.nan
            if track_crown and level > .7:
                # Track the opening head colours near the floor in camera
                # space. A centred crop hides a head orbiting the hands.
                contact = hits & (row >= y+h-.08*height)
                if contact.sum() > .003*area:
                    pivot = np.median(col[contact])/height
            image[labels != index] = 0
            crop = cv2.resize(image[y:y+h, x:x+w], (20,20), interpolation=cv2.INTER_AREA)
            yield (h/height, (ground-y-h*.5)/height, level, pivot), crop.ravel()
        require(not reader.grab(), '原片帧数不一致')


def recurrence(crops):
    # Search for a repeat that looks substantially more like the original
    # than its opposite phase. Allow one frame of speed variation per cycle.
    def error(lag):
        i = np.arange(len(crops)-lag-1)
        j = i[:, None] + lag + np.arange(-1, 2)
        distances = np.sqrt(np.mean((crops[i, None] - crops[j])**2, axis=-1))
        return float(np.median(distances.min(axis=1)))

    errors = {k:error(k) for k in range(3, min(20, len(crops)//2+1))}
    options = []
    for k in range(6, len(errors)+1):
        half = errors[k//2]
        if half > 25 and errors[k] <= .87*half and errors[k] == min(errors[j] for j in range(k-2,k+3)):
            options.append((errors[k]/half, k))
    return min(options)[1] if options else None


def locate(source, kind):
    require(kind in ('head','back','hands'), '不支持该旋转类型')
    rows, crops = zip(*observe(source, track_crown=kind == 'head'))
    height, elevation, level, pivot = np.asarray(rows).T
    crops = np.asarray(crops, dtype='float32')
    # A low spin stays close to the opening floor. An inverted spin
    # carries the distinctive upper feature below the body's midpoint.
    if kind == 'back':
        pose = (height < .78) & (elevation < .38) & (level > .47)
    else:
        pose = (height > .73) & (elevation > .32) & (level > .46)
    hits = np.flatnonzero(np.convolve(pose, np.ones(5), 'same') >= 3)
    runs = [r for r in np.split(hits, np.flatnonzero(np.diff(hits)>3)+1) if len(r) >= 16]
    require(len(runs) == 1, '找不到唯一的连续低位或倒置段，保留原片')
    indices = runs[0]
    low, high = int(indices[0]), int(indices[-1])
    center = np.median(level[indices])
    require(center > .52 and (kind == 'back' or (kind == 'head') == (center >= .8)),
            '主体方位与支撑类型不符，保留原片')
    lag = recurrence(crops[low:high+1])
    require(lag, '未见持续且可重复的朝向变化，保留原片')
    if kind == 'head':
        # Exclude the moving approach and catch from the measurement only.
        # Allow brief occlusion and silhouette changes such as a turning brim.
        core = pivot[low+lag//2:high+1-lag//2]
        visible = core[np.isfinite(core)]
        require(len(visible) >= max(lag, .6*len(core)), '头顶接地位置不清，无法确认头转支点，保留原片')
        left, right = np.percentile(visible, [10, 90])
        require(right-left <= .18, '头转支点横向漂移过大，无法只改起手和收势，保留原片')
    # Include uncertainty at both edges, plus the recovery while still low.
    # Never shorten a guard to satisfy the requested render length.
    first, last = max(0, low-2), min(len(rows)-1, high+2)
    if kind == 'back' and low >= 2 and height[low-2] > .85 and height[low-1] < .78:
        # Anchor on the first low silhouette after an abrupt drop. Keeping
        # the upright pose immediately before it would also lock in the cut.
        first = low-1
    while last+1 < len(rows) and elevation[last+1] < .4 and level[last+1] > .32:
        last += 1
    # A backspin can already have rolled up by the next usable anchor.
    # In that case playing the roll again competes with the opening frame.
    recovered = (kind == 'back' and 0 < level[last] < .5 and
                 elevation[last] > .32 and height[last] > height[high])
    return dict(kind=kind, frames=len(rows), observed=[low,high], protected=[first,last], repeatLag=lag,
                risingAtExit=bool(recovered),
                available=[side for side, ok in [('entry',first>=21), ('exit',last+21<len(rows))] if ok])


def headspin_phrases(moves):
    # A continuous turn can extend into the last timed phrase. Split
    # only where a visible catch follows the remaining turns, never at
    # the word "spin" in a preparation, and never on a guessed frame.
    spin = re.compile(r'\b(?:revolutions|full turns|inverted body (?:turns|spins)|'
                      r'(?:turns|spins) (?:rapidly |at full speed )?around the (?:fixed |planted )?(?:head|crown))\b', re.I)
    catch = re.compile(r'\b(?:wings?|hands?|palms?|wing-hands?) (?:then )?(?:reach down and )?'
                       r'(?:catch|plant|brace|press)\b', re.I)
    active = [i for i,s in enumerate(moves) if spin.search(s)]
    require(active and active[0] > 0 and active == list(range(active[0], active[-1]+1)),
            '无法确认单段连续头转')
    last = active[-1]
    clauses = re.split(r'(?<=[.;!?])\s+', moves[last].strip())
    stop = max(i for i,s in enumerate(clauses) if spin.search(s))
    if any(catch.search(s) for s in clauses[stop+1:]):
        tail = clauses[stop+1:]
    else:
        require(last+1 < len(moves), '未能从头转中独立提取落地动作')
        tail = re.split(r'(?<=[.;!?])\s+', moves[last+1].strip())
    recovery = []
    for clause in tail:
        if re.search(r'Picture \d|\bcamera\b|overall_soundscape|\bloop\b',clause,re.I):
            break
        recovery.append(clause)
    exit_action = ' '.join(recovery)
    require(catch.search(exit_action) and re.search(r'\b(?:feet|foot|lands?|landing)\b',exit_action,re.I),
            '头转收势缺少明确的接地和回步')
    return moves[active[0]-1].strip(), exit_action


def transfer(plan, side, observation=None):
    parts = re.split(r'(?:From )?(\d+(?:\.\d+)?–\d+(?:\.\d+)?)(?:s:| seconds[:,])\s*', plan['modelPrompt'])
    moves = parts[2::2]
    require(3 <= len(moves) == len(plan['actingCues']), '无法区分起手、旋转和收势')
    require(parts[1::2] == [cue['range'] for cue in plan['actingCues']] ==
            re.findall(r'(\d+(?:\.\d+)?–\d+(?:\.\d+)?)秒：', plan['displayPrompt']), '中英文动作段不匹配')
    turns = [i for i,s in enumerate(moves) if re.search(r'\b(?:revolutions|full turns)\b', s, re.I)]
    mixed = (len(turns) != 1 or turns[0] == len(moves)-1 or 'Picture 2' in moves[turns[0]+1])
    if observation and observation.get('kind') == 'head' and mixed:
        for i, cue in enumerate(plan['actingCues']):
            # The expression field can duplicate its Chinese counterpart in
            # an English action. It is not part of the support transfer.
            expression = cue.get('en','')
            if expression and expression == cue.get('zh') and re.search(r'[\u4e00-\u9fff]',expression):
                moves[i] = moves[i].replace(expression,'').strip()
        entry, exit_action = headspin_phrases(moves)
        return checked_action(entry if side == 'entry' else exit_action)
    require(len(turns) == 1 and 0 < turns[0] < len(moves)-1, '旋转与衔接未独立描述')
    index = turns[0]+(-1 if side == 'entry' else 1)
    action = moves[index].strip()
    if (side == 'exit' and observation and observation['risingAtExit'] and
            re.search(r'\broll(?:s|ing)?\b',action,re.I) and index+1 < len(moves)):
        # Only choose an existing self-contained recovery, never a camera
        # note or a pose reset. Do not interpret the prompt as a frame clock.
        follow = re.split(r'(?<=[.!?])\s+', moves[index+1].strip())[0]
        if re.search(r'\b(?:step|weight|foot|feet|groove|rebound|rise|rises)\b',follow,re.I):
            action = follow
    if side == 'entry' and index and re.search(r'\b(?:winds?|wind[- ]?up|coils?)\b', moves[index-1], re.I):
        action = moves[index-1].strip()+' '+action
    if side == 'entry' and technique(plan) == 'back':
        # Reject contradictory edits instead of rolling the previous
        # airborne launch and the newly requested grounded entry together.
        require(not re.search(r'\bboth feet (?:lift|leave|rise|come off)\b[^.]*\..*\b(?:outer hip|outside of the hip|supporting foot)\b',
                              action, re.I), '背转起手同时要求先腾空和脚下支撑，保留原片')
    return checked_action(action)


def checked_action(action):
    require(0 < len(action) <= 1600 and not re.search(r'[\r\n]|<Picture|\[Shot|\bPicture \d', action),
            '衔接文字包含其他镜头或动作')
    return action


def prepare(source, original, revision, side, directory):
    before, after = map(phrase['read_json'], (original, revision))
    require(side in ('entry','exit','both') and before['h3Mode'] == after['h3Mode'] == 'first_last'
            and before['durationSeconds'] == after['durationSeconds'], '衔接模式或时长不一致')
    kind = technique(before)
    require(technique(after) == kind, '不能改变原旋转类型')
    sides = ('entry','exit') if side == 'both' else (side,)
    fingerprint = phrase['digest'](source)
    result = locate(source, kind)
    actions = [transfer(after, part, result) for part in sides]
    duration = before['durationSeconds']
    require(1 <= duration <= 10 and result['frames'] == 17*((round(duration*24)-5+16)//17)+5,
            '原片长度与动作稿不匹配')
    require(all(part in result['available'] for part in sides), '衔接空间不足，已保留原片')
    first, last = result['protected']
    for part, action in zip(sides, actions):
        target = directory if part == sides[0] else directory/'exit'
        lo, hi = (first-21,first) if part == 'entry' else (last,last+21)
        phrase['prepare_frames'](source, target, action, result['frames'], lo, hi, (first,last))
        require(phrase['read_json'](target/'source.json')['source'] == fingerprint, '原片发生变化')
    (directory/'observation.json').write_text(json.dumps(result), encoding='utf8')
    return result


def link_exit(directory):
    # The worker has already joined and verified the entry against the
    # original. Only rebind the disjoint exit to that verified copy.
    entry = phrase['read_json'](directory/'source.json')
    path = directory/'exit'/'source.json'
    end = phrase['read_json'](path)
    require(entry['source'] == end['source'] and entry['protected'] == end['protected']
            and entry['protected'] == [entry['hi'], end['lo']] and entry['hi'] < end['lo'],
            '前后衔接来自不同原片或区间重叠')
    end['source'] = phrase['digest'](directory/'review.mp4')
    path.write_text(json.dumps(end), encoding='utf8')


def check_entry(directory):
    """Veto a visible flight gap on a grounded transfer. Silhouette contact
    alone does not establish which limb bears weight."""
    info = phrase['read_json'](directory/'source.json')
    require(info['hi'] == info['protected'][0], '起手与旋转边界不一致')
    floor = []
    with phrase['video'](directory/'review.mp4') as reader:
        for i in range(info['hi']+1):
            frame = cv2.resize(phrase['read_frame'](reader), (192,192), interpolation=cv2.INTER_AREA)
            mask = (np.linalg.norm(frame-phrase['border'](frame),axis=2) > 70).astype('uint8')
            n, _, stats, _ = cv2.connectedComponentsWithStats(mask)
            require(n > 1, '起手时无法定位主体')
            _, y, _, h, _ = stats[1+stats[1:,4].argmax()]
            if not i:
                reference = h
            floor.append(int(y+h))
    # Allow a dance hop before loading. In the last half second before
    # the guard, a large clear gap under the whole figure is inconsistent
    # with transferring weight from a step to the new pivot.
    ground = min(np.median(floor[:5]), np.median(floor[-3:]))
    start = info['hi']-12
    gap = ground-np.array(floor[start:])
    require(gap.max() < reference*.16, f'入招 F{start+gap.argmax()} 主体在支撑前明显腾空，保留原片')


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == 'check-entry':
        check_entry(Path(sys.argv[2]))
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[1] == 'link-exit':
        link_exit(Path(sys.argv[2]))
        sys.exit(0)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('original', type=Path)
    parser.add_argument('revision', type=Path)
    parser.add_argument('side', choices=['entry','exit','both'])
    parser.add_argument('directory', type=Path)
    args = parser.parse_args()
    print(json.dumps(prepare(**vars(args))))
