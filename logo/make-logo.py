#!/usr/bin/env python3
"""Glide logo pack builder — locked pair (2026-12-30):
1) lowercase "glide" wordmark, violet cursor replacing the i-dot
3) dark rounded-square app icon, white lowercase g + violet cursor
Vector SVGs use outlined Plus Jakarta Sans 700 glyphs (no font dependency).
PNG/ICO rendered with PIL from the same geometry.
"""
import os, math
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
FONT_TTF = '/tmp/glide-font/PlusJakartaSans-700.ttf'
VIOLET = '#6d4aff'
DARK = '#101014'
WHITE = '#ffffff'
INK = '#101014'

font = TTFont(FONT_TTF)
cmap = font.getBestCmap()
glyphs = font.getGlyphSet()
hmtx = font['hmtx']

def glyph_path(ch):
    pen = SVGPathPen(glyphs)
    glyphs[cmap[ord(ch)]].draw(pen)
    return pen.getCommands()

def advance(ch):
    return hmtx[cmap[ord(ch)]][0]

def cursor_path(x, y, s):
    """Classic cursor arrow, tip at (x,y), height s. Points down-right."""
    pts = [(0, 0), (0, 0.78), (0.22, 0.60), (0.34, 0.92), (0.47, 0.86),
           (0.35, 0.55), (0.60, 0.55)]
    return 'M' + ' L'.join(f'{x + px * s:.1f} {y + py * s:.1f}' for px, py in pts) + ' Z'

def wordmark_svg(fg, bg=None):
    # viewBox 640x220, font-size 180 (scale .18), baseline y=165, x0=70
    scale, x0, base = 0.18, 70, 165
    parts, x = [], x0
    for ch in 'glıde':
        parts.append(
            f'<path transform="translate({x:.1f} {base}) scale({scale} {-scale})" '
            f'fill="{fg}" d="{glyph_path(ch)}"/>')
        x += advance(ch) * scale
    # i stem centre: g+l advances + dotless-i stem centre (~114 units)
    i_cx = x0 + (advance('g') + advance('l') + 114) * scale
    cur = cursor_path(i_cx - 6, 14, 52)
    bgrect = f'<rect width="640" height="220" fill="{bg}"/>' if bg else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 220">'
            f'{bgrect}{"".join(parts)}<path fill="{VIOLET}" d="{cur}"/></svg>\n')

def icon_svg():
    # 512 square, g at font-size 350 centred, cursor top-right of g
    scale = 0.42
    gw = 552 * scale
    x0 = (512 - gw) / 2 - 39 * scale
    base = 256 + 220 * scale
    g = (f'<path transform="translate({x0:.1f} {base}) scale({scale} {-scale})" '
         f'fill="{WHITE}" d="{glyph_path("g")}"/>')
    cur = cursor_path(x0 + 39*scale + gw - 2, 104, 80)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
            f'<rect width="512" height="512" rx="112" fill="{DARK}"/>'
            f'{g}<path fill="{VIOLET}" d="{cur}"/></svg>\n')

# ---------- PNG rendering (PIL, same geometry, supersampled) ----------
SS = 4
def pil_font(px):
    return ImageFont.truetype(FONT_TTF, px * SS)

def draw_cursor(d, x, y, s, fill):
    pts = [(0, 0), (0, 0.78), (0.22, 0.60), (0.34, 0.92), (0.47, 0.86),
           (0.35, 0.55), (0.60, 0.55)]
    d.polygon([( (x + px * s) * SS, (y + py * s) * SS) for px, py in pts], fill=fill)

def wordmark_png(w, fg, bg):
    h = round(w * 220 / 640)
    img = Image.new('RGBA', (w * SS, h * SS), bg)
    d = ImageDraw.Draw(img)
    k = w / 640
    f = pil_font(round(180 * k))
    # draw letters with dotless i, tracking = advances
    x = 70 * k
    for ch in 'glıde':
        d.text((x * SS, 165 * k * SS), ch, font=f, fill=fg, anchor='ls')
        x += advance(ch) * 0.18 * k
    i_cx = (70 + (advance('g') + advance('l') + 114) * 0.18) * k
    draw_cursor(d, i_cx - 6 * k, 14 * k, 52 * k, VIOLET)
    return img.resize((w, h), Image.LANCZOS)

def icon_png(size):
    img = Image.new('RGBA', (size * SS, size * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    k = size / 512
    d.rounded_rectangle([0, 0, size * SS - 1, size * SS - 1],
                        radius=112 * k * SS, fill=DARK)
    f = pil_font(round(420 * k))
    gw = 552 * 0.42 * k
    x0 = (size - gw) / 2 - 39 * 0.42 * k
    d.text((x0 * SS, (256 + 220 * 0.42) * k * SS), 'g', font=f, fill=WHITE, anchor='ls')
    draw_cursor(d, x0 + (39*0.42 + 552*0.42 - 2) * k, 104 * k, 80 * k, VIOLET)
    return img.resize((size, size), Image.LANCZOS)

def main():
    os.makedirs(ROOT, exist_ok=True)
    files = {
        'glide-wordmark.svg': wordmark_svg(WHITE),
        'glide-wordmark-dark.svg': wordmark_svg(WHITE, DARK),
        'glide-wordmark-light.svg': wordmark_svg(INK),
        'glide-icon.svg': icon_svg(),
    }
    for name, svg in files.items():
        open(os.path.join(ROOT, name), 'w').write(svg)
    wordmark_png(1280, WHITE, (0, 0, 0, 0)).save(os.path.join(ROOT, 'glide-wordmark.png'))
    wordmark_png(1280, WHITE, DARK).save(os.path.join(ROOT, 'glide-wordmark-dark.png'))
    wordmark_png(1280, INK, (0, 0, 0, 0)).save(os.path.join(ROOT, 'glide-wordmark-light.png'))
    for s in (1024, 512, 256, 128, 64, 48, 32, 16):
        icon_png(s).save(os.path.join(ROOT, f'glide-icon-{s}.png'))
    icon_png(512).save(os.path.join(ROOT, 'glide-icon.png'))
    ico_sizes = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)]
    icon_png(256).save(os.path.join(ROOT, 'glide.ico'), sizes=ico_sizes)
    icon_png(64).save(os.path.join(ROOT, 'favicon.ico'),
                      sizes=[(64, 64), (32, 32), (16, 16)])
    # contact sheet
    sheet = Image.new('RGB', (1400, 900), (38, 38, 46))
    sheet.paste(wordmark_png(900, WHITE, (0, 0, 0, 0)), (60, 60),
                wordmark_png(900, WHITE, (0, 0, 0, 0)))
    x = 60
    for s in (256, 128, 64, 32, 16):
        ic = icon_png(s)
        sheet.paste(ic, (x, 480), ic)
        x += s + 50
    sheet.save(os.path.join(ROOT, 'logo-contact-sheet.png'))
    print('logo pack written to', ROOT)

if __name__ == '__main__':
    main()
