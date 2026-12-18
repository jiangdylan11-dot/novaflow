"""Bounded development retake for 24 fps, flat-backed character takes.

Only the worker chooses windows and opens the source. A failed attempt is
kept for diagnostics but never becomes a gallery result.
"""
import json
import runpy
import sys
from pathlib import Path

import av
import cv2
import numpy as np

phrase = runpy.run_path(str(Path(__file__).with_name('phrase.py')))
require, digest = phrase['require'], phrase['digest']


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False), encoding='utf8')


def observe(frame, side):
    pixels = cv2.resize(frame, (192,192), interpolation=cv2.INTER_AREA)
    if side == 'right':
        pixels = pixels[:,::-1]
    bg = phrase['border'](pixels)
    fg = np.abs(pixels.astype('float32')-bg).max(axis=2)>60
    rows = np.flatnonzero(fg.sum(axis=1)>4)
    require(.015 < fg.mean() < .75 and len(rows)>24, '主体轮廓不清楚')
    top, base = int(rows[0]), int(rows[-1])
    h = base-top

    def band(a,b):
        xs = np.nonzero(fg[top+round(a*h):top+round(b*h)])[1]
        require(xs.size>0, '主体上下不连贯')
        return np.percentile(xs,[1,50,99]).tolist()

    head = band(.04,.22)[1]
    body = band(.59,.79)[1]
    left,_,right = band(.32,.78)
    # Bright patch in the upper face is an occlusion proxy for characters
    # with light sclerae. It cannot establish what a pupil is looking at.
    y,x = np.ogrid[:192,:192]
    region = fg & (abs(x-head)<.105*h) & (y>=top+.14*h) & (y<top+.28*h)
    highlights = (region & (pixels.min(axis=2)>93)).astype('uint8')
    components = cv2.connectedComponentsWithStats(highlights)
    eye = int(max(components[2][1:,4], default=0))
    return dict(mask=fg, bg=bg, light=float(pixels[fg].mean()), top=top, base=base, head=head, body=body, eye=eye,
                active=body-left, passive=right-body, tip=left, far=right)


def series(file, req, export=None):
    rows = []
    with av.open(str(file)) as movie:
        stream = movie.streams.video[0]
        require(stream.average_rate==24 and 5<=stream.frames<=260 and
                (stream.width,stream.height)==(req['width'],req['height']), '请提供相同尺寸的 24 FPS 参考')
        for i,img in enumerate(movie.decode(video=0)):
            require(i<stream.frames and img.pts is not None and abs(float(img.pts*img.time_base)-i/24)<.001,
                    '视频不是连续的 24 FPS')
            frame = img.to_ndarray(format='bgr24')
            if export and i in export:
                require(cv2.imwrite(str(export[i]),frame), '首尾帧无法导出')
            rows.append(observe(frame,req['side']))
        require(len(rows)==stream.frames, '视频帧数不一致')
    return rows


def gap(a,b):
    return float((a['mask']^b['mask']).sum()/(a['mask']|b['mask']).sum())


def center(r):
    # Centroid of the silhouette helps distinguish a change of body level
    # from an isolated nod or a shifting hat. Screen y increases downwards.
    return float(np.mean(np.nonzero(r['mask'])[0]))


def span(rows, field):
    return max(r[field] for r in rows)-min(r[field] for r in rows)


def travel(rows):
    return [gap(a,b) for a,b in zip(rows,rows[1:])]


def limits(src,req):
    lo,hi = req['first']-1, req['last']+1
    a,b = src[lo],src[hi]
    eye = max(3.,src[0]['eye']*.38)
    require(src[0]['eye']>=5,'无法从开场识别明亮眼区，请换用清晰正片')
    return a,b,eye


