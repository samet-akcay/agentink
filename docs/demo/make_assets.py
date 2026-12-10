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
# v0.5.1 flow: `send --wait` blocks until the document is tagged "agent" on the
# tablet (Document settings → Tags → agent), pulls it automatically, and removes
# the tag as a delivery receipt. Terminal text mirrors the CLI's own strings
# (src/cli.ts: send --wait + printPullSummary), with paths shortened. The ink is
# the real Paper Pro markup from docs/assets. The tablet UI is a generic sketch,
# not a copy of reMarkable's screens.
MONO = [
    "/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Regular.ttf",
    "/System/Library/Fonts/Menlo.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
]
C_PROMPT, C_PATH, C_CMD, C_OUT, C_DIM, C_OK = (
    (126, 231, 135), (121, 192, 255), (240, 246, 252), (201, 209, 217),
    (125, 133, 144), (126, 231, 135),
)
SEND_CMD = 'agentink send rfc.md --name "Rate Limiter RFC" --wait'
SEND_OUT = [
    ('Sent "Rate Limiter RFC" to remarkable:/AgentInk/Rate Limiter RFC', C_OUT),
    ('Waiting for send-back — Tag the document "agent" on your reMarkable (Ctrl+C to cancel)…', C_DIM),
]
PULL_OUT = [
    ('Pulled "Rate Limiter RFC" from /AgentInk (cleared tag:agent)', C_OK),
    ("  Annotated pages : 1 / 1", C_OUT),
    ("  Annotated PDF   : .agentink-review/Rate Limiter RFC.annotated.pdf", C_OUT),
    ("  Page PNGs (1):", C_OUT),
    ("    .agentink-review/Rate Limiter RFC-page-1.png", C_OUT),
]
TAGS = ["agent", "follow-up", "ideas"]
E_INK = (30, 30, 30)


def tag_icon(dr: ImageDraw.ImageDraw, cx: float, cy: float, s: float, filled: float) -> None:
    """A generic luggage-tag glyph; `filled` 0..1 blends outline → solid."""
    pts = [(cx - s, cy - s * 0.55), (cx + s * 0.35, cy - s * 0.55), (cx + s, cy),
           (cx + s * 0.35, cy + s * 0.55), (cx - s, cy + s * 0.55)]
    if filled > 0:
        g = int(250 - (250 - E_INK[0]) * filled)
        dr.polygon(pts, fill=(g, g, g))
    dr.polygon(pts, outline=E_INK, width=2)
    hole = (250, 250, 248) if filled > 0.5 else E_INK
    r = s * 0.14
    dr.ellipse([cx + s * 0.25 - r, cy - r, cx + s * 0.25 + r, cy + r], fill=hole)


def settings_icon(dr: ImageDraw.ImageDraw, cx: float, cy: float, s: float) -> None:
    """Three sliders: a generic 'document settings' glyph."""
    for i, knob in enumerate((0.35, -0.3, 0.1)):
        y = cy + (i - 1) * s * 0.6
        dr.line([cx - s, y, cx + s, y], fill=E_INK, width=2)
        kx = cx + knob * s * 2
        dr.ellipse([kx - 5, y - 5, kx + 5, y + 5], fill=(250, 250, 248), outline=E_INK, width=2)


