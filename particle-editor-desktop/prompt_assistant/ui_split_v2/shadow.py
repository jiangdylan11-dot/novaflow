"""A soft floor shadow under a figure (from the coarse lab)."""
import cv2
import numpy as np
from PIL import Image


def mor(m, op, r):
    return cv2.morphologyEx(m.astype(np.uint8), op, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))).astype(bool)


def contact_shadow(rgb, bg, im, x0, y0, upper):
    """A soft floor shadow under the figure's feet: an ellipse spanning the lowest part of the silhouette whose
    strength is fitted to how much darker the source is than the clean background where the floor is visible."""
    H, W = rgb.shape[:2]
    a = np.zeros((H, W), np.float32)
    full = Image.new("L", (W, H)); full.paste(im.getchannel("A"), (x0, y0))
    a = np.asarray(full, np.float32) / 255
    body = a > 0.3
    ys, xs = np.nonzero(body)
    bottom, top = ys.max(), ys.min()
    band = body & (np.arange(H)[:, None] > bottom - 0.12 * (bottom - top))
    bx = np.nonzero(band.any(0))[0]
    cx = (bx.min() + bx.max()) / 2
    rx = (bx.max() - bx.min()) / 2 + 10
    ry = max(6.0, 0.045 * 2 * rx)
    cy = bottom - 0.3 * ry
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    r2 = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
    shape = np.clip(1 - r2, 0, 1) ** 1.4
    shape = cv2.GaussianBlur(shape, (0, 0), 2.0)
    lum = lambda x: cv2.GaussianBlur(x.astype(np.float32) @ np.float32([.299, .587, .114]), (0, 0), 2.0)
    d = 1 - lum(rgb) / np.maximum(lum(bg), 1)
    seen = (~mor(body | (a > 0.02), cv2.MORPH_DILATE, 2)) & (upper < 20) & (shape > 0.05) & (np.abs(d) < 0.6)
    if seen.sum() < 30:
        return None
    op = float((shape[seen] * d[seen]).sum() / max(1e-6, (shape[seen] ** 2).sum()))
    op = min(0.75, op)
    if op < 0.08:
        op = 0.18      # floor too busy to measure: a light contact shadow so the figure still stands on the ground
    al = shape * op
    ys, xs = np.nonzero(al > 0.004)
    bx0, by0, bx1, by1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    out = np.zeros((by1 - by0, bx1 - bx0, 4), np.uint8)
    out[..., 3] = (al[by0:by1, bx0:bx1] * 255).round().astype(np.uint8)
    return int(bx0), int(by0), Image.fromarray(out, "RGBA")


