"""Object split of a picked layer that is a whole panel holding many icons (a bag grid, a shop page) rather than one icon:
the empty panel is drawn once (icons and lettering removed, frames and cells kept), and every icon / word the panel held
becomes its own layer cut from the layer's own pixels (they were fully visible, so nothing of them has to be invented).
The panel keeps its own pixels wherever it showed; only what the icons covered comes from the drawing.
usage: python -I fine_panel.py <coarse psd> <out_dir> <leaf index>      -> <out_dir>/0.psd on the layer's own canvas"""
import hashlib, io, json, sys, time
import os
from pathlib import Path
from urllib.parse import urlencode
_PA = Path(__file__).resolve().parents[1]                      # prompt_assistant
for _p in (str(_PA), str(_PA.parent), str(Path(__file__).resolve().parent)):
    if _p not in sys.path:
        sys.path.insert(0, _p)
COMFY_URL = os.environ.get("FOART_SPLIT_COMFY", "http://127.0.0.1:8188")
import cv2, numpy as np
from PIL import Image
from psd_tools import PSDImage
from ui_layer_split import Comfy
import ui_split_psd

GREY = 201
P_EMPTY = ("把这块游戏界面面板里的所有图标、物品、符号、角色和所有文字全部删除，只留下空的面板、边框、格子、格线、文字底牌和原来的底色与光影；"
           "面板本身保持原样，不移动、不改形状、不改颜色。背景保持灰色。")


def gen(com, ref, prompt, seed, store):
    buf = io.BytesIO(); ref.save(buf, "PNG")
    f = store / (hashlib.sha256(buf.getvalue() + prompt.encode() + str(seed).encode()).hexdigest()[:28] + ".png")
    if not f.exists():
        job = com.queue(com.turbo_edit_graph(com.upload(ref, "panel"), prompt, seed))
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
    return im.convert("RGB")


