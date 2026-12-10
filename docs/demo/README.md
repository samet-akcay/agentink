# Demo assets

Everything in [`docs/assets/`](../assets) that moves can be regenerated from this folder.

| Asset | Made by | Notes |
| :--- | :--- | :--- |
| `agentink-loop.gif` / `.mp4` | `python3 docs/demo/make_assets.py loop` | README hero. Terminal + tablet side by side. Terminal lines are real CLI output, with paths shortened. The ink is the real Paper Pro markup, revealed one group at a time. |
| `handwriting-roundtrip.gif` / `.mp4` | `python3 docs/demo/make_assets.py ink` | Page-only version of the ink reveal |
| `theme-gallery.png` | `python3 docs/demo/make_assets.py gallery` | Renders `examples/theme-showcase.md` in all four themes |
| `roundtrip-terminal.gif` / `.mp4` | `vhs docs/demo/roundtrip.tape` | Real terminal recording of `send → list → pull` (sandboxed) |
| `themes-terminal.gif` | `vhs docs/demo/themes.tape` | `themes` + three `render` calls |

```bash
npm run build                          # the gallery and tapes use dist/cli.js
pip install pillow numpy               # + ffmpeg, Chrome, poppler
python3 docs/demo/make_assets.py       # gallery + ink + loop
brew install vhs && vhs docs/demo/roundtrip.tape
```

The tapes run in a throwaway sandbox (`AGENTINK_CONFIG_DIR` and a temp sync folder), so they never touch your real config or tablet. The "tablet" step in `roundtrip.tape` is simulated off-camera by copying in [`fixtures/rate-limiter-rfc.annotated.pdf`](fixtures/rate-limiter-rfc.annotated.pdf), the real marked-up page.

---

## Recording the real hero video (20–30 s)

The generated loop works, but footage of real ink on a real tablet is more convincing. Shot list:

| # | Length | Left: terminal / agent | Right: tablet (overhead phone camera) |
| :- | :- | :- | :- |
| 1 | 4 s | `agentink send rfc.md` | Packet appears in `/AgentInk`, tap to open |
| 2 | 10 s | (idle) | Circle the token bucket, change `100 → 500`, write the Enterprise note, tick **Revise w/ notes**. Speed this up 2–3× in editing. |
| 3 | 4 s | `agentink pull --latest` | Hold on the marked-up page |
| 4 | 8 s | Claude Code / Codex prints the digest, then edits `rfc.md` (`100` → `500` in the diff) | Fade out |

Tips:
- **Camera:** phone on a stand pointing straight down at the tablet, diffuse daylight, no glare. Lock exposure and focus (long-press on iOS). Film in 4K and crop later.
- **Terminal:** record with VHS (`roundtrip.tape`) rather than a screen recorder, so the type is crisp and the timing repeats exactly. Record the agent segment with your normal screen recorder at a large font size.
- **Edit:** put the two halves side by side, 1920×1080, no audio. Add short captions ("Send", "Review on paper", "Pull", "Agent revises") instead of a voice-over, since GitHub autoplays videos muted.
- **Publish:** drag the `.mp4` into the README editor on github.com. GitHub hosts it and plays it inline. Then replace the hero `<img>` in the README with the `https://github.com/user-attachments/assets/...` URL it gives you, on its own line. Keep the GIF as the fallback for places that don't play video (the npmjs.com package page, some RSS readers).
