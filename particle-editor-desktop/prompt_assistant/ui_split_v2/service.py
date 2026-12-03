"""Node-side entry for the 拆图 panel's two buttons.

payload (inside the usual 'ui-layer-split' request, visualSchema nf.ui.layers.v1):
  mode 'coarse-v2': images[0].dataUrl = the screen                      -> every object as a layer
  mode 'fine-v2'  : images[0].dataUrl = the screen, pick = [{name, group, x, y, dataUrl}] (the coarse layers the user
                    clicked, in screen pixels)                             -> each picked layer taken apart
answer data: {visualSchema, mode, size:[W,H], layers:[{name, group, x, y, width, height, dataUrl, source?}], seconds}
Self-contained per request (a fine split does not need the node that did the coarse split)."""
import base64, hashlib, io, json, os, subprocess, sys, tempfile, time
from pathlib import Path

HERE = Path(__file__).resolve().parent


def _image(data_url):
    from PIL import Image
    raw = base64.b64decode(str(data_url).split(",", 1)[-1])
    im = Image.open(io.BytesIO(raw)); im.load()
    return im, raw


def _data_url(path):
    return "data:image/png;base64," + base64.b64encode(Path(path).read_bytes()).decode("ascii")


def _cli(args, env, progress, label):
    progress(label)
    r = subprocess.run([sys.executable, "-I", str(HERE / "cli.py")] + args, capture_output=True, env=env)
    lines = [l for l in r.stdout.decode("utf8", "replace").splitlines() if l.startswith("{")]
    if not lines:
        raise RuntimeError("拆图没有结果：" + (r.stderr.decode("utf8", "replace")[-200:] or "未知原因"))
    return json.loads(lines[-1])


def handle(payload, comfy_root, models_dir, progress=lambda text: None):
    t0 = time.monotonic(); mode = payload.get("mode")
    images = payload.get("images") or []
    if not images or not images[0].get("dataUrl"):
        raise ValueError("缺少原图")
    screen, raw = _image(images[0]["dataUrl"])
    env = dict(os.environ, FOART_SPLIT_COMFY=str(payload.get("comfyUrl") or "http://127.0.0.1:8188"),
               FOART_SPLIT_COMFY_ROOT=str(comfy_root), FOART_SPLIT_MODELS=str(models_dir))
    with tempfile.TemporaryDirectory(prefix="foart-uisplit-") as tmp:
        work = Path(tmp) / hashlib.sha256(raw).hexdigest()[:16]; work.mkdir()
        src = Path(tmp) / "screen.png"; screen.convert("RGB").save(src)
        if mode == "coarse-v2":
            ans = _cli(["coarse", str(src), str(work)], env, progress, "正在界面拆分：生成背景和界面图层")
            if not ans.get("ok"):
                raise RuntimeError(ans.get("error") or "界面拆分失败")
            layers = [dict(name=r["name"], group=r["group"], x=r["x"], y=r["y"], width=r["w"], height=r["h"], dataUrl=_data_url(r["png"])) for r in ans["layers"]]
            return dict(visualSchema="nf.ui.layers.v1", mode=mode, size=list(screen.size), layers=layers, seconds=round(time.monotonic() - t0, 1))
        if mode == "fine-v2":
            pick = payload.get("pick") or []
            # a whole-screen layer is the background, never something to take apart (indices into pick stay as sent)
            whole = {i for i, p in enumerate(pick) if int(p.get("x") or 0) <= 0 and int(p.get("y") or 0) <= 0 and _image(p["dataUrl"])[0].size == screen.size}
            if len(whole) == len(pick):
                raise ValueError("请先点选要做对象拆分的图层")
            # the picked layers as a small layered file (what the fine split reads): background + one layer each, grouped
            sys.path.insert(0, str(HERE.parent))
            import ui_split_psd
            from PIL import Image
            entries = [(dict(groupPath=[], name="背景", x=0, y=0), screen.convert("RGBA"), None)]
            boxes = {}
            order = sorted((i for i in range(len(pick)) if i not in whole), key=lambda i: str(pick[i].get("group") or ""))       # groups must be contiguous
            for i in order:
                p = pick[i]; im, _ = _image(p["dataUrl"])
                boxes[i] = (int(p["x"]), int(p["y"]), im.size[0], im.size[1])
                entries.append((dict(groupPath=[str(p.get("group") or "界面")], name=str(p.get("name") or "图层 %d" % (i + 1)), x=int(p["x"]), y=int(p["y"])), im.convert("RGBA"), None))
            ui_split_psd.write(str(work / "分层.psd"), screen.size, entries)
            ans = _cli(["fine", str(src), str(work), ",".join(str(k + 1) for k in range(len(order)))], env, progress, "正在对象拆分：逐层生成底框、主体和文字")
            if not ans.get("ok"):
                raise RuntimeError(ans.get("error") or "对象拆分失败")
            layers = []
            for res in ans["results"]:
                srcs = [order[k - 1] for k in res.get("source", [])]
                if res.get("error"):
                    continue
                n_plate = {}
                for r in res["layers"]:
                    # several picked layers taken apart in one go: each new layer belongs to the picked layer it sits on most
                    def cover(i):
                        bx, by, bw, bh = boxes[i]
                        return max(0, min(bx + bw, r["x"] + r["w"]) - max(bx, r["x"])) * max(0, min(by + bh, r["y"] + r["h"]) - max(by, r["y"]))
                    own = [max(srcs, key=cover)] if len(srcs) > 1 else srcs
                    for role in ("底框", "主体"):                      # "<what it is> 底框" from a button taken apart
                        if r["name"].endswith(" " + role):
                            r["name"] = role
                    if r["name"] not in ("底框", "主体", "配件", "文字", "整体", "投影", "光效") and not r["name"].startswith(("物件 ", "文字 ")):      # a part drawn from the screen: named by its role (a panel's icons / words keep theirs)
                        n_plate[own[0]] = n_plate.get(own[0], 0) + 1; r["name"] = "底板 %d" % n_plate[own[0]]
                    layers.append(dict(name=r["name"], group="对象拆分", x=r["x"], y=r["y"], width=r["w"], height=r["h"], dataUrl=_data_url(r["png"]), source=own))
            # a picked layer that came back as one piece was not taken apart: it stays as it was
            per = {}
            for l in layers:
                per.setdefault(l["source"][0], []).append(l)
            layers = [l for l in layers if len(per[l["source"][0]]) > 1 or l["name"] in ("底框", "主体", "文字")]
            if not layers:
                raise RuntimeError("这些图层没有可拆分的内容")
            return dict(visualSchema="nf.ui.layers.v1", mode=mode, size=list(screen.size), layers=layers, seconds=round(time.monotonic() - t0, 1))
    raise ValueError("未知的拆图方式")
