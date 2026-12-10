# CLI reference

Every command supports `-h`. Commands that produce data also accept `--json`, which is what agents use.

| Command | Purpose |
| :--- | :--- |
| `agentink render <file\|->` (alias `pdf`) | Render Markdown (or stdin) to a styled PDF locally |
| `agentink send <file\|->` | Render Markdown, or take an existing PDF, and push it to your tablet / sync folder |
| `agentink pull [query]` | Pull an annotated packet, composite ink + highlights, export page PNGs |
| `agentink list` (`ls`) | List packets in the scoped `/AgentInk` folder |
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
agentink send <file|-> [--name "Title on tablet"] [--replace] [--save-pdf copy.pdf] [--dry-run] [styling…]
```

- `--replace` overwrites a packet with the same name. Without it, a name clash is an error.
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
