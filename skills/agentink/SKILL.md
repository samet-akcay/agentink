---
name: agentink
description: Paper-in-the-loop design review for AI coding agents. Use when the user wants to review a design proposal, architecture spec, RFC, implementation plan, or code diff on their reMarkable tablet (or other e-ink/PDF tablet), or wants you to pull and interpret their handwritten annotations and redlines.
---

# AgentInk — Paper-in-the-Loop Design Review

Use AgentInk whenever the user wants to step away from the screen and review an AI-generated plan, architecture proposal, RFC, or refactor spec with pen and paper, then bring their handwritten feedback back into the coding loop.

## Tooling (MCP preferred, CLI fallback)

- **If AgentInk MCP tools are available**, prefer them directly:
  - `send_for_review` — render Markdown to an e-ink Review Packet and push to the tablet
  - `list_reviews` — list Review Packets in the scoped folder (default `/AgentInk`)
  - `pull_review` — pull the annotated PDF, composite handwritten ink & highlights, and return page PNGs directly for visual inspection
- **Otherwise**, use the `agentink` CLI (`agentink send`, `agentink list`, `agentink pull`).

## Step 1: Author an E-Ink–Friendly Review Packet

Before calling `send_for_review` (or `agentink send`), structure the Markdown so it reads effortlessly on an e-ink panel with a Cornell margin:

1. Start with a single `# Title`.
2. Use `##` headings for major sections — AgentInk automatically numbers them `§1`, `§2`, `§3`… so the user can reference sections in margin notes.
3. Keep paragraphs concise (3–5 lines) and prefer tables or Mermaid diagrams (` ```mermaid `) over walls of prose.
4. Highlight key decisions and questions with semantic callouts (automatically styled in color on color tablets and crisp monochrome badges on B&W tablets):
   - `> [!QUESTION]` — trade-offs or choices you want the user to circle/answer
   - `> [!ASSUMPTION]` — assumptions that need validation
   - `> [!RISK]` — failure modes, migrations, or security concerns
   - `> [!DECISION]` — proposed recommendations
5. End with a short `## Open Questions for Your Redlines` section with numbered questions the user can directly answer or bracket in the margin.

## Step 2: Send to Tablet

- Push the Markdown document (prefer a clear, concise `--name` / `name` without timestamps unless creating a second revision like `Auth Redesign v2`).
- Respect the user's configured device (`paper-pro`, `rm2`, `paper-pure`, `paper-pro-move`, `a4`, `letter`), transport (`cloud`, `usb`, `local`), layout (`cornell` or `clean`), and color mode (`auto`, `color`, `mono`).
- Tell the user the exact document name and folder (e.g., `/AgentInk/Auth Redesign`), and wait for them to tell you they are done marking it up.

## Step 3: Pull & Visually Inspect Every Page

When the user says they finished reviewing (or asks you to check their notes):

1. Call `pull_review` (or `agentink pull "<name>" --out ./.agentink-review` and inspect every generated PNG using your image-reading tool).
2. Examine **every page carefully**, including:
   - The **Verdict checkboxes** on Page 1 (`Approve` / `Revise w/ notes` / `Rethink`).
   - Handwritten **margin notes**, **arrows**, **curly braces**, **circled choices**, **checkmarks**, and **crossed-out text**.
   - **Text highlights** returned in the metadata.
   - Any drawings or notes on the trailing **Sketches & Overall Feedback** page.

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
3. After confirmation, update the design doc or implement the changes. If a second round of review is warranted, send a clean revision (`v2`).

## Safety Boundaries

- AgentInk is intentionally **folder-scoped** (default `/AgentInk`; root `/` is rejected) and **non-destructive** (no delete/purge tools). Never attempt to read documents outside the configured AgentInk folder.
- Never commit pulled review directories (`.agentink-*/`) or device tokens (`~/.config/agentink/token`).
