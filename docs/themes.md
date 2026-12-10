# Themes & styling

![The same RFC in all four themes](assets/theme-gallery.png)

| Theme | For | Defaults |
| :--- | :--- | :--- |
| `review` *(default)* | Design reviews on a tablet | Cornell annotation margin, Verdict bar (Approve / Revise w/ notes / Rethink), `§` section numbers, trailing dotted sketch page · serif 10.5pt |
| `spec` | RFCs, architecture docs | Full width, sans headings, `§` numbers, page numbers · sans 10pt |
| `editorial` | Articles, essays, papers | Refined serif, wide margins, page numbers, no review chrome · serif 11pt |
| `minimal` | Plain Markdown → PDF | Neutral typography, no extra chrome · sans 10.5pt |

Any flag from the [CLI reference](cli.md#styling-flags-render-and-send) overrides a theme default, e.g. `--theme spec --font serif --margin wide`.

## Frontmatter

Put defaults in the document itself. CLI flags still win.

```markdown
---
theme: editorial
title: On Rate Limits
subtitle: Notes from the Q4 incident
author: Platform Team
date: 2026-12-10
device: rm2
layout: clean
font: serif
font_size: 11
margin: wide
color_mode: mono
page_numbers: true
sketch_page: false
---
```

## Callouts

Callouts make the parts that need a decision stand out on paper:

```markdown
> [!DECISION]
> Use a sliding-window counter in Redis.

> [!RISK]
> Failing open lets bursts hit Postgres.

> [!QUESTION]
> Hard 10× cap or soft cap + alert for Enterprise keys?

> [!ASSUMPTION]
> Gateway nodes share one Redis cluster.
```

## Writing for review

What works well on the `review` theme (the agent skill follows these rules too):

1. One `# Title`, then `##` sections. They're numbered `§1`, `§2`… so margin notes can point at them.
2. Short paragraphs. Prefer tables and ` ```mermaid ` diagrams to walls of text.
3. Use callouts for every decision or open question you want a reaction to.
4. End with a numbered "Open questions" section. Leave the rest to the sketch page.

## Custom CSS

```bash
agentink render doc.md --css ./print.css
```

Your stylesheet is appended after the theme's, so normal CSS precedence applies.

## Devices

| Profile | Device | Page | Palette |
| :--- | :--- | :--- | :--- |
| `paper-pro` *(default)* | reMarkable Paper Pro 11.8" | 509×679 pt | color |
| `paper-pro-move` | reMarkable Paper Pro Move 7.3" | 260×463 pt | color |
| `rm2` | reMarkable 2 10.3" | 447×596 pt | mono |
| `paper-pure` | reMarkable Paper Pure 10.3" | 447×596 pt | mono |
| `a4` | A4 print / generic tablet | 595×842 pt | color |
| `letter` | US Letter | 612×792 pt | color |
