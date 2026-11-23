import os, sys
from pathlib import Path
_PA = Path(__file__).resolve().parents[1]                      # prompt_assistant
for _p in (str(_PA), str(_PA.parent), str(Path(__file__).resolve().parent)):
    if _p not in sys.path:
        sys.path.insert(0, _p)
COMFY_URL = os.environ.get("FOART_SPLIT_COMFY", "http://127.0.0.1:8188")
COMFY_ROOT = os.environ.get("FOART_SPLIT_COMFY_ROOT", r"C:/ProgramData/Foart/AI-Runtime/engine/ComfyUI")
MODELS_DIR = os.environ.get("FOART_SPLIT_MODELS", r"E:/Foart/models")
"""Short answers from the local vision model (the drawing model's own text encoder) about one picture."""
import json, time
from PIL import Image
from ui_layer_split import Comfy

CLIP = os.environ.get("FOART_SPLIT_VL", "qwen3vl_8b_bf16_heretic.safetensors")


def caption(src_path, prompt, max_length=60):
    com = Comfy(COMFY_URL); t = time.monotonic()
    name = com.upload(Image.open(src_path).convert("RGB"), "split_vl")
    g = {"1": {"class_type": "LoadImage", "inputs": {"image": name}},
         "4": {"class_type": "CLIPLoader", "inputs": {"clip_name": CLIP, "type": "qwen_image", "device": "default"}},
         "2": {"class_type": "TextGenerate", "inputs": {"clip": ["4", 0], "prompt": prompt, "max_length": max_length, "sampling_mode": "off",
                                                        "image": ["1", 0], "thinking": False}},
         "3": {"class_type": "PreviewAny", "inputs": {"source": ["2", 0]}}}
    job = com.queue(g)
    for _ in range(1200):
        row = json.loads(com._request("/history/" + job)).get(job, {})
        out = row.get("outputs", {}).get("3")
        if out:
            txt = out.get("text") or out.get("string") or ""
            return ("".join(map(str, txt)) if isinstance(txt, list) else str(txt)).strip(), time.monotonic() - t
        if row.get("status", {}).get("status_str") == "error":
            raise RuntimeError("vision model failed")
        time.sleep(.25)
    raise TimeoutError("vision model")
