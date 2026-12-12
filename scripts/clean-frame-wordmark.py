import sys, numpy as np
# Removes the "ChesStrategy" wordmark from the frame (keeps the gold arc) -> public/graphics/chessmatch-template.jpeg
# usage: python3 scripts/clean-frame-wordmark.py public/graphics/chesstrategy-template-v2.jpeg public/graphics/chessmatch-template.jpeg /tmp/preview.png
from PIL import Image
from scipy import ndimage
src, out, preview = sys.argv[1:4]
im = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
x0, x1, y0, y1 = 214, 598, 88, 190  # wordmark box (with its dark halo)
X0, X1, Y0, Y1 = x0 - 20, x1 + 20, y0 - 20, y1 + 20  # working crop
crop = im[Y0:Y1, X0:X1].copy()
r, g, b = crop[..., 0], crop[..., 1], crop[..., 2]
gold = (r > b + 25) & (r > 55)              # the arc and its glow: kept
mask = np.zeros(crop.shape[:2], bool)
mask[y0 - Y0:y1 - Y0, x0 - X0:x1 - X0] = True
mask &= ~gold
# rows: the arc end must not glow into the letters area -> only keep big gold components
lab, n = ndimage.label(gold & ~(~mask & False))
res = crop.copy()
# init with row-wise linear interpolation between box edges (fast convergence)
for yy in range(crop.shape[0]):
    row = mask[yy]
    if row.any():
        xs = np.where(~row & ~gold[yy])[0]
        for c in range(3):
            res[yy, row, c] = np.interp(np.where(row)[0], xs, crop[yy, xs, c])
# normalized diffusion: gold pixels stay in the picture but do not feed the sky
w = (~gold).astype(np.float32)[..., None]
for _ in range(4000):
    num = ndimage.uniform_filter(res * w, size=(3, 3, 1))
    den = ndimage.uniform_filter(w, size=(3, 3, 1))
    res[mask] = (num / np.maximum(den, 1e-6))[mask]
rng = np.random.default_rng(1)
res[mask] += rng.normal(0, 1.0, (mask.sum(), 3))
im[Y0:Y1, X0:X1] = res
img = Image.fromarray(np.clip(im, 0, 255).astype(np.uint8))
img.save(out, quality=95)
img.crop((60, 20, 640, 220)).resize((1160, 400)).save(preview)
