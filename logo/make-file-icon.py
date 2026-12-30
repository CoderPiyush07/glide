#!/usr/bin/env python3
"""Glide .glide project file icon: dark document with folded violet corner
and the white g + cursor mark. Distinct from the app icon (plain rounded
square) so projects read as documents in Explorer. Outputs multi-size ICO
+ PNGs. Run: python3 logo/make-file-icon.py"""
from PIL import Image, ImageDraw

S = 1024
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# document body
x0, y0, x1, y1, r, fold = 222, 84, 802, 940, 56, 168
d.rounded_rectangle([x0, y0, x1, y1], radius=r, fill=(16, 16, 20, 255),
                    outline=(255, 255, 255, 46), width=6)
# folded corner (top-right): cut the corner, draw violet fold
d.polygon([(x1 - fold, y0), (x1, y0 + fold), (x1, y0)], fill=(0, 0, 0, 0))
# redraw corner area transparent via mask trick: punch with destination-out
punch = Image.new('RGBA', (S, S), (0, 0, 0, 0))
pd = ImageDraw.Draw(punch)
pd.polygon([(x1 - fold, y0 - 8), (x1 + 8, y0 + fold), (x1 + 8, y0 - 8)], fill=(0, 0, 0, 255))
from PIL import ImageChops
img = ImageChops.subtract(img, punch)
d = ImageDraw.Draw(img)
# fold flap
d.polygon([(x1 - fold, y0), (x1 - fold, y0 + fold), (x1, y0 + fold)],
          fill=(124, 92, 255, 255))
d.line([(x1 - fold, y0), (x1, y0 + fold)], fill=(255, 255, 255, 70), width=5)

# extract white g + violet cursor from the app icon (dark bg -> transparent)
icon = Image.open('logo/glide-icon.png').convert('RGBA')
px = icon.load()
for yy in range(icon.height):
    for xx in range(icon.width):
        r_, g_, b_, a_ = px[xx, yy]
        lum = max(r_, g_, b_)
        if lum < 60:
            px[xx, yy] = (r_, g_, b_, 0)
        elif lum < 140 and b_ < 160:  # anti-aliased edge of the g
            px[xx, yy] = (255, 255, 255, int(255 * (lum - 60) / 80))
bbox = icon.getbbox()
glyph = icon.crop(bbox)
gw = 400
glyph = glyph.resize((gw, int(glyph.height * gw / glyph.width)), Image.LANCZOS)
img.alpha_composite(glyph, ((S - gw) // 2, 330))

img.save('logo/glide-file-icon.png')
for size in (16, 24, 32, 48, 64, 128, 256, 512):
    img.resize((size, size), Image.LANCZOS).save(f'logo/glide-file-icon-{size}.png')
img.save('logo/glide-file.ico',
         sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print('wrote logo/glide-file.ico + PNGs')