def choose(src,takes,req,previous=None):
    a,b,eye = limits(src,req)
    settle = req['action']=='settle'
    # When this interval begins with a load and ends at full extension,
    # do not spend both clips holding the end pose.
    opening = not settle and a['tip']-b['tip']>=7 and gap(a,b)>.25
    retry_issues = previous['issues'] if previous else []

    def score(source, index):
        take = takes[source]
        result = []
        for start in range(len(take)-4):
            seq = take[start:start+5]
            u,v = seq[0],seq[-1]
            if previous:
                reused = False
                for k,w in enumerate(previous['windows']):
                    old = w.get('source',k)
                    if old==source:
                        reused |= abs(start-w['start'])<4
                    elif abs(start-w['start'])<4:
                        # Two candidate edits can contain identical footage.
                        common = range(max(start,w['start']), min(start,w['start'])+5)
                        reused |= all(gap(take[i],takes[old][i])<.005 for i in common)
                if reused:
                    continue
            if any(max(abs(p['bg']-a['bg']))>=15 or abs(p['base']-a['base'])>5 for p in seq):
                continue
            outward = max(p['far'] for p in seq)-max(a['far'],b['far'])
            if outward>4 or max(p['passive'] for p in seq)>max(a['passive'],b['passive'])+6:
                continue
            visible = sum(p['eye']>=eye for p in seq)
            cost = travel(seq)
            # A hidden eye at the original entry can only clear after
            # the head starts to turn. Still demand visibility on exit.
            min_visible = 4 if index else (0 if opening and a['eye']<eye else 2)
            if max(cost)>.35 or sum(cost)<.035 or visible<min_visible:
                continue
            if opening and not index:
                if gap(a,u)>.41 or gap(a,u)>=gap(b,u) or gap(v,b)>=gap(u,b)-.08:
                    continue
            if gap(a,u if not index else v)>.68 or gap(b,v)>(.37 if index else .65):
                continue
            pose = gap(a,u) if not index else gap(v,b)
            if settle:
                if any(abs(p['top']-b['top'])>7 or abs(p['body']-b['body'])>6 for p in seq):
                    continue
                # A settling body must compress first and rebound second.
                # An excerpt of a rising torso before the dip reverses the beat.
                if index:
                    if u['top']<b['top']+1 or v['top']>=u['top'] or center(u)-center(v)<.45:
                        continue
                elif v['top']<a['top']+2 or center(v)-center(u)<.65:
                    continue
                effort = (u['top']-v['top'] if index else v['top']-u['top'])
                effort += min(2.,span(seq,'top'))-max(0,span(seq,'tip')-3)
                if not index:
                    effort -= 3*max(0,a['top']-u['top'])
            else:
                if max(p['top'] for p in seq)>a['top']+5:
                    continue
                effort = (u['tip']-v['tip'])*.55 + (a['tip']-v['tip'])*.18
                if not index:
                    effort += .45*(u['top']-v['top'])
            weight = 3 if 'eye' in retry_issues else 1.25
            merit = effort + weight*visible - 14*pose - 9*max(cost) - max(0,outward)
            result.append((merit,start,u,v))
        return result

    best = None
    # The two reference files form a pool. Decide which one leads by the
    # complete path, including the return to the immutable end pose.
    for order in [(0,1),(1,0)]:
        second = score(order[1],1)
        for x,i,u,v in score(order[0],0):
            for y,j,p,q in second:
                joint = gap(v,p)
                if joint>.38 or (not settle and q['tip']>a['tip']-6):
                    continue
                end_cost = gap(q,b)
                entry_cost = gap(a,u)
                seam_weight = 68 if 'seam' in retry_issues else 32
                merit = x+y-22*joint-seam_weight*(end_cost+.3*entry_cost)
                if not settle:
                    # Do not wind the active wing up again between excerpts.
                    merit -= max(0,p['tip']-v['tip']-2)
                if not best or merit>best[0]:
                    best = (merit,i,j,order)
    if previous and not best:
        return None
    require(best,'没有可用的单侧动作和过渡参考')
    _,i,j,order = best
    if settle:
        first,last = (4,12) if previous else (5,11)
    else:
        first,last = (3,13) if previous else (4,12)
    return [{'start':i,'at':first,'source':order[0]},{'start':j,'at':last,'source':order[1]}]


