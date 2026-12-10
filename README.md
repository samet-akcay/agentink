<div align="center">

# AgentInk

**Review your agent's plans on paper. Your handwriting goes straight back into the loop.**

Markdown → tablet-calibrated PDF → reMarkable → stylus redlines → back to your terminal and coding agent.

[![npm](https://img.shields.io/npm/v/agentink?color=cb3837&logo=npm)](https://www.npmjs.com/package/agentink)
[![CI](https://github.com/samet-akcay/agentink/actions/workflows/ci.yml/badge.svg)](https://github.com/samet-akcay/agentink/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node ≥ 22](https://img.shields.io/badge/node-%E2%89%A522-339933?logo=node.js&logoColor=white)

<!-- HERO: replace this GIF with the real tablet video once recorded (see docs/demo/README.md) -->
<img src="docs/assets/agentink-loop.gif" alt="agentink send --wait pushes an RFC to a reMarkable Paper Pro; the page is marked up with a stylus, tagging it &quot;agent&quot; sends it back, and the terminal pulls the handwritten redlines automatically" width="860" />

<sub>Animated walkthrough · terminal text from agentink v0.5.1 · real redlines from a reMarkable Paper Pro</sub>

</div>

---

## Why

AI agents write a lot of plans, RFCs and specs, and long documents on a laptop screen invite skimming. On e-ink with a pen you read more slowly, circle things, cross them out and argue in the margin. AgentInk sends a spec to your tablet and brings your handwriting back as something your coding agent can act on.

```mermaid
flowchart LR
  A["spec.md<br/>(you or your agent)"] -->|agentink send| B["Styled PDF<br/>on your tablet"]
  B -->|stylus| C["Redlines<br/>& margin notes"]
  C -->|"tag it: agent"| D["Annotated PDF + PNGs<br/>in your repo"]
  D -->|SKILL.md| E["Agent digests,<br/>confirms, revises"]
  E -.-> A
```

## A real review

| Sent to the tablet | Marked up and pulled back |
| :---: | :---: |
| <img src="docs/assets/rate-limiter-rfc-before.png" alt="API rate limiter RFC before review" width="380" /> | <img src="docs/assets/rate-limiter-rfc-annotated.png" alt="Same RFC with handwritten redlines from a reMarkable Paper Pro" width="380" /> |

What the agent reads off that page, before it touches any code:

```text
Verdict: Revise with notes
§1 Architecture — circled "In-Memory Token Bucket"; note: "Revisit this!"
§2 Proposed Strategy — changed 100 to 500 req/min.
Enterprise keys — "soft cap + Slack alert."
→ Confirm and I'll update rfc.md and the limiter config.
```

## Also just a really good Markdown → PDF tool

No tablet needed. Four built-in themes, sized for e-ink screens or paper:

<img src="docs/assets/theme-gallery.png" alt="The same RFC rendered in the review, spec, editorial and minimal themes" width="100%" />

```bash
agentink render proposal.md --open                         # review packet (default)
agentink render rfc.md --theme spec --margin compact       # technical spec
agentink render essay.md --theme editorial --device rm2    # long-form reading
cat notes.md | agentink render - --theme minimal -o notes.pdf
```

Mermaid diagrams, tables, code and `> [!DECISION]` / `[!RISK]` / `[!QUESTION]` / `[!ASSUMPTION]` callouts all render. → [Themes, flags & frontmatter](docs/themes.md)

---

## Install

```bash
brew install samet-akcay/tap/agentink     # macOS / Linux, includes poppler + completions
npm install -g agentink                   # or npm (Node ≥ 22)
npx agentink -h                           # or try it without installing
```

Rendering needs Chrome, Chromium, Brave or Edge, plus `poppler` (`pdftoppm`). Run `agentink status` to check.

## Quick start

**1. Connect a device.** Pick one ([details](docs/transports.md)):

```bash
agentink login <8-char-code>                                    # reMarkable Cloud (my.remarkable.com/device/desktop/connect)
agentink config --transport usb                                 # USB-C, fully offline
agentink config --transport local --local-dir ~/Dropbox         # any synced folder: iPad, Boox, Supernote, print
```

**2. Send, mark up, tag `agent`.**

```bash
agentink send docs/design-proposal.md --wait --open   # push, then wait…
#   … review on the tablet, then add tag "agent" …    # → pulled automatically: PDF + page PNGs
```

The `agent` tag is your "send back" button, and you add it without leaving the page: **Document settings → Tags → `agent`**. It works as a document tag or a page tag, on stock firmware with no tablet mods. The first time, create it with **+ New tag**. Once the pull is done, AgentInk clears the tag as a delivery receipt on your tablet. Prefer Star (★) or a different tag? Pass `--on star` or `--on tag:<name>`, or make it the default with `agentink config --trigger star`. To pick up anything tagged while you're away, keep a watcher running:

```bash
agentink watch --notify                               # auto-pull every doc tagged "agent" in /AgentInk
```

> **Tag / ★ send-back needs the reMarkable Cloud transport.** On USB or a local folder, pull manually after reviewing: `agentink pull --latest --open`.

**3. Hand it to your agent.**

```bash
agentink setup claude        # or: pi | codex | opencode | agents | all   (--project . for repo-local)
```

This installs a `SKILL.md` that teaches the agent to run `agentink send/pull --json`, read every page image, and follow a **Digest → Confirm → Act** loop: it summarises your redlines by `§` section, flags handwriting it can't read with `[?]`, and waits for your OK before editing. MCP-only clients can use `agentink mcp` instead (`setup <target> --mcp` prints the config).

---

## Transports & devices

| Transport | How | Best for |
| :--- | :--- | :--- |
| `cloud` | reMarkable Cloud sync + native v6 `.rm` ink compositor | Wireless Paper Pro / RM2 / Paper Pure |
| `usb` | USB web interface at `10.11.99.1` | Zero-cloud, fully offline |
| `local` | Any synced folder | iPad, Boox, Supernote, real paper |

Device profiles: `paper-pro` · `paper-pro-move` · `rm2` · `paper-pure` · `a4` · `letter` (`agentink devices`).

## Safety

- **Folder-sandboxed:** everything is scoped to `/AgentInk`. Using the root `/` is refused, so agents never browse your notebooks.
- **Non-destructive:** there are no delete or purge commands.
- **No credentials in repos:** device tokens are stored in the macOS Keychain, or in `~/.config/agentink/token` (`0600`) elsewhere.

## Docs

- [CLI reference](docs/cli.md): every command and flag
- [Themes & styling](docs/themes.md): themes, overrides, frontmatter, custom CSS, callouts
- [Transports & devices](docs/transports.md): Cloud, USB, local folder setup
- [Demo assets](docs/demo/README.md): how the GIFs above are made, and how to record your own

## License

MIT
