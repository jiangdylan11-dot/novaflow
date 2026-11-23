"""Fast coarse split (target 2-5 min per screen), no recognition call, no per-element generation:
 1 bg pass (scene only) + 1 fg pass (solid UI, transparent) + 1 glass pass (UI incl. translucent boards and characters)
 [+ 1 board pass when a board is found] -> elements = connected parts of the fg alpha (labels joined to their button),
 boards/characters = what only the glass pass holds -> every element redrawn clean in a few packed sheets (one
 generation each) -> placed back -> PSD.
usage: python -I fast.py <image> <out_dir>"""
import json, sys, time, math
from pathlib import Path
import os, sys
from pathlib import Path
_PA = Path(__file__).resolve().parents[1]                      # prompt_assistant
for _p in (str(_PA), str(_PA.parent), str(Path(__file__).resolve().parent)):
    if _p not in sys.path:
        sys.path.insert(0, _p)
COMFY_URL = os.environ.get("FOART_SPLIT_COMFY", "http://127.0.0.1:8188")
COMFY_ROOT = os.environ.get("FOART_SPLIT_COMFY_ROOT", r"C:/ProgramData/Foart/AI-Runtime/engine/ComfyUI")
MODELS_DIR = os.environ.get("FOART_SPLIT_MODELS", r"E:/Foart/models")
import cv2, numpy as np
from PIL import Image
from ui_layer_split import Comfy
from ui_split_full_canvas import render_pass
from sheet import local_sheet
import ui_split_psd

URL = COMFY_URL
P_BG = "在原图基础上移除所有游戏界面、转轴盘面和符号、面板、文字、按钮，以及站在场景前面的角色、动物和车辆。只保留完整的场景背景，补全被遮挡的部分。"
P_LEFT = "移除画面中间的物体（成堆的东西、道具、角色或界面元素），把它原来占据的位置补成与周围一致的地面和背景。画面其余部分保持不变。"
P_BG_KEEP = "在原图基础上移除所有游戏界面、转轴盘面和符号、面板、文字、按钮，以及站在场景前面的角色、动物和车辆。场景本身原有的景物（建筑、门楼、栏杆、月亮、灯火、地面上的东西）全部保持原样不动，只补全被遮挡的部分，得到完整的场景背景。"
P_FG = ("删除转轴盘面的底色、格子和格线，以及所有场景、背景、地面和角色。仅保留原位置的每一个游戏界面元素：每一个转轴符号（包括它们自带的"
        "相框、文字和超出格子的部分）、横幅、标题牌、按钮、按钮下面的文字标签、面板和界面文字，完整保留每个图案。把背景直接改成透明通道。"
        "保留原画，不重新排列，所有图形之间透明。")
P_GLASS = ("删除所有场景、天空、云、背景、地面和远景。保留原位置的全部游戏界面元素：每一个转轴符号、转轴底板和格子、横幅、标题牌、按钮、"
           "余额条、面板，以及所有界面文字；同时保留站在场景前面的角色、动物、车辆和成堆的物件。半透明的玻璃底板和圆形按钮底保持半透明。把背景直接改成透明通道。保留原画，不重新排列。")
P_BOARD = ("把转轴盘面里的所有符号、图标和格子里的文字全部删除，只留下空的盘面、格子、格线和原来的底色与光影；盘面以外的一切保持原样，不移动任何东西。")
P_SHEET = ("This is a sprite sheet of separate game UI elements on a flat grey background. Redraw the sheet as a clean production "
           "RGBA sprite sheet on native transparent alpha: every element stays at the same position and size, keeping exactly its "
           "shape, colours, frame, icon and lettering. Complete any part that is cut or missing. No grey, no borders, no backdrop: "
           "everything around the elements is fully transparent.")
GREY = 201
T = {}


def mor(m, op, r):
    return cv2.morphologyEx(m.astype(np.uint8), op, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))).astype(bool)


def tick(name, t0=[None]):
    now = time.monotonic()
    if t0[0] is not None:
        T[name] = round(now - t0[0], 1)
    t0[0] = now


def rgba_pass(com, src, prompt, seed, tries=3):
    for k in range(tries):
        im = render_pass(com, src, prompt, seed + k * 7919).convert("RGBA").resize(src.size, Image.LANCZOS)
        a = np.asarray(im.getchannel("A"))
        if (a > 230).mean() > .03 and (a < 16).mean() > .1:
            return np.asarray(im)
    return np.asarray(im)


def components(alpha, min_area, thr=128):
    m = alpha > thr
    n, lb, st, _ = cv2.connectedComponentsWithStats(mor(m, cv2.MORPH_CLOSE, 2).astype(np.uint8), 8)
    out = []
    for i in range(1, n):
        if st[i, 4] >= min_area:
            out.append(dict(mask=(lb == i) & mor(m, cv2.MORPH_DILATE, 1), box=[int(st[i, 0]), int(st[i, 1]), int(st[i, 0] + st[i, 2]), int(st[i, 1] + st[i, 3])]))
    return out


def join_labels(parts, captions=True):
    """a small part (a caption, a value) right under/over or inside a bigger one belongs to it"""
    parts = sorted(parts, key=lambda p: -p["mask"].sum())
    keep = []
    for p in parts:
        x0, y0, x1, y1 = p["box"]; best = None
        for q in keep:
            X0, Y0, X1, Y1 = q["box"]
            ox = min(x1, X1) - max(x0, X0)
            gap = max(y0 - Y1, Y0 - y1, 0)
            small = p["mask"].sum() < .5 * q["mask"].sum()
            inside = x0 >= X0 - 2 and x1 <= X1 + 2 and y0 >= Y0 - 2 and y1 <= Y1 + 2
            if inside and small:          # really inside it (in a hole of it), not merely inside the box of a sprawling part
                if "filled" not in q:
                    from ui_layer_split import _fill_holes
                    q["filled"] = _fill_holes(mor(q["mask"], cv2.MORPH_CLOSE, 3))
                inside = (q["filled"] & p["mask"]).sum() > .5 * p["mask"].sum()
            # a caption sits under something about its own width (a button), not under a long bar
            cap = p["mask"].sum() < .3 * q["mask"].sum() and (y1 - y0) < .6 * (Y1 - Y0)
            if small and (inside or (captions and cap and ox > .5 * (x1 - x0) and gap < 18 and (x1 - x0) > .35 * (X1 - X0))):
                best = q; break
        if best:
            best["mask"] = best["mask"] | p["mask"]
            best.pop("filled", None)
            best["box"] = [min(best["box"][0], x0), min(best["box"][1], y0), max(best["box"][2], x1), max(best["box"][3], y1)]
        else:
            keep.append(p)
    return keep


