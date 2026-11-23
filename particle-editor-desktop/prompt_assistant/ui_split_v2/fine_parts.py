"""Fine-split entry, automatic AND generated from the screen (no coarse outlines carried over):
 the picked region's objects come from the coarse layers, but only as a LIST: each is described in a few words by the
 local vision model (one isolated object at a time), then drawn in place from the SCREEN crop with that description
 (fine7's way: complete, clean, visible pixels kept). Lettering = screen vs stacked layers, redrawn from a tight guide.
usage: python -I fine9.py <image> <coarse psd> <out_dir> x0,y0,x1,y1"""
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
T = " Produce a high-quality production RGBA sprite on native alpha. Clean antialiased edge."
ASK = ("One game UI asset on grey. Describe ONLY its body in at most 10 words for an artist: what it is, material, colour, shape "
       "(for example: 'long wooden plank bar', 'wooden sign with gold corner brackets', 'pickaxe with wooden handle'). "
       "Ignore any lettering or numbers written on it. Reply with the words only.")
P = ("From this piece of a game screen keep only this one part: the {d} at the {pos}, whole (with its own frame or backing tile and the picture on it, if it has "
     "them), alone: no lettering or numbers on it, and "
     "without {others}. Remove everything else (other parts, all lettering, scenery). Do not redraw or restyle it: what is visible of it stays "
     "exactly as in the picture, same position, size, angle, shape and colours. Where other things covered it, paint in the hidden area so it "
     "becomes one complete standalone asset." + T)
P_TEXT = ("Only the lettering and numbers shown in this reference, as a clean production RGBA sprite on native transparent alpha: every letter "
          "complete with its own thin outline, same font, colours, size and position. No backdrop, no plate colour, no glow and no halo around "
          "the letters: everything outside the letters and their outline is fully transparent. No grey.")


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
    if (a < 10).mean() < .05 or (a > 235).sum() < 150:
        return None
    return im


