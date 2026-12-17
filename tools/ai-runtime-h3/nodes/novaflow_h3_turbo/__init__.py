"""Foart low-memory Turbo loader for the full MiniMax H3 FL2VA checkpoint."""

import comfy.lora
import comfy.utils
import folder_paths

TURBO = "minimax_h3_turbo_4step.safetensors"


class FullH3TurboLoRA:
    @classmethod
    def INPUT_TYPES(cls):
        available = [name for name in folder_paths.get_filename_list("loras") if name == TURBO]
        return {"required": {
            "model": ("MODEL",),
            "lora_name": (available,),
            "strength": ("FLOAT", {"default": 2.0, "min": 0.0, "max": 3.0}),
            "low_vram": ("BOOLEAN", {"default": True}),
        }}

    RETURN_TYPES = ("MODEL",)
    FUNCTION = "apply"
    CATEGORY = "Foart/H3"

    def apply(self, model, lora_name, strength, low_vram):
        if lora_name != TURBO or not low_vram or getattr(model.model.diffusion_model, "use_adaln_curves", False):
            raise ValueError("Foart H3 Turbo requires full FL2VA, the matching adapter and low_vram")
        path = folder_paths.get_full_path_or_raise("loras", lora_name)
        weights = comfy.utils.load_torch_file(path, safe_load=True)
        # This adapter omits the diffusion_model prefix expected by the native loader.
        targets = {key.rsplit(".lora_", 1)[0] for key in weights}
        keys = {name: f"diffusion_model.{name}.weight" for name in targets}
        patches = comfy.lora.load_lora(weights, keys, log_missing=False)
        result = model.clone()
        count = len(result.add_patches(patches, strength))
        if count != len(targets) or count != 259:
            raise RuntimeError(f"Incomplete FL2VA Turbo adapter ({count}/259)")
        print(f"Foart FL2VA Turbo applied {count} patches at {strength}", flush=True)
        return (result,)


NODE_CLASS_MAPPINGS = {"MiniMaxH3TurboLoRA": FullH3TurboLoRA}
