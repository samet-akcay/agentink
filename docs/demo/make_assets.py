#!/usr/bin/env python3
"""Regenerate the README demo assets.

    python3 docs/demo/make_assets.py            # everything
    python3 docs/demo/make_assets.py gallery    # theme gallery only
    python3 docs/demo/make_assets.py ink        # handwriting-reveal GIF only
    python3 docs/demo/make_assets.py loop       # terminal + tablet hero loop only

Requires: Pillow, numpy, ffmpeg (for the GIF), and a built CLI (`npm run build`)
plus Chrome + poppler for the gallery renders.
"""
from __future__ import annotations

import subprocess
import sys
import tempfile
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "docs" / "assets"
SHOWCASE = ROOT / "examples" / "theme-showcase.md"

THEMES = [
    ("review", "Cornell margin · Verdict bar · sketch page"),
    ("spec", "Full-width RFC · § numbers · page numbers"),
    ("editorial", "Serif long-form · wide margins"),
    ("minimal", "Plain Markdown → PDF, no chrome"),
]

BG = (246, 247, 249)
INK = (31, 35, 40)
MUTED = (101, 109, 118)


def font(path_candidates: list[str], size: int) -> ImageFont.FreeTypeFont:
    for p in path_candidates:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default(size)


SANS_BOLD = [
    "/usr/share/fonts/opentype/inter/Inter-SemiBold.otf",
    "/System/Library/Fonts/SFNS.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]
SANS = [
    "/usr/share/fonts/opentype/inter/Inter-Regular.otf",
    "/System/Library/Fonts/SFNS.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]


def shadowed(card: Image.Image, radius: int = 18, offset: int = 6) -> Image.Image:
    """Return card on a transparent canvas with a soft drop shadow."""
    pad = radius * 2
    w, h = card.size
    canvas = Image.new("RGBA", (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rectangle(
        [pad, pad + offset, pad + w, pad + h + offset], fill=(15, 23, 42, 60)
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius))
    canvas.alpha_composite(shadow)
    canvas.paste(card, (pad, pad))
    ImageDraw.Draw(canvas).rectangle([pad, pad, pad + w - 1, pad + h - 1], outline=(208, 215, 222))
    return canvas


# ─────────────────────────────── theme gallery ────────────────────────────────
def build_gallery() -> Path:
    cli = ROOT / "dist" / "cli.js"
    if not cli.exists():
        sys.exit("dist/cli.js missing — run `npm run build` first")

    card_w = 440
    gap, margin, label_h = 36, 48, 86
    with tempfile.TemporaryDirectory() as tmp:
        pages = []
        for theme, _ in THEMES:
            out = Path(tmp) / theme
            subprocess.run(
                ["node", str(cli), "render", str(SHOWCASE), "--theme", theme,
                 "-o", str(out) + ".pdf", "--png-dir", str(out)],
                check=True, stdout=subprocess.DEVNULL,
            )
            png = sorted(out.glob("*-1.png"))[0]
            img = Image.open(png).convert("RGB")
            pages.append(img.resize((card_w, round(img.height * card_w / img.width)), Image.LANCZOS))

    card_h = pages[0].height
    sample = shadowed(pages[0])
    pad = (sample.width - card_w) // 2
    W = margin * 2 + card_w * len(pages) + gap * (len(pages) - 1)
    H = margin + card_h + label_h + margin // 2
    sheet = Image.new("RGBA", (W, H), BG + (255,))
    title_f, sub_f = font(SANS_BOLD, 26), font(SANS, 17)
    draw = ImageDraw.Draw(sheet)

    for i, (page, (theme, blurb)) in enumerate(zip(pages, THEMES)):
        x = margin + i * (card_w + gap)
        sheet.alpha_composite(shadowed(page), (x - pad, margin - pad))
        ly = margin + card_h + 26
        draw.text((x, ly), f"--theme {theme}", font=title_f, fill=INK)
        draw.text((x, ly + 36), blurb, font=sub_f, fill=MUTED)

    out = ASSETS / "theme-gallery.png"
    sheet.convert("RGB").save(out)
    print("wrote", out.relative_to(ROOT))
    return out


# ───────────────────────────── handwriting reveal ─────────────────────────────
def ink_mask(before: np.ndarray, after: np.ndarray) -> np.ndarray:
    """Pixels that changed AND are red-ish (reMarkable red pen)."""
    diff = np.abs(after.astype(int) - before.astype(int)).sum(axis=2) > 60
    r, g, b = (after[..., i].astype(int) for i in range(3))
    red = (r - np.maximum(g, b)) > 40
    return diff & red


def cluster(mask: np.ndarray, scale: int = 4, grow: int = 9) -> list[tuple[int, int, int, int]]:
    """Group ink into annotation-sized clusters; return bboxes in reading order."""
    small = Image.fromarray((mask * 255).astype(np.uint8)).resize(
        (mask.shape[1] // scale, mask.shape[0] // scale), Image.BOX
    )
    small = np.array(small.filter(ImageFilter.MaxFilter(grow))) > 0
    h, w = small.shape
    seen = np.zeros_like(small)
    boxes = []
    for y in range(h):
        for x in range(w):
            if small[y, x] and not seen[y, x]:
                q = deque([(y, x)])
                seen[y, x] = True
                y0 = y1 = y
                x0 = x1 = x
                while q:
                    cy, cx = q.popleft()
                    y0, y1, x0, x1 = min(y0, cy), max(y1, cy), min(x0, cx), max(x1, cx)
                    for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                        if 0 <= ny < h and 0 <= nx < w and small[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            q.append((ny, nx))
                boxes.append((x0 * scale, y0 * scale, (x1 + 1) * scale, (y1 + 1) * scale))
    boxes.sort(key=lambda b: (b[1] // 120, b[0]))
    return boxes


def ink_sequence(width: int, fps: int, write_secs: float = 5.0):
    """Return (clean page, [frames while ink is written], annotated page) at `width`."""
    before = np.array(Image.open(ASSETS / "rate-limiter-rfc-before.png").convert("RGB"))
    after = np.array(Image.open(ASSETS / "rate-limiter-rfc-annotated.png").convert("RGB"))
    mask = ink_mask(before, after)
    # soften the mask a touch so anti-aliased stroke edges come along
    mask = np.array(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))) > 0
    boxes = cluster(mask)

    # each cluster gets time proportional to its width (a crude "writing speed")
    widths = [max(40, b[2] - b[0]) for b in boxes]
    total_w = sum(widths)
    frames_per = [max(4, round(write_secs * fps * w / total_w)) for w in widths]

    h = round(before.shape[0] * width / before.shape[1])
    small = lambda a: np.array(Image.fromarray(a).resize((width, h), Image.LANCZOS))

    reveal = np.zeros(mask.shape, dtype=bool)
    frames: list[np.ndarray] = []
    for (x0, y0, x1, y1), n in zip(boxes, frames_per):
        for k in range(1, n + 1):
            sweep = x0 + (x1 - x0) * k / n
            region = np.zeros_like(reveal)
            region[y0:y1, x0:int(sweep) + 1] = True
            cur = reveal | (region & mask)
            frames.append(small(np.where(cur[..., None], after, before)))
        reveal[y0:y1, x0:x1] |= mask[y0:y1, x0:x1]
    return small(before), frames, small(after)


def encode(frames: list[np.ndarray], fps: int, gif: Path, mp4: Path | None = None, colors: int = 96) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        for i, f in enumerate(frames):
            Image.fromarray(f).save(Path(tmp) / f"f{i:04d}.png", compress_level=1)
        palette = Path(tmp) / "pal.png"
        src = ["-framerate", str(fps), "-i", str(Path(tmp) / "f%04d.png")]
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *src,
                        "-vf", f"palettegen=max_colors={colors}:stats_mode=diff", str(palette)], check=True)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *src, "-i", str(palette),
                        "-lavfi", "paletteuse=dither=none:diff_mode=rectangle", str(gif)], check=True)
        if mp4:
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *src, "-c:v", "libx264",
                            "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
                            "-movflags", "+faststart", str(mp4)], check=True)
    print("wrote", gif.relative_to(ROOT), f"({len(frames)} frames)")