def main():
    img = Image.open(sys.argv[1]).convert("RGB"); psd = PSDImage.open(sys.argv[2]); out = Path(sys.argv[3]); out.mkdir(parents=True, exist_ok=True)
    x0, y0, x1, y1 = [int(v) for v in sys.argv[4].split(",")]
    com = Comfy(COMFY_URL); store = out / "cache"; store.mkdir(exist_ok=True)
    W, H = psd.size; t0 = time.monotonic()
    picked = []
    ids = __import__("os").environ.get("FINE_IDS")          # explicit layers (index among the PSD's leaf layers, background = 0)
    if ids:
        leaves_ = [l for l in psd.descendants() if not l.is_group()]
        picked = [leaves_[int(i)] for i in ids.split(",")]
    for l in ([] if ids else [l for l in psd.descendants() if not l.is_group()][1:]):
        if l.parent.name in ("角色投影", "光效", "转轴底框", __import__("os").environ.get("FINE9_SKIP", "-")) or (l.right - l.left) * (l.bottom - l.top) > .5 * W * H:
            continue
        cx, cy = (l.left + l.right) / 2, (l.top + l.bottom) / 2
        if x0 <= cx <= x1 and y0 <= cy <= y1:
            picked.append(l)
    mg = 24
    X0 = max(0, min(l.left for l in picked) - mg); Y0 = max(0, min(l.top for l in picked) - mg)
    X1 = min(W, max(l.right for l in picked) + mg); Y1 = min(H, max(l.bottom for l in picked) + mg)
    crop = img.crop((X0, Y0, X1, Y1)); w, h = crop.size; src = np.asarray(crop).astype(np.float32)
    s = min(1.6, 1024 / w, 1024 / h); gw, gh = max(64, round(w * s / 32) * 32), max(64, round(h * s / 32) * 32)
    guide = crop.resize((gw, gh), Image.LANCZOS)
    # 1. the list: every coarse layer described on its own (words only; its cut outline is NOT used for drawing)
    names = []; tl = time.monotonic()
    for k, l in enumerate(picked):
        im = l.topil().convert("RGBA"); A = np.asarray(im).astype(np.float32); a = A[..., 3:] / 255
        t = Image.fromarray((A[..., :3] * a + GREY * (1 - a)).clip(0, 255).astype(np.uint8)); t.thumbnail((384, 384))
        f = store / ("ask%d.png" % k); t.save(f)
        txt, _ = lab.caption(str(f), ASK, 30)
        d = re.sub(r"[\"'\n.]", " ", txt).strip()[:80]
        cx, cy = ((l.left + l.right) / 2 - X0) / w, ((l.top + l.bottom) / 2 - Y0) / h
        pos = ("left" if cx < .33 else "right" if cx > .67 else "middle") if w > 1.3 * h else ("top" if cy < .33 else "bottom" if cy > .67 else "middle")
        la = np.zeros((h, w), bool); al = np.asarray(im)[..., 3] > 128
        la[l.top - Y0:l.top - Y0 + al.shape[0], l.left - X0:l.left - X0 + al.shape[1]] = al
        names.append((d, pos, la))
    t_list = time.monotonic() - tl
    # 2. each part drawn in place from the screen
    layers = []; log = []
    allm = np.zeros((h, w), bool)
    for _, _, la_ in names:
        allm |= cv2.dilate(la_.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    for d, pos, la in names:
        best = None
        named = "; ".join("the %s at the %s" % (d2, p2) for d2, p2, la2 in names if la2 is not la) or "anything else"
        # two wordings (neighbours named / not named) and seeds: the first drawing that is this part alone wins
        for others, seed in ((named, 86417), ("any of the other parts", 86417), (named, 86418), ("any of the other parts", 86418)):
            im = gen(com, guide, P.format(d=d, pos=pos, others=others), seed, store)
            if im is None:
                continue
            r = np.asarray(im.convert("RGBA").resize((w, h), Image.LANCZOS)).astype(np.float32); ra = r[..., 3] > 128
            if ra.sum() < 60:
                continue
            # it must be THIS part (covers what the coarse layer shows of it) and the screen's own picture there
            recall = (ra & la).sum() / max(1, la.sum()); spill = (ra & ~(cv2.dilate(la.astype(np.uint8), np.ones((61, 61), np.uint8)).astype(bool) | allm)).sum() / ra.sum()      # (under the other parts it may continue: that is the completion)
            vis = ra & la
            dd = np.abs(r[..., :3] - src).mean(2)[vis]
            same = float(np.sort(dd)[:max(1, int(.6 * len(dd)))].mean()) if len(dd) else 99
            # a neighbour that came along: the drawing shows the screen's own picture over another part's place
            carry = 0.0
            for d2, p2, la2 in names:
                if la2 is la:
                    continue
                only2 = la2 & ~cv2.dilate(la.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
                if only2.sum() < 80:
                    continue
                hit = ra & only2 & (np.abs(r[..., :3] - src).mean(2) < 22)
                carry = max(carry, hit.sum() / only2.sum())
            score = same + 40 * (1 - recall) + 60 * spill + 80 * carry
            if best is None or score < best[0]:
                best = (score, r, recall, spill, same, carry)
            if recall > .9 and spill < .1 and same < 14 and carry < .25:
                break
        if best is None or best[2] < .8 or best[3] > .25 or best[4] > 20 or best[5] > .4:
            log.append((d, pos, "REJECTED", None if best is None else [round(float(v), 2) for v in best[2:]])); continue
        layers.append((d, best[1])); log.append((d, pos, "ok", [round(float(v), 2) for v in best[2:]]))
    # back to front: the larger part lies under the smaller one (a pickaxe on a plank, a candy on a banner)
    layers.sort(key=lambda t: -(t[1][..., 3] > 128).sum())
    # 3. lettering
    entries = [(d, Image.fromarray(r.clip(0, 255).astype(np.uint8), "RGBA")) for d, r in layers]
    if layers:
        comp = np.zeros((h, w, 3), np.float32); inner = np.zeros((h, w), bool)
        for _, L in layers:
            a_ = L[..., 3:] / 255; comp = comp * (1 - a_) + L[..., :3] * a_
            inner |= cv2.erode((L[..., 3] > 200).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        d_ = None
        for dy in range(-4, 5, 2):
            for dx in range(-4, 5, 2):
                dd = np.abs(src - np.roll(np.roll(comp, dy, 0), dx, 1)).mean(2)
                d_ = dd if d_ is None else np.minimum(d_, dd)
        m0 = cv2.morphologyEx(((cv2.GaussianBlur(d_, (0, 0), 1) * inner) > 34).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        n0, lb0, st0, _ = cv2.connectedComponentsWithStats(m0, 8)
        m = np.zeros_like(m0)
        for i0 in range(1, n0):
            ww_, hh_, ar_ = st0[i0, 2], st0[i0, 3], st0[i0, 4]
            if ar_ >= 40 and min(ww_, hh_) >= 7 and max(ww_, hh_) / max(1, min(ww_, hh_)) < 6:
                m[lb0 == i0] = 1
        n, lb, st, _ = cv2.connectedComponentsWithStats(cv2.dilate(m, np.ones((15, 41), np.uint8)), 8)
        for i in range(1, n):
            blk = (lb == i) & (m > 0)
            if blk.sum() < 200:
                continue
            near = cv2.GaussianBlur(cv2.dilate(blk.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(np.float32), (0, 0), .8)[..., None]
            g2 = Image.fromarray((src * near + GREY * (1 - near)).clip(0, 255).astype(np.uint8)).resize((gw, gh), Image.LANCZOS)
            # the exact words, read from the screen (a faded or cut last letter is otherwise redrawn as another letter)
            bx_, by_, bw_, bh_ = st[i, :4]; fw = store / ("words%d.png" % i)
            wc = crop.crop((max(0, bx_ - 6), max(0, by_ - 6), min(w, bx_ + bw_ + 6), min(h, by_ + bh_ + 6)))
            wc = wc.resize((max(64, wc.width * 3), max(32, wc.height * 3)), Image.LANCZOS); wc.thumbnail((1024, 512)); wc.save(fw)
            wtxt, _ = lab.caption(str(fw), "Read the text written in this picture. Reply with the characters only, nothing else.", 24)
            wtxt = re.sub(r"[^A-Za-z0-9 .,:!%+x×¥$€-]", "", wtxt).strip()[:40] if not re.search(r"[\u4e00-\u9fff]", wtxt) else ""
            says = (' The lettering reads exactly: "%s".' % wtxt) if len(wtxt) >= 2 else ""
            for seed in (86417, 86418, 86419):
                im = gen(com, g2, P_TEXT + says, seed, store)
                if im is None:
                    continue
                r2 = np.asarray(im.convert("RGBA").resize((w, h), Image.LANCZOS)).astype(np.float32); a2 = r2[..., 3] > 128
                zone = cv2.dilate(blk.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
                if a2.sum() < .5 * blk.sum() or (a2 & zone).sum() < .9 * a2.sum():
                    continue
                if float(np.abs(r2[..., :3] - src).mean(2)[a2 & blk].mean()) < 26:
                    entries.append(("文字", Image.fromarray(r2.astype(np.uint8), "RGBA"))); log.append(("lettering", st[i, :4].tolist(), "ok")); break
            else:
                log.append(("lettering", st[i, :4].tolist(), "REJECTED"))
    # 4. a framed icon: its tile and the picture standing on it become two assets (the picture drawn on its own canvas
    #    with room, so what the tile's edge cut off continues past it)
    outs = []        # (name, canvas-size RGBA image) or (name, (big, px0, py0))
    def one(g_, pr, seed=86417):
        im_ = gen(com, g_, pr + T, seed, store)
        return im_
    for name, e in entries:
        base = np.asarray(e).astype(np.float32); bal = base[..., 3] > 128
        if name == "文字" or bal.sum() < 2500:
            outs.append((name, e)); continue
        ys3, xs3 = np.nonzero(bal); tx0, ty0, tx1, ty1 = xs3.min(), ys3.min(), xs3.max() + 1, ys3.max() + 1
        tw3, th3 = tx1 - tx0, ty1 - ty0
        if tw3 > 2.2 * th3 or th3 > 2.2 * tw3:
            outs.append((name, e)); continue
        ba = base[..., 3:] / 255
        g3 = Image.fromarray((base[..., :3] * ba + GREY * (1 - ba)).clip(0, 255).astype(np.uint8)).resize((gw, gh), Image.LANCZOS)
        im_pl = one(g3, "Remove the character, gem, icon or object standing on this game asset and paint in the surface underneath. Output only its "
                        "empty backing tile / frame, complete: the panel inside the frame keeps its own original colour and pattern, same shape, "
                        "size and position.")
        done = False
        if im_pl is not None:
            pl = np.asarray(im_pl.convert("RGBA").resize((w, h), Image.LANCZOS)).astype(np.float32); pla = pl[..., 3] > 128
            both_ = pla & bal
            changed = float((np.abs(pl[..., :3] - base[..., :3]).mean(2)[both_] > 40).mean()) if both_.sum() else 0
            log.append(('tile try', round(both_.sum() / max(1, bal.sum()), 2), round(changed, 2), round(pla.sum() / max(1, bal.sum()), 2)))
            if both_.sum() > .55 * bal.sum() and .12 < changed < .9 and pla.sum() < 1.25 * bal.sum() and both_.sum() > .8 * pla.sum():
                rm = 8; s3 = min(2.0, 620 / tw3, 620 / th3)          # no room: pasted back it must equal the screen, nothing is drawn past the tile
                cw3, ch3 = round((tw3 + 2 * rm) * s3 / 32) * 32, round((th3 + 2 * rm) * s3 / 32) * 32
                sub = base[ty0:ty1, tx0:tx1]; sa3 = sub[..., 3:] / 255
                tile3 = Image.fromarray((sub[..., :3] * sa3 + GREY * (1 - sa3)).clip(0, 255).astype(np.uint8)).resize((round(tw3 * s3), round(th3 * s3)), Image.LANCZOS)
                g4 = Image.new("RGB", (cw3, ch3), (GREY,) * 3); ox3, oy3 = (cw3 - tile3.width) // 2, (ch3 - tile3.height) // 2
                g4.paste(tile3, (ox3, oy3))
                # the picture alone; when a try still carries the plate (a round button keeps its disc), it is asked for again in
                # stronger words
                tries = (("Remove the backing tile and frame from this game asset. Output only the main picture standing on it (character, gem, "
                          "icon or object), clean and whole inside the tile's area: paint in what the frame covered. What is visible stays "
                          "exactly as it is, same size and position.", 86417),
                         ("Keep only the emblem, character or object that sits on top of this button or tile, exactly as it is drawn, same size and "
                          "position. Remove the whole button or tile behind it: its disc, plate, rim, bevel and any arrows or marks printed on the "
                          "plate are all transparent.", 86417),
                         ("Keep only the emblem, character or object that sits on top of this button or tile, exactly as it is drawn, same size and "
                          "position. Remove the whole button or tile behind it: its disc, plate, rim, bevel and any arrows or marks printed on the "
                          "plate are all transparent.", 86418))
                for pr4, seed4 in tries:
                    if done:
                        break
                    im4 = one(g4, pr4, seed4)
                    if im4 is not None:
                        r4 = np.asarray(im4.convert("RGBA").resize((cw3, ch3), Image.LANCZOS))
                        big = np.asarray(Image.fromarray(r4, "RGBA").resize((round(cw3 / s3), round(ch3 / s3)), Image.LANCZOS)).astype(np.float32)
                        px0, py0 = tx0 - round(ox3 / s3), ty0 - round(oy3 / s3)
                        pc = np.zeros((h, w, 4), np.float32)
                        sx0, sy0, sx1, sy1 = max(0, px0), max(0, py0), min(w, px0 + big.shape[1]), min(h, py0 + big.shape[0])
                        pc[sy0:sy1, sx0:sx1] = big[sy0 - py0:sy1 - py0, sx0 - px0:sx1 - px0]
                        pca = pc[..., 3] > 128; vis = pca & bal
                        ok_pic = vis.sum() > .5 * pca.sum() and pca.sum() > .12 * bal.sum()
                        same_pic = float(np.median(np.abs(pc[..., :3] - base[..., :3]).mean(2)[vis])) if vis.sum() else 99
                        same_pl = float(np.median(np.abs(pc[..., :3] - pl[..., :3]).mean(2)[pca & pla])) if (pca & pla).sum() else 99
                        log.append(('picture try', bool(ok_pic), round(same_pic, 1), round(same_pl, 1), round(pca.sum() / max(1, bal.sum()), 2)))
                        if ok_pic and same_pic < 22 and same_pl > 25:
                            outs.append((name[:20] + " 底框", Image.fromarray(pl.clip(0, 255).astype(np.uint8), "RGBA")))
                            outs.append((name[:20] + " 主体", (big, px0, py0))); done = True
        if not done:
            outs.append((name, e))
    # lettering on top
    outs = [o_ for o_ in outs if o_[0] != "文字"] + [o_ for o_ in outs if o_[0] == "文字"]
    OP = 0
    for _, e in outs:
        if isinstance(e, tuple):
            big, px0, py0 = e; al_ = big[..., 3] > 128
            if al_.any():
                ys_, xs_ = np.nonzero(al_)
                OP = max(OP, -(px0 + xs_.min()), -(py0 + ys_.min()), px0 + xs_.max() + 1 - w, py0 + ys_.max() + 1 - h)
    OP = max(0, int(OP)) + (8 if OP > 0 else 0)
    Wo, Ho = w + 2 * OP, h + 2 * OP
    def padded(e):
        t_ = Image.new("RGBA", (Wo, Ho))
        if isinstance(e, tuple):
            big, px0, py0 = e
            t_.alpha_composite(Image.fromarray(big.clip(0, 255).astype(np.uint8), "RGBA"), (max(0, OP + px0), max(0, OP + py0)), (max(0, -(OP + px0)), max(0, -(OP + py0))))
        else:
            t_.alpha_composite(e, (OP, OP))
        return t_
    outs = [(n_, padded(e)) for n_, e in outs]
    ui_split_psd.write(str(out / "细拆.psd"), (Wo, Ho), [(dict(groupPath=[], name=n_[:28], x=0, y=0), e, None) for n_, e in outs])
    src_t = Image.new("RGBA", (Wo, Ho)); src_t.alpha_composite(crop.convert("RGBA"), (OP, OP))
    tiles = [src_t] + [e for _, e in outs]
    stack = Image.new("RGBA", (Wo, Ho))
    for _, e in outs:
        stack.alpha_composite(e)
    tiles.append(stack)
    # pasted back over the screen it must look like the screen
    back = Image.new("RGBA", (Wo, Ho)); back.alpha_composite(crop.convert("RGBA"), (OP, OP)); back.alpha_composite(stack)
    cov_ = np.asarray(stack)[OP:OP + h, OP:OP + w, 3] > 128
    dif = np.abs(np.asarray(back.convert("RGB"), np.float32)[OP:OP + h, OP:OP + w] - src).mean(2)
    pasteback = float(dif[cov_].mean()) if cov_.any() else 99.0
    bad_px = float((cv2.GaussianBlur(dif, (0, 0), 2)[cov_] > 30).mean()) if cov_.any() else 1.0
    log.append(("PASTE-BACK mean diff %.1f, clearly different area %.1f%%" % (pasteback, 100 * bad_px), "OK" if pasteback < 8 and bad_px < .04 else "FAIL"))
    o = Image.new("RGB", (Wo, (Ho + 6) * len(tiles)), (30, 30, 30))
    for i, t in enumerate(tiles):
        g = Image.new("RGBA", (Wo, Ho), (255, 0, 255, 255)); g.alpha_composite(t); o.paste(g.convert("RGB"), (0, i * (Ho + 6)))
    o.save(out / "view.png")
    sys.stdout.buffer.write(("list %.1fs total %.1fs\n%s\n" % (t_list, time.monotonic() - t0, "\n".join(str(x) for x in log))).encode("utf8"))


if __name__ == "__main__":
    main()
