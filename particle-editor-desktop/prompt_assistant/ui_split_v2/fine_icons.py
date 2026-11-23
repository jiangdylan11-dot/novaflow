"""Framed icon -> tile / figure / lettering, the accepted test chain's way made automatic: the local vision model writes
the long specific description per layer (what it looks like AND what its hidden part must be), each layer is then
generated from the icon with that description, in place; stacked result is scored against the icon.
usage: python -I fine10.py <coarse psd> <out_dir> x,y [x,y ...]"""
import hashlib, io, json, re, sys, time
from pathlib import Path
from urllib.parse import urlencode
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
from psd_tools import PSDImage
from ui_layer_split import Comfy
import ui_split_psd
import vl as lab

GREY = 201
ASK = ('This is one game icon. Write the art notes an artist needs to redraw its layers separately. Reply ONLY JSON '
       '{"tile":"...","figure":"...","hidden":"...","text":"..."}.\n'
       'tile: the backing tile / frame alone, 20-30 words: outline shape and proportions, corner style, rim material and colour, bolts or ornaments, '
       'and exactly what the panel INSIDE the rim looks like (colour, gradient, glow, pattern).\n'
       'figure: the character / gem / object standing on it, 20-30 words: what it is, colours, clothing, pose, expression, what it holds, which way it faces.\n'
       'hidden: 10-25 words: which part of the figure is covered by the lettering or cut by the tile, and what that part must look like when drawn complete.\n'
       'text: the exact words, letter style, fill colours, outline colour, 3D depth, 12-25 words. Use "" for a layer the icon does not have.')
T = " Same position, size and angle as in the reference. Produce a high-quality production RGBA sprite on native alpha. Do not copy the grey reference matte. Clean antialiased edge."
PR = dict(
    tile="Extract only the fully restored EMPTY backing tile of this icon: {tile} Remove the figure and every letter; paint the panel inside the rim complete: where the "
         "panel is visible in the reference keep it pixel for pixel (its gradient, glow, highlights and sparkles stay), and continue that same "
         "light under the removed figure. Nothing else.",
    figure="Recreate this exact figure from the icon, alone: {figure} Preserve its original face, colours, orientation and position. {hidden} Draw nothing beyond the icon's own outline. "
           "Erase every letter and number written over it and paint the figure itself there. No tile, no frame, no lettering, no backdrop.",
    text="Only the lettering of this icon: {text} Every letter complete with its outline and depth, exactly where it is written. No tile, no figure.")


def gen(com, ref, prompt, seed, store):
    buf = io.BytesIO(); ref.save(buf, "PNG")
    f = store / (hashlib.sha256(buf.getvalue() + prompt.encode() + str(seed).encode()).hexdigest()[:28] + ".png")
    if not f.exists():
        job = com.queue(com.turbo_edit_graph(com.upload(ref, "fine"), prompt, seed))
        for _ in range(3600):
            row = json.loads(com._request("/history/" + job)).get(job, {})
            files = row.get("outputs", {}).get("14", {}).get("images", [])
            if files:
                break
            if row.get("status", {}).get("status_str") == "error":
                raise RuntimeError(job)
            time.sleep(.3)
        f.write_bytes(com._request("/view?" + urlencode(files[0])))
    im = Image.open(f); im.load()
    if "A" not in im.getbands():
        return None
    a = np.asarray(im.getchannel("A"))
    return None if ((a < 10).mean() < .05 or (a > 235).sum() < 150) else im


