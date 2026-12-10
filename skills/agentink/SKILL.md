---
name: agentink
description: Paper-in-the-loop design review and e-ink Markdown-to-PDF workflow. Use when the user wants to convert Markdown to a styled e-ink PDF, send a design proposal, architecture spec, RFC, article, or plan to their reMarkable tablet (or local sync folder), or pull and interpret their handwritten annotations and redlines.
---

# AgentInk — Paper-in-the-Loop Design Review & E-Ink PDF Workflow

Use AgentInk whenever the user wants to read or review Markdown/PDF documents on e-ink (reMarkable Paper Pro, RM2, Paper Pure, etc.) or bring handwritten redlines back into the coding loop.

## Tooling (CLI-First, Optional MCP Fallback)

Prefer the `agentink` CLI directly via your shell tool (pass `--json` for structured paths and metadata):

- **Render locally:** `agentink render <file.md> [--theme review|spec|editorial|minimal] -o <out.pdf> --json`
- **Send to tablet:** `agentink send <file.md|pdf> [--name "..."] [--theme ...] --json` (supports `-` to read Markdown from stdin; add `--wait` to automatically pull when the user tags it `"agent"` or stars ★ it on reMarkable)
- **Watch for `agent` tag / Star (★) send-back:** `agentink watch [--on tag:agent|star] [--once] --out ./.agentink-review --json`
- **List documents:** `agentink list --json`
- **Pull annotations back:** `agentink pull "<query>" --out ./.agentink-review --json` (or `agentink pull --latest --out ./.agentink-review --json`)
- **Check setup / connectivity:** `agentink status --json`
- **Discover themes / devices:** `agentink themes --json`, `agentink devices --json`

*(If running in an environment without shell access where AgentInk MCP tools are configured, `send_for_review`, `list_reviews`, `pull_review`, and `agentink_status` expose the same underlying capabilities.)*

## Step 1: Choose Style & Author an E-Ink–Friendly Document

Pick the `--theme` that matches the user's request:

- **`review`** *(default for design reviews)* — 30% dotted Cornell margin rail, `Verdict` checkboxes (`Approve` / `Revise w/ notes` / `Rethink`), numbered `§1`, `§2`… sections, trailing dotted sketch page.
- **`spec`** — Full-width technical RFC/architecture layout with `§` section numbers, page numbers, clean tables/code blocks, no Verdict banner.
- **`editorial`** — Long-form reading (articles, essays, papers) with refined serif typography, wide margins, page numbers, and no review chrome.
- **`minimal`** — Plain, uncluttered Markdown → PDF with neutral typography and zero extra chrome.

Optional composable overrides work on both `render` and `send`:
`--device <id>`, `--layout cornell|clean`, `--font serif|sans|mono`, `--font-size <pt>`, `--margin compact|normal|wide`, `--color` / `--mono`, `--no-header`, `--page-numbers` / `--no-page-numbers`, `--section-numbers` / `--no-section-numbers`, `--sketch-page` / `--no-sketch-page`, `--css <file.css>`.

When writing a design proposal or RFC for review (`--theme review`):

1. Start with a single `# Title`.
2. Use `##` headings for major sections — AgentInk numbers them `§1`, `§2`, `§3`… for margin cross-referencing.
3. Keep paragraphs concise (3–5 lines) and prefer tables or Mermaid diagrams (` ```mermaid `) over walls of prose.
4. Highlight key decisions and questions with semantic callouts:
   - `> [!QUESTION]` — trade-offs or choices to circle/answer
   - `> [!ASSUMPTION]` — assumptions needing validation
   - `> [!RISK]` — failure modes, migrations, or security concerns
   - `> [!DECISION]` — proposed recommendations
5. End with a short `## Open Questions for Your Redlines` section with numbered questions.

## Step 2: Render or Send to Tablet

- For local PDF conversion only:
  `agentink render <file.md> --theme <theme> -o <out.pdf> --json`
- For sending to the tablet:
  `agentink send <file.md> --name "<Clear Title>" --json`
  *(Use `--replace` when updating an existing revision, or bump the name like `Auth Redesign v2`. If the user wants a hands-free 1-tap send-back loop during an active session, pass `--wait --wait-out ./.agentink-review --json` so the command automatically pulls once they apply the `agent` tag on the tablet.)*
- Report the exact document name and scoped folder (e.g., `/AgentInk/Auth Redesign`) from the JSON output, and wait for the user to finish marking it up (or tag it `agent` to send back).

## Step 3: Pull & Visually Inspect Every Page

When the user says they finished reviewing (or asks you to check their notes):

1. Run:
   `agentink pull "<name>" --out ./.agentink-review --json`
   *(Or `agentink pull --latest --out ./.agentink-review --json`, or `agentink watch --once --out ./.agentink-review --json` if they tagged docs `agent` on the tablet to queue them for pull.)*
2. Inspect **every image path** listed in `pngPaths` using your image-reading / `read` tool.
3. Examine every page carefully, including:
   - The **Verdict checkboxes** on Page 1 (`Approve` / `Revise w/ notes` / `Rethink`).
   - Handwritten **margin notes**, **arrows**, **curly braces**, **circled choices**, **checkmarks**, and **crossed-out text**.
   - Any **highlights** returned in the JSON `highlights` array.
   - Drawings or notes on the trailing **Sketches & Overall Feedback** page.

## Step 4: Digest → Confirm → Act

Follow this two-step confirmation loop so a misread word never triggers unwanted edits:

1. **Present a concise Review Digest** grouped by `§` section:
   - State the checked Verdict (if any).
   - List each handwritten note, circled preference, cross-out, or sketch with its section/page reference.
   - Flag any uncertain or hard-to-read handwriting explicitly with `[?]` and ask for clarification.
   - Summarize the concrete changes you plan to make to the spec or codebase.
2. **Pause for confirmation before editing code** — *unless*:
   - The user explicitly checked `☑ Approve` with no contradictory redlines, **or**
   - The user explicitly told you to apply changes directly without confirming.
3. After confirmation, update the design doc or implement the changes. If a second round of review is warranted, send a clean revision (`v2` or `--replace`).

## Safety Boundaries

- AgentInk is intentionally **folder-scoped** (default `/AgentInk`; root `/` is rejected) and **non-destructive** (no delete/purge commands). Never bypass folder scoping.
- Never commit pulled review directories (`.agentink-*/`) or device tokens (`~/.config/agentink/token`).
