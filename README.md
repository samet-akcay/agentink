# AgentInk

**E-ink Markdown-to-PDF toolkit & paper-in-the-loop design review for reMarkable and AI coding agents.**

Convert any Markdown file into a crisp, tablet-calibrated PDF with customizable themes, send it to your reMarkable (or sync folder), mark it up with a stylus, and pull your handwritten redlines back into your terminal or coding agent.

---

## Real review — reMarkable Paper Pro

| Before · proposal sent to the tablet | After · marked up and pulled back |
| :---: | :---: |
| <img src="docs/assets/rate-limiter-rfc-before.png" alt="API rate limiter RFC before review on a reMarkable Paper Pro" width="380" /> | <img src="docs/assets/rate-limiter-rfc-annotated.png" alt="Same RFC after handwritten redlines on the reMarkable Paper Pro" width="380" /> |
| One-page RFC with architecture diagram, decision, risk, and open question. | Same page, with the user's redlines composited back from the tablet. |

**Digest read from the marked-up page:**
```text
Verdict: Revise with notes
§1 Architecture — circled “In-Memory Token Bucket”; note: “Revisit this!”
§2 Proposed Strategy — changed 100 to 500 req/min.
Enterprise keys — “soft cap + Slack alert.”
```

---

## Install

Requires Chrome/Chromium/Brave/Edge (for PDF rendering) and `poppler` (`pdftoppm`, installed automatically by Homebrew).

```bash
# Homebrew (macOS / Linux — installs node, poppler, and shell completions)
brew install samet-akcay/tap/agentink

# Or npm global
npm install -g agentink

# Or run ad-hoc without installing
npx agentink -h
```

### Shell Autocomplete
*(Included automatically with Homebrew. If installed via npm:)*
```bash
agentink completion zsh --install    # or: eval "$(agentink completion zsh)"
agentink completion bash --install
agentink completion fish --install
```

---

## Quick Start

### 1. Pair (or use USB / Local Folder)
```bash
# Wireless (reMarkable Cloud — get 8-char code at my.remarkable.com/device/desktop/connect)
agentink login <8-char-code>

# OR 100% local over USB-C (enable Settings → Storage → USB web interface)
agentink config --transport usb

# OR Dropbox / iCloud / Drive (iPad, Boox, Supernote, print)
agentink config --transport local --local-dir ~/Dropbox/AgentInk
```

### 2. Convert Markdown → PDF (with styling themes)
```bash
# Review packet (default: Cornell margin, Verdict bar, § sections, sketch page)
agentink render proposal.md -o proposal.pdf --open

# Long-form reading (refined serif, wide margins, page numbers, zero review chrome)
agentink render article.md --theme editorial --device rm2 --open

# Technical RFC / spec (full width, sans headings, § sections, page numbers)
agentink render rfc.md --theme spec --margin compact

# Plain Markdown → PDF + custom CSS + stdin piping
cat notes.md | agentink render - --theme minimal --css ./print.css -o notes.pdf
```

**Built-in themes (`agentink themes`):**
- `review` — Cornell annotation margin, Verdict bar, `§` section numbers, trailing dotted sketch page
- `spec` — Clean full-width RFC/architecture doc with `§` numbers and page numbers
- `editorial` — Long-form reading (articles, essays, papers) with serif typography and wide margins
- `minimal` — Plain Markdown-to-PDF with zero extra chrome

**Composable overrides (work on both `render` and `send`):**
`--device` · `--layout cornell|clean` · `--font serif|sans|mono` · `--font-size <pt>` · `--margin compact|normal|wide` · `--color` / `--mono` · `--no-header` · `--section-numbers` / `--no-section-numbers` · `--page-numbers` / `--no-page-numbers` · `--sketch-page` / `--no-sketch-page` · `--css <file>`

You can also declare defaults inside Markdown YAML frontmatter (`theme`, `title`, `author`, `subtitle`, `device`, `layout`, `font`, `font_size`, `margin`, `color_mode`, `page_numbers`, `sketch_page`). CLI flags always take precedence.

### 3. Tablet Round-Trip (`send` → markup → `pull`)
```bash
agentink send docs/design-proposal.md           # render & push to /AgentInk
agentink list                                   # list packets in /AgentInk
agentink pull "design-proposal" --open          # composite ink → PDF + PNGs + open
agentink pull --latest                          # pull newest annotated document
```

### 4. Connect Your Coding Agent (CLI-First Skill + Optional MCP)
```bash
agentink setup pi         # or: claude | codex | opencode | agents | all
agentink setup claude --project .   # install the skill in this repo only
```
Installs `SKILL.md`, which teaches your agent to drive the `agentink` CLI directly (`agentink send ... --json`, `agentink pull ... --json`) and follow the **Digest → Confirm → Act** review loop.

For MCP-only clients that don't have shell access, pass `--mcp` to print the optional MCP server snippet (`agentink mcp`).

---

## Transports & Devices

| Transport | How it works | Best for |
| :--- | :--- | :--- |
| `cloud` | reMarkable Cloud sync (`rmapi-js` + `pdf-lib` v6 `.rm` compositor) | Wireless Paper Pro / RM2 / Paper Pure |
| `usb` | Direct HTTP to `10.11.99.1` USB web interface | 100% offline / zero-cloud privacy |
| `local` | Syncs PDFs to a local / cloud-drive folder | iPad, Boox, Supernote, real paper |

Run `agentink devices` to see all supported profiles: `paper-pro` · `paper-pro-move` · `rm2` · `paper-pure` · `a4` · `letter`.

---

## Commands

| Command | Purpose |
| :--- | :--- |
| `agentink render <file\|->` | Render Markdown to a styled e-ink PDF (`--theme`, `--open`, `--png-dir`) |
| `agentink send <file\|->` | Render and push Markdown (or existing PDF) to your tablet |
| `agentink pull [query]` | Pull annotated PDF, composite ink + highlights, export PNGs (`--latest`, `--open`) |
| `agentink list` (`ls`) | List documents inside the scoped `/AgentInk` folder |
| `agentink themes` | List built-in PDF themes and defaults |
| `agentink devices` | List supported tablet and paper profiles |
| `agentink login <code>` | Pair with reMarkable Cloud (saved in macOS Keychain or `0600` file) |
| `agentink status` (`doctor`) | Check config, Chrome, `pdftoppm`/`gs`, and Cloud/USB connectivity |
| `agentink config` | View or update default theme, device, layout, font, margin, transport |
| `agentink setup <target>` | Install CLI-first `SKILL.md` (`pi`, `claude`, `codex`, `opencode`, `agents`, `all`) |
| `agentink completion <shell>` | Generate or install `zsh`, `bash`, or `fish` autocomplete |
| `agentink mcp` | Optional stdio MCP server (`send_for_review`, `list_reviews`, `pull_review`, `agentink_status`) |

---

## Safety Guardrails
- **Folder-sandboxed:** Hard-scoped to `/AgentInk` (configurable; root `/` is refused) — agents never browse your personal notebooks.
- **Non-destructive:** No delete or purge commands are exposed to agents.
- **Zero-repo credentials:** Device tokens live in **macOS Keychain** (or `~/.config/agentink/token` with `0600` permissions on Linux/Windows).

## License
MIT
