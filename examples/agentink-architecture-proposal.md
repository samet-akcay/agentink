# AgentInk — Architecture & v0.1 Design Proposal

> **Purpose of this packet:** Test the full pen-and-paper review loop on your reMarkable Paper Pro. Mark up anything below with your Marker — circle preferences, cross out things you dislike, write margin notes, or sketch changes on the last page.

## Problem Statement

Reviewing long AI-generated plans, architecture specs, and diffs on a laptop screen creates high cognitive load and invites skimming. Reading on e-ink with a stylus slows down thinking in the right way — encouraging deeper critique, spatial annotations, and quick diagram sketches.

**AgentInk** bridges that gap: any coding agent (OpenCode, Claude Code, Codex, Cursor) can render a Markdown design proposal into an e-ink-calibrated review packet, push it to a tablet, and pull your handwritten annotations back to revise the spec or code.

## End-to-End Loop

```mermaid
flowchart TD
  A["Coding Agent writes spec.md"] --> B["AgentInk Renderer (PDF + Cornell Margin)"]
  B --> C["Transport: Cloud / Local / USB"]
  C --> D["reMarkable Paper Pro (Pen & Paper Review)"]
  D --> E["Annotation Compositor (v6 .rm Ink -> PDF/PNG)"]
  E --> F["Multimodal Agent Reads Markup & Revises"]
```

## Core Architecture Decisions

### 1. Pure TypeScript Stack (Zero Python / Go Runtime)
- **Cloud sync & `.rm` v6 parsing:** `rmapi-js` natively handles reMarkable Cloud v3/v4 sync, text highlights, and v6 CRDT ink scenes.
- **Packet rendering:** Local headless Chrome renders HTML/CSS + Mermaid diagrams into exact panel-sized PDFs (e.g., `509×679pt` for Paper Pro).
- **Annotation overlay:** `pdf-lib` composites vector ink strokes and translucent highlights directly onto the original PDF pages.

### 2. Safety-First Folder Sandboxing
Because reMarkable Cloud device tokens grant full library access, AgentInk enforces guardrails in code:
- All agent operations are **hard-scoped to `/AgentInk`** (configurable, root `/` is rejected).
- No destructive `delete` or `purge` commands are exposed to agents.
- Device token is stored outside repositories at `~/.config/agentink/token` with `0600` permissions (or supplied via `AGENTINK_TOKEN`).

### 3. Pluggable Transports

| Transport | Status | Best For |
| :--- | :--- | :--- |
| **reMarkable Cloud** | v0.1 | Wireless, frictionless Paper Pro / RM2 / Pure workflow |
| **Local Folder** | v0.1 | Dropbox / iCloud / Drive sync (iPad, Boox, Supernote, Print) |
| **reMarkable USB** | v0.2 | 100% local, zero-cloud privacy mode |

## Open Questions for Your Redlines

1. **Margin style:** Do you prefer this **30% right-hand Cornell margin** on every page, or a wider text column with alternating blank note pages?
2. **Packaging priority for open source:** After the CLI works smoothly, should we build the **MCP Server** first, or an **Agent Skill (`SKILL.md`)** for OpenCode / Claude Code first (or ship both together)?
3. **Color coding on Paper Pro:** Would you like different callout colors for **Open Questions** (amber/red) vs. **Assumptions** (blue), or keep the layout ultra-minimal?
4. **Auto-diff / confirmation:** When an agent pulls your notes back, should it always summarize your handwritten feedback in chat and wait for confirmation before editing code?

---

*Write any extra architecture thoughts or sketch a layout tweak on the blank dotted page next.*
