"""One sprite sheet from the local image model, with the model's own alpha (taken from the earlier split chain)."""
import hashlib, io, json, time
from urllib.parse import urlencode
import numpy as np
from PIL import Image


def local_sheet(com, ref, prompt, seed, store):
    buf = io.BytesIO(); ref.save(buf, 'PNG')
    key = hashlib.sha256(buf.getvalue() + prompt.encode() + str(seed).encode()).hexdigest()[:28]
    png = store / (key + '.png'); receipt = store / (key + '.json')
    if png.is_file() and receipt.is_file():
        return Image.open(png).convert('RGBA'), json.loads(receipt.read_bytes())
    t = time.perf_counter(); graph = com.turbo_edit_graph(com.upload(ref, 'registered_atlas'), prompt, seed)
    job = com.queue(graph)
    for _ in range(3600):
        row = json.loads(com._request('/history/' + job)).get(job, {})
        files = row.get('outputs', {}).get('14', {}).get('images', [])
        if files:
            break
        if row.get('status', {}).get('status_str') == 'error':
            raise RuntimeError('本地图集生成失败 ' + job)
        time.sleep(.5)
    else:
        raise TimeoutError(job)
    raw = com._request('/view?' + urlencode(files[0])); im = Image.open(io.BytesIO(raw)); im.load()
    if 'A' not in im.getbands():
        raise ValueError('生成模型返回 RGB')
    a = np.asarray(im.getchannel('A'))
    if (a < 10).mean() < .025 or (a > 235).mean() < .015:
        raise ValueError('生成模型未输出可用的前景和透明背景')
    png.write_bytes(raw)
    meta = dict(task=job, seconds=round(time.perf_counter() - t, 2), raw=png.name, size=list(im.size), alphaRange=[int(a.min()), int(a.max())])
    receipt.write_text(json.dumps(meta, ensure_ascii=False), encoding='utf8'); return im, meta
