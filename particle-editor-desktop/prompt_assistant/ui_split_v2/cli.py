"""The interface the panel needs, as one command with JSON answers (stdout last line):
  python -I split_cli.py coarse <image> <work_dir>
      -> {"ok":true,"psd":..., "size":[W,H], "layers":[{"index":i,"name":..,"group":..,"x":..,"y":..,"w":..,"h":..,"png":..}], "seconds":..}
  python -I split_cli.py fine <image> <work_dir> <i,j,k>          (indices from the coarse answer; the picked layers)
      -> {"ok":true,"results":[{"source":[indices],"psd":..,"layers":[{name,x,y,w,h,png}],"pasteBack":..}], "seconds":..}
Everything runs on the local runtime; no online call."""
import json, os, subprocess, sys, time
from pathlib import Path
from PIL import Image
from psd_tools import PSDImage

here = Path(__file__).parent; py = sys.executable


def emit(obj):
    sys.stdout.buffer.write((json.dumps(obj, ensure_ascii=False) + chr(10)).encode("utf8"))


def leaves_of(psd):
    return [l for l in psd.descendants() if not l.is_group()]


def export(psd_path, folder, offset=(0, 0)):
    psd = PSDImage.open(psd_path); folder.mkdir(parents=True, exist_ok=True); rows = []
    for i, l in enumerate(leaves_of(psd)):
        im = l.topil()
        if im is None:
            continue
        im = im.convert("RGBA"); bb = im.getchannel("A").point(lambda v: 255 if v > 12 else 0).getbbox()
        if bb is None:
            continue
        f = folder / ("%02d.png" % i); im.crop(bb).save(f)
        rows.append(dict(index=i, name=l.name, group=(l.parent.name if l.parent is not None and l.parent.name != "Root" else ""),
                         x=l.left + bb[0] + offset[0], y=l.top + bb[1] + offset[1], w=bb[2] - bb[0], h=bb[3] - bb[1], png=str(f)))
    return psd.size, rows


def run(args, env=None):
    r = subprocess.run([py, "-I"] + args, capture_output=True, cwd=str(here), env=dict(os.environ, PYTHONIOENCODING="utf-8", **(env or {})))
    return r.stdout.decode("utf8", "replace"), r.stderr.decode("utf8", "replace")


def main():
    mode, img, work = sys.argv[1], sys.argv[2], Path(sys.argv[3]); t0 = time.monotonic()
    if mode == "coarse":
        out, err = run([str(here / "coarse.py"), img, str(work)])
        psd = work / "分层.psd"
        if not psd.exists():
            emit(dict(ok=False, error=(err or out)[-400:])); return
        size, rows = export(psd, work / "layers")
        emit(dict(ok=True, psd=str(psd), size=list(size), layers=rows, seconds=round(time.monotonic() - t0, 1))); return
    psd_path = work / "分层.psd"; psd = PSDImage.open(psd_path); L = leaves_of(psd)
    ids = [int(v) for v in sys.argv[4].split(",")]
    sym = [i for i in ids if L[i].parent is not None and L[i].parent.name == "转轴素材"]
    other = [i for i in ids if i not in sym and (L[i].parent is None or L[i].parent.name not in ("角色投影", "光效", "转轴底框"))]
    results = []
    for i in sym:
        l = L[i]; d = work / ("fine_%02d" % i)
        if l.right - l.left >= 600:
            # too big to be one icon (fine_icons skips it): a whole panel of icons, emptied once and its icons lifted off
            out, err = run([str(here / "fine_panel.py"), str(psd_path), str(d), str(i)])
            f = d / "0.psd"
            if f.exists():
                _, rows = export(f, d / "layers", offset=(l.left, l.top))
                pb = [ln for ln in out.splitlines() if "PASTE-BACK" in ln]
                results.append(dict(source=[i], psd=str(f), layers=rows, note=(pb[0][:90] if pb else "")))
            else:
                results.append(dict(source=[i], error=(err or out)[-300:]))
            continue
        # a point surely on this layer: its most opaque pixel nearest the centre
        import numpy as np
        a = np.asarray(l.topil().convert("RGBA"))[..., 3]; ys, xs = np.nonzero(a > 200)
        j = int(np.argmin((xs - a.shape[1] / 2) ** 2 + (ys - a.shape[0] / 2) ** 2))
        out, err = run([str(here / "fine_icons.py"), str(psd_path), str(d), "%d,%d" % (l.left + xs[j], l.top + ys[j])])
        for k, f in enumerate(sorted(d.glob("*.psd"))):
            # fine10 works on the layer's own canvas with a 44 px margin
            _, rows = export(f, d / ("layers%d" % k), offset=(l.left - 44, l.top - 44))
            pb = [ln for ln in out.splitlines() if "PASTE-BACK" in ln]
            results.append(dict(source=[i], psd=str(f), layers=rows, note=(pb[k].split("PASTE-BACK")[1].strip()[:60] if k < len(pb) else "")))
    # picked layers that touch or overlap are taken apart together (a bar and the buttons on it); the others each alone,
    # at their own full size
    groups = []
    for i in other:
        near = [g for g in groups if any(L[i].left - 12 < L[j].right and L[j].left - 12 < L[i].right and L[i].top - 12 < L[j].bottom and L[j].top - 12 < L[i].bottom for j in g)]
        merged = [i] + [j for g in near for j in g]
        groups = [g for g in groups if g not in near] + [merged]
    for other in groups:
            d = work / ("fine_" + "_".join("%02d" % i for i in other))
            out, err = run([str(here / "fine_parts.py"), img, str(psd_path), str(d), "0,0,1,1"], env=dict(FINE_IDS=",".join(str(i) for i in other)))
            f = d / "细拆.psd"
            if f.exists():
                mg = 24
                x0 = max(0, min(L[i].left for i in other) - mg); y0 = max(0, min(L[i].top for i in other) - mg)
                _, rows = export(f, d / "layers", offset=(x0, y0))
                pb = [ln for ln in out.splitlines() if "PASTE-BACK" in ln]
                results.append(dict(source=other, psd=str(f), layers=rows, note=(pb[0][:90] if pb else "")))
            else:
                results.append(dict(source=other, error=(err or out)[-300:]))
    emit(dict(ok=True, results=results, seconds=round(time.monotonic() - t0, 1)))


if __name__ == "__main__":
    main()
