# Demo assets

Everything in [`docs/assets/`](../assets) that moves can be regenerated from this folder.

| Asset | Made by | Notes |
| :--- | :--- | :--- |
| `agentink-loop.gif` / `.mp4` | `python3 docs/demo/make_assets.py loop` | README hero, showing the v0.5.1 tag send-back flow: `send --wait`, review, Document settings → Tags → `agent`, automatic pull, tag cleared as a receipt. The terminal text uses the CLI's own strings (`send --wait`, `printPullSummary` in `src/cli.ts`) with paths shortened. The ink is the real Paper Pro markup, revealed one group at a time. The tablet UI is a generic sketch, not a copy of reMarkable's screens. |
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
| 1 | 3 s | `agentink send rfc.md --wait --notify` prints "Waiting for send-back — Tag the document \"agent\"…" | Packet appears in `/AgentInk`, tap to open. Create the `agent` tag beforehand so step 3 is just taps. |
| 2 | 7 s | (waiting) | Circle the token bucket, change `100 → 500`, write the Enterprise note, tick **Revise w/ notes**. Speed this up 3–4× and label it "sped up". |
| 3 | 5 s | **Real time:** `Pulled … (cleared tag:agent)` appears on its own, plus the desktop notification | **Document settings → Tags → `agent`. The Tags icon turns black, then goes back to white a moment later.** Don't cut or speed up this part, because it's the proof. |
| 4 | 6 s | Claude Code / Codex prints the digest, then edits `rfc.md` (`100` → `500` in the diff) | Fade out |

Film this as **one continuous take**, with the laptop and the tablet in the same overhead frame. The selling point is that tagging the page on one device makes the other react, and any cut there makes it look staged. A small on-screen timer over step 3 makes the latency obvious.

Tips:
- **Camera:** phone on a stand pointing straight down at the tablet, diffuse daylight, no glare. Lock exposure and focus (long-press on iOS). Film in 4K and crop later.
- **Terminal:** record with VHS (`roundtrip.tape`) rather than a screen recorder, so the type is crisp and the timing repeats exactly. Record the agent segment with your normal screen recorder at a large font size.
- **Edit:** put the two halves side by side, 1920×1080, no audio. Add short captions ("Send", "Review on paper", "Pull", "Agent revises") instead of a voice-over, since GitHub autoplays videos muted.
- **Publish:** drag the `.mp4` into the README editor on github.com. GitHub hosts it and plays it inline. Then replace the hero `<img>` in the README with the `https://github.com/user-attachments/assets/...` URL it gives you, on its own line. Keep the GIF as the fallback for places that don't play video (the npmjs.com package page, some RSS readers).