def build_ink_gif(fps: int = 15, width: int = 640) -> Path:
    base, writing, final = ink_sequence(width, fps)
    frames = [base] * int(1.2 * fps) + writing + [final] * int(3 * fps)
    for k in range(1, 9):  # quick fade back to clean page so the loop is seamless
        t = k / 8
        frames.append((final * (1 - t) + base * t).astype(np.uint8))
    out = ASSETS / "handwriting-roundtrip.gif"
    encode(frames, fps, out, ASSETS / "handwriting-roundtrip.mp4")
    return out


# ──────────────────────────── full-loop hero clip ─────────────────────────────
# Terminal output below was captured from a real run of the CLI using the
# `local` transport (see docs/demo/README.md). The ink is the real Paper Pro
# markup from docs/assets, revealed stroke-group by stroke-group.
MONO = [
    "/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Regular.ttf",
    "/System/Library/Fonts/Menlo.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
]
C_PROMPT, C_PATH, C_CMD, C_OUT, C_DIM, C_OK = (
    (126, 231, 135), (121, 192, 255), (240, 246, 252), (201, 209, 217), (125, 133, 144), (126, 231, 135)
)
SEND_CMD = 'agentink send rfc.md --name "Rate Limiter RFC"'
SEND_OUT = [
    ('Sent "Rate Limiter RFC" to ~/Dropbox/AgentInk/Rate Limiter RFC.pdf', C_OK),
    ('Formatted for reMarkable Paper Pro (11.8") (review theme, cornell layout, 370.0 KB).', C_OUT),
]
PULL_CMD = "agentink pull --latest"
PULL_OUT = [
    ('Pulled "Rate Limiter RFC" from /AgentInk', C_OK),
    ("Annotated pages : 1 / 1", C_OUT),
    ("Annotated PDF   : .agentink-review/Rate Limiter RFC.annotated.pdf", C_OUT),
    ("Page PNGs (1):", C_OUT),
    ("  .agentink-review/Rate Limiter RFC-page-1.png", C_OUT),
]


