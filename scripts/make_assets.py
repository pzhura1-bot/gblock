#!/usr/bin/env python3
"""Generate GBlock raster assets (favicons and the Open Graph cover).

Run from the project root: python3 scripts/make_assets.py
Pillow is only needed for this local asset step, not for the site itself.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "img"
OUT.mkdir(parents=True, exist_ok=True)

SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SANS_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
SERIF_ITALIC = "/usr/share/fonts/truetype/liberation/LiberationSerif-Italic.ttf"
SERIF = "/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf"

INK = (242, 239, 228)
GOLD = (231, 201, 139)
GOLD_BRIGHT = (247, 230, 185)
GOLD_DEEP = (142, 108, 52)
BG = (10, 13, 9)


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def gradient(size: tuple[int, int], top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    width, height = size
    image = Image.new("RGB", size)
    draw = ImageDraw.Draw(image)
    for y in range(height):
        ratio = y / max(1, height - 1)
        colour = tuple(round(top[i] + (bottom[i] - top[i]) * ratio) for i in range(3))
        draw.line([(0, y), (width, y)], fill=colour)
    return image


def cube_polygons(cx: float, cy: float, radius: float) -> dict[str, list[tuple[float, float]]]:
    # A hexagon silhouette with three visible faces of an isometric cube.
    w = radius * 0.866
    top = [(cx, cy - radius), (cx + w, cy - radius / 2), (cx, cy), (cx - w, cy - radius / 2)]
    left = [(cx - w, cy - radius / 2), (cx, cy), (cx, cy + radius), (cx - w, cy + radius / 2)]
    right = [(cx + w, cy - radius / 2), (cx, cy), (cx, cy + radius), (cx + w, cy + radius / 2)]
    return {"top": top, "left": left, "right": right}


def draw_cube(draw: ImageDraw.ImageDraw, cx: float, cy: float, radius: float, scale: float = 1.0) -> None:
    p = cube_polygons(cx, cy, radius)
    if scale != 1.0:
        p = {
            key: [(cx + (x - cx) * scale, cy + (y - cy) * scale) for x, y in points]
            for key, points in p.items()
        }
    draw.polygon(p["top"], fill=(246, 229, 184))
    draw.polygon(p["left"], fill=(140, 106, 51))
    draw.polygon(p["right"], fill=(196, 160, 92))
    # Face separation and the little G.
    draw.line([p["top"][0], p["top"][2]], fill=(255, 247, 224), width=max(1, int(radius * 0.022)))
    draw.line([p["top"][1], p["top"][2]], fill=(255, 247, 224), width=max(1, int(radius * 0.022)))
    draw.line([p["top"][3], p["top"][2]], fill=(255, 247, 224), width=max(1, int(radius * 0.022)))
    g_font = font(SERIF, max(6, int(radius * 0.42)))
    box = draw.textbbox((0, 0), "G", font=g_font)
    draw.text(
        (cx - (box[2] - box[0]) / 2, cy + radius * 0.24 - (box[3] - box[1]) / 2),
        "G",
        font=g_font,
        fill=(43, 36, 18),
    )


def make_icon(size: int, name: str, background: bool = False) -> None:
    scale = 4
    canvas = Image.new("RGBA", (size * scale, size * scale), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    if background:
        canvas.paste(Image.new("RGBA", canvas.size, (11, 14, 10, 255)), (0, 0))
        glow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow)
        gd.ellipse(
            [
                size * scale * 0.18,
                size * scale * 0.1,
                size * scale * 0.86,
                size * scale * 0.8,
            ],
            fill=(160, 125, 64, 110),
        )
        glow = glow.filter(ImageFilter.GaussianBlur(size * scale * 0.09))
        canvas.alpha_composite(glow)
        draw = ImageDraw.Draw(canvas)
    radius = size * scale * 0.36
    draw_cube(draw, size * scale / 2, size * scale / 2, radius)
    canvas = canvas.resize((size, size), Image.LANCZOS)
    canvas.save(OUT / name)


def radial_glow(width: int, height: int, colour: tuple[int, int, int], alpha: int) -> Image.Image:
    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    inset_x = width * 0.34
    inset_y = height * 0.34
    draw.ellipse(
        [inset_x, inset_y, width - inset_x, height - inset_y],
        fill=colour + (alpha,),
    )
    return layer.filter(ImageFilter.GaussianBlur(min(width, height) * 0.16))


def make_og() -> None:
    width, height = 1200, 630
    image = gradient((width, height), (12, 16, 11), (7, 9, 6)).convert("RGBA")

    glow = radial_glow(900, 900, (200, 164, 93), 74)
    image.alpha_composite(glow, (560, -250))
    glow_two = radial_glow(700, 700, (109, 135, 103), 42)
    image.alpha_composite(glow_two, (-240, 260))

    # Fine grid.
    grid = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grid)
    for x in range(0, width, 60):
        gd.line([(x, 0), (x, height)], fill=(255, 255, 255, 8))
    for y in range(0, height, 60):
        gd.line([(0, y), (width, y)], fill=(255, 255, 255, 8))
    image.alpha_composite(grid)

    draw = ImageDraw.Draw(image)

    # Copy block.
    draw.text((86, 86), "G B L O C K", font=font(SANS_BOLD, 22), fill=GOLD)
    draw.line([(86, 126), (208, 126)], fill=(231, 201, 139, 90), width=1)

    title = font(SERIF, 78)
    lines = ["Good opportunities", "begin with the", "right people."]
    y = 178
    for index, line in enumerate(lines):
        draw.text(
            (80, y),
            line,
            font=title if index < 2 else font(SERIF_ITALIC, 80),
            fill=GOLD_BRIGHT if index == 2 else INK,
        )
        y += 92

    draw.text(
        (86, 500),
        "A private-markets club for project teams, investors and connectors.",
        font=font(SANS, 22),
        fill=(226, 222, 208, 190),
    )
    draw.text(
        (86, 548),
        "Data Rooms  ·  Structured scoring  ·  Reputation-backed access",
        font=font(SANS_BOLD, 17),
        fill=(169, 196, 161),
    )

    # Orb and cube.
    cx, cy = 930, 315
    for radius, alpha, dash in ((228, 48, True), (176, 34, False), (132, 26, True)):
        layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        ld = ImageDraw.Draw(layer)
        ld.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], outline=GOLD + (alpha,), width=1)
        image.alpha_composite(layer)
    draw = ImageDraw.Draw(image)

    for stars in ((760, 196, 4), (1090, 176, 3), (1112, 420, 4), (774, 470, 3), (1040, 500, 3)):
        x, y0, r = stars
        draw.ellipse([x - r, y0 - r, x + r, y0 + r], fill=GOLD_BRIGHT)

    draw_cube(draw, cx, cy, 150)

    # Soft floor shadow under the cube.
    shadow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.ellipse([cx - 160, cy + 160, cx + 160, cy + 250], fill=(0, 0, 0, 130))
    image.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(30)))

    image.convert("RGB").save(OUT / "og-cover.png", quality=92, optimize=True)


if __name__ == "__main__":
    make_icon(32, "favicon-32.png")
    make_icon(180, "apple-touch-icon.png", background=True)
    make_icon(512, "icon-512.png", background=True)
    make_icon(192, "icon-192.png", background=True)
    make_og()
    print("Generated icons and og-cover.png")
