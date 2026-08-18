"""One-off script to generate PWA icons (kawaii pastel line-art). Not part of the app runtime."""
from PIL import Image, ImageDraw
import math, os

OUT = os.path.join(os.path.dirname(__file__), "..", "icons")
os.makedirs(OUT, exist_ok=True)

BG1 = (255, 214, 236)   # pastel pink
BG2 = (214, 201, 245)   # pastel lavender
INK = (168, 120, 160)   # soft mauve line color
MINT = (179, 235, 214)
PEACH = (255, 214, 165)
YELLOW = (255, 236, 179)
WHITE = (255, 255, 255)

SS = 4  # supersampling factor for smooth anti-aliased curves

def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))

def rounded_mask(size, radius):
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return mask

def draw_sparkle(draw, cx, cy, r, color):
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)

def draw_diamond_sparkle(draw, cx, cy, r, color):
    pts = [(cx, cy - r), (cx + r * 0.6, cy), (cx, cy + r), (cx - r * 0.6, cy)]
    draw.polygon(pts, fill=color)

def draw_heart_outline(draw, cx, cy, s, color, width):
    r = s * 0.26
    draw.arc([cx - r * 2, cy - r, cx, cy + r], 200, 360, fill=color, width=width)
    draw.arc([cx, cy - r, cx + r * 2, cy + r], 180, 340, fill=color, width=width)
    draw.line([(cx - r * 1.9, cy + r * 0.35), (cx, cy + r * 2.3)], fill=color, width=width, joint="curve")
    draw.line([(cx + r * 1.9, cy + r * 0.35), (cx, cy + r * 2.3)], fill=color, width=width, joint="curve")

def make_icon(size, maskable=False, filename=None):
    S = size * SS
    img = Image.new("RGB", (S, S), BG1)
    px = img.load()
    for y in range(S):
        t = y / S
        row_color = lerp(BG1, BG2, t)
        for x in range(0, S, SS):  # coarse horizontal steps, fine enough pre-downsample
            tx = x / S
            c = lerp(row_color, BG2, tx * 0.3)
            ci = (int(c[0]), int(c[1]), int(c[2]))
            for xi in range(x, min(x + SS, S)):
                px[xi, y] = ci

    if not maskable:
        radius = int(S * 0.22)
        mask = rounded_mask(S, radius)
        bg = Image.new("RGB", (S, S), BG2)
        img = Image.composite(img, bg, mask)

    draw = ImageDraw.Draw(img)

    content_scale = 0.56 if maskable else 0.66
    cs = S * content_scale
    cx, cy = S / 2, S / 2
    line_w = max(2, int(S * 0.014))

    # abstract open-book line art: two curved "pages" meeting at a spine
    book_w, book_h = cs, cs * 0.62
    top = cy - book_h * 0.32
    spine_x = cx
    spine_top = top
    spine_bottom = top + book_h

    # left page (arc bulging left-down), right page mirrored
    left_box = [cx - book_w / 2, top, cx + book_w * 0.06, top + book_h * 1.15]
    right_box = [cx - book_w * 0.06, top, cx + book_w / 2, top + book_h * 1.15]
    draw.arc(left_box, 200, 340, fill=INK, width=line_w)
    draw.arc(right_box, 200, 340, fill=INK, width=line_w)
    draw.line([(spine_x, spine_top), (spine_x, spine_bottom)], fill=INK, width=line_w)

    # a couple of soft "text" lines on each page
    for i in range(2):
        ly = top + book_h * (0.62 + i * 0.16)
        draw.line([(cx - book_w * 0.34, ly), (cx - book_w * 0.08, ly)], fill=INK, width=max(1, int(S * 0.008)))
        draw.line([(cx + book_w * 0.08, ly), (cx + book_w * 0.34, ly)], fill=INK, width=max(1, int(S * 0.008)))

    # sparkles / circles scattered around, pastel abstract accents
    draw_sparkle(draw, cx - book_w * 0.58, top - book_h * 0.18, S * 0.035, MINT)
    draw_sparkle(draw, cx + book_w * 0.62, top + book_h * 0.15, S * 0.045, PEACH)
    draw_diamond_sparkle(draw, cx + book_w * 0.5, top - book_h * 0.32, S * 0.05, YELLOW)
    draw_sparkle(draw, cx - book_w * 0.48, top + book_h * 1.05, S * 0.03, WHITE)
    draw_heart_outline(draw, cx - book_w * 0.02, top - book_h * 0.5, S * 0.09, (255, 255, 255), line_w)

    img = img.resize((size, size), Image.LANCZOS)

    if filename:
        img.save(os.path.join(OUT, filename), "PNG")
    return img

make_icon(192, maskable=False, filename="icon-192.png")
make_icon(512, maskable=False, filename="icon-512.png")
make_icon(512, maskable=True, filename="icon-512-maskable.png")
make_icon(180, maskable=False, filename="apple-touch-icon.png")
make_icon(32, maskable=False, filename="favicon-32.png")

print("icons generated in", os.path.abspath(OUT))
