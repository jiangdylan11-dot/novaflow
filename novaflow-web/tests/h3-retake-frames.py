"""Local worker regression. Requires the same Python runtime as H3."""
import json
import runpy
import subprocess
import tempfile
import unittest
from pathlib import Path

import imageio_ffmpeg
import numpy as np


api = runpy.run_path(str(Path(__file__).resolve().parents[1]/'worker/src/h3/phrase.py'))
spin = runpy.run_path(str(Path(__file__).resolve().parents[1]/'worker/src/h3/spin_transition.py'))
amplitude = runpy.run_path(str(Path(__file__).resolve().parents[1]/'worker/src/h3/amplitude.py'))


def clip(path, frames):
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-f', 'rawvideo',
                    '-s', '96x96', '-pix_fmt', 'bgr24', '-r', '24', '-i', 'pipe:0',
                    '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-qp', '0', '-x264-params',
                    'colorprim=bt709:transfer=iec61966-2-1:colormatrix=bt709:range=tv',
                    str(path)], input=frames.tobytes(), check=True)


class TestRetake(unittest.TestCase):
    def test_gaze_transition_requires_two_eyes_and_a_closed_anchor(self):
        tool = runpy.run_path(str(Path(__file__).resolve().parents[1]/'worker/src/h3/eye_hold.py'))
        choose = tool['closing_sample']
        scores = {i: np.array([v, v]) for i, v in enumerate([.97, .92, .72, .4, .3, .28, .32, .29])}
        self.assertEqual(choose(scores, 0, 7), 2)
        # No substitution on an open anchor, a wink, a hard cut, a second
        # blink, uncertain tracking or a very short approved interval.
        for i, pair in [(7, [.93, .97]), (2, [.92, .68]), (2, [.33, .32]),
                        (5, [.97, .93]), (6, None)]:
            with self.subTest(frame=i, pair=pair):
                self.assertIsNone(choose({**scores, i: None if pair is None else np.array(pair)}, 0, 7))
        self.assertIsNone(choose(scores, 0, 5))

    def test_unreadable_eye_patch_cannot_supply_a_transition(self):
        tool = runpy.run_path(str(Path(__file__).resolve().parents[1]/'worker/src/h3/eye_hold.py'))
        similarity = tool['eye_similarity']
        gray = np.full((96, 96), 128, dtype=np.uint8)
        args = gray, np.eye(3), (15, 20, 70, 41)
        self.assertIsNone(similarity(*args, similarity(*args, None)))
        gray[:] = np.random.default_rng(17).integers(0, 256, gray.shape, dtype=np.uint8)
        np.testing.assert_allclose(similarity(*args, similarity(*args, None)), [1, 1], atol=1e-5)

    def test_diagnostic_blink_window_does_not_span_other_movements(self):
        tool = runpy.run_path(str(Path(__file__).resolve().parents[1]/'tools/h3-eye-hold.py'))
        window = tool['blink_window']
        self.assertEqual(window(dict(issue=[6, 8, 10, 12], usable=[0, 2, 4, 14])), (4, 14))
        for issue, usable in [([6, 10], [0, 4, 8, 12]), ([6], [4, 8]),
                              ([6], [0, 4, 6, 8]), ([6], [0, 4]), ([0, 2], [4]),
                              ([2, 4, 6, 8, 10, 12], [0, 14])]:
            with self.assertRaises(ValueError):
                window(dict(issue=issue, usable=usable))

    def test_quiet_amplitude_requires_sustained_body_motion_and_same_timing(self):
        track = amplitude['quiet_track']
        masks = np.zeros((56, 96, 96), bool)
        masks[:, 26:78, 31:62] = True
        masks[12, 17:26, 31:62] = True
        self.assertIsNone(track(masks))
        for i, delta in enumerate(np.rint(4*np.sin(np.linspace(0, 2*np.pi, 56))).astype(int)):
            masks[i] = False
            masks[i, 26+delta:78, 31:62] = True
        motion = track(masks)
        self.assertIsNotNone(motion)
        bigger = motion.copy()
        bigger[:, [0, 1, 3]] *= 1.5
        sparse = motion[::3, :3]*.2
        def accepts(candidate):
            return amplitude['compare'](sparse, sparse, 'larger', quiet=(motion, candidate))[0]
        self.assertTrue(accepts(bigger))
        self.assertFalse(accepts(motion))
        self.assertFalse(accepts(-bigger))
        self.assertFalse(accepts(np.roll(bigger, 15, axis=0)))
        bigger[:, 1] = motion[:, 1]
        self.assertFalse(accepts(bigger))
        masks[3:10, 78:83, 31:62] = True
        self.assertIsNone(track(masks))
        self.assertFalse(accepts(None))

    def test_subtle_reduction_preserves_the_gesture_and_timing(self):
        wave = np.sin(np.linspace(0, 2*np.pi, 56))
        detail = wave[:, None]*np.array([1, 2, 0, 3, 0])
        sparse = detail[::3, :3]*.2

        def accepts(reduced):
            return amplitude['compare'](sparse, sparse*.6, 'smaller', quiet=(detail, reduced))[0]

        self.assertTrue(accepts(detail*.6))
        for invalid in (None, detail, detail*0, detail*-.6, np.roll(detail*.6, 14, axis=0),
                        detail*[1, 1, 1, .6, 1], detail*[1.4, .6, 1, .6, 1]):
            self.assertFalse(accepts(invalid))

    def test_subpixel_reduction_requires_agreement_with_full_frame_review(self):
        sparse = np.sin(np.linspace(0, 2*np.pi, 23))[:, None]*np.array([.12, .95, 0])
        full = np.sin(np.linspace(0, 2*np.pi, 56))[:, None]*np.array([1, 2, 0, 3, 0])
        check = amplitude['compare']
        self.assertFalse(check(sparse, sparse*.77, 'smaller')[0])
        self.assertTrue(check(sparse, sparse*.77, 'smaller', dense=(full, full*.77))[0])
        for candidate in (full, full*[.6, 1, 1, .6, 1], np.roll(full*.77, 14, axis=0)):
            self.assertFalse(check(sparse, sparse*.77, 'smaller', dense=(full, candidate))[0])
        for candidate in (sparse*.98, -sparse*.77):
            self.assertFalse(check(sparse, candidate, 'smaller', dense=(full, full*.77))[0])

    def test_amplitude_checks_timing_and_both_directions(self):
        check = amplitude['compare']
        x = np.sin(np.arange(23)*2*np.pi/22)*3
        source = np.column_stack((x, x*0, x*0))
        self.assertTrue(check(source, source*.6, 'smaller')[0])
        self.assertTrue(check(source, source*1.4, 'larger')[0])
        self.assertFalse(check(source, source, 'larger')[0])
        self.assertFalse(check(source, source*-.6, 'smaller')[0])
        self.assertFalse(check(source, np.roll(source*1.4, 5, axis=0), 'larger')[0])
        self.assertFalse(check(source, np.where(source < 0, source*2, source*.55), 'larger')[0])

    def test_held_dip_can_borrow_a_shallower_pose_on_the_same_slope(self):
        # A fixed local search misses all intermediate poses in the middle.
        masks = np.zeros((56, 96, 96), dtype=bool)
        y = np.interp(np.arange(56), [0, 6, 13, 32, 40, 55], [0, 0, 10, 10, 0, 0])
        for mask, shift in zip(masks, np.rint(y).astype(int)):
            mask[16+shift:81, 28:68] = True
        chosen = amplitude['choose'](np.stack([masks, masks]), 'smaller')
        held = [(i, j) for i, (_, j) in chosen.items() if 13 <= i <= 32]
        self.assertTrue(held)
        for i, j in held:
            self.assertLessEqual(y[j], 7)
            self.assertEqual(i < 23, j < 23)

    def test_only_a_narrower_outline_does_not_mean_a_smaller_dip(self):
        x = np.sin(np.arange(23)*np.pi/22)
        reference = np.column_stack((x*.2, x*2, x*5))
        check = amplitude['compare']
        self.assertFalse(check(reference, reference*[1, 1, .5], 'smaller')[0])
        self.assertTrue(check(reference, reference*[1, .55, 1], 'smaller')[0])

    def test_sustained_dip_does_not_anchor_near_full_extension(self):
        masks = np.zeros((56, 96, 96), dtype=bool)
        y = np.rint(np.interp(np.arange(56), [0, 6, 18, 34, 47, 55], [0, 0, 10, 10, 0, 0])).astype(int)
        for mask, shift in zip(masks, y):
            mask[16+shift:81, 28:68] = True
        chosen = amplitude['choose'](np.stack([masks, masks]), 'smaller')
        held = [(i,j) for i,(_,j) in chosen.items() if y[i] >= 8]
        self.assertTrue(held)
        for i,j in held:
            self.assertLessEqual(y[j], y[i]*.55)
            self.assertGreater(y[j], 0)

    def test_diagonal_lean_uses_local_shallower_poses_with_the_same_support(self):
        masks = np.zeros((56, 96, 96), dtype=bool)
        path = np.interp(np.arange(56), [0, 8, 20, 32, 45, 55], [0, 0, 1, 1, 0, 0])
        for frame, t in zip(masks, path):
            x, y = round(t*7), round(t*3)
            frame[15+y:60+y, 28+x:64+x] = True
            frame[55:80, 33:43] = frame[55:80, 55:65] = True
        for clip in (masks, masks[:, :, ::-1]):
            points = amplitude['landmarks'](clip[None])[0]
            axis = amplitude['grounded_sway'](points)
            self.assertIsNotNone(axis)
            motion = points[:, :2]@axis
            guides = amplitude['choose'](np.stack([clip, clip]), 'smaller')
            self.assertTrue(any(0 < motion[j] < motion[i] for i, (_, j) in guides.items()))
            for i, (_, j) in guides.items():
                self.assertLessEqual(abs(i-j), 4)
                self.assertLess(motion[j], motion.max()*.75)
                self.assertEqual(i <= 26, j <= 26)
            # Neither a separate movement nor a change in support can
            # share the single-lean search.
            for channel in (4, 5, 6, 7):
                step = points.copy()
                step[22:27, channel] -= 4
                self.assertIsNone(amplitude['grounded_sway'](step))
            points[22:27, :2] = 0
            self.assertIsNone(amplitude['grounded_sway'](points))

    def test_interior_detail_can_move_and_blink_but_not_disappear_for_a_hold(self):
        frame = np.full((96, 96), 120, dtype=np.uint8)
        rng = np.random.default_rng(17)
        frame[35:55, 35:60] = rng.integers(0, 256, (20, 25), dtype=np.uint8)
        source = [frame]*24
        moved = np.roll(frame, 8, axis=1)
        changed = [moved]*24
        check = amplitude['lost_detail']
        mask = np.ones_like(frame, dtype=bool)
        self.assertFalse(check(source, changed, mask))
        blank = np.full_like(frame, 120)
        changed[8:10] = [blank]*2
        self.assertFalse(check(source, changed, mask))
        changed[8:20] = [blank]*12
        self.assertTrue(check(source, changed, mask))
        self.assertFalse(check(changed, changed, mask))
        self.assertFalse(check(source, changed, ~mask))

    def test_amplitude_guides_only_from_decoded_poses_and_no_failed_output(self):
        def movie(scale):
            frames = np.zeros((56, 96, 96, 3), np.uint8)
            for j, frame in enumerate(frames):
                left = 32 + round(10*scale*np.sin(j*2*np.pi/55))
                frame[28:78, left:left+32] = 255
            return frames
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            source = work/'original.mp4'
            clip(source, movie(1))
            clip(work/'candidate.mp4', movie(-.6))
            clip(work/'corrected.mp4', movie(-.7))
            def run(stage):
                return amplitude['check'](source, work, 'smaller', 96, 96, 56, stage)
            result = run('candidate')
            self.assertTrue(0 < len(result['frames']) <= 8)
            for i, (k, j) in result['origins'].items():
                with api['video']([source, work/'candidate.mp4'][k]) as reader:
                    for _ in range(j+1):
                        expected = api['read_frame'](reader)
                self.assertTrue(np.array_equal(expected, api['cv2'].imread(str(work/f'{i}.png'))))
            self.assertFalse(run('corrected')['accepted'])
            self.assertFalse((work/'verified.mp4').exists())
            (work/'corrected.mp4').unlink()
            clip(work/'corrected.mp4', movie(.65))
            self.assertTrue(run('corrected')['accepted'])

    def test_longer_phrase_anchors_reversals_between_regular_samples(self):
        source = np.zeros((107, 96, 96), bool)
        for j, mask in enumerate(source):
            x = 32 + round(8*np.sin(j*2*np.pi/24))
            mask[18:75, x:x+32] = True
        source[52] = np.roll(source[52], 12, axis=0)
        source[56] = np.roll(source[56], -12, axis=0)
        chosen = amplitude['choose'](np.stack((source, source[::-1])), 'smaller')
        self.assertLessEqual(len(chosen), 24)
        self.assertIn(52, chosen)
        self.assertIn(56, chosen)
        # Preserve actual direction at each abrupt vertical reversal. Other
        # repeated poses may be reused from a matching support phase.
        clips = np.stack((source, source[::-1]))
        for i in (52, 56):
            k, j = chosen[i]
            self.assertEqual(np.where(clips[k, j])[0].min(), np.where(source[i])[0].min())
        self.assertGreaterEqual(min(np.diff(list(chosen))), 3)

    def test_lower_contour_cannot_disappear_behind_a_matching_body_track(self):
        check = amplitude['review_motion']
        source = np.zeros((107, 8))
        source[:, 1] = np.sin(np.arange(107)*np.pi/6)*2
        source[23:26, 6] = [-2, -4, -2]
        source[70:73, 4] = [-2, -4, -2]
        smaller = source*.7
        self.assertEqual(check(source, smaller, 'smaller'), [])
        smaller[23:26, 6] = 0
        smaller[43:46, 4] = -3
        issues = ' '.join(check(source, smaller, 'smaller'))
        self.assertIn('缺少画面右下方', issues)
        self.assertIn('新增画面左下方', issues)
        self.assertTrue(check(source, source*1.3, 'smaller'))

    def test_grounded_support_and_lift_do_not_swap_when_choosing_guides(self):
        masks = np.zeros((2, 107, 96, 96), bool)
        masks[:, :, 20:65, 26:70] = True
        masks[:, :, 65:78, 33:39] = True
        masks[:, :, 65:78, 57:63] = True
        masks[0, 31:34, 70:78, 57:63] = False
        masks[1, 31:34, 70:78, 33:39] = False
        chosen = amplitude['choose'](masks, 'smaller')
        self.assertTrue(any(31 <= i <= 33 and k == 0 and 31 <= j <= 33
                            for i, (k, j) in chosen.items()))

    def test_headspin_last_turn_and_catch_share_the_final_phrase(self):
        cues = [dict(range=t) for t in ['0–1','1–2','2–3','3–4']]
        cues[1].update(zh='目光坚定。',en='目光坚定。')
        plan = dict(actingCues=cues,displayPrompt='0–1秒：踏步。1–2秒：蓄力。2–3秒：头转。3–4秒：转完落地。',
                    modelPrompt='0–1s: Step. 1–2s: Sweep low and load the crown. 目光坚定。 '
                                '2–3s: The inverted body spins around the fixed crown. '
                                '3–4s: Finish the last revolutions; the wings catch first, then the feet land. '
                                'Rebound into the step. Return to Picture 2. Camera locked.')
        def action(side, source=plan):
            return spin['transfer'](source,side,dict(kind='head'))
        self.assertEqual(action('entry'),'Sweep low and load the crown.')
        self.assertEqual(action('exit'),'the wings catch first, then the feet land. Rebound into the step.')
        numbered = dict(plan,modelPrompt=plan['modelPrompt'].replace(
            'The inverted body spins around the fixed crown.','(7) Complete several revolutions.').replace(
            'Finish the last revolutions; the wings catch first','(9) The wing-hands reach down and catch first'))
        self.assertEqual(action('exit',numbered),'(9) The wing-hands reach down and catch first, then the feet land. Rebound into the step.')
        text = plan['modelPrompt']
        for other in [text.replace('the wings catch first','pause'),
                      text.replace('then the feet land','hold it'),
                      text.replace('Sweep low and load the crown','Make full turns').replace('inverted body spins around the fixed crown','performer stands up'),
                      text.replace('2–3s:', '2–3.5s:')]:
            with self.subTest(other=other), self.assertRaises(ValueError):
                action('exit',dict(plan,modelPrompt=other))

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.source, self.render, self.directory = root/'base.mp4', root/'render.mp4', root/'shot'
        frames = np.zeros((107,96,96,3), dtype=np.uint8)
        frames[:,:,:,1] = 255
        frames[:,24:72,34:62] = [0,0,220]
        clip(self.source,frames)
        self.frames = frames[:22].copy()
        self.frames[2:20,38:52,21:75] = [32,10,180]
        state = dict(h3Mode='first_last', durationSeconds=4,
                     actingCues=[dict(range=t) for t in ['0–1.333','1.333–2','2–4']])
        for name,zh,en in [('a','收起','tuck'),('b','伸展','reach')]:
            data = dict(state, displayPrompt=f'0–1.333秒：落地。1.333–2秒：转身。{zh}。2–4秒：回身。',
                        modelPrompt=f'0–1.333s: Plant. 1.333–2s: Turn. Arms {en}. 2–4s: Return.')
            (root/name).write_text(json.dumps(data),encoding='utf8')
        api['prepare'](self.source,root/'a',root/'b',2,self.directory)
        prompt = json.loads((self.directory/'shot.json').read_text(encoding='utf8'))['prompt']
        self.assertIn('Arms reach.',prompt)
        self.assertNotIn('single strong accent at the midpoint',prompt)
        self.assertNotIn('Turn.',prompt)

    def test_bounded_opening_and_ending(self):
        a = api['read_json'](self.source.parent/'a')
        a['modelPrompt'] += '\nMusic.'
        a['displayPrompt'] += '\n音乐。'
        for n,zh,en in [(1,'落地','Plant'),(3,'回身','Return')]:
            b = dict(a,displayPrompt=a['displayPrompt'].replace(zh,'轻移'),
                     modelPrompt=a['modelPrompt'].replace(en,'Glide'))
            self.assertIn('Glide',api['local_action'](a,b,n)[2])
            b['modelPrompt'] += ' More.'
            with self.assertRaises(ValueError):
                api['local_action'](a,b,n)

    def test_all_counts_inside_a_resampled_phrase_are_needed(self):
        a,b = [api['read_json'](self.source.parent/name) for name in ['a','b']]
        for take in (a,b):
            take['modelPrompt'] = take['modelPrompt'].replace('Turn. Arms','(5) Turn. (6) Arms')
            take['displayPrompt'] = take['displayPrompt'].replace('转身。','（5）转身。（6）')
        self.assertIn('(5) Turn. (6) Arms reach.',api['local_action'](a,b,2)[2])
        b['modelPrompt'] = b['modelPrompt'].replace('(5)','')
        with self.assertRaises(ValueError):
            api['local_action'](a,b,2)

    def test_auto_spin_is_measured_and_cannot_shrink_to_fit(self):
        root = self.directory.parent
        plan = dict(h3Mode='first_last',durationSeconds=4,
                    actingCues=[dict(range=t) for t in ['0–1','1–3','3–4']],
                    modelPrompt='From 0–1 seconds, wind up. From 1–3 seconds, headspin through full revolutions. From 3–4 seconds, catch.',
                    displayPrompt='0–1秒：蓄力。1–3秒：头转多圈。3–4秒：落地。')
        draft = root/'draft.json'
        draft.write_text(json.dumps(plan),encoding='utf8')
        def make(name, spans, invert=True, animate=True, drift=0):
            data = np.zeros((107,96,96,3),dtype=np.uint8)
            data[:,:,:,0] = 250
            data[:,20:76,32:64] = [32,180,38]
            data[:,20:31,32:64] = [240,220,18]
            for lo,hi in spans:
                for i in range(lo,hi):
                    if animate:
                        data[i,31:76,32:64] = [32,40+int(35*(1+np.cos(i*np.pi/5))),208] if i%10<5 else [32,211,45]
                    if invert:
                        data[i] = data[i,::-1]
                    if drift:
                        data[i] = np.roll(data[i], round(drift*np.sin(i*np.pi/5)), axis=1)
            path = root/(name+'.mp4')
            clip(path,data)
            return path
        for i,(begin,end) in enumerate([(26,68),(33,80)]):
            src = make(str(i),[(begin,end)])
            d = root/('pair'+str(i))
            result = spin['prepare'](src,draft,draft,'both',d)
            self.assertEqual(result['observed'],[begin,end-1])
            first,last = result['protected']
            self.assertLess(first,begin)
            self.assertGreaterEqual(last,end)
            for folder,word,span in [(d,'wind up',[first-21,first]),(d/'exit','catch',[last,last+21])]:
                self.assertIn(word,api['read_json'](folder/'shot.json')['prompt'])
                meta = api['read_json'](folder/'source.json')
                self.assertEqual([meta['lo'],meta['hi']],span)
        for src in [make('upright',[(25,73)],False),make('still',[(25,73)],True,False),
                    make('ambiguous',[(22,48),(55,82)]),make('late',[(43,90)])]:
            with self.assertRaises(ValueError):
                spin['prepare'](src,draft,draft,'both',root/'invalid')
            self.assertFalse((root/'invalid').exists())
        for drift in [2, 14]:
            src = make('orbit'+str(drift),[(25,73)],drift=drift)
            if drift == 2:
                self.assertEqual(spin['locate'](src,'head')['observed'],[25,72])
            else:
                with self.assertRaisesRegex(ValueError, '支点横向漂移'):
                    spin['prepare'](src,draft,draft,'both',root/'invalid')
                self.assertFalse((root/'invalid').exists())

    def test_transition_preserves_rotation_at_native_speed(self):
        root = self.directory.parent
        action = root/'transfer.txt'
        action.write_text('Carry the existing step into the turn.', encoding='utf8')
        prepare = api['prepare_transition']
        for first,last,side in [(20,68,'entry'),(25,86,'exit'),(61,42,'exit')]:
            with self.assertRaises(ValueError):
                prepare(self.source,first,last,side,action,root/'invalid')
        clip(self.render,self.frames)
        source = self.source
        for side,limits in [('entry',(5,26)),('exit',(78,99))]:
            directory = root/side
            prepare(source,26,78,side,action,directory)
            with self.assertRaises(ValueError):
                api['join'](source,directory,self.render,True,preserve_motion=True)
            with self.assertRaises(ValueError):
                api['join'](source,directory,self.render,False)
            result = api['join'](source,directory,self.render,True)
            self.assertEqual(tuple(result['anchors']),limits)
            self.assertEqual(result['retained'],87)
            source = directory/'review.mp4'
        with api['video'](self.source) as a, api['video'](source) as b:
            for i in range(107):
                x,y = api['read_frame'](a),api['read_frame'](b)
                if not (5<i<26 or 78<i<99):
                    np.testing.assert_array_equal(x,y)

    def test_ground_transfer_refuses_a_flying_entry_and_conflicting_draft(self):
        root = self.directory.parent
        for name,raise_by in [('ground',0),('jump',14)]:
            d = root/name
            d.mkdir()
            frames = np.concatenate([self.frames[:1]]*39)
            frames[19] = np.roll(frames[19],-raise_by,axis=0)
            clip(d/'review.mp4',frames)
            (d/'source.json').write_text(json.dumps(dict(hi=28,protected=[28,34])),encoding='utf8')
            if raise_by:
                with self.assertRaisesRegex(ValueError,'F19'):
                    spin['check_entry'](d)
            else:
                spin['check_entry'](d)
        plan = dict(actingCues=[dict(range=t) for t in ['0–1','1–3','3–4']],
                    modelPrompt='0–1s: Both feet lift. Roll onto the outer hip. 1–3s: Backspin for several revolutions. 3–4s: Catch.',
                    displayPrompt='0–1秒：起手。1–3秒：背转。3–4秒：落地。')
        with self.assertRaisesRegex(ValueError,'腾空'):
            spin['transfer'](plan,'entry')
        plan.update(actingCues=[dict(range=t) for t in ['0–1','1–3','3–3.5','3.5–4']],
                    modelPrompt='0–1s: Sweep. 1–3s: Backspin for several revolutions. 3–3.5s: Roll onto one hip. 3.5–4s: Rise on the beat. Match Picture 2.',
                    displayPrompt='0–1秒：起手。1–3秒：背转。3–3.5秒：侧滚。3.5–4秒：起身。')
        self.assertEqual(spin['transfer'](plan,'exit',dict(risingAtExit=True)),'Rise on the beat.')
        self.assertEqual(spin['transfer'](plan,'exit',dict(risingAtExit=False)),'Roll onto one hip.')

    def test_earlier_settle_requires_sustained_arrival(self):
        frames = np.zeros((14,96,96,3), dtype=np.uint8)
        frames[:,30:66,30:66] = [30,80,240]
        for landing in (7,11):
            path = self.source.parent/f'landing{landing}.mp4'
            sequence = frames.copy()
            sequence[:landing,30:66,66:80] = [30,80,240]
            sequence[4] = frames[4]  # Crossing the mark is not a sustained landing.
            clip(path,sequence)
            self.assertEqual(api['settle_index'](path,2,13),landing)
            with self.assertRaises(ValueError):
                api['settle_index'](path,2,11)

    def test_numbered_beat(self):
        def make_plan(beat):
            ranges = ['0–1.333','1.333–2.667','2.667–4']
            def script(unit, before, after):
                return ' '.join(r + unit + ' '.join(f'({n}) '+(after if n == beat else before)
                                for n in range(4*i+1,4*i+5)) for i,r in enumerate(ranges))
            return dict(h3Mode='first_last', durationSeconds=4,
                        actingCues=[dict(range=r) for r in ranges],
                        displayPrompt=script('秒：', '回弹。', '滚肩。'),
                        modelPrompt=script('s:', 'Bounce.', 'Roll the shoulder.'))

        old, new = make_plan(0), make_plan(11)
        local = api['local_action']
        self.assertEqual(local(old, new, 3, 11), (10/3, 11/3, 'Roll the shoulder.'))
        for phrase, beat in [(2,11), (3,12), (3,0), (3,13)]:
            with self.assertRaises(ValueError):
                local(old, new, phrase, beat)
        for n in [1, 12]:
            self.assertEqual(local(old,make_plan(n),1 if n==1 else 3,n)[2],'Roll the shoulder.')
        new['modelPrompt'] = new['modelPrompt'].replace('(9) Bounce.', '(9) Turn.')
        with self.assertRaises(ValueError):
            local(old,new,3,11)

    def test_carry_only_a_non_conflicting_expression(self):
        a,b = [api['read_json'](self.source.parent/name) for name in ['a','b']]
        def preceding(text):
            for item in (a,b):
                item['actingCues'][0]['en'] = text
            return api['local_action'](a,b,2)[-1]
        self.assertIn('Eyes stay focused.',preceding('Eyes stay focused.'))
        self.assertNotIn('Eyes',preceding('Eyes narrow before the kick.'))
        b['displayPrompt'] = b['displayPrompt'].replace('伸展。','伸展，闭眼。')
        b['modelPrompt'] = b['modelPrompt'].replace('Arms reach.', 'Arms reach, eyes close.')
        self.assertEqual(preceding('Eyes stay focused.'),'Arms reach, eyes close.')

    def merge(self):
        clip(self.render,self.frames)
        return api['join'](self.source,self.directory,self.render,True)

    def test_copy(self):
        result = self.merge()
        self.assertEqual(result['anchors'],[35,53])
        self.assertEqual(result['retained'],90)
        self.assertEqual(len(result['seams']),2)
        self.assertTrue((self.directory/'review.mp4').is_file())

    def test_motion_sampling(self):
        steps = np.ones(39)
        steps[10:13] = 20
        samples = api['select_motion_frames'](steps,30)
        self.assertTrue(np.all(np.diff(samples)>0))
        self.assertTrue({10,11,12}.issubset(set(samples)))
        self.assertEqual(samples[[0,1,-2,-1]].tolist(),[0,1,37,38])
        self.assertLessEqual(np.max(np.abs(samples-np.linspace(0,38,30))),2)
        clip(self.render,self.frames)
        metrics = api['join'](self.source,self.directory,self.render,True,True)
        self.assertEqual(metrics['retained'],90)
        self.assertEqual(len(metrics['sampled']),19)
        self.assertEqual(metrics['anchors'],[35,53])

    def test_worker_selected_frames_require_both_endpoints_and_forward_time(self):
        clip(self.render,self.frames)
        chosen = [*range(17),20,21]
        for invalid in (chosen[:-1], [*range(19)], [0,0,*chosen[2:]], [1,0,*chosen[2:]]):
            with self.assertRaisesRegex(ValueError,'越界或乱序'):
                api['join'](self.source,self.directory,self.render,True,True,motion_indices=invalid)
            self.assertFalse((self.directory/'review.mp4').exists())
        with self.assertRaisesRegex(ValueError,'动作跳变'):
            api['join'](self.source,self.directory,self.render,True,True,motion_indices=[*range(18),21])
        self.assertFalse((self.directory/'review.mp4').exists())
        result = api['join'](self.source,self.directory,self.render,True,True,motion_indices=chosen)
        self.assertEqual(result['sampled'],chosen)
        self.assertEqual(result['retained'],90)

    def test_single_accent_keeps_native_cadence_and_refuses_a_bad_cut(self):
        self.frames[2:20] = self.frames[0].copy()
        self.frames[4:7,38:52,60:80] = [32,10,180]
        self.frames[11:15,38:52,60:80] = [32,10,180]
        clip(self.render,self.frames)
        with self.assertRaisesRegex(ValueError,'无安全'):
            api['join'](self.source,self.directory,self.render,True,single_accent='left')
        self.assertFalse((self.directory/'review.mp4').exists())
        result = api['join'](self.source,self.directory,self.render,True,single_accent='right')
        self.assertEqual(result['retained'],90)
        self.assertEqual(result['sampled'],[*range(4),*range(7,22)])
        self.render.unlink()
        self.frames[7,24:72,34:62] = [180,30,30]
        clip(self.render,self.frames)
        with self.assertRaisesRegex(ValueError,'无安全'):
            api['single_accent_frames'](self.render,22,19,'right')

    def test_rejection(self):
        digest = api['digest'](self.source)
        for i in [1,-2,8]:
            with self.subTest(i=i):
                saved = self.frames[i].copy()
                self.frames[i] = [255,0,0] if i==8 else np.roll(saved,23,axis=1)
                with self.assertRaisesRegex(ValueError,'背景色差|动作跳变'):
                    self.merge()
                self.assertFalse((self.directory/'review.mp4').exists())
                self.assertEqual(digest,api['digest'](self.source))
                self.render.unlink()
                self.frames[i] = saved


if __name__ == '__main__':
    unittest.main()