def pack(items, W=1024, Hmax=1280, gap=28, k=1.5):
    """shelf packing at one scale k (elements wider than the sheet shrink to fit); returns sheets of placements"""
    sheets, cur, x, y, row = [], [], gap, gap, 0
    for it in sorted(items, key=lambda it: -(it["crop"].height)):
        big = max(it["crop"].width, it["crop"].height)
        k_ = k if big < 220 else (1.25 if big < 340 else 1.0)          # small pieces are enlarged, big ones drawn at their own size
        s = min(k_, (W - 2 * gap) / it["crop"].width, (Hmax - 2 * gap) / it["crop"].height)
        w, h = max(1, round(it["crop"].width * s)), max(1, round(it["crop"].height * s))
        if x + w + gap > W:
            x, y, row = gap, y + row + gap, 0
        if y + h + gap > Hmax:
            sheets.append(cur); cur, x, y, row = [], gap, gap, 0
        cur.append(dict(it=it, x=x, y=y, w=w, h=h, s=s)); x += w + gap; row = max(row, h)
    if cur:
        sheets.append(cur)
    return sheets


def fill(m):
    from ui_layer_split import _fill_holes
    return _fill_holes(m)


def miou(a, b):
    return (a & b).sum() / max(1, (a | b).sum())


def main():
    img, out = Path(sys.argv[1]), Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    srcI = Image.open(img).convert("RGB"); src = np.asarray(srcI); W, H = srcI.size; area = W * H
    srcf = src.astype(np.float32)
    com = Comfy(URL); tick("start")
    import threading
    _seg = {}

    SEG_ROOT, SEG_MODELS = COMFY_ROOT, MODELS_DIR

    def _load_seg():
        try:
            import os, torch
            import ui_layer_split as uls
            rmbg = os.path.join(SEG_ROOT, "custom_nodes", "ComfyUI-RMBG"); ckpt = os.path.join(SEG_MODELS, "sam3", "sam3.pt"); vit = os.path.join(SEG_MODELS, "vitmatte")
            for need, what in ((os.path.join(rmbg, "sam3"), "分割组件"), (ckpt, "分割模型"), (vit, "边缘细化模型")):
                if not os.path.exists(need):
                    raise uls.SplitError("当前算力节点缺少拆图所需的%s" % what)
            if rmbg not in sys.path:
                sys.path.insert(0, rmbg)
            from sam3.model_builder import build_sam3_image_model
            from transformers import VitMatteForImageMatting, VitMatteImageProcessor
            sg_ = object.__new__(uls.Segmenter); sg_.torch = torch; sg_.state = None; sg_.size = None; sg_.proc = None
            sg_._model = build_sam3_image_model(bpe_path=os.path.join(rmbg, "sam3", "assets", "bpe_simple_vocab_16e6.txt.gz"), device="cpu", eval_mode=True,
                                                checkpoint_path=ckpt, load_from_HF=False, enable_segmentation=True, enable_inst_interactivity=False)
            sg_.vit_proc = VitMatteImageProcessor.from_pretrained(vit); sg_.vit = VitMatteForImageMatting.from_pretrained(vit).eval()
            _seg["s"] = sg_
        except BaseException as err:
            _seg["e"] = err
    _seg_thread = threading.Thread(target=_load_seg, daemon=True); _seg_thread.start()

    def cached(name, make):
        p = out / name
        if not p.exists():
            Image.fromarray(make()).save(p)
        return np.asarray(Image.open(p))
    rgbp = lambda prompt, seed: (lambda: np.asarray(render_pass(com, srcI, prompt, seed).convert("RGB").resize((W, H), Image.LANCZOS)))
    # FAST_BG: "two" = a second background pass that is told to keep the scenery when the first lost some (about 35 s);
    #          "one" = the first pass only, scenery it lost becomes layers
    BG_TWO = __import__("os").environ.get("FAST_BG", "one") == "two"
    bg = cached("bg_pass.png", rgbp(P_BG, 91731)); tick("bg")
    fg = cached("fg.png", lambda: rgba_pass(com, srcI, P_FG, 275891972)); tick("fg")
    bp = cached("board.png", rgbp(P_BOARD, 51723)); tick("boardpass")
    bgf = bg.astype(np.float32)
    blur = lambda x, s=2: cv2.GaussianBlur(x, (0, 0), s)
    fgA = fg[..., 3]; fgm = fgA > 40
    # ---- figures: the segmentation model's own idea of characters / animals / vehicles / heaps (no recognition call)
    _seg_thread.join()
    if "e" in _seg:
        raise _seg["e"]
    seg = _seg["s"]

    def seg_on(on):
        if seg.vit is None:
            return                       # closed
        if on:
            seg._model.cuda(); seg.vit.cuda()
            if seg.proc is None:
                from sam3.model.sam3_image_processor import Sam3Processor
                seg.proc = Sam3Processor(seg._model, device="cuda")
        else:
            seg._model.cpu(); seg.vit.cpu(); seg.torch.cuda.empty_cache()

    def parked(make):                    # a full pass of the image model with the segmenter off the card
        def run():
            seg_on(False)
            try:
                return make()
            finally:
                seg_on(True)
        return run
    seg_on(True); seg.set_image(src)
    def inst(words, conf):
        res = []
        for m in seg.words(words, conf=conf):
            if m.sum() < .006 * area or m.sum() > .35 * area:
                continue
            if any(miou(m, r) > .5 for r in res):
                continue
            res.append(m)
        # one answer that is several others together (all three trains as one) is not an object of its own
        return [m for m in res if sum(1 for o in res if o is not m and (o & m).sum() > .8 * o.sum()) < 2]
    actors = inst(["character", "animal", "creature", "vehicle", "train"], .4)
    piles = [m for m in inst(["pile", "heap"], .4) if not any((m & a).sum() > .5 * m.sum() for a in actors)]
    # what a figure holds or carries (a donut, a staff, a bag) touches it and joins it
    things = [m for m in seg.words(["food", "toy", "tool", "weapon", "staff", "bag", "tail"], conf=.3) if m.sum() > 150]
    loose = [m for m in seg.words(["coin", "gem", "gold bar"], conf=.3) if m.sum() > 60]
    things = [m for m in things if not any((m & p_).sum() > .5 * m.sum() for p_ in piles + loose)]
    for i, a in enumerate(actors):                         # coins the figure's own outline swallowed at its feet
        for c in loose:
            if (c & a).sum() > .6 * c.sum() and c.sum() < .08 * a.sum():
                ys_, _ = np.nonzero(c); ya, _ = np.nonzero(a)
                if ys_.mean() > ya.min() + .75 * (ya.max() - ya.min()):
                    a = a & ~mor(c, cv2.MORPH_DILATE, 1)
        actors[i] = a      # a heap at its feet is its own layer
    for i, a in enumerate(actors):
        ys, xs = np.nonzero(a); ex = np.zeros((H, W), bool)
        ex[max(0, ys.min() - 20):ys.max() + 20, max(0, xs.min() - 20):xs.max() + 20] = True
        for _ in range(2):
            touch = mor(a, cv2.MORPH_DILATE, 3)
            for c in things:
                if (c & ex).sum() > .85 * c.sum() and (c & touch).any() and c.sum() < .6 * a.sum() and (c & ~a).sum() > 80:
                    a = a | c
        actors[i] = a
    tick("segment")
    # ---- board: the board pass took the symbols off; where it changed the screen are the symbols
    removed = blur(np.abs(bp.astype(np.float32) - srcf).mean(2)) > 28
    comps0 = components(fgA, 120)
    syms = [c for c in comps0 if (c["mask"] & removed).sum() > .4 * c["mask"].sum()]
    # the reel grid: the largest group of neighbouring symbols that forms at least 2 rows x 3 columns (a row of
    # buttons the board pass also touched is not a board)
    if syms:
        size = float(np.median([max(c["box"][2] - c["box"][0], c["box"][3] - c["box"][1]) for c in syms]))
        ctr = [((c["box"][0] + c["box"][2]) / 2, (c["box"][1] + c["box"][3]) / 2) for c in syms]
        seen, best = set(), []
        for i in range(len(syms)):
            if i in seen:
                continue
            grp, stack = [], [i]; seen.add(i)
            while stack:
                a = stack.pop(); grp.append(a)
                for b in range(len(syms)):
                    if b not in seen and abs(ctr[a][0] - ctr[b][0]) < 1.9 * size and abs(ctr[a][1] - ctr[b][1]) < 1.9 * size:
                        seen.add(b); stack.append(b)
            rows = len({round(ctr[k][1] / (.7 * size)) for k in grp}); cols = len({round(ctr[k][0] / (.7 * size)) for k in grp})
            if rows >= 2 and cols >= 3 and len(grp) > len(best):
                best = grp
        syms = [syms[k] for k in best]
    # a symbol inside the grid the board pass left standing: one more pass, kept where it did take it off
    if len(syms) >= 4:
        gx0, gy0 = min(c["box"][0] for c in syms), min(c["box"][1] for c in syms)
        gx1, gy1 = max(c["box"][2] for c in syms), max(c["box"][3] for c in syms)
        ids_ = {id(c) for c in syms}
        stay = [c for c in comps0 if id(c) not in ids_ and gx0 - 20 <= (c["box"][0] + c["box"][2]) / 2 <= gx1 + 20
                and gy0 - 20 <= (c["box"][1] + c["box"][3]) / 2 <= gy1 + 20 and c["mask"].sum() > 800]
        if stay:
            bpb = cached("board2.png", parked(rgbp(P_BOARD, 51723 + 7919))).astype(np.float32)
            bp = bp.copy(); took = 0
            for c in stay:
                if float((blur(np.abs(bpb - srcf).mean(2)) > 28)[c["mask"]].mean()) > .4:
                    x0_, y0_, x1_, y1_ = c["box"]; g_ = 14
                    w_ = cv2.GaussianBlur(mor(c["mask"], cv2.MORPH_DILATE, 10).astype(np.float32), (0, 0), 4)[..., None]
                    bp = (bp * (1 - w_) + bpb * w_).astype(np.uint8); syms.append(c); took += 1
            removed = blur(np.abs(bp.astype(np.float32) - srcf).mean(2)) > 28
            tick("boardpass2")
    board = None
    if len(syms) >= 4:
        sx0, sy0 = min(c["box"][0] for c in syms), min(c["box"][1] for c in syms)
        sx1, sy1 = max(c["box"][2] for c in syms), max(c["box"][3] for c in syms)
        rect = np.zeros((H, W), bool); rect[max(0, sy0 - 70):sy1 + 70, max(0, sx0 - 70):sx1 + 70] = True
        inner = np.zeros((H, W), bool); inner[sy0:sy1, sx0:sx1] = True
        plate = None
        # nothing that is a figure, a heap or another interface element belongs to the board's outline
        symids = {id(c) for c in syms}
        other = np.zeros((H, W), bool)
        for a_ in actors + piles:
            other |= a_
        for c in comps0:
            if id(c) not in symids and (c["mask"] & inner).sum() < .5 * c["mask"].sum():
                other |= c["mask"]
        rect &= ~mor(other, cv2.MORPH_DILATE, 4)
        # the board's outline: as the glass pass drew it (a translucent board), else where the board picture differs
        # from the clean background (an opaque board), else the symbols' own area
        for cand in (fill(mor((blur(np.abs(srcf - bgf).mean(2), 3) > 5) & rect, cv2.MORPH_CLOSE, 6)),
                     fill(mor((blur(np.abs(bp.astype(np.float32) - bgf).mean(2)) > 14) & rect, cv2.MORPH_CLOSE, 9))):
            n, lb, st, _ = cv2.connectedComponentsWithStats(mor(cand, cv2.MORPH_OPEN, 6).astype(np.uint8), 8)
            if n > 1:
                k = 1 + int(np.argmax([((lb == i) & inner).sum() for i in range(1, n)]))
                c_ = lb == k
                if (c_ & inner).sum() >= .7 * inner.sum() and c_.sum() <= 1.6 * inner.sum():
                    ys, xs = np.nonzero(c_); bx0, by0, bx1, by1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
                    if c_.sum() >= .85 * (bx1 - bx0) * (by1 - by0):       # a panel: its clean rounded box, not the ragged find
                        r_ = int(.04 * (bx1 - bx0)); box_ = np.zeros((H, W), np.uint8)
                        cv2.rectangle(box_, (int(bx0) + r_, int(by0)), (int(bx1) - 1 - r_, int(by1) - 1), 1, -1)
                        cv2.rectangle(box_, (int(bx0), int(by0) + r_), (int(bx1) - 1, int(by1) - 1 - r_), 1, -1)
                        for cx_, cy_ in ((bx0 + r_, by0 + r_), (bx1 - 1 - r_, by0 + r_), (bx0 + r_, by1 - 1 - r_), (bx1 - 1 - r_, by1 - 1 - r_)):
                            cv2.circle(box_, (int(cx_), int(cy_)), r_, 1, -1)
                        plate = box_ > 0; break
        if plate is None:
            plate = np.zeros((H, W), bool); plate[max(0, sy0 - 8):sy1 + 8, max(0, sx0 - 8):sx1 + 8] = True
        ys, xs = np.nonzero(plate)
        board = dict(mask=plate, box=[int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1])
    inboard = board["mask"] if board else np.zeros((H, W), bool)
    # symbols that show a character are symbols, not figures
    actors = [a for a in actors if (a & inboard).sum() < .5 * a.sum()]
    piles = [p for p in piles if (p & inboard).sum() < .5 * p.sum()]
    actm = np.zeros((H, W), bool)
    for a in actors:
        actm |= a
    # ---- interface elements: connected parts of the solid pass without the figures
    comps_ = components(np.where(mor(actm, cv2.MORPH_DILATE, 2), 0, fgA), 120, thr=40)
    inb_ = [c for c in comps_ if inboard[(c["box"][1] + c["box"][3]) // 2, (c["box"][0] + c["box"][2]) // 2]]
    oub_ = [c for c in comps_ if not inboard[(c["box"][1] + c["box"][3]) // 2, (c["box"][0] + c["box"][2]) // 2]]
    # reel symbols never take a neighbour as their caption (a letter above a framed symbol is its own symbol)
    ui = join_labels(inb_, captions=False) + join_labels(oub_)
    if board:
        inb = [e for e in ui if inboard[(e["box"][1] + e["box"][3]) // 2, (e["box"][0] + e["box"][2]) // 2]]
        if len(inb) >= 4:
            mh = float(np.median([e["box"][3] - e["box"][1] for e in inb])); mw = float(np.median([e["box"][2] - e["box"][0] for e in inb]))
            for e in inb:
                x0, y0, x1, y1 = e["box"]
                if (y1 - y0) < 1.6 * mh and (x1 - x0) < 1.6 * mw:
                    continue
                m1 = seg.box((x0, y0, x1, y1), union=False)     # the biggest single object inside
                if m1 is None:
                    continue
                m1 = fill(m1) & e["mask"]; rest = e["mask"] & ~mor(m1, cv2.MORPH_DILATE, 1)
                rest = mor(rest, cv2.MORPH_OPEN, 3)
                if m1.sum() > .25 * e["mask"].sum() and rest.sum() > .25 * e["mask"].sum():
                    parts_ = []
                    for mm_ in (m1, e["mask"] & ~m1):
                        ys, xs = np.nonzero(mm_)
                        parts_.append(dict(mask=mm_, box=[int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]))
                    ui[:] = [u for u in ui if u is not e] + parts_
    for e in ui:
        # a see-through plate (balance bar, round button base) keeps the pass's own drawing: a redrawn sprite is opaque
        e.update(kind="ui", pas="fg", glass=float((fgA[e["mask"]] < 220).mean()) > .35)
    # elements that touch came out as one part (a button sitting on a banner's end): the segmentation model's own
    # buttons / signs inside a wide part are cut out as elements in front, the rest is completed under them
    inst_ui = [m for m in seg.words(["button", "sign", "badge", "label"], conf=.3) if m.sum() > 600]
    out_ui = []
    for e in ui:
        x0, y0, x1, y1 = e["box"]; em = e["mask"]; tot = float(em.sum())
        if e.get("glass") or (x1 - x0) < .45 * W or inboard[(y0 + y1) // 2, (x0 + x1) // 2]:
            out_ui.append(e); continue
        fronts = []
        for m in sorted(inst_ui, key=lambda m: m.sum()):          # the finest pieces first (a button, then the bar, not both as one)
            inside = float((m & em).sum())
            if inside > .85 * m.sum() and .06 * tot < inside < .6 * tot and not any((m & f).sum() > .3 * m.sum() for f in fronts):
                f_ = fill(m) & em
                # a small button in the middle of a bar belongs to the bar: taking it out would cut the bar in two
                n2, _, st2, _ = cv2.connectedComponentsWithStats(mor(em & ~mor(f_, cv2.MORPH_DILATE, 2), cv2.MORPH_OPEN, 2).astype(np.uint8), 8)
                bigs = sum(1 for i2 in range(1, n2) if st2[i2, 4] > .12 * tot)
                if bigs >= 2 and f_.sum() < .15 * tot:
                    continue
                fronts.append(f_)
        if not fronts:
            out_ui.append(e); continue
        allf = np.zeros((H, W), bool)
        for f in fronts:
            allf |= f
        rest = mor(em & ~mor(allf, cv2.MORPH_DILATE, 1), cv2.MORPH_OPEN, 2)
        n_, lb_, st_, _ = cv2.connectedComponentsWithStats(rest.astype(np.uint8), 8)
        # a leftover piece that hangs on one of them (a pickaxe on the end of a sign) belongs to it: one object, one layer
        kept_ = set()
        for i_ in range(1, n_):
            if st_[i_, 4] <= 400:
                continue
            mm_ = lb_ == i_; nr_ = mor(mm_, cv2.MORPH_DILATE, 5)
            touch = [int((nr_ & f).sum()) for f in fronts]
            k_ = int(np.argmax(touch))
            if touch[k_] > 30 and st_[i_, 4] < fronts[k_].sum():
                # (the thin seam between the two goes with it)
                fronts[k_] = fronts[k_] | mm_ | (em & mor(mm_, cv2.MORPH_DILATE, 3) & mor(fronts[k_], cv2.MORPH_DILATE, 3))
            else:
                kept_.add(i_)
        allf = np.zeros((H, W), bool)
        for f in fronts:
            allf |= f
        for i_ in range(1, n_):
            if i_ in kept_:
                mm_ = lb_ == i_
                out_ui.append(dict(kind="ui", pas="fg", glass=False, under=True, front=allf, mask=mm_,
                                   box=[int(st_[i_, 0]), int(st_[i_, 1]), int(st_[i_, 0] + st_[i_, 2]), int(st_[i_, 1] + st_[i_, 3])]))
        for f in fronts:
            ys, xs = np.nonzero(f)
            # of two pieces that touch, the bigger one lies under the smaller and is completed behind it
            nb_ = [g for g in fronts if g is not f and (mor(f, cv2.MORPH_DILATE, 4) & g).any()]
            und = any(g.sum() < f.sum() for g in nb_)
            d_ = dict(kind="ui", pas="fg", glass=float((fgA[f] < 220).mean()) > .35, mask=f, box=[int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1])
            if und:
                oth = np.zeros((H, W), bool)
                for g in nb_:
                    if g.sum() < f.sum():
                        oth |= g
                d_.update(under=True, front=oth)
            out_ui.append(d_)
    ui = out_ui
    # of two interface elements that touch, the bigger one lies under the smaller (a pickaxe on the end of a sign) and is
    # completed behind it
    for e in ui:
        if e.get("glass") or e.get("front") is not None:
            continue
        near_ = mor(e["mask"], cv2.MORPH_DILATE, 4); oth = np.zeros((H, W), bool)
        for g in ui:
            if g is not e and g["mask"].sum() < .6 * e["mask"].sum() and (near_ & g["mask"]).sum() > 40:
                oth |= g["mask"]
        if oth.any():
            e.update(under=True, front=oth)
    uim = np.zeros((H, W), bool)
    for e in ui:
        uim |= e["mask"]
    # ---- figures as layers: every actor; a heap only when the background pass took it away
    dbg = blur(np.abs(srcf - bgf).mean(2))
    props = []
    def add_prop(m, why):
        m = m & ~mor(uim, cv2.MORPH_DILATE, 1)
        if m.sum() < 1500:
            return
        m = fill(mor(m, cv2.MORPH_CLOSE, 2))
        ys, xs = np.nonzero(m)
        props.append(dict(kind="fig", pas="src", why=why, mask=m, box=[int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]))
    for a in actors:
        add_prop(a, "actor")
    for p in piles:
        # a small heap lying in front is its own layer; a big one (a hall full of coins) is scenery unless the
        # background pass took it away, then it has to live in a layer
        if p.sum() < .04 * area or float(np.median(dbg[mor(p, cv2.MORPH_ERODE, 3)])) > 30:
            add_prop(p, "heap")
    propm = np.zeros((H, W), bool)
    for p in props:
        propm |= p["mask"]
    # ---- scenery the background pass lost where no layer lies (a moon behind a title, a gate behind the buttons):
    #  a second pass that is told to keep the scenery is tried, the one closer to the screen in the free area wins;
    #  what is still missing after that and is an object of its own (a vault door) becomes a layer
    grown = mor(uim | inboard, cv2.MORPH_DILATE, 12) | mor(propm, cv2.MORPH_DILATE, 22)
    freeb = ~mor(grown, cv2.MORPH_DILATE, 6)
    def lost_parts(dm):
        lm = mor((dm > 16) & freeb, cv2.MORPH_OPEN, 3)
        n, lb, st, _ = cv2.connectedComponentsWithStats(lm.astype(np.uint8), 8)
        return [(int(st[i, 0]), int(st[i, 1]), int(st[i, 0] + st[i, 2]), int(st[i, 1] + st[i, 3])) for i in range(1, n) if st[i, 4] >= 1500], int(lm.sum())
    lost, lost_px = lost_parts(dbg)
    nlost = len(lost)
    print("lost scenery share %.4f parts %d" % (lost_px / area, len(lost)), flush=True)
    if lost and (BG_TWO or len(lost) >= 5):
        bg2 = cached("bg_keep.png", parked(rgbp(P_BG_KEEP, 91731)))
        d2 = blur(np.abs(srcf - bg2.astype(np.float32)).mean(2))
        lost2, lost_px2 = lost_parts(d2)
        if lost_px2 < .6 * lost_px:
            bg, bgf, dbg, lost = bg2, bg2.astype(np.float32), d2, lost2
        tick("bgkeep")
    free2 = ~mor(uim | propm | inboard, cv2.MORPH_DILATE, 10)
    for b_ in lost:
        if (b_[2] - b_[0]) * (b_[3] - b_[1]) > .12 * area:
            continue
        m = seg.box(b_, union=True)
        if m is not None and (m & free2).sum() > .7 * m.sum() and m.sum() > 2500:
            if m.sum() > .008 * area:
                add_prop(m, "lost")
            else:        # a small bit of scenery the pass dropped (a ledge, a lamp): back into the background as the screen shows it
                w_ = cv2.GaussianBlur(mor(m & free2, cv2.MORPH_DILATE, 2).astype(np.float32), (0, 0), 1.5)[..., None]
                bg = (bgf * (1 - w_) + srcf * w_).clip(0, 255).astype(np.uint8); bgf = bg.astype(np.float32)
    propm = np.zeros((H, W), bool)
    for p in props:
        propm |= p["mask"]
    for p in props:
        p["alpha"] = seg.matte(src, p["mask"])
    seg._model = None; seg.close(); tick("parts")
    # ---- sprites: everything opaque is redrawn clean in a few packed sheets
    PAS = dict(fg=fg)
    items = []
    for e in ui + props:
        x0, y0, x1, y1 = e["box"]; mg = 6
        front = None
        if e["kind"] == "fig":
            front = uim | (propm & ~e["mask"])
        elif not e.get("glass"):
            front = e.get("front")
            if (mor(e["mask"], cv2.MORPH_DILATE, 5) & propm).any():      # a figure stands in front of it: completed behind the figure too
                front = propm if front is None else (front | propm)
        ex = [mg, mg, mg, mg]                                 # left, top, right, bottom
        if front is not None:
            near = mor(e["mask"], cv2.MORPH_DILATE, 6) & front
            if near.any():
                ys, xs = np.nonzero(near)
                gx, gy = min(120, int(.3 * (x1 - x0))), min(120, int(.3 * (y1 - y0)))
                if xs.min() <= x0 + 2: ex[0] += gx
                if ys.min() <= y0 + 2: ex[1] += gy
                if xs.max() >= x1 - 3: ex[2] += gx
                if ys.max() >= y1 - 3: ex[3] += gy
                e["hidden"] = True; e["hid"] = float(near.sum()) / max(1.0, float(e["mask"].sum()))
        X0, Y0, X1, Y1 = max(0, x0 - ex[0]), max(0, y0 - ex[1]), min(W, x1 + ex[2]), min(H, y1 + ex[3])
        if e["pas"] == "src":
            rgb, a = srcf[Y0:Y1, X0:X1], e["alpha"][Y0:Y1, X0:X1].astype(np.float32) / 255
        else:
            F = PAS[e["pas"]][Y0:Y1, X0:X1].astype(np.float32)
            rgb, a = F[..., :3], F[..., 3] / 255 * mor(e["mask"], cv2.MORPH_DILATE, 2)[Y0:Y1, X0:X1]
        it = dict(e=e, X0=X0, Y0=Y0, rgb=rgb, a=a, sprite=None, iou=None)
        if not e.get("glass"):
            g = rgb * a[..., None] + GREY * (1 - a[..., None])
            it["crop"] = Image.fromarray(g.clip(0, 255).astype(np.uint8)); it["ref"] = a > .5
        items.append(it)
    solo = lambda it: (it["e"]["kind"] == "fig" and it["e"].get("hidden") and it["e"].get("why") == "actor"
                       and __import__("os").environ.get("COARSE_COMPLETE") != "0")
    sheets = pack([it for it in items if "crop" in it and not solo(it)])
    store = out / "sheetcache"; store.mkdir(exist_ok=True)
    for si, sh in enumerate(sheets):
        Wd = 1024; Hd = max(256, math.ceil((max(p["y"] + p["h"] for p in sh) + 28) / 32) * 32)
        canvas = Image.new("RGB", (Wd, Hd), (GREY,) * 3)
        for p in sh:
            canvas.paste(p["it"]["crop"].resize((p["w"], p["h"]), Image.LANCZOS), (p["x"], p["y"]))
        canvas.save(out / ("sheet_in_%d.png" % si))
        try:
            raw, _ = local_sheet(com, canvas, P_SHEET, 86417, store)
        except ValueError:
            continue
        raw = raw.convert("RGBA").resize((Wd, Hd), Image.LANCZOS); raw.save(out / ("sheet_out_%d.png" % si))
        R = np.asarray(raw)
        for p in sh:
            it = p["it"]; cw, ch = it["crop"].size
            spr = np.asarray(Image.fromarray(R[p["y"]:p["y"] + p["h"], p["x"]:p["x"] + p["w"]]).resize((cw, ch), Image.LANCZOS)).copy()
            ref = it["ref"]; best = (-1, 0, 0); sa0 = spr[..., 3] > 128
            for dy in range(-4, 5):
                for dx in range(-4, 5):
                    sa = np.roll(np.roll(sa0, dy, 0), dx, 1)
                    # a figure may come back fuller (its hidden part drawn): it only has to contain what is visible
                    sc_ = (sa & ref).sum() / max(1, ref.sum()) if (it["e"]["kind"] == "fig" or it["e"].get("hidden")) else miou(sa, ref)
                    if sc_ > best[0]:
                        best = (sc_, dx, dy)
            spr = np.roll(np.roll(spr, best[2], 0), best[1], 1)
            both = (spr[..., 3] > 200) & ref
            same = float(np.abs(spr[..., :3][both].astype(np.float32) - it["rgb"][both]).mean()) if both.sum() > 50 else 99
            grow = (spr[..., 3] > 128).sum() / max(1, ref.sum())
            it["iou"] = round(float(best[0]), 3); it["same"] = round(same, 1); it["grow"] = round(float(grow), 2)
            ok = best[0] > (.9 if (it["e"]["kind"] == "fig" or it["e"].get("hidden")) else .8) and same < 30 and grow < 1.6
            if ok:
                it["sprite"] = spr
    tick("sheets")
    # ---- what is cut off or covered (a train behind a heap, a bar under a button): the packed sheet redraws it as cut,
    # so each such piece is drawn once more on its own, with room around it and a prompt that says what to finish
    WHAT = dict(actor="character, animal or vehicle", heap="pile of objects", lost="object")
    for it in items:
        e = it["e"]
        if not e.get("hidden") or "crop" not in it or __import__("os").environ.get("COARSE_COMPLETE") == "0":
            continue                      # (Dylan 2026-11-23: what another layer hides is completed here)
        what = WHAT.get(e.get("why"), "bar, plate or banner")
        cw_, ch_ = it["crop"].size
        s_ = min(1.6, 640 / cw_, 640 / ch_); gw, gh = round(cw_ * s_), round(ch_ * s_)
        Wg, Hg = -(-(gw + 40) // 32) * 32, -(-(gh + 40) // 32) * 32
        guide = Image.new("RGB", (Wg, Hg), (GREY,) * 3); ox, oy = (Wg - gw) // 2, (Hg - gh) // 2
        guide.paste(it["crop"].resize((gw, gh), Image.LANCZOS), (ox, oy))
        ref = it["ref"]
        if e["kind"] != "ui":
            if e.get("why") == "heap" and e.get("hid", 0) < .08:
                continue              # hardly anything of the heap is hidden
            if e.get("why") not in ("actor", "heap"):
                continue              # scenery that became a layer
            try:
                raw, _ = local_sheet(com, guide, "Only the %s shown in this reference, drawn whole as one complete standalone game asset. It is cut off "
                                     "where other things covered it: continue it naturally through those cut edges and finish it (a vehicle gets its whole "
                                     "front, wheels and chassis; a character its legs and feet; a bar or plate its hidden end, straight on in the same "
                                     "material). Keep everything that is visible exactly as it is, same size and position. No other objects, no backdrop. "
                                     "Produce a high-quality production RGBA sprite on native alpha. Clean antialiased edge." % what, 86417, store)
            except ValueError:
                continue
            spr = np.asarray(raw.convert("RGBA").resize((Wg, Hg), Image.LANCZOS).crop((ox, oy, ox + gw, oy + gh)).resize((cw_, ch_), Image.LANCZOS)).copy()
            ref = it["ref"]; best = (-1, 0, 0); sa0 = spr[..., 3] > 128
            for dy in range(-6, 7, 2):
                for dx in range(-6, 7, 2):
                    sa = np.roll(np.roll(sa0, dy, 0), dx, 1)
                    sc_ = (sa & ref).sum() / max(1, ref.sum())
                    if sc_ > best[0]:
                        best = (sc_, dx, dy)
            spr = np.roll(np.roll(spr, best[2], 0), best[1], 1)
            both = (spr[..., 3] > 200) & ref
            same = float(np.abs(spr[..., :3][both].astype(np.float32) - it["rgb"][both]).mean()) if both.sum() > 50 else 99
            grow = (spr[..., 3] > 128).sum() / max(1, ref.sum())
            e["completed"] = [round(float(best[0]), 3), round(same, 1), round(float(grow), 2)]
            if best[0] > .9 and same < 32 and (1.02 < grow or it["sprite"] is None) and grow < 1.9:
                it["sprite"] = spr; it["grow"] = round(float(grow), 2); it["iou"] = round(float(best[0]), 3); it["same"] = round(same, 1)
            continue
        if e.get("front") is None or (e["box"][2] - e["box"][0]) <= .3 * W:
            continue                  # a wide plate only
        if True:
            X0_, Y0_ = it["X0"], it["Y0"]
            scr = Image.fromarray(srcf[Y0_:Y0_ + ch_, X0_:X0_ + cw_].clip(0, 255).astype(np.uint8))
            g2 = Image.new("RGB", (Wg, Hg), (GREY,) * 3); g2.paste(scr.resize((gw, gh), Image.LANCZOS), (ox, oy))
            fr = e["front"][Y0_:Y0_ + ch_, X0_:X0_ + cw_]
            fy_, fx_ = np.nonzero(fr); ry_, rx_ = np.nonzero(ref)
            if len(fx_) == 0 or len(rx_) == 0:
                continue
            u_, v_ = (fx_.mean() - rx_.min()) / max(1, rx_.max() - rx_.min()), (fy_.mean() - ry_.min()) / max(1, ry_.max() - ry_.min())
            where_ = ("left end" if u_ < .33 else "right end" if u_ > .67 else "top edge" if v_ < .33 else "bottom edge" if v_ > .67 else "middle")
            for seed in (86417, 86418):
                try:
                    raw, _ = local_sheet(com, g2, "From this piece of a game screen keep only the one wide bar, plate, sign or banner in the middle, whole and "
                                         "alone, with the lettering, numbers, ornaments and tools that belong to it kept exactly as they are. Take away only the "
                                         "separate button or object that lies over its %s, and everything else around it. Do not redraw or restyle it: what is "
                                         "visible of it stays exactly as in the picture, same position, size, angle, shape and colours. Where that button or object "
                                         "covered it, paint in the hidden area so it becomes one complete standalone asset. Produce a high-quality production RGBA "
                                         "sprite on native alpha. Clean antialiased edge." % where_, seed, store)
                except ValueError:
                    continue
                sp2 = np.asarray(raw.convert("RGBA").resize((Wg, Hg), Image.LANCZOS).crop((ox, oy, ox + gw, oy + gh)).resize((cw_, ch_), Image.LANCZOS)).copy()
                a2 = sp2[..., 3] > 128
                rec = (a2 & ref).sum() / max(1, ref.sum()); grow2 = a2.sum() / max(1, ref.sum())
                both2 = (sp2[..., 3] > 200) & ref
                same2 = float(np.abs(sp2[..., :3][both2].astype(np.float32) - it["rgb"][both2]).mean()) if both2.sum() > 50 else 99
                under = a2 & fr                                  # what it shows where the smaller element lay must not be that element
                carried = float((np.abs(sp2[..., :3][under].astype(np.float32) - srcf[Y0_:Y0_ + ch_, X0_:X0_ + cw_][under]).mean(1) < 22).mean()) if under.sum() > 30 else 0.0
                # away from where the smaller element lay nothing of the plate may be lost (its own buttons, icons, lettering)
                away = both2 & ~mor(fr, cv2.MORPH_DILATE, 12)
                lost = float((np.abs(sp2[..., :3][away].astype(np.float32) - it["rgb"][away]).mean(1) > 45).mean()) if away.sum() > 50 else 1.0
                e["completed2"] = [round(float(rec), 3), round(same2, 1), round(float(grow2), 2), round(carried, 2), round(lost, 3)]
                print("plate in place", e["box"], e["completed2"], flush=True)
                # (and no whole thing of its own may be gone: a tool that belongs to it)
                gone = np.zeros(ref.shape, np.uint8); gone[away] = (np.abs(sp2[..., :3][away].astype(np.float32) - it["rgb"][away]).mean(1) > 45)
                nG, _, stG, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(gone, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)), 8)
                blob = int(stG[1:, 4].max()) if nG > 1 else 0
                print("plate blob", blob, flush=True)
                if rec > .9 and same2 < 40 and 1.02 < grow2 < 1.9 and carried < .5 and lost < .06 and blob < max(250, .012 * ref.sum()):
                    it["sprite"] = sp2; it["grow"] = round(float(grow2), 2); it["inplace"] = True; break
                if lost >= .06:
                    break                 # what lies on it is its own: asking again would only take it off again
    tick("complete")
    # ---- what is still standing in the background (an element or figure the pass did not take out) goes out
    def leftovers(bgf_):
        m_ = np.zeros((H, W), bool); n_ = 0
        for e in ui + props:
            core = mor(e["mask"], cv2.MORPH_ERODE, 3)
            if core.sum() > 80 and float(np.median(np.abs(bgf_[core] - srcf[core]).mean(1))) < (40 if e["kind"] == "fig" else 22):
                m_ |= mor(e["mask"], cv2.MORPH_DILATE, 12 if e["kind"] == "fig" else 10); n_ += 1
        return m_, n_
    left, nleft = leftovers(bgf)
    if left.any():
        ys_, xs_ = np.nonzero(left); pd_ = 96
        c0, r0, c1, r1 = max(0, xs_.min() - pd_), max(0, ys_.min() - pd_), min(W, xs_.max() + 1 + pd_), min(H, ys_.max() + 1 + pd_)
        if (c1 - c0) * (r1 - r0) < .6 * W * H:
            try:
                part = Image.fromarray(bg[r0:r1, c0:c1])
                redo = np.asarray(render_pass(com, part, P_LEFT, 91733).convert("RGB").resize(part.size, Image.LANCZOS)).astype(np.float32)
                wgt = cv2.GaussianBlur(left[r0:r1, c0:c1].astype(np.float32), (0, 0), 4)[..., None]
                trial = bgf.copy(); trial[r0:r1, c0:c1] = trial[r0:r1, c0:c1] * (1 - wgt) + redo * wgt
                still, _ = leftovers(trial)
                print("leftover crop", [int(c0), int(r0), int(c1), int(r1)], "before", int(left.sum()), "after", int(still.sum()), flush=True)
                lm_ = left[r0:r1, c0:c1]
                moved = float(np.abs(redo - bgf[r0:r1, c0:c1]).mean(2)[lm_].mean()) if lm_.any() else 0.0
                print("leftover moved %.1f" % moved, flush=True)
                if not still.any():
                    bg = trial.clip(0, 255).astype(np.uint8); bgf = bg.astype(np.float32); left = still
                elif moved < 9:
                    left = np.zeros((H, W), bool)          # asked to remove it, the model found nothing there to remove
                else:
                    left = still
            except Exception as err:
                print("leftover crop pass failed", str(err)[:120], flush=True)
        if left.any():
            bg = com.remove(bg, left, 4242); bgf = bg.astype(np.float32)
        tick("bgfix")
    Image.fromarray(bg).save(out / "background.png")
    import shadow as coarse
    entries = [(dict(groupPath=[], name="背景", x=0, y=0), Image.fromarray(bg).convert("RGBA"), None)]
    if board:
        x0, y0, x1, y1 = board["box"]; solid = board["mask"]
        gaps = mor(solid, cv2.MORPH_ERODE, 6) & ~mor(fgm, cv2.MORPH_DILATE, 4)
        S_, B_ = srcf[gaps], bgf[gaps]
        keep_err = float(np.abs(S_ - B_).mean()) if len(S_) > 200 else 0.0
        # how much of the clean background shows through the board: screen = k * background + c in the free cells
        k = None
        if len(S_) > 200 and float(B_.std(0).mean()) > 6:
            ks = [float(np.cov(B_[:, c], S_[:, c])[0, 1] / max(1e-6, B_[:, c].var())) for c in range(3)]
            k = float(np.clip(np.mean(ks), 0, 1))
            cst = (S_ - k * B_).mean(0)
            fit_err = float(np.abs(S_ - (k * B_ + cst)).mean())
        mode = "opaque"
        if keep_err < 6 or (k is not None and k >= .9 and fit_err < 10):
            mode = "none"            # no board plate on the screen, or the background pass kept it as scenery
        elif k is not None and .1 < k < .9 and fit_err < 12:
            mode = "glass"
        print("board", mode, "src-vs-bg", round(keep_err, 1), "k", None if k is None else round(k, 2), flush=True)
        if mode != "none":
            gaps0 = gaps
            gaps = mor(solid, cv2.MORPH_ERODE, 6) & ~mor(fgm, cv2.MORPH_DILATE, 13)      # clear of the symbols' own shadows and glow
            hole = solid & mor(fgm, cv2.MORPH_DILATE, 13)
            bpf = bp.astype(np.float32); use_bp = False
            if mode == "glass":
                op = 1 - k
                col = np.clip((srcf - k * bgf) / op, 0, 255)                         # the glass's own colour where it is free
            else:
                op = 1.0; col = srcf.copy()
                if float(np.abs(bpf[gaps0] - S_).mean()) < 12:                      # the board picture kept the board: it is the board, generated whole
                    wb = cv2.GaussianBlur(gaps0.astype(np.float32), (0, 0), 25)[..., None]
                    off = cv2.GaussianBlur((srcf - bpf) * gaps0[..., None], (0, 0), 25) / np.maximum(wb, 1e-3)
                    col = np.clip(bpf + off, 0, 255); use_bp = True
            # the plate under each symbol comes from its own cell (boards are checkered / lit per cell): the grid is
            # read from the symbols' rows and columns, a cell is filled from the free pixels inside it; a cell a framed
            # symbol covers whole takes the mean of its diagonal neighbours (same colour in a checker), else of all
            def lines(vals, size):
                vals = sorted(vals); groups = [[vals[0]]]
                for v in vals[1:]:
                    (groups[-1].append(v) if v - groups[-1][-1] < .5 * size else groups.append([v]))
                c = [float(np.mean(g)) for g in groups]
                if len(c) < 2:
                    return None
                step = float(np.median(np.diff(c)))
                return [c[0] - step / 2] + [(c[i] + c[i + 1]) / 2 for i in range(len(c) - 1)] + [c[-1] + step / 2]
            size_ = float(np.median([min(c["box"][2] - c["box"][0], c["box"][3] - c["box"][1]) for c in syms]))
            gx = lines([(c["box"][0] + c["box"][2]) / 2 for c in syms], size_); gy = lines([(c["box"][1] + c["box"][3]) / 2 for c in syms], size_)
            if use_bp:
                pass
            elif gx and gy:
                gx[0], gx[-1] = min(gx[0], x0), max(gx[-1], x1); gy[0], gy[-1] = min(gy[0], y0), max(gy[-1], y1)
                R, C = len(gy) - 1, len(gx) - 1
                mean = [[None] * C for _ in range(R)]
                rects = [[(int(max(0, gx[j])), int(max(0, gy[i])), int(min(W, gx[j + 1])), int(min(H, gy[i + 1]))) for j in range(C)] for i in range(R)]
                for i in range(R):
                    for j in range(C):
                        cx0, cy0, cx1, cy1 = rects[i][j]
                        f = gaps[cy0:cy1, cx0:cx1]
                        if f.sum() > .12 * f.size:
                            cc = col[cy0:cy1, cx0:cx1]; h_ = hole[cy0:cy1, cx0:cx1]
                            sg = max(6.0, .4 * (cx1 - cx0))
                            wn = cv2.GaussianBlur(f.astype(np.float32), (0, 0), sg)[..., None]
                            sm = cv2.GaussianBlur(cc * f[..., None], (0, 0), sg) / np.maximum(wn, 1e-3)
                            wh = cv2.GaussianBlur(mor(h_, cv2.MORPH_DILATE, 4).astype(np.float32), (0, 0), 5)[..., None]
                            mean[i][j] = cc[f].mean(0)
                            cc[:] = cc * (1 - wh) + sm * wh
                for i in range(R):
                    for j in range(C):
                        if mean[i][j] is not None:
                            continue
                        dg = [mean[a_][b_] for a_, b_ in ((i - 1, j - 1), (i - 1, j + 1), (i + 1, j - 1), (i + 1, j + 1)) if 0 <= a_ < R and 0 <= b_ < C and mean[a_][b_] is not None]
                        al_ = [mean[a_][b_] for a_ in range(R) for b_ in range(C) if mean[a_][b_] is not None]
                        v = np.mean(dg or al_, 0) if (dg or al_) else None
                        if v is not None:
                            cx0, cy0, cx1, cy1 = rects[i][j]
                            cc = col[cy0:cy1, cx0:cx1]; h_ = hole[cy0:cy1, cx0:cx1]; cc[h_] = v
                still = hole & (cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 1) > 2)      # (nothing: kept for clarity)
            else:
                w = cv2.GaussianBlur(gaps.astype(np.float32), (0, 0), 10)[..., None]
                sm = cv2.GaussianBlur(col * gaps[..., None], (0, 0), 10) / np.maximum(w, 1e-3)
                col = np.where(hole[..., None], sm, col)
            al = cv2.GaussianBlur(solid.astype(np.float32), (0, 0), 1.0) * op
            im = np.dstack([col, al * 255]).clip(0, 255).astype(np.uint8)
            entries.append((dict(groupPath=["转轴底框"], name="转轴底框", x=x0, y=y0), Image.fromarray(im[y0:y1, x0:x1], "RGBA"), None))
    log, lay = [], []
    for it in items:
        e = it["e"]
        if it["sprite"] is not None:
            im = Image.fromarray(it["sprite"], "RGBA"); how = "sheet"
        else:
            im = Image.fromarray(np.dstack([it["rgb"], it["a"] * 255]).clip(0, 255).astype(np.uint8), "RGBA"); how = "pass"
        cy, cx = (e["box"][1] + e["box"][3]) // 2, (e["box"][0] + e["box"][2]) // 2
        grp = "角色素材" if e["kind"] == "fig" else ("转轴素材" if inboard[cy, cx] else "界面")
        lay.append((grp, e, it, im, how))
    order = {"角色素材": 0, "转轴素材": 1, "界面": 2}
    # (of the elements that lie under something, the bigger one is the lower: a sign under the pickaxe on its end)
    lay.sort(key=lambda t: (order[t[0]], 0 if t[1].get("under") else 1,
                            -int(t[1]["mask"].sum()) if (t[1].get("under") and t[0] != "角色素材" and "mask" in t[1]) else (t[1]["box"][3] if t[0] == "角色素材" else t[1]["box"][1]), t[1]["box"][0]))
    upper = np.zeros((H, W), np.float32)
    allm = mor(uim | propm | inboard, cv2.MORPH_DILATE, 2)
    for grp, e, it, im, how in lay:
        if grp == "角色素材":
            sh_ = None
            # the shadow as the screen shows it: where the ground next to the figure's base is darker than the clean
            # background (its own irregular shape); only when that cannot be read, a fitted ellipse
            full_ = np.zeros((H, W), bool)
            a_ = np.asarray(im.getchannel("A")) > 60
            full_[it["Y0"]:it["Y0"] + a_.shape[0], it["X0"]:it["X0"] + a_.shape[1]] = a_[:H - it["Y0"], :W - it["X0"]]
            ys_, xs_ = np.nonzero(full_)
            if len(ys_):
                top_, bot_ = ys_.min(), ys_.max()
                zone = mor(full_, cv2.MORPH_DILATE, 26) & ~allm
                zone[:int(bot_ - .22 * (bot_ - top_)), :] = False
                lum_ = lambda x: cv2.GaussianBlur(x.astype(np.float32) @ np.float32([.299, .587, .114]), (0, 0), 1.5)
                dk = np.clip(1 - lum_(src) / np.maximum(lum_(bg), 1), 0, .85) * zone
                core_ = mor(dk > .12, cv2.MORPH_OPEN, 1)
                n_, lb_, st_, _ = cv2.connectedComponentsWithStats(core_.astype(np.uint8), 8)
                near_ = mor(full_, cv2.MORPH_DILATE, 5); keep_ = np.zeros((H, W), bool)
                for i_ in range(1, n_):
                    if st_[i_, 4] > 60 and ((lb_ == i_) & near_).any():
                        keep_ |= lb_ == i_
                if keep_.sum() > 250:
                    al_ = cv2.GaussianBlur(dk * mor(keep_, cv2.MORPH_DILATE, 3), (0, 0), 1.2)
                    ys2, xs2 = np.nonzero(al_ > .02)
                    bx0, by0, bx1, by1 = xs2.min(), ys2.min(), xs2.max() + 1, ys2.max() + 1
                    o_ = np.zeros((by1 - by0, bx1 - bx0, 4), np.uint8); o_[..., 3] = (al_[by0:by1, bx0:bx1] * 255).astype(np.uint8)
                    sh_ = (int(bx0), int(by0), Image.fromarray(o_, "RGBA"))
            if sh_ is None:
                try:
                    sh_ = coarse.contact_shadow(src, bg, im, it["X0"], it["Y0"], upper)
                except Exception:
                    sh_ = None
            if sh_:
                entries.append((dict(groupPath=["角色投影"], name="投影 %d" % (len(entries)), x=sh_[0], y=sh_[1]), sh_[2], None))
    cnt = {}
    for grp, e, it, im, how in lay:
        cnt[grp] = cnt.get(grp, 0) + 1
        entries.append((dict(groupPath=[grp], name="%s %d" % (grp[:2], cnt[grp]), x=it["X0"], y=it["Y0"]), im, None))
        log.append(dict(group=grp, box=e["box"], pas=e["pas"], why=e.get("why"), iou=it["iou"], same=it.get("same"), grow=it.get("grow"), how=how, completed=e.get("completed")))
    ui_split_psd.write(str(out / "分层.psd"), (W, H), entries)
    comp = Image.new("RGBA", (W, H))
    for r, im, _ in entries:
        t_ = Image.new("RGBA", (W, H)); t_.paste(im, (r["x"], r["y"])); comp.alpha_composite(t_)
    comp.convert("RGB").save(out / "回贴.png")
    diff = float(np.abs(np.asarray(comp.convert("RGB"), np.float32) - srcf).mean())
    tick("psd")
    T["total"] = round(sum(v for k, v in T.items() if k != "total"), 1)
    (out / "fast.json").write_text(json.dumps(dict(time=T, layers=log, board=bool(board), sheets=len(sheets), meanDiff=round(diff, 2), leftovers=nleft), ensure_ascii=False, indent=1), "utf8")
    print(json.dumps(T), "ui", len(ui), "props", [p["why"] for p in props], "board", bool(board), "syms", len(syms), "sheets", len(sheets),
          "fallback", sum(1 for l in log if l["how"] == "pass"), "left", nleft, "lost", nlost, "diff", round(diff, 2))


if __name__ == "__main__":
    main()