def main():
    psd = PSDImage.open(sys.argv[1]); out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    leaves = [l for l in psd.descendants() if not l.is_group()]
    layer = leaves[int(sys.argv[3])]
    com = Comfy(COMFY_URL); store = out / "cache"; store.mkdir(exist_ok=True); t0 = time.monotonic()
    A = np.asarray(layer.topil().convert("RGBA")).astype(np.float32); h, w = A.shape[:2]
    a = A[..., 3:] / 255; la = A[..., 3] > 128
    s = min(1.0, 1024 / w, 1024 / h); gw, gh = max(64, round(w * s / 32) * 32), max(64, round(h * s / 32) * 32)
    guide = Image.fromarray((A[..., :3] * a + GREY * (1 - a)).clip(0, 255).astype(np.uint8)).resize((gw, gh), Image.LANCZOS)
    # a layer whose objects already stand apart on transparency (the panel plate went to another layer): each separate
    # piece is one object, nothing is drawn; every stray pixel joins the piece it lies nearest to
    solid = (A[..., 3] > 40).astype(np.uint8)
    # (pieces are told apart on the eroded mask: a button or plate that only touches the frame with a thin seam is its own)
    n0, lb0, st0, _ = cv2.connectedComponentsWithStats(cv2.erode(solid, np.ones((int(os.environ.get("FINE_PANEL_ERODE", "9")),) * 2, np.uint8)), 8)
    keep0 = [i for i in range(1, n0) if st0[i, 4] >= 300]
    big0 = max(keep0, key=lambda i: st0[i, 4], default=0)
    # (a filled plate that the objects sit on is one piece with them: that layer takes the drawn-panel way below)
    if len(keep0) >= 2 and st0[big0, 4] < .35 * st0[big0, 2] * st0[big0, 3]:
        # a thick bar or button grown into the thin frame is its own piece: what survives a wide opening of the frame
        thick = cv2.morphologyEx((lb0 == big0).astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41)))
        nt, lt, stt, _ = cv2.connectedComponentsWithStats(thick, 8)
        for t in range(1, nt):
            if stt[t, 4] >= 8000:
                lb0 = np.where(lt == t, n0, lb0); st0 = np.vstack([st0, stt[t]]); keep0.append(n0); n0 += 1
        fr = lb0 == big0; st0[big0, :4] = cv2.boundingRect(fr.astype(np.uint8)); st0[big0, 4] = int(fr.sum())
        owner = np.stack([cv2.distanceTransform((lb0 != i).astype(np.uint8), cv2.DIST_L2, 3) for i in keep0]).argmin(0)
        entries = []; k_obj = k_txt = 0
        for j in sorted(range(len(keep0)), key=lambda j: (st0[keep0[j], 1] // 40, st0[keep0[j], 0])):
            x, y, bw, bh = st0[keep0[j], :4]
            own = (owner == j) & (A[..., 3] > 0)
            if bw * bh > .6 * w * h:
                name = "底框"
            elif bw > 2.2 * bh and bh < 90:
                k_txt += 1; name = "文字 %d" % k_txt
            else:
                k_obj += 1; name = "物件 %d" % k_obj
            im = np.dstack([A[..., :3], A[..., 3] * own])
            entries.append((dict(groupPath=[], name=name, x=0, y=0), Image.fromarray(im.clip(0, 255).astype(np.uint8), "RGBA"), None))
        entries.sort(key=lambda e: 0 if e[0]["name"] == "底框" else 1)
        ui_split_psd.write(str(out / "0.psd"), (w, h), entries)
        print("PASTE-BACK 0.0 separate pieces: %d objects + %d words %.1fs" % (k_obj, k_txt, time.monotonic() - t0), flush=True)
        return
    inner = cv2.erode(la.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    best = None
    for seed in (86417, 86418):
        e = np.asarray(gen(com, guide, P_EMPTY, seed, store).resize((w, h), Image.LANCZOS)).astype(np.float32)
        # what the drawing took away: the icons and the words (blurred so a redrawn texture is not taken for an object)
        d = np.abs(cv2.GaussianBlur(e, (0, 0), 2) - cv2.GaussianBlur(A[..., :3], (0, 0), 2)).mean(2) * inner
        m = cv2.morphologyEx((d > 40).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
        # the rest of the panel must have stayed as it was: otherwise the drawing changed the panel, not just emptied it
        keep = inner & ~(cv2.dilate(m, np.ones((31, 31), np.uint8)) > 0)
        same = float(d[keep].mean()) if keep.any() else 99
        took = m.sum() / max(1, la.sum())
        print("empty panel seed %d: kept-part diff %.1f, removed %.1f%%" % (seed, same, 100 * took), flush=True)
        if .01 < took < .7 and (best is None or same < best[0]):
            best = (same, e, m)
        if same < 8:
            break
    if best is None or best[0] > 16:
        print("NO-PANEL", None if best is None else round(best[0], 1), flush=True); return
    _, e, m = best
    # one object = the removed pixels that lie together (a word stays whole: its letters are joined first)
    n, lb, st, _ = cv2.connectedComponentsWithStats(cv2.dilate(m, np.ones((15, 15), np.uint8)) & la.astype(np.uint8), 8)
    objs = []
    near = cv2.dilate(m, np.ones((5, 5), np.uint8)) > 0
    for i in range(1, n):
        if st[i, 4] < 400 or min(st[i, 2], st[i, 3]) < 12:
            continue
        x, y, bw, bh = st[i, :4]
        wordy = bw > 2.2 * bh and bh < 90
        if wordy:                      # a word is taken whole with the plate between its strokes: no letter is cut
            own = (lb == i) & la
        else:                          # an object: its own pixels only (not the panel around it), enclosed gaps filled
            own = ((lb == i) & near).astype(np.uint8)
            cs, _ = cv2.findContours(own, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            cv2.drawContours(own, cs, -1, 1, cv2.FILLED)
            own = own.astype(bool) & la
        objs.append((own, wordy))
    if not objs:
        print("NO-OBJECTS", flush=True); return
    hole = np.zeros((h, w), bool)
    for own, _ in objs:
        hole |= own
    # the panel: its own pixels where it showed, the drawing only under the objects (feathered so no seam shows)
    wh = cv2.GaussianBlur(cv2.dilate(hole.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(np.float32), (0, 0), 2)[..., None]
    panel = np.dstack([A[..., :3] * (1 - wh) + e * wh, A[..., 3]])
    entries = [(dict(groupPath=[], name="底框", x=0, y=0), Image.fromarray(panel.clip(0, 255).astype(np.uint8), "RGBA"), None)]
    k_obj = k_txt = 0
    for own, wordy in sorted(objs, key=lambda t: (np.nonzero(t[0])[0].min() // 40, np.nonzero(t[0])[1].min())):
        soft = cv2.GaussianBlur(own.astype(np.float32), (0, 0), .8)
        im = np.dstack([A[..., :3], A[..., 3] * soft])
        if wordy:
            k_txt += 1; name = "文字 %d" % k_txt
        else:
            k_obj += 1; name = "物件 %d" % k_obj
        entries.append((dict(groupPath=[], name=name, x=0, y=0), Image.fromarray(im.clip(0, 255).astype(np.uint8), "RGBA"), None))
    ui_split_psd.write(str(out / "0.psd"), (w, h), entries)
    stack = np.zeros((h, w, 4), np.float32)
    for _, im, _ in entries:
        r = np.asarray(im).astype(np.float32); al = r[..., 3:] / 255
        stack[..., :3] = stack[..., :3] * (1 - al) + r[..., :3] * al; stack[..., 3:] = np.maximum(stack[..., 3:], r[..., 3:])
    pb = float(np.abs(stack[..., :3] - A[..., :3]).mean(2)[la].mean())
    print("PASTE-BACK %.1f panel + %d objects + %d words %.1fs" % (pb, k_obj, k_txt, time.monotonic() - t0), flush=True)


if __name__ == "__main__":
    main()
