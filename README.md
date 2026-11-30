# AgentInk

**Paper in the loop. Agents in the loop.**

Send a proposal to your reMarkable. Mark it up. Let your coding agent read the redlines.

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
npx agentink setup opencode --project .  # install the skill in this repo only
```
Installs `SKILL.md` (encoding the **Digest → Confirm → Act** loop) and prints an MCP config snippet to add to OpenCode. With `--project .`, the skill goes under `.opencode/skills/agentink/`; add the MCP entry to `.opencode/opencode.json` for project-local use.

<details>
<summary>MCP config snippets (OpenCode / Claude Code / Codex)</summary>

**OpenCode V2** (`~/.config/opencode/opencode.json`, or `.opencode/opencode.json` for a project-local server)
```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "agentink": {
        "type": "local",
        "command": ["npx", "-y", "agentink", "mcp"]
      }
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
