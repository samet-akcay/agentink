# AgentInk

**Paper-in-the-loop design review for AI coding agents.**

Push Markdown design proposals, architecture specs, and Mermaid diagrams to your **reMarkable Paper Pro** (or any tablet via folder sync) as clean, e-ink-calibrated review packets — mark them up with a pen away from your screen — and pull your handwritten annotations back for your coding agent to inspect visually and act on.

Works as a **CLI**, a zero-dependency **MCP server**, and an **Agent Skill (`SKILL.md`)** for **OpenCode**, **Claude Code**, **Codex**, and **Cursor**.

---

## Why AgentInk?

Reading long AI-generated plans on a laptop invites skimming and screen fatigue. Reviewing on e-ink with a stylus slows thinking down in the right way: you circle trade-offs, cross out over-engineering, scribble margin notes, and sketch alternative flows.

**AgentInk** closes the full loop:
1. **E-Ink Review Packets:** Renders Markdown + Mermaid diagrams to exact panel dimensions (`509×679pt` for Paper Pro, `447×596pt` for RM2/Paper Pure) with a **30% Cornell-style dotted annotation margin**, auto-numbered `§` sections, Verdict checkboxes (`☐ Approve  ☐ Revise w/ notes  ☐ Rethink`), semantic callouts (`[!QUESTION]`, `[!ASSUMPTION]`, `[!RISK]`, `[!DECISION]`), and a trailing dotted sketch page.
2. **Color & Monochrome Ready:** Automatically adapts between muted color accents on color panels (Paper Pro / Move) and crisp grayscale borders + `[?]` / `[i]` / `[!]` / `[✓]` badges on monochrome devices (RM2 / Paper Pure) — or override anytime with `--color` / `--mono`.
3. **Pure TypeScript Round-Trip:** Uses `rmapi-js` + `pdf-lib` to sync via reMarkable Cloud and composite your **v6 `.rm` ink strokes and highlights** back onto the original PDF + per-page PNGs — zero Python or Go runtime needed.
4. **Safety-First Sandboxing:** All operations are hard-scoped to a dedicated folder (`/AgentInk` by default; root `/` is refused). No destructive purge commands are exposed to agents, and tokens are stored in **macOS Keychain** (with `0600` file fallback on Linux/Windows) — never inside repositories.
5. **Three Pluggable Transports:**
   - **reMarkable Cloud (`cloud`)** — wireless sync from anywhere.
   - **reMarkable USB-C (`usb`)** — 100% local, zero-cloud sync directly over `http://10.11.99.1` using the tablet's built-in USB web interface.
   - **Local Folder (`local`)** — Dropbox / iCloud / Google Drive sync for iPad, Boox, Supernote, and real paper.
6. **Agent-Native (MCP + Skill):** Pulls annotated pages directly as MCP `image/png` blocks so multimodal agents *see* your handwriting, arrows, circles, and sketches — and follows a **Digest → Confirm → Act** loop before editing code.

---

## Quick Start

### Prerequisites
- Node.js 22+
- Google Chrome / Chromium / Edge / Brave (for headless HTML → PDF rendering)
- `pdftoppm` (`brew install poppler`) or Ghostscript (`gs`) for PDF → PNG export

### Install & Build
```bash
npm install
npm run build
```

### 1. Pair with reMarkable Cloud (one-time)
Get an 8-character pairing code from `https://my.remarkable.com/device/desktop/connect`, then run:
```bash
npx agentink login <8-char-code>
npx agentink status
```

*(Prefer 100% local / zero cloud? Enable **Settings → Storage → USB web interface** on your reMarkable, create an `AgentInk` folder on the tablet, and run `agentink config --transport usb`. Or use an iPad / Boox / Supernote with `agentink config --transport local --local-dir ~/Dropbox/AgentInk`.)*