def inspect(rows,src,req):
    a,b,eye = limits(src,req)
    settle = req['action']=='settle'
    work = rows[1:-1]
    changes = travel(rows)
    visible = sum(p['eye']>=eye for p in work)
    opposite = max(p['far'] for p in work)-max(a['far'],b['far'])
    reach = a['tip']-min(p['tip'] for p in work)
    issues = []
    if opposite>5 or max(p['passive'] for p in work)>max(a['passive'],b['passive'])+7:
        issues.append('opposite')
    if visible<.65*len(work):
        issues.append('eye')
    flash = settle and any(not min(a['light'],b['light'])-12 <= r['light'] <=
                           max(a['light'],b['light'])+12 for r in work)
    if flash or max(changes)>.37 or any(abs(p['base']-a['base'])>5 for p in work):
        issues.append('continuity')
    offset = [p['head']-p['body'] for p in rows]
    if min(offset)<min(offset[0],offset[-1])-6 or max(offset)>max(offset[0],offset[-1])+6:
        issues.append('direction')
    if settle:
        levels = np.array([p['top'] for p in rows])
        peak = int(levels.argmax())
        centers = [round(center(p),2) for p in rows]
        pressure = max(centers)-max(centers[0],centers[-1])
        if peak==0 or pressure<.45 or min(centers[:peak])<centers[0]-1.:
            issues.append('settle')
        elif not (peak<len(rows)-1 and 2<=levels[peak]-max(levels[0],levels[-1])<=7
                and np.abs(np.diff(levels)).sum()<=3*np.ptp(levels)+2):
            issues.append('settle')
        if reach>5 or span(rows,'body')>7:
            issues.append('restrike')
    elif reach<7 or any(max(changes[i:i+5])<.025 for i in range(len(changes)-4)):
        issues.append('effort')
    return dict(issues=issues, eyeFrames=visible, total=len(work), eyeThreshold=eye,
                otherSide=round(opposite,2), activeReach=round(reach,2),
                top=[p['top'] for p in rows], centerY=[round(center(p),2) for p in rows],
                changes=[round(d,4) for d in changes])


def settle_frames(rows,src,req):
    """Choose a monotone sub-sequence of real frames for a landing.

    Preserve the time order of the compression and release. A flash or
    a second strike in the oversampled material must not get priority
    solely because its temporal difference is large.
    """
    a,b,eye = limits(src,req)
    count = req['last']-req['first']+3
    n = len(rows)
    if count==n:
        return list(range(n))
    levels = [a]+rows[1:-1]+[b]
    base = max(a['top'],b['top'])
    low,high = sorted((a['light'],b['light']))
    mass = list(map(center,levels))
    eligible = [i for i,r in enumerate(levels) if low-12<=r['light']<=high+12 and
                r['tip']>=a['tip']-3 and abs(r['body']-a['body'])<=5 and
                abs(r['base']-a['base'])<=5 and min(a['top'],b['top'])-1<=r['top']<=base+7]
    amplitude = max((levels[i]['top']-base for i in eligible),default=0)
    if amplitude<2:
        return None

    # Select a smooth arc in image space. No invented or repeated frames.
    states = {0:(0.,[0])}
    for j in range(1,count):
        t = j/(count-1)
        height = a['top']*(1-t)+b['top']*t + amplitude*np.sin(np.pi*t)**2
        choices = {}
        for i in ([n-1] if j==count-1 else eligible):
            if i<j or i>n-count+j:
                continue
            r = levels[i]
            error = (r['top']-height)**2 + .035*(i-t*(n-1))**2
            if r['eye']<eye:
                error += 1.5
            for k,(score,path) in states.items():
                if not k<i<=k+int(np.ceil((n-1)/(count-1)))+3:
                    continue
                change = gap(levels[k],r)
                if change>(.12 if j in (1,count-1) else .23):
                    continue
                direction = 1 if t<=.5 else -1
                reverse = max(0.,direction*(mass[k]-mass[i]))
                cost = score+error+4*reverse**2+40*change**2
                if i not in choices or cost<choices[i][0]:
                    choices[i] = cost,path+[i]
        states = choices
    return states[n-1][1] if n-1 in states else None