def build_loop(fps: int = 15) -> Path:
    W, M, bezel, bar_h = 1600, 40, 26, 54
    tab_w = 500
    page_w = tab_w - 2 * bezel
    clean, writing, inked = ink_sequence(page_w, fps)
    page_h = clean.shape[0]
    tab_h = bar_h + page_h + 2 * bezel
    H = M + tab_h + 70
    tab = (W - M - tab_w, M, W - M, M + tab_h)
    term = (M, M, tab[0] - 40, M + tab_h)   # same height as the tablet
    fnt, fnt_small = font(MONO, 22), font(SANS, 20)
    bar_f, chip_f = font(SANS_BOLD, 19), font(SANS, 19)
    cap_f = font(SANS_BOLD, 24)
    line_h, cw = 35, fnt.getlength("M")
    max_cols = int((term[2] - term[0] - 56) / cw)

    bg = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(bg)
    d.rounded_rectangle([term[0] + 4, term[1] + 8, term[2] + 4, term[3] + 8], 16, fill=(214, 219, 226))
    d.rounded_rectangle(term, 16, fill=(13, 17, 23))
    for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        d.ellipse([term[0] + 22 + i * 26, term[1] + 20, term[0] + 36 + i * 26, term[1] + 34], fill=c)
    d.text(((term[0] + term[2]) / 2, term[1] + 27), "~/code/api", font=fnt_small, fill=C_DIM, anchor="mm")
    d.rounded_rectangle([tab[0] + 4, tab[1] + 8, tab[2] + 4, tab[3] + 8], 22, fill=(214, 219, 226))
    d.rounded_rectangle(tab, 22, fill=(42, 42, 44))
    screen = (tab[0] + bezel, tab[1] + bezel, tab[2] - bezel, tab[3] - bezel)
    d.rectangle(screen, fill=(250, 250, 248))
    page_xy = (screen[0], screen[1] + bar_h)
    gear_c = (screen[2] - 32, screen[1] + bar_h / 2)
    tag_c = (screen[2] - 82, screen[1] + bar_h / 2)
    bg_arr = np.array(bg)

    # tags sheet geometry (drops down under the toolbar, right-aligned)
    sheet_w, sheet_h = 250, 60 + 46 * (len(TAGS) + 1)
    sheet = (screen[2] - 12 - sheet_w, screen[1] + bar_h + 6, screen[2] - 12, screen[1] + bar_h + 6 + sheet_h)
    chip_box = lambda i: (sheet[0] + 16, sheet[1] + 52 + i * 46, sheet[2] - 16, sheet[1] + 52 + i * 46 + 36)

    lines: list[list[tuple[str, tuple]]] = []
    frames: list[np.ndarray] = []
    st = {"page": None, "caption": "", "typing": None, "cursor": False, "title": "",
          "tagged": 0.0, "sheet": 0.0, "chip": 0.0, "ripple": None}

    def prompt(cmd: str, comment: bool = False):
        return [("~/code/api ", C_PATH), ("$ ", C_PROMPT), (cmd, C_DIM if comment else C_CMD)]

    def ripple(img: Image.Image, c, t: float) -> Image.Image:
        r = 12 + 30 * t
        ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ImageDraw.Draw(ov).ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=(60, 60, 60, int(140 * (1 - t))))
        return Image.alpha_composite(img.convert("RGBA"), ov).convert("RGB")

    def render(blink_on: bool) -> np.ndarray:
        img = Image.fromarray(bg_arr.copy())
        dr = ImageDraw.Draw(img)
        # terminal
        y = term[1] + 66
        all_lines = list(lines)
        if st["typing"] is not None:
            all_lines.append(prompt(st["typing"]))
        last_x = term[0] + 28
        for segs in all_lines:
            x = term[0] + 28
            for text, col in segs:
                dr.text((x, y), text, font=fnt, fill=col)
                x += fnt.getlength(text)
            last_x = x
            y += line_h
        if blink_on and st["typing"] is not None:
            dr.rectangle([last_x + 2, y - line_h + 4, last_x + 2 + cw, y - 6], fill=(200, 208, 216))
        elif blink_on and st["cursor"]:
            x0 = term[0] + 28
            dr.rectangle([x0, y + 4, x0 + cw, y + line_h - 6], fill=(200, 208, 216))
        # page
        if st["page"] is not None:
            img.paste(Image.fromarray(st["page"]), page_xy)
        else:
            dr.text(((screen[0] + screen[2]) / 2, page_xy[1] + page_h / 2), "waiting for a packet…",
                    font=fnt_small, fill=(160, 160, 160), anchor="mm")
        # toolbar
        sx0, sy0, sx1, _ = screen
        dr.line([sx0, sy0 + bar_h - 1, sx1, sy0 + bar_h - 1], fill=(220, 220, 216), width=2)
        if st["title"]:
            dr.text((sx0 + 18, sy0 + bar_h / 2), st["title"], font=bar_f, fill=(40, 40, 40), anchor="lm")
            tag_icon(dr, *tag_c, 13, st["tagged"])
            settings_icon(dr, *gear_c, 12)
        # tags sheet
        if st["sheet"] > 0:
            a = st["sheet"]
            ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
            od = ImageDraw.Draw(ov)
            od.rounded_rectangle([sheet[0] + 3, sheet[1] + 5, sheet[2] + 3, sheet[3] + 5], 12, fill=(0, 0, 0, int(40 * a)))
            od.rounded_rectangle(sheet, 12, fill=(252, 252, 250, int(255 * a)), outline=(30, 30, 30, int(255 * a)), width=2)
            od.text((sheet[0] + 18, sheet[1] + 28), "Tags", font=bar_f, fill=(30, 30, 30, int(255 * a)), anchor="lm")
            for i, name in enumerate(TAGS + ["+ New tag"]):
                x0, y0, x1, y1 = chip_box(i)
                on = st["chip"] if name == "agent" else 0.0
                if name.startswith("+"):
                    od.text((x0 + 12, (y0 + y1) / 2), name, font=chip_f, fill=(110, 110, 110, int(255 * a)), anchor="lm")
                    continue
                g = int(250 - 220 * on)
                od.rounded_rectangle([x0, y0, x1, y1], 18, fill=(g, g, g, int(255 * a)),
                                     outline=(30, 30, 30, int(255 * a)), width=2)
                tc = 255 if on > 0.5 else 30
                od.text((x0 + 18, (y0 + y1) / 2), name, font=chip_f, fill=(tc, tc, tc, int(255 * a)), anchor="lm")
                if on > 0.5:
                    od.text((x1 - 18, (y0 + y1) / 2), "✓", font=chip_f, fill=(255, 255, 255, int(255 * a)), anchor="rm")
            img = Image.alpha_composite(img.convert("RGBA"), ov).convert("RGB")
            dr = ImageDraw.Draw(img)
        if st["ripple"] is not None:
            c, t = st["ripple"]
            img = ripple(img, c, t)
            dr = ImageDraw.Draw(img)
        if st["caption"]:
            dr.text(((tab[0] + tab[2]) / 2, tab[3] + 40), st["caption"], font=cap_f, fill=INK, anchor="mm")
        return np.array(img)

    def tick(n: int = 1):
        for _ in range(n):
            frames.append(render((len(frames) // 8) % 2 == 0))

    def tap(c, n: int = 7):
        for k in range(1, n + 1):
            st["ripple"] = (c, k / n)
            tick()
        st["ripple"] = None

    def type_cmd(cmd: str, comment: bool = False, cps: int = 34):
        per = max(1, round(cps / fps))
        for i in range(0, len(cmd) + 1, per):
            st["typing"] = cmd[:i]
            tick()
        st["typing"] = None
        lines.append(prompt(cmd, comment))
        tick(int(0.35 * fps))

    def out(rows):
        import textwrap
        for text, col in rows:
            indent = " " * (len(text) - len(text.lstrip(" ")) + 2)
            for row in textwrap.wrap(text, max_cols, subsequent_indent=indent,
                                     drop_whitespace=True, break_long_words=False) or [""]:
                lines.append([(row, col)])
                tick(2)

    # 1. send --wait
    st["typing"] = ""
    tick(int(0.8 * fps))
    type_cmd(SEND_CMD)
    out(SEND_OUT[:1])
    st["title"] = "Rate Limiter RFC"
    for k in range(1, 7):
        t = k / 6
        st["page"] = (clean * t + 250 * (1 - t)).astype(np.uint8)
        tick()
    out(SEND_OUT[1:])
    st["cursor"] = True
    st["caption"] = "Arrives on the tablet"
    tick(int(1.2 * fps))

    # 2. review with a stylus — terminal just waits
    st["caption"] = "Review with a stylus"
    for f in writing:
        st["page"] = f
        tick()
    st["page"] = inked
    tick(int(0.6 * fps))

    # 3. tag it "agent": settings → Tags → agent
    st["caption"] = "Tag it “agent” to send it back"
    tick(int(0.5 * fps))
    tap(gear_c)
    for k in range(1, 5):
        st["sheet"] = k / 4
        tick()
    tick(int(0.5 * fps))
    agent_box = chip_box(0)
    tap(((agent_box[0] + agent_box[2]) / 2, (agent_box[1] + agent_box[3]) / 2))
    for k in range(1, 4):
        st["chip"] = k / 3
        st["tagged"] = k / 3
        tick()
    tick(int(0.5 * fps))
    for k in range(1, 5):
        st["sheet"] = 1 - k / 4
        tick()
    tick(int(0.3 * fps))

    # 4. the laptop reacts on its own
    st["cursor"] = False
    lines.append([("", C_OUT)])
    out(PULL_OUT)
    st["caption"] = "Pulled automatically"
    tick(int(1.0 * fps))

    # 5. tag cleared = delivery receipt
    for k in range(1, 7):
        st["tagged"] = 1 - k / 6
        tick()
    st["chip"] = 0.0
    st["caption"] = "Tag cleared: delivery receipt"
    st["typing"] = ""
    tick(int(0.8 * fps))
    type_cmd("# your agent reads the redlines and revises the spec", comment=True)
    st["typing"] = ""
    tick(int(3.0 * fps))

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
