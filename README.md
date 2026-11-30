# AgentInk

**Pen-and-paper design review for AI coding agents.**

Send Markdown specs, RFCs, and Mermaid diagrams to your **reMarkable** (or any tablet) — redline them with a pen away from your screen — pull your handwritten annotations back for **OpenCode**, **Claude Code**, **Codex**, or **Cursor** to read visually and act on.

---

## Real Round-Trip Demo (reMarkable Paper Pro)

| 1. `agentink send proposal.md` | 2. Mark up with Marker → `agentink pull` |
| :---: | :---: |
| <img src="docs/assets/review-packet-cover.png" alt="AgentInk Review Packet on reMarkable Paper Pro" width="380" /> | <img src="docs/assets/paper-pro-redlines.png" alt="Handwritten Paper Pro redlines composited back by AgentInk" width="380" /> |
| Exact panel dimensions (`509×679pt`), 30% dotted Cornell margin, Verdict checkboxes, auto-numbered `§` sections, Mermaid diagrams. | Raw v6 `.rm` ink strokes & highlights composited back onto the PDF and exported as PNGs for multimodal agents. |

**3. What the agent reads straight from page 4 above:**
```text
Review Digest — AgentInk Architecture Proposal (p. 4)
• Q2 (Packaging): "Ship both together." → Ship MCP server + SKILL.md together.
• Q3 (Color coding — bracketed to margin): "This should be optional. Both should be possible w/ & w/o color."
• Q4 (Confirmation — arrow to ④): "What would be the most elegant approach?" → Digest first, confirm before code edits.
```

---

## Quick Start

Requires **Node.js 22+**, Chrome/Chromium (for PDF rendering), and `pdftoppm` (`brew install poppler`) or `gs` (for PNG export).

### 1. Pair (or skip Cloud entirely)
```bash
# Wireless (reMarkable Cloud — get 8-char code at my.remarkable.com/device/desktop/connect)
npx agentink login <8-char-code>

# OR 100% local over USB-C (enable Settings → Storage → USB web interface)
npx agentink config --transport usb

# OR Dropbox / iCloud / Drive (iPad, Boox, Supernote, print)
npx agentink config --transport local --local-dir ~/Dropbox/AgentInk
```

### 2. Connect your coding agent (Skill + MCP)
```bash
npx agentink setup opencode   # or: claude | codex | all
```
Installs `SKILL.md` (encoding the **Digest → Confirm → Act** loop) and prints the MCP snippet:

<details>
<summary>MCP config snippets (OpenCode / Claude Code / Codex)</summary>

**OpenCode** (`~/.config/opencode/opencode.json`)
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

**Claude Code / Codex** (`.mcp.json`)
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

</details>

### 3. Review loop
```bash
agentink send docs/design-proposal.md          # push to /AgentInk
agentink pull "design-proposal"                # pull ink → annotated PDF + PNGs
```
Or just tell your agent: *"Send this design doc to my reMarkable"* → mark it up → *"Pull my AgentInk notes."*

---

## Transports & Devices

| Transport | How it works | Best for |
| :--- | :--- | :--- |
| `cloud` | reMarkable Cloud sync (`rmapi-js` + `pdf-lib` v6 `.rm` compositor) | Wireless Paper Pro / RM2 / Paper Pure |
| `usb` | Direct HTTP to `10.11.99.1` USB web interface | 100% offline / zero-cloud privacy |
| `local` | Syncs PDFs to a local / cloud-drive folder | iPad, Boox, Supernote, real paper |

**Devices:** `paper-pro` · `paper-pro-move` · `rm2` · `paper-pure` · `a4` · `letter`  
**Color mode:** `auto` (matches panel) · `--color` · `--mono` *(semantic callouts `> [!QUESTION]`, `> [!ASSUMPTION]`, `> [!RISK]`, `> [!DECISION]` adapt cleanly to both color and B&W e-ink)*

---

## Commands

| Command | Purpose |
| :--- | :--- |
| `agentink login <code>` | Pair with reMarkable Cloud (saved in macOS Keychain or `0600` file) |
| `agentink status` | Check Chrome, device profile, scoped folder, Cloud/USB reachability |
| `agentink config` | Set `--device`, `--layout`, `--color-mode`, `--folder`, `--transport`, `--usb-host` |
| `agentink render <file.md>` | Render Review Packet PDF + preview PNGs locally |
| `agentink send <file.md\|pdf>` | Render and push to tablet (`--color`, `--mono`, `--replace`, `--dry-run`) |
| `agentink list` | List review packets inside `/AgentInk` |
| `agentink pull <query>` | Composite ink + highlights into annotated PDF + per-page PNGs |
| `agentink setup <target>` | Install `SKILL.md` (`opencode`, `claude`, `codex`, `all`) + MCP snippet |
| `agentink mcp` | Run zero-dependency stdio MCP server (`send_for_review`, `list_reviews`, `pull_review`, `agentink_status`) |

---

## Safety Guardrails
- **Folder-sandboxed:** Hard-scoped to `/AgentInk` (configurable; root `/` is refused) — agents never browse your personal notebooks.
- **Non-destructive:** No delete or purge commands are exposed to agents.
- **Zero-repo credentials:** Device tokens live in **macOS Keychain** (or `~/.config/agentink/token` with `0600` permissions on Linux/Windows).

## License
MIT
