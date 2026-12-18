"""Synthetic motion checks. Production weights and network are not needed."""
import runpy
import unittest
from pathlib import Path

import numpy as np

api = runpy.run_path(str(Path(__file__).resolve().parents[1]/'worker/src/h3/motion_repair.py'))


def pose(top=42, eye=12, left=55, right=118):
    mask = np.zeros((192,192), dtype=bool)
    mask[top:155,65:111] = True
    mask[74:111,left:right] = True
    return dict(top=top, light=90., eye=eye, base=154, mask=mask, head=95, body=88, bg=np.zeros(3),
                tip=left, far=right, active=88-left, passive=right-88)


class TestMotionRepair(unittest.TestCase):
    def test_guard(self):
        req = dict(first=2,last=9,action='strike')
        source = [pose() for _ in range(14)]
        clip = [pose(left=x) for x in (55,54,52,47,41,42,49,51,52,55)]
        self.assertEqual(api['inspect'](clip,source,req)['issues'],[])
        clip[4] = pose(left=41,right=139)
        self.assertIn('opposite',api['inspect'](clip,source,req)['issues'])
        for p in clip[3:8]:
            p.update(eye=0,head=75)
        issues = api['inspect'](clip,source,req)['issues']
        self.assertIn('eye',issues)
        self.assertIn('direction',issues)

    def test_worse_seam(self):
        check = api['worse_seam']
        good = dict(silhouetteChange=.0757,originalChange=.2267)
        jump = dict(silhouetteChange=.2363,originalChange=.1603)
        self.assertFalse(check(dict(seams=[good, good])))
        self.assertTrue(check(dict(seams=[good, jump])))

    def test_no_flash_and_no_repeated_or_reversed_frames(self):
        req = dict(first=2,last=9,action='settle')
        source = [pose() for _ in range(14)]
        raw = [pose(top=42+round(5*np.sin(i*np.pi/21)**2)) for i in range(22)]
        raw[5].update(light=140.)
        raw[10].update(tip=45)
        frames = api['settle_frames'](raw,source,req)
        self.assertEqual(len(frames),10)
        self.assertEqual(frames,sorted(set(frames)))
        self.assertEqual((frames[0],frames[-1]),(0,21))
        self.assertTrue({5,10}.isdisjoint(frames))
        self.assertIsNone(api['settle_frames']([pose() for _ in range(22)],source,req))

    def test_weight_settles(self):
        req = dict(first=2,last=9,action='settle')
        source = [pose() for _ in range(14)]
        check = lambda levels: api['inspect']([pose(top=x) for x in levels],source,req)['issues']
        self.assertEqual(check([42,43,44,45,45,44,43,42,42,42]),[])
        self.assertIn('settle',check([42]*10))
        self.assertIn('settle',check([42,45]*4+[42,42]))
        self.assertIn('settle',check([42,40,40,40,41,42,43,43,42,42]))
        # A hat dipping without any displacement of the silhouette
        # does not show weight settling.
        hat = [pose() for _ in range(10)]
        hat[4].update(top=45)
        self.assertIn('settle',api['inspect'](hat,source,req)['issues'])

    def test_settling_requires_a_downward_then_an_upward_clip(self):
        req = dict(first=2,last=9,action='settle')
        source = [pose() for _ in range(14)]
        down = [pose(top=y) for y in [42,44,45,47,48]]
        up = down[::-1]
        choice = api['choose'](source,[up,down],req)
        self.assertEqual([w['source'] for w in choice],[1,0])
        with self.assertRaisesRegex(ValueError,'没有可用'):
            api['choose'](source,[up,up],req)

    def test_two_already_extended_clips_do_not_form_a_strike(self):
        req = dict(first=2,last=9,action='strike')
        source = [pose(left=65) for _ in range(14)]
        source[10] = pose(left=5)
        approach = [pose(left=x) for x in [65,60,52,45,36]]
        reach = [pose(left=x) for x in [26,22,17,10,5]]
        choice = api['choose'](source,[reach,approach],req)
        self.assertEqual([w['source'] for w in choice],[1,0])
        with self.assertRaisesRegex(ValueError,'没有可用'):
            api['choose'](source,[reach,reach],req)

    def test_replacement_cannot_reuse_the_failed_excerpts(self):
        req = dict(first=2,last=9,action='strike')
        source = [pose() for _ in range(14)]
        excerpt = [pose(left=x) for x in [55,52,48,45,43]]
        choose = api['choose']
        first = choose(source,[excerpt,excerpt],req)
        previous = dict(windows=first,issues=['eye'])
        self.assertIsNone(choose(source,[excerpt,excerpt],req,previous))
        second = choose(source,[excerpt*2,excerpt*2],req,previous)
        used = {w['source']:w['start'] for w in first}
        self.assertEqual({w['source'] for w in second},{0,1})
        self.assertTrue(all(abs(used[w['source']]-w['start'])>=4 for w in second))


if __name__=='__main__':
    unittest.main()