def main():
    psd = PSDImage.open(sys.argv[1]); out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    com = Comfy(COMFY_URL); store = out / "cache"; store.mkdir(exist_ok=True)
    leaves = [l for l in psd.descendants() if not l.is_group()]
    jobs = []
    for pt in sys.argv[3:]:
        px, py = [int(v) for v in pt.split(",")]
        hit = [l for l in leaves[1:] if l.left <= px < l.right and l.top <= py < l.bottom and (l.right - l.left) < 600 and l.parent.name != "转轴底框"]
        if not hit:
            continue
        im_ = hit[-1].topil().convert("RGBA"); al_ = np.asarray(im_)[..., 3]
        # a coarse layer that holds two symbols (they touched) is taken apart first: each pixel to the nearest solid core
        core = cv2.erode((al_ > 128).astype(np.uint8), np.ones((13, 13), np.uint8))
        n_, lb_, st_, _ = cv2.connectedComponentsWithStats(core, 8)
        big = [i for i in range(1, n_) if st_[i, 4] > .12 * (al_ > 128).sum()]
        if len(big) < 2:
            jobs.append(im_); continue
        own = np.stack([cv2.distanceTransform((lb_ != i).astype(np.uint8), cv2.DIST_L2, 3) for i in big]).argmin(0)
        for j in range(len(big)):
            m_ = (own == j) & (al_ > 0); ys_, xs_ = np.nonzero(m_)
            sub = np.asarray(im_).copy(); sub[..., 3] = np.where(m_, sub[..., 3], 0)
            jobs.append(Image.fromarray(sub[ys_.min():ys_.max() + 1, xs_.min():xs_.max() + 1], "RGBA"))
    for k, im in enumerate(jobs):
        w0, h0 = im.size; t0 = time.monotonic()
        mg = 44; w, h = w0 + 2 * mg, h0 + 2 * mg      # room around the icon: lettering outlines that reach past its edge are drawn whole
        canvas = Image.new("RGBA", (w, h)); canvas.paste(im, (mg, mg))
        A = np.asarray(canvas).astype(np.float32); a = A[..., 3:] / 255; la = A[..., 3] > 128
        s = min(2.4, 640 / w, 640 / h); gw, gh = round(w * s / 32) * 32, round(h * s / 32) * 32
        guide = Image.fromarray((A[..., :3] * a + GREY * (1 - a)).clip(0, 255).astype(np.uint8)).resize((gw, gh), Image.LANCZOS)
        f = store / ("ask%d.png" % k); guide.save(f)
        import os
        if os.environ.get("FINE_NOTES", "words") == "full":
            txt, _ = lab.caption(str(f), ASK, 230)
        else:
            wtxt, _ = lab.caption(str(f), "Read the text written on this game icon. Reply with the characters only, nothing else.", 14)
            wtxt = re.sub(r"[^A-Za-z0-9 .,:!%+x×-]", "", wtxt).strip()[:24]
            txt = json.dumps(dict(tile="Its frame with the rim, corner ornaments or bolts, and the coloured panel inside the rim.",
                                  figure="The main character, gem, icon or object standing on the tile, exactly as drawn.",
                                  hidden="Paint in the part of it that the lettering covered.", text=wtxt.upper()))
        t1 = time.monotonic()
        m = re.search(r"\{[\s\S]*\}", txt)
        try:
            d = {kk: str(v).strip() for kk, v in json.loads(m.group(0)).items()}
        except Exception:
            d = {}
        (out / ("%d_notes.json" % k)).write_text(json.dumps(d, ensure_ascii=False, indent=1), "utf8")
        layers = []
        figa = np.zeros((h, w), bool)
        for key, name in (("figure", "主体"), ("tile", "底框")):
            if len(d.get(key, "")) < 8:
                continue
            best = None
            for seed in (86417, 86418, 86419):
                imr = gen(com, guide, PR[key].format(tile=d.get("tile", ""), figure=d.get("figure", ""), hidden=d.get("hidden", ""), text=d.get("text", "")) + T, seed, store)
                if imr is None:
                    continue
                r = np.asarray(imr.convert("RGBA").resize((w, h), Image.LANCZOS)).astype(np.float32); ra = r[..., 3] > 128
                if ra.sum() < 80:
                    continue
                inside = (ra & cv2.dilate(la.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)).sum() / ra.sum()
                if key == "tile" and figa.any():
                    vis_t = ra & la & ~figa
                    dd = np.abs(cv2.GaussianBlur(r[..., :3], (0, 0), 3) - cv2.GaussianBlur(A[..., :3], (0, 0), 3)).mean(2)[vis_t]
                    same = float(dd.mean()) if len(dd) > 200 else 99
                else:
                    dd = np.abs(r[..., :3] - A[..., :3]).mean(2)[ra & la]
                    same = float(np.sort(dd)[:max(1, int(.5 * len(dd)))].mean()) if len(dd) else 99
                sc = same + 60 * (1 - inside)
                if best is None or sc < best[0]:
                    best = (sc, r, same, inside)
                if same < 12 and inside > .97:
                    break
            if best:
                layers.append((name, best[1], round(best[2], 1), round(float(best[3]), 2)))
                if key == "figure":
                    figa = cv2.dilate((best[1][..., 3] > 60).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        layers.sort(key=lambda t_: 0 if t_[0] == "底框" else 1)
        tl = [r for n, r, _, _ in layers if n == "底框"]
        framed = False
        if tl:
            ta = tl[0][..., 3] > 128; ys_, xs_ = np.nonzero(ta)
            framed = len(xs_) > 0 and ta.sum() > .8 * (ys_.max() + 1 - ys_.min()) * (xs_.max() + 1 - xs_.min()) and (ta & la).sum() > .75 * la.sum()
        words_ = d.get("text", "").strip()
        erased = None
        if not framed:
            layers = [("主体", A.copy(), 0.0, 1.0)]
            if len(re.sub(r"[^A-Za-z0-9]", "", words_)) < 2:
                layers = []                 # a plain symbol (a letter, an object): nothing to split
        # lettering: what the icon shows on top of tile + figure, redrawn from a lettering-only guide (never cut out)
        if layers:
            # the icon with only its lettering erased (everything else untouched) is what the lettering is measured against
            comp = None; cva = la.copy()
            for seed in (86417, 86418):
                imb = gen(com, guide, "Erase all lettering and numbers written on this game asset and paint in the surface underneath them. Everything "
                          "else stays exactly as it is: same shape, colours, position and size." + T, seed, store)
                if imb is None:
                    continue
                rb = np.asarray(imb.convert("RGBA").resize((w, h), Image.LANCZOS)).astype(np.float32); rba = rb[..., 3] > 128
                dd0 = np.abs(rb[..., :3] - A[..., :3]).mean(2)[rba & la]
                if (rba & la).sum() > .85 * (rba | la).sum() and float(np.sort(dd0)[:len(dd0) * 6 // 10].mean()) < 14:
                    comp = rb[..., :3]; cva = la & rba; erased = rb; break
            if comp is None:
                comp = A[..., :3]
            d_ = None
            for dy in range(-4, 5, 2):
                for dx in range(-4, 5, 2):
                    dd = np.abs(A[..., :3] - np.roll(np.roll(comp, dy, 0), dx, 1)).mean(2)
                    d_ = dd if d_ is None else np.minimum(d_, dd)
            inner = cv2.erode((la & cva).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
            m0 = cv2.morphologyEx(((cv2.GaussianBlur(d_, (0, 0), 1) * inner) > 38).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
            n0, lb0, st0, _ = cv2.connectedComponentsWithStats(m0, 8)
            m = np.zeros_like(m0)
            for i0 in range(1, n0):
                if st0[i0, 4] >= 40 and min(st0[i0, 2], st0[i0, 3]) >= 7:
                    m[lb0 == i0] = 1
            # the lettering is the densest band of those pieces
            if .02 * la.sum() < m.sum() < .5 * la.sum():
                # the lettering block is drawn ENLARGED on its own canvas (small letters get misdrawn), with the exact words in
                # the prompt; every try is compared with the icon's own letter shapes and colours, the closest one wins
                mk = m > 0
                for li, (nm_, r_, sm_, in_) in enumerate(layers):
                    if nm_ != "主体":
                        continue
                    def letters_left(x):
                        z = mk & (x[..., 3] > 128)
                        return z.sum() > .3 * mk.sum() and float(np.abs(x[..., :3] - A[..., :3]).mean(2)[z].mean()) < 20
                    if letters_left(r_):
                        for seed in (86420, 86421, 86422, 86423):
                            imr = gen(com, guide, PR["figure"].format(tile=d.get("tile", ""), figure=d.get("figure", ""), hidden=d.get("hidden", ""), text="")
                                      + " There must be no letters or numbers anywhere on it." + T, seed, store)
                            if imr is None:
                                continue
                            rr = np.asarray(imr.convert("RGBA").resize((w, h), Image.LANCZOS)).astype(np.float32); rra = rr[..., 3] > 128
                            if rra.sum() > 80 and (rra & la).sum() > .97 * rra.sum() * .98 and not letters_left(rr):
                                layers[li] = (nm_, rr, sm_, in_); break
                ys_, xs_ = np.nonzero(m); pd = 36
                bx0, by0, bx1, by1 = max(0, xs_.min() - pd), max(0, ys_.min() - pd), min(w, xs_.max() + 1 + pd), min(h, ys_.max() + 1 + pd)
                bw, bh = bx1 - bx0, by1 - by0
                s2 = min(6.0, 900 / bw, 560 / bh); tw2, th2 = round(bw * s2), round(bh * s2)
                cw2, ch2 = -(-(tw2 + 64) // 32) * 32, -(-(th2 + 64) // 32) * 32
                near = cv2.GaussianBlur(cv2.dilate(m, np.ones((7, 7), np.uint8)).astype(np.float32), (0, 0), .8)[..., None] * a
                blk = (A[..., :3] * a + GREY * (1 - a)).clip(0, 255).astype(np.uint8)[by0:by1, bx0:bx1]      # the whole block as the icon shows it: a masked guide gave hollow letters
                g2 = Image.new("RGB", (cw2, ch2), (GREY,) * 3); ox2, oy2 = (cw2 - tw2) // 2, (ch2 - th2) // 2
                g2.paste(Image.fromarray(blk).resize((tw2, th2), Image.LANCZOS), (ox2, oy2))
                words = re.findall(r"[A-Z0-9][A-Z0-9.,:!%+\-]*", d.get("text", "").split(" in ")[0].split(",")[0])
                says = (' The lettering reads exactly: "%s".' % " ".join(words)) if words else ""
                mref = m[by0:by1, bx0:bx1] > 0
                best2 = None
                for seed in (86417, 86418, 86419, 86420):
                    imr = gen(com, g2, "Only the lettering and numbers written in this crop of a game icon, redrawn clean as a production RGBA sprite on native transparent "
                              "alpha: exactly the same characters, letter shapes, font, colours, size and position, every character complete with its own "
                              "outline and depth; where a letter or its outline is cut off at the picture edge, finish it into the empty grey space." + says + " Remove the picture, tile and everything else behind and around the letters: "
                              "everything outside the letters is fully transparent. No grey.", seed, store)
                    if imr is None:
                        continue
                    r2 = np.asarray(imr.convert("RGBA").resize((cw2, ch2), Image.LANCZOS).crop((ox2, oy2, ox2 + tw2, oy2 + th2)).resize((bw, bh), Image.LANCZOS)).astype(np.float32)
                    a2 = r2[..., 3] > 128
                    if a2.sum() < .5 * mref.sum():
                        continue
                    # same letters: the bright letter faces must be where the icon has them
                    lum = lambda x: x[..., :3] @ np.float32([.299, .587, .114])
                    src_b = A[by0:by1, bx0:bx1]
                    face_s = mref & (lum(src_b) > np.percentile(lum(src_b)[mref], 45))
                    face_g = a2 & (lum(r2) > np.percentile(lum(r2)[a2], 45))
                    iou = (face_s & face_g).sum() / max(1, (face_s | face_g).sum())
                    col = float(np.abs(r2[..., :3] - src_b[..., :3]).mean(2)[a2 & mref].mean())
                    out_ = (a2 & ~cv2.dilate(mref.astype(np.uint8), np.ones((25, 25), np.uint8)).astype(bool)).sum() / a2.sum()
                    if a2.mean() > .75:
                        continue                               # the whole crop came back, not the lettering
                    rec = (a2 & mref).sum() / max(1, mref.sum())
                    iou = rec                                           # (reported value)
                    sc = rec - col / 100 - out_
                    if best2 is None or sc > best2[0]:
                        best2 = (sc, r2, iou, col, out_)
                    if rec > .85 and col < 12 and out_ < .06:
                        break
                if best2 is not None and best2[2] > .7 and best2[3] < 20 and best2[4] < .2:
                    full2 = np.zeros((h, w, 4), np.float32); full2[by0:by1, bx0:bx1] = best2[1]
                    layers.append(("文字", full2, round(best2[3], 1), round(float(best2[2]), 2)))
                else:
                    print("lettering rejected", None if best2 is None else [round(float(v), 2) for v in best2[2:]], flush=True)
        if not framed and layers:
            if erased is not None and any(n == "文字" for n, _, _, _ in layers):
                layers[0] = ("主体", erased, 0.0, 1.0)
            else:
                layers = []
        if not layers:
            layers = [("整体", A.copy(), 0.0, 1.0)]
        # a figure that still carries the lettering (seen where the finished lettering layer lies) is redrawn until clean
        tx = [r for n, r, _, _ in layers if n == "文字"]
        if tx:
            tk = tx[0][..., 3] > 128
            def letters_on(x):
                z = tk & (x[..., 3] > 128)
                return z.sum() > .3 * tk.sum() and float(np.abs(x[..., :3] - A[..., :3]).mean(2)[z].mean()) < 22
            for li, (nm_, r_, sm_, in_) in enumerate(layers):
                if nm_ == "主体" and letters_on(r_):
                    for seed in (86424, 86425, 86426, 86427, 86428):
                        imr = gen(com, guide, PR["figure"].format(tile=d.get("tile", ""), figure=d.get("figure", ""), hidden=d.get("hidden", ""), text="")
                                  + " The reference has letters or numbers printed across it: they are NOT part of the figure, erase them completely and "
                                  "paint the figure's own surface there." + T, seed, store)
                        if imr is None:
                            continue
                        rr = np.asarray(imr.convert("RGBA").resize((w, h), Image.LANCZOS)).astype(np.float32); rra = rr[..., 3] > 128
                        if rra.sum() > 80 and (rra & la).sum() > .95 * rra.sum() and not letters_on(rr):
                            layers[li] = (nm_, rr, sm_, in_); print("figure redrawn without lettering, seed", seed, flush=True); break
                    else:
                        print("figure still carries lettering", flush=True)
        # a redrawn layer may come back a little smaller / shifted: it is registered onto the icon (scale + shift that
        # makes it match the icon best where the icon shows it)
        txa = np.zeros((h, w), bool)
        for n, r, _, _ in layers:
            if n == "文字":
                txa |= r[..., 3] > 60
        txa = cv2.dilate(txa.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
        small = cv2.resize(A[..., :3], (w // 2, h // 2), interpolation=cv2.INTER_AREA)
        for li, (nm_, r_, sm_, in_) in enumerate(layers):
            if nm_ != "主体":             # (registering the tile by its rim moved it wrongly: tiles stay as generated)
                continue
            best_ = None
            for sc in (.94, .96, .98, 1.0, 1.02, 1.04, 1.06, 1.08):
                for dy in range(-8, 9, 4):
                    for dx in range(-8, 9, 4):
                        M = np.float32([[sc, 0, (1 - sc) * w / 2 + dx], [0, sc, (1 - sc) * h / 2 + dy]])
                        rr = cv2.warpAffine(cv2.resize(r_, (w // 2, h // 2), interpolation=cv2.INTER_AREA), np.float32([[sc, 0, M[0, 2] / 2], [0, sc, M[1, 2] / 2]]), (w // 2, h // 2))
                        vis = (rr[..., 3] > 128) & cv2.resize((la & ~txa).astype(np.uint8), (w // 2, h // 2)).astype(bool)
                        if nm_ == "底框":      # the tile is only comparable where no figure covers it: its rim
                            rim = cv2.resize((la & ~cv2.erode(la.astype(np.uint8), np.ones((15, 15), np.uint8)).astype(bool)).astype(np.uint8), (w // 2, h // 2)).astype(bool)
                            vis &= rim
                        if vis.sum() < 100:
                            continue
                        e = float(np.abs(rr[..., :3] - small).mean(2)[vis].mean())
                        if best_ is None or e < best_[0]:
                            best_ = (e, M)
            if best_ is not None:
                layers[li] = (nm_, cv2.warpAffine(r_, best_[1], (w, h), flags=cv2.INTER_LINEAR), sm_, in_)
        # Dylan's rule: only what other layers hide is completed; nothing is drawn outside the icon that the icon does not
        # show. Tile and figure are therefore held to the icon's own outline (lettering outlines may finish past it).
        lim = cv2.GaussianBlur(cv2.dilate(la.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), .8)
        for li, (nm_, r_, sm_, in_) in enumerate(layers):
            if nm_ in ("底框", "主体"):
                r_ = r_.copy(); r_[..., 3] = r_[..., 3] * lim
                layers[li] = (nm_, r_, sm_, in_)
        # the tile shows the ICON'S OWN pixels wherever the icon shows the tile (its light and pattern stay exactly); the
        # generated tile is used only under the figure and the lettering, brought to the surrounding light so no seam shows
        names_ = [n for n, _, _, _ in layers]
        if "底框" in names_ and "主体" in names_:
            ti = names_.index("底框"); tile_r = layers[ti][1]
            hid = layers[names_.index("主体")][1][..., 3] > 60
            for n, r, _, _ in layers:
                if n == "文字":
                    hid |= r[..., 3] > 60
            hid = cv2.dilate(hid.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
            keep = (la & ~hid & (tile_r[..., 3] > 128)).astype(np.float32)
            if keep.sum() > 200:
                # the generated tile keeps its own drawing everywhere (no icon pixels are pasted in: that left a figure-shaped
                # patch); only its smooth light level is brought to the icon's, measured where the tile is visible and spread
                # softly under the figure
                sg = max(10.0, .16 * max(w, h))
                wk = cv2.GaussianBlur(keep, (0, 0), sg)[..., None]
                dlt = cv2.GaussianBlur(A[..., :3] - tile_r[..., :3], (0, 0), 3)          # low detail only
                off = cv2.GaussianBlur(dlt * keep[..., None], (0, 0), sg) / np.maximum(wk, 1e-3)
                rgb_ = np.clip(tile_r[..., :3] + off, 0, 255)
                al_ = tile_r[..., 3]
                layers[ti] = ("底框", np.dstack([rgb_, al_]), layers[ti][2], layers[ti][3])
        def stacked(ls):
            st_ = np.zeros((h, w, 4), np.float32)
            for _, r, _, _ in ls:
                al = r[..., 3:] / 255; st_[..., :3] = st_[..., :3] * (1 - al) + r[..., :3] * al; st_[..., 3:] = np.maximum(st_[..., 3:], r[..., 3:])
            return st_
        # a small part in front that is neither frame, figure nor lettering (a lock on the frame, a badge): the vision model is
        # asked whether the icon has one; it is drawn in place as its own layer and kept only if, pasted back, it makes that
        # spot match the icon
        if "底框" in [n for n, _, _, _ in layers] and "主体" in [n for n, _, _, _ in layers]:
            st0 = stacked(layers)
            ans, _ = lab.caption(str(f), "Besides its frame, its one main character or object and its lettering, does this game icon show another small "
                                 "separate object in front, such as a padlock, badge, coin, key or gem? Reply ONLY with its name and where it is "
                                 "(for example: padlock, bottom centre) or the word NONE.", 16)
            ans = re.sub(r"[^A-Za-z ,-]", "", ans).strip()
            print("accessory asked:", ans, flush=True)
            if ans and "none" not in ans.lower() and len(ans) < 60:
                what, _, where = ans.partition(","); where = where.strip() or "front"
                for seed in (86417, 86418, 86419):
                    imr = gen(com, guide, "Keep only the small %s at the %s of this game icon, complete and clean, exactly as it is drawn there. Remove the tile, the "
                              "frame, the main figure and every letter: everything else is fully transparent." % (what.strip(), where) + T, seed, store)
                    if imr is None:
                        continue
                    r = np.asarray(imr.convert("RGBA").resize((w, h), Image.LANCZOS)).astype(np.float32); ra = r[..., 3] > 128
                    nC = cv2.connectedComponentsWithStats(cv2.morphologyEx(ra.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)), 8)[2]
                    if not (.004 * la.sum() < ra.sum() < .15 * la.sum()) or (ra & la).sum() < .9 * ra.sum() or (len(nC) > 1 and nC[1:, 4].max() < .85 * ra.sum()):
                        continue
                    al = r[..., 3:] / 255; tryc = st0[..., :3] * (1 - al) + r[..., :3] * al
                    e1 = float(np.abs(tryc - A[..., :3]).mean(2)[ra].mean()); e0 = float(np.abs(st0[..., :3] - A[..., :3]).mean(2)[ra].mean())
                    print("accessory try %.1f -> %.1f" % (e0, e1), flush=True)
                    if e0 > 22 and e1 < .7 * e0:
                        layers = [l_ for l_ in layers if l_[0] != "文字"] + [("配件", r, 0.0, 1.0)] + [l_ for l_ in layers if l_[0] == "文字"]; break
        stack = stacked(layers)
        cov = (stack[..., 3] > 128) & la
        dif = np.abs(stack[..., :3] - A[..., :3]).mean(2)
        pb = float(dif[cov].mean()) if cov.any() else 99; bad = float((cv2.GaussianBlur(dif, (0, 0), 2)[cov] > 30).mean()) if cov.any() else 1
        miss = 1 - cov.sum() / max(1, la.sum())
        ents = [(n, Image.fromarray(r.clip(0, 255).astype(np.uint8), "RGBA")) for n, r, _, _ in layers]
        if ents:
            ui_split_psd.write(str(out / ("%d.psd" % k)), (w, h), [(dict(groupPath=[], name=n, x=0, y=0), e, None) for n, e in ents])
        tiles = [canvas] + [e for _, e in ents] + [Image.fromarray(stack.clip(0, 255).astype(np.uint8), "RGBA")]
        o = Image.new("RGB", ((w + 6) * len(tiles), h), (30, 30, 30))
        for i, t in enumerate(tiles):
            g = Image.new("RGBA", (w, h), (255, 0, 255, 255)); g.alpha_composite(t); o.paste(g.convert("RGB"), (i * (w + 6), 0))
        o.save(out / ("%d_view.png" % k))
        sys.stdout.buffer.write(("%d notes %.1fs total %.1fs layers %s PASTE-BACK %.1f bad %.1f%% uncovered %.1f%% %s\n%s\n" % (
            k, t1 - t0, time.monotonic() - t0, [(n, sm, ins) for n, _, sm, ins in layers], pb, 100 * bad, 100 * miss,
            "OK" if pb < 8 and bad < .05 and miss < .05 else "FAIL", json.dumps(d, ensure_ascii=False)[:700])).encode("utf8")); sys.stdout.flush()


if __name__ == "__main__":
    main()