def worse_seam(metrics):
    # Absolute seam limits still apply. A fast pre-existing gesture should
    # not mask a worse jump from the last generated frame to the original.
    return any(p['silhouetteChange'] > max(.12,p['originalChange']+.04) for p in metrics['seams'])


def check_timing(source, result, metrics):
    def timeline(path):
        with av.open(str(path)) as reader:
            frames = [f.pts*f.time_base for f in reader.decode(video=0)]
        with av.open(str(path)) as reader:
            require(len(reader.streams.audio)<=1, '精修目前只支持一条原音轨')
            audio = [(p.pts*p.time_base,p.dts*p.time_base,bytes(p)) for p in reader.demux(audio=0)
                     if p.size] if reader.streams.audio else []
        return frames,audio
    original = timeline(source)
    metrics['audioPackets'] = len(original[1])
    return original==timeline(result)


def process(work, command):
    req = phrase['read_json'](work/'input.json')
    source = Path(req['source'])
    lo,hi = req['first']-1,req['last']+1
    src = series(source,req,{lo:work/'start.png',hi:work/'end.png'} if command=='prepare' else None)
    require(0<lo<hi<len(src)-1 and 8<=hi-lo+1<=22 and len(src)==17*int(np.ceil((24*req['duration']-5)/17))+5,
            '目标区间或时长与原片不符')
    if command=='prepare':
        (work/'shot').mkdir()
        source_hash = digest(source)
        require(source_hash==req['sha'],'原片已变化')
        for name in ['start.png','end.png']:
            (work/name).rename(work/'shot'/name)
        dump(work/'shot/source.json',dict(source=source_hash,frames=len(src),lo=lo,hi=hi,width=req['width'],height=req['height']))
        dump(work/'original.json',inspect(src[lo:hi+1],src,req))
        result = {'windows':choose(src,[series(Path(f),req) for f in req['takes']],req)}
        dump(work/'plan1.json',result)
        return result

    n = int(command)
    require(n in (1,2),'精修次数越界')
    local = work/('try'+str(n))
    plan = phrase['read_json'](work/('plan'+str(n)+'.json'))
    render = local/'segment.mp4'
    rendered = series(render,req)
    require(len(rendered)==22,'局部原生片段应为 22 帧')
    directory = work/'shot'
    result = directory/'review.mp4'
    try:
        indices = settle_frames(rendered,src,req) if req['action']=='settle' else None
        metrics = phrase['join'](source,directory,render,True,preserve_motion=True,motion_indices=indices)
    except ValueError as e:
        if str(e) not in ('Render does not match anchor','接缝处动作跳变过大','接缝处背景跳色','重拍段和原片的背景色差过大'):
            raise
        review = dict(issues=['seam'],reason=str(e))
    else:
        result.rename(local/'review.mp4')
        review = inspect(series(local/'review.mp4',req)[lo:hi+1],src,req)
        require(check_timing(source,local/'review.mp4',metrics), '保留帧时间或原音轨发生变化')
        if req['action']=='settle' and indices is None and 'settle' not in review['issues']:
            review['issues'].append('settle')
        if worse_seam(metrics):
            review['issues'].append('seam')
        review['metrics'] = metrics
    review['windows'] = plan['windows']
    dump(local/'review.json',review)
    if not review['issues']:
        return dict(accepted=True,metrics=metrics)
    if n==1:
        windows = choose(src,[series(Path(f),req) for f in req['takes']],req,review)
        if windows is None:
            return dict(accepted=False,issues=review['issues']+['noAlternative'])
        replacement = {'windows':windows}
        dump(work/'plan2.json',replacement)
        return dict(accepted=False,retry=replacement,issues=review['issues'])
    return dict(accepted=False,issues=review['issues'])


if __name__=='__main__':
    print(json.dumps(process(Path(sys.argv[1]),sys.argv[2]),ensure_ascii=False))