### 2. Connect your coding agent (Skill + MCP Server)
Install the bundled `SKILL.md` and print the ready-to-paste MCP server snippet for **OpenCode**, **Claude Code**, or **Codex**:
```bash
# Install for OpenCode, Claude Code, Codex, or all:
agentink setup opencode
agentink setup claude
agentink setup codex
agentink setup all

# Developing from a local clone? Pass --local-dev for the MCP snippet:
node dist/cli.js setup opencode --local-dev
```

#### OpenCode (`~/.config/opencode/opencode.json`)
```json
{
  "mcp": {
    "agentink": {
      "type": "local",
      "command": ["npx", "-y", "agentink", "mcp"]
    }
  }
}
```

#### Claude Code / Codex (`.mcp.json`)
```json
{
  "mcpServers": {
    "agentink": {
      "command": "npx",
      "args": ["-y", "agentink", "mcp"]
    }
  }
}
```

### 3. Run the Review Loop
```bash
# Push a design proposal to your tablet
agentink send examples/agentink-architecture-proposal.md

# Mark it up with your Marker, then pull your annotations back
agentink pull "AgentInk" --out ./.agentink-review
```

Or simply ask your agent once MCP + Skill are configured:
> *"Send this architecture proposal to my reMarkable for review."*
> *(after marking it up)* *"Pull my AgentInk notes and summarize my feedback."*

---

## Semantic Callouts (Color & Monochrome)

Use GitHub-style blockquote tags in your Markdown proposals to call out review focus areas:

```markdown
> [!QUESTION]
> Should we split authentication into a separate service or keep it in-process?

> [!ASSUMPTION]
> Peak throughput stays under 500 req/s for the first 12 months.

> [!RISK]
> Zero-downtime token rotation requires dual-key validation during rollover.

> [!DECISION]
> Start with SQLite + Litestream before introducing managed Postgres.
```

- On **Paper Pro / `--color`**: renders with subtle e-ink-calibrated amber, navy, crimson, and forest-green left borders and soft tints.
- On **reMarkable 2 / Paper Pure / `--mono`**: renders with distinct dashed / double / solid monochrome borders and `[?]`, `[i]`, `[!]`, `[✓]` badges.

---

## Commands

| Command | Description |
| :--- | :--- |
| `agentink login <code>` | Pair with reMarkable Cloud (saves token with `0600` perms at `~/.config/agentink/token`) |
| `agentink status` | Verify Chrome, device profile, color mode, scoped folder, and cloud connectivity |
| `agentink config` | View/update `--device`, `--layout`, `--color-mode`, `--folder`, `--transport`, `--local-dir`, `--sketch-page` |
| `agentink render <file.md>` | Render a Review Packet PDF (+ optional preview PNGs) locally without uploading |
| `agentink send <file.md\|pdf>` | Render and push a Review Packet to reMarkable Cloud or Local Folder (`--color` / `--mono` / `--replace` / `--dry-run`) |
| `agentink list` | List Review Packets inside the scoped folder (`/AgentInk`) |
| `agentink pull <query>` | Pull annotated PDF, composite v6/v5 ink + highlights, skip empty swipe-past blank pages, and export per-page PNGs |
| `agentink setup <target>` | Install `SKILL.md` (`opencode`, `claude`, `codex`, `all`) and print the MCP server config |
| `agentink mcp` | Run the stdio MCP server (`send_for_review`, `list_reviews`, `pull_review`, `agentink_status`) |

---

## Roadmap
- [x] **v0.1:** E-ink Cornell Review Packet renderer (Markdown + Mermaid), reMarkable Cloud transport, v6 `.rm` ink + highlight compositor, Local Folder transport, CLI
- [x] **v0.2:** Zero-dependency MCP Server (`agentink mcp`), Agent Skill (`SKILL.md`) + `agentink setup`, optional color/monochrome semantic callouts, accidental blank-page filtering
- [x] **v0.3:** Local USB-C transport (`http://10.11.99.1`, 100% offline/zero-cloud) + macOS Keychain token storage
- [ ] **v0.4:** Versioned review rounds (`v1` → `v2` diff packets)

## License

MIT