def build_loop(fps: int = 15) -> Path:
    W, M, bezel = 1600, 40, 26
    tab_w = 500
    page_w = tab_w - 2 * bezel
    clean, writing, inked = ink_sequence(page_w, fps)
    page_h = clean.shape[0]
    tab_h = page_h + 2 * bezel
    H = M + tab_h + 70
    tab = (W - M - tab_w, M, W - M, M + tab_h)
    term = (M, M, tab[0] - 40, M + tab_h)   # x0, y0, x1, y1 — same height as the tablet
    fnt, fnt_small = font(MONO, 23), font(SANS, 20)
    cap_f = font(SANS_BOLD, 24)
    line_h, cw = 35, fnt.getlength("M")
    max_cols = int((term[2] - term[0] - 56) / cw)

    # static background: canvas, terminal window chrome, tablet bezel
    bg = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(bg)
    d.rounded_rectangle([term[0] + 4, term[1] + 8, term[2] + 4, term[3] + 8], 16, fill=(214, 219, 226))
    d.rounded_rectangle(term, 16, fill=(13, 17, 23))
    for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        d.ellipse([term[0] + 22 + i * 26, term[1] + 20, term[0] + 36 + i * 26, term[1] + 34], fill=c)
    d.text(((term[0] + term[2]) / 2, term[1] + 27), "~/code/api", font=fnt_small, fill=C_DIM, anchor="mm")
    ty0 = tab[1]
    d.rounded_rectangle([tab[0] + 4, ty0 + 8, tab[2] + 4, ty0 + tab_h + 8], 22, fill=(214, 219, 226))
    d.rounded_rectangle([tab[0], ty0, tab[2], ty0 + tab_h], 22, fill=(42, 42, 44))
    page_xy = (tab[0] + bezel, ty0 + bezel)
    bg_arr = np.array(bg)

    lines: list[list[tuple[str, tuple]]] = []   # committed terminal lines
    frames: list[np.ndarray] = []
    state = {"page": None, "caption": "", "typing": None}

    def render(cursor_on: bool) -> np.ndarray:
        img = Image.fromarray(bg_arr.copy())
        dr = ImageDraw.Draw(img)
        y = term[1] + 66
        all_lines = list(lines)
        if state["typing"] is not None:
            all_lines.append(prompt(state["typing"]))
        for segs in all_lines:
            x = term[0] + 28
            for text, col in segs:
                dr.text((x, y), text, font=fnt, fill=col)
                x += fnt.getlength(text)
            last_x = x
            y += line_h
        if cursor_on and state["typing"] is not None:
            dr.rectangle([last_x + 2, y - line_h + 4, last_x + 2 + cw, y - 6], fill=(200, 208, 216))
        if state["page"] is not None:
            img.paste(Image.fromarray(state["page"]), page_xy)
        else:
            dr.rectangle([page_xy[0], page_xy[1], page_xy[0] + page_w, page_xy[1] + page_h], fill=(236, 236, 232))
            dr.text((page_xy[0] + page_w / 2, page_xy[1] + page_h / 2), "waiting for a packet…",
                    font=fnt_small, fill=(160, 160, 160), anchor="mm")
        if state["caption"]:
            dr.text(((tab[0] + tab[2]) / 2, ty0 + tab_h + 40), state["caption"], font=cap_f, fill=INK, anchor="mm")
        return np.array(img)

    def prompt(cmd: str, comment: bool = False):
        return [("~/code/api ", C_PATH), ("$ ", C_PROMPT), (cmd, C_DIM if comment else C_CMD)]

    def tick(n: int = 1):
        for _ in range(n):
            frames.append(render((len(frames) // 8) % 2 == 0))

    def type_cmd(cmd: str, comment: bool = False, cps: int = 34):
        per = max(1, round(cps / fps))
        for i in range(0, len(cmd) + 1, per):
            state["typing"] = cmd[:i]
            tick()
        state["typing"] = None
        lines.append(prompt(cmd, comment))
        tick(int(0.35 * fps))

    def out(rows):
        for text, col in rows:
            while text:
                lines.append([(text[:max_cols], col)])
                text = ("  " + text[max_cols:]) if len(text) > max_cols else ""
                tick(2)

    state["typing"] = ""
    tick(int(0.8 * fps))
    type_cmd(SEND_CMD)
    out(SEND_OUT)
    for k in range(1, 7):          # page fades onto the tablet
        t = k / 6
        state["page"] = (clean * t + 236 * (1 - t)).astype(np.uint8)
        tick()
    state["caption"] = "Arrives on the tablet"
    state["typing"] = ""
    tick(int(1.0 * fps))
    type_cmd("# now mark it up on the tablet with a stylus", comment=True)
    state["caption"] = "Reviewed with a stylus"
    state["typing"] = ""
    for f in writing:
        state["page"] = f
        tick()
    state["page"] = inked
    tick(int(0.6 * fps))
    type_cmd(PULL_CMD)
    out(PULL_OUT)
    state["caption"] = "Ink pulled back into your repo"
    state["typing"] = ""
    tick(int(0.8 * fps))
    type_cmd("# your agent reads the redlines and revises the spec", comment=True)
    state["typing"] = ""
    tick(int(3.5 * fps))

    gif = ASSETS / "agentink-loop.gif"
    encode(frames, fps, gif, ASSETS / "agentink-loop.mp4", colors=128)
    return gif


if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    if which in ("all", "gallery"):
        build_gallery()
    if which in ("all", "ink"):
        build_ink_gif()
    if which in ("all", "loop"):
        build_loop()
