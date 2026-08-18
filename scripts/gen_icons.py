"""One-off script to generate PWA icons. Not part of the app runtime."""
from PIL import Image, ImageDraw
import math, os

OUT = os.path.join(os.path.dirname(__file__), "..", "icons")
os.makedirs(OUT, exist_ok=True)

BG1 = (124, 74, 58)    # warm brown
BG2 = (217, 138, 108)  # peach
PAPER = (255, 250, 240)
INK = (124, 74, 58)
HEART = (224, 122, 95)

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def rounded_mask(size, radius):
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return mask

def draw_heart(draw, cx, cy, s, color):
    # two circles + rotated square (classic heart trick)
    r = s * 0.28
    draw.ellipse([cx - r * 2, cy - r, cx, cy + r], fill=color)
    draw.ellipse([cx, cy - r, cx + r * 2, cy + r], fill=color)
    pts = [
        (cx - r * 2 + r * 0.05, cy + r * 0.35),
        (cx + r * 2 - r * 0.05, cy + r * 0.35),
        (cx, cy + r * 2.6),
    ]
    draw.polygon(pts, fill=color)

def make_icon(size, maskable=False, filename=None):
    img = Image.new("RGB", (size, size), BG1)
    px = img.load()
    for y in range(size):
        t = y / size
        row_color = lerp(BG1, BG2, t)
        for x in range(size):
            tx = x / size
            c = lerp(row_color, BG2, tx * 0.25)
            px[x, y] = c

    if not maskable:
        radius = int(size * 0.2)
        mask = rounded_mask(size, radius)
        bg = Image.new("RGB", (size, size), BG2)
        img = Image.composite(img, bg, mask)

    draw = ImageDraw.Draw(img)

    content_scale = 0.62 if maskable else 0.72
    cs = size * content_scale
    cx, cy = size / 2, size / 2

    book_w, book_h = cs, cs * 0.72
    left = cx - book_w / 2
    top = cy - book_h / 2 + cs * 0.06
    radius2 = book_h * 0.12
    draw.rounded_rectangle(
        [left, top, left + book_w, top + book_h],
        radius=radius2, fill=PAPER
    )
    spine_x = left + book_w * 0.14
    draw.line([(spine_x, top + book_h * 0.12), (spine_x, top + book_h * 0.88)],
               fill=INK, width=max(2, int(size * 0.012)))

    for i in range(3):
        ly = top + book_h * (0.35 + i * 0.18)
        draw.line(
            [(spine_x + book_w * 0.12, ly), (left + book_w * 0.86, ly)],
            fill=(200, 170, 150), width=max(1, int(size * 0.008))
        )

    draw_heart(draw, cx + book_w * 0.02, top - cs * 0.06, cs * 0.30, HEART)

    if filename:
        img.save(os.path.join(OUT, filename), "PNG")
    return img

make_icon(192, maskable=False, filename="icon-192.png")
make_icon(512, maskable=False, filename="icon-512.png")
make_icon(512, maskable=True, filename="icon-512-maskable.png")
make_icon(180, maskable=False, filename="apple-touch-icon.png")
make_icon(32, maskable=False, filename="favicon-32.png")

print("icons generated in", os.path.abspath(OUT))
