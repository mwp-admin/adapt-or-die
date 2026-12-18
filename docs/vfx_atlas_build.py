"""Builds public/vfx/vfx_atlas_white.png (5x5 grid, 256 px cells) from the original 4x4 atlas plus the generated sprites.

Generated sprites are white on black (fal nano-banana, see docs/VFX_PASS.md). Alpha = luminance, cropped to the shape and
fitted into a cell with a margin. Run: python docs/vfx_atlas_build.py <old_atlas_4x4.png> <raw_dir> <out.png>
"""
import sys
from PIL import Image
import numpy as np

OLD, RAW, OUT = sys.argv[1:4]
NEW = ['splat_b', 'slash_plasma', 'membrane', 'bubbles_b', 'streak', 'spray', 'shard', 'spores']
CELL, GRID = 256, 5
sheet = Image.new('RGBA', (CELL * GRID, CELL * GRID), (255, 255, 255, 0))

old = Image.open(OLD).convert('RGBA')
for i in range(16):
    c, r = i % 4, i // 4
    sheet.paste(old.crop((c * CELL, r * CELL, (c + 1) * CELL, (r + 1) * CELL)), ((i % GRID) * CELL, (i // GRID) * CELL))

for k, name in enumerate(NEW):
    i = 16 + k
    g = np.asarray(Image.open(f'{RAW}/{name}.png').convert('L'), dtype=np.float32) / 255.0
    a = np.clip((g - 0.04) / 0.9, 0, 1) ** 0.9
    ys, xs = np.where(a > 0.06)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    a = a[y0:y1, x0:x1]
    h, w = a.shape
    s = (CELL * 0.92) / max(h, w)
    alpha = Image.fromarray((a * 255).astype(np.uint8)).resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)
    tile = Image.new('RGBA', alpha.size, (255, 255, 255, 0))
    tile.putalpha(alpha)
    ox = (i % GRID) * CELL + (CELL - alpha.width) // 2
    oy = (i // GRID) * CELL + (CELL - alpha.height) // 2
    sheet.paste(tile, (ox, oy))
sheet.save(OUT, optimize=True)
print(OUT, sheet.size)
