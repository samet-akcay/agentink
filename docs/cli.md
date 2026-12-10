# CLI reference

Every command supports `-h`. Commands that produce data also accept `--json`, which is what agents use.

| Command | Purpose |
| :--- | :--- |
| `agentink render <file\|->` (alias `pdf`) | Render Markdown (or stdin) to a styled PDF locally |
| `agentink send <file\|->` | Render Markdown, or take an existing PDF, and push it to your tablet / sync folder (`--wait` auto-pulls on `agent` tag) |
| `agentink pull [query]` | Pull an annotated packet, composite ink + highlights, export page PNGs |
| `agentink watch` | Watch `/AgentInk` on reMarkable Cloud and auto-pull when tagged (`agent`) or starred ★ |
| `agentink list` (`ls`) | List packets in the scoped `/AgentInk` folder (shows `★` and tags) |
| `agentink themes` | List built-in themes and their defaults |
| `agentink devices` | List tablet and paper profiles |
| `agentink login <code>` | Pair with reMarkable Cloud |
| `agentink status` (`doctor`) | Check config, Chrome, `pdftoppm`/`gs`, Cloud/USB connectivity |
| `agentink config` | View or change defaults (`--reset` for factory defaults) |
| `agentink setup <target>` | Install `SKILL.md` for `pi`, `claude`, `codex`, `opencode`, `agents`, `all` |
| `agentink completion <shell>` | `zsh`, `bash` or `fish` completions |
| `agentink mcp` | Optional stdio MCP server |

## `render`

```bash
agentink render <file|-> [-o out.pdf] [--open] [--png-dir dir] [--dpi 150] [styling…]
```

## `send`

```bash
agentink send <file|-> [--name "Title on tablet"] [--replace] [--save-pdf copy.pdf] [--dry-run] [--wait] [styling…]
```

- `--replace` overwrites a packet with the same name. Without it, a name clash is an error.
- `--wait` *(cloud transport only)* stays connected to reMarkable Cloud (`SyncComplete` WebSocket) and automatically pulls the annotated PDF + PNGs as soon as you tag the document **`agent`** (or page-tag it) on your tablet — or Star ★ with `--on star` / `agentink config --trigger star`. Also accepts `--wait-out <dir>`, `--timeout <sec>`, `--archive-folder <path>`, `--no-ack`, `--open`, `--notify`, `--dpi`, `--no-png`.
- `--folder`, `--transport`, `--local-dir`, `--usb-host` override the configured transport for one call.
- Pipe anything in. For example, review a diff on paper:

  ```bash
  git diff | sed '1i # Diff Review\n\n```diff' | sed '$a ```' | agentink send - --name "PR Diff"
  ```

## `pull`

```bash
agentink pull "<name or substring>" [-o ./.agentink-review] [--open] [--dpi 150] [--no-png]
agentink pull --latest
```

Writes `<name>.annotated.pdf` plus `<name>-page-N.png` into the output directory (default `./.agentink-review`). With `--json`, also returns `annotatedPageCount`, `totalPageCount` and any text `highlights`.

## `watch`

```bash
agentink watch [--on tag:agent|star] [-o ./.agentink-review] [--archive-folder /AgentInk/Done] [--notify] [--open] [--exec <cmd>]
agentink watch --once
```

Requires the `cloud` transport. Watches your scoped `/AgentInk` folder over reMarkable Cloud's real-time WebSocket (with catch-up on startup and periodic fallback polling for laptop sleep/wake):

- `--on tag:agent` *(default, configurable via `agentink config --trigger`)* triggers when you add the `agent` document tag or page tag inside an open document; `--on star` triggers when you Star (★) a document.
- Clears the tag/star after pulling as a visual receipt on the tablet (pass `--no-ack` to leave it intact).
- `--archive-folder <path>` optionally moves pulled documents into a folder such as `/AgentInk/Done`.
- `--once` pulls every currently triggered document once and exits (useful for catching up after offline review).
- `--exec <cmd>` runs a shell command on every pull with `AGENTINK_DOC_NAME`, `AGENTINK_PDF_PATH`, `AGENTINK_PNG_PATHS`, `AGENTINK_PNG_PATHS_JSON`, `AGENTINK_RESULT_FILE`, and `AGENTINK_JSON` in the environment.
- `--json` emits one JSON object per pull (NDJSON) for piping into scripts or agents.

## Styling flags (`render` and `send`)

| Flag | Values |
| :--- | :--- |
| `--theme` | `review` · `spec` · `editorial` · `minimal` |
| `--device` | `paper-pro` · `paper-pro-move` · `rm2` · `paper-pure` · `a4` · `letter` |
| `--layout` | `cornell` · `clean` |
| `--font` / `--font-size` | `serif` · `sans` · `mono` / points, e.g. `10.5` |
| `--margin` | `compact` · `normal` · `wide` |
| `--color` / `--mono` / `--color-mode` | force palette, or `auto` · `color` · `mono` |
| `--title` / `--subtitle` / `--author` | header text |
| `--[no-]header` · `--[no-]section-numbers` · `--[no-]page-numbers` · `--[no-]sketch-page` | toggles |
| `--css <file>` | append your own stylesheet |

See [themes.md](themes.md) for what each theme turns on by default.

## `setup`

```bash
agentink setup claude                 # global skill
agentink setup claude --project .     # this repo only
agentink setup all --dry-run          # show what would be written
agentink setup opencode --mcp         # also print an MCP config snippet
```

## Shell completion

Homebrew installs completions automatically. With npm:

```bash
agentink completion zsh --install     # or: eval "$(agentink completion zsh)"
agentink completion bash --install
agentink completion fish --install
```

## MCP server

`agentink mcp` speaks MCP over stdio and exposes `send_for_review`, `list_reviews`, `pull_review` and `agentink_status`. Prefer the CLI skill when your agent has a shell.
