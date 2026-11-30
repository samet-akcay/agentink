import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { marked } from "marked";
import { resolveColorEnabled, type ColorMode, type LayoutKind } from "../config.js";
import type { DeviceProfile } from "../devices.js";

const require = createRequire(import.meta.url);

export interface PacketRenderOptions {
  markdown: string;
  title?: string;
  sourceFile?: string;
  device: DeviceProfile;
  layout: LayoutKind;
  colorMode?: ColorMode;
  appendSketchPage: boolean;
  date?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function extractTitle(markdown: string, fallback: string): { title: string; bodyMarkdown: string } {
  const match = markdown.match(/^\s*#\s+(.+?)\s*(?:\r?\n|$)/);
  if (!match) {
    return { title: fallback, bodyMarkdown: markdown };
  }
  const title = match[1].trim();
  const bodyMarkdown = markdown.slice(match[0].length);
  return { title, bodyMarkdown };
}

function resolveMermaidScriptTag(): string {
  try {
    const mermaidPkgPath = require.resolve("mermaid/package.json");
    const mermaidMinPath = path.join(path.dirname(mermaidPkgPath), "dist", "mermaid.min.js");
    if (fs.existsSync(mermaidMinPath)) {
      return `<script src="file://${mermaidMinPath}"></script>`;
    }
  } catch {
    // Fall back gracefully if mermaid isn't resolvable
  }
  return "";
}

type CalloutKind = "question" | "assumption" | "risk" | "decision";

const CALLOUT_META: Record<CalloutKind, { label: string; glyph: string }> = {
  question: { label: "Open Question", glyph: "?" },
  assumption: { label: "Assumption", glyph: "i" },
  risk: { label: "Risk / Warning", glyph: "!" },
  decision: { label: "Decision", glyph: "✓" },
};

function parseCalloutKind(rawTag: string): CalloutKind | null {
  const tag = rawTag.toUpperCase();
  if (tag === "QUESTION") return "question";
  if (tag === "ASSUMPTION" || tag === "NOTE") return "assumption";
  if (tag === "RISK" || tag === "WARNING" || tag === "CAUTION") return "risk";
  if (tag === "DECISION" || tag === "TIP") return "decision";
  return null;
}

/**
 * Convert Markdown to HTML with:
 * - Auto-numbered §1, §2... h2 headings for effortless margin cross-referencing
 * - Mermaid fenced code blocks converted to <div class="mermaid">
 * - Semantic callouts (> [!QUESTION], > [!ASSUMPTION], > [!RISK], > [!DECISION])
 */
function renderMarkdownBody(markdown: string): { html: string; hasMermaid: boolean } {
  let sectionIndex = 0;
  let hasMermaid = false;

  const renderer = new marked.Renderer();

  renderer.heading = function ({ tokens, depth }) {
    const text = this.parser.parseInline(tokens);
    if (depth === 2) {
      sectionIndex += 1;
      return `<h2 class="section-heading"><span class="section-num">§${sectionIndex}</span> ${text}</h2>\n`;
    }
    return `<h${depth}>${text}</h${depth}>\n`;
  };

  renderer.code = function ({ text, lang }) {
    const language = (lang ?? "").trim().toLowerCase();
    if (language === "mermaid") {
      hasMermaid = true;
      return `<div class="diagram-block"><div class="mermaid">${escapeHtml(text)}</div></div>\n`;
    }
    const label = language ? `<div class="code-lang">${escapeHtml(language)}</div>` : "";
    return `<div class="code-wrap">${label}<pre><code>${escapeHtml(text)}</code></pre></div>\n`;
  };

  renderer.blockquote = function ({ tokens }) {
    const body = this.parser.parse(tokens);
    const match = body.match(/^\s*<p>\s*\[!([A-Za-z]+)\]\s*(?:<br\s*\/?>|\r?\n)?\s*/);
    if (match) {
      const kind = parseCalloutKind(match[1]);
      if (kind) {
        const meta = CALLOUT_META[kind];
        const strippedBody = body.replace(match[0], "<p>");
        return (
          `<aside class="callout callout-${kind}">` +
          `<div class="callout-title"><span class="callout-glyph">[${meta.glyph}]</span> ${meta.label}</div>` +
          `<div class="callout-body">${strippedBody}</div>` +
          `</aside>\n`
        );
      }
    }
    return `<blockquote>${body}</blockquote>\n`;
  };

  const html = marked.parse(markdown, { renderer, gfm: true, breaks: false }) as string;
  return { html, hasMermaid };
}

export function buildReviewPacketHtml(options: PacketRenderOptions): {
  html: string;
  title: string;
} {
  const fallbackTitle = options.sourceFile
    ? path.basename(options.sourceFile, path.extname(options.sourceFile))
    : "Design Review";

  const extracted = extractTitle(options.markdown, fallbackTitle);
  const title = options.title?.trim() || extracted.title;
  const { html: bodyHtml, hasMermaid } = renderMarkdownBody(extracted.bodyMarkdown);

  const dateLabel =
    options.date ??
    new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });

  const { widthPt, heightPt } = options.device;
  const color = resolveColorEnabled(options.colorMode ?? "auto", options.device.color);
  const isCornell = options.layout === "cornell" && widthPt >= 400;

  // Paper Pro muted e-ink palette vs crisp monochrome for RM2/Paper Pure or --mono
  const accent = color ? "#1d4e89" : "#111111";
  const accentSoft = color ? "#eef4fa" : "#f4f4f4";
  const calloutBorder = color ? "#2b6cb0" : "#333333";
  const badgeBg = color ? "#e8eff7" : "#efefef";
  const dotColor = color ? "#c5ced8" : "#cccccc";

  // Semantic callout palettes (color vs crisp monochrome patterns)
  const calloutPalette = color
    ? {
        question: { border: "#b45309", bg: "#fef7ec", title: "#92400e", style: "solid" },
        assumption: { border: "#1d4e89", bg: "#eef4fa", title: "#1d4e89", style: "solid" },
        risk: { border: "#991b1b", bg: "#fdf2f2", title: "#991b1b", style: "solid" },
        decision: { border: "#166534", bg: "#eef8f1", title: "#166534", style: "solid" },
      }
    : {
        question: { border: "#111111", bg: "#f6f6f6", title: "#111111", style: "dashed" },
        assumption: { border: "#333333", bg: "#f6f6f6", title: "#222222", style: "solid" },
        risk: { border: "#111111", bg: "#f0f0f0", title: "#111111", style: "double" },
        decision: { border: "#222222", bg: "#f8f8f8", title: "#111111", style: "solid" },
      };

  // Geometry tuned to panel size
  const pagePadTop = 26;
  const pagePadBottom = 28;
  const pagePadLeft = 24;
  const pagePadRight = 22;
  const sketchHeightPt = Math.max(240, heightPt - pagePadTop - pagePadBottom - 16);
  const marginRailWidthPct = isCornell ? 30 : 0;
  const contentWidthPct = isCornell ? 67 : 100;

  const mermaidScript = hasMermaid ? resolveMermaidScriptTag() : "";
  const mermaidInit =
    hasMermaid && mermaidScript
      ? `
    <script>
      if (window.mermaid) {
        mermaid.initialize({
          startOnLoad: true,
          theme: "base",
          securityLevel: "loose",
          themeVariables: {
            fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif",
            fontSize: "12px",
            primaryColor: "${color ? "#eef4fa" : "#f5f5f5"}",
            primaryTextColor: "#111111",
            primaryBorderColor: "${accent}",
            lineColor: "#222222",
            secondaryColor: "${color ? "#f7f3e8" : "#eeeeee"}",
            tertiaryColor: "#ffffff"
          },
          flowchart: { useMaxWidth: true, htmlLabels: true, curve: "basis" }
        });
      }
    </script>`
      : "";

  const cornellRailHtml = isCornell
    ? `
  <div class="cornell-rail" aria-hidden="true">
    <div class="cornell-label">NOTES &amp; REDLINES</div>
  </div>`
    : "";

  const sketchPageHtml = options.appendSketchPage
    ? `
  <section class="sketch-page">
    <div class="sketch-header">
      <span class="sketch-title">Sketches &amp; Overall Feedback</span>
      <span class="sketch-hint">${escapeHtml(title)} · draw diagrams, open questions, or next steps</span>
    </div>
    <div class="sketch-canvas"></div>
  </section>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: ${widthPt}pt ${heightPt}pt;
      margin: ${pagePadTop}pt ${pagePadRight}pt ${pagePadBottom}pt ${pagePadLeft}pt;
    }

    * {
      box-sizing: border-box;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #111111;
      font-family: "Charter", "Georgia", "Iowan Old Style", serif;
      font-size: 10.5pt;
      line-height: 1.52;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    /* Repeating Cornell right-hand annotation column across every printed page */
    .cornell-rail {
      position: fixed;
      top: 0;
      right: 0;
      bottom: 16pt;
      width: ${marginRailWidthPct}%;
      border-left: 0.75pt solid #b8c2cc;
      background-image: radial-gradient(${color ? "#aeb9c7" : "#bbbbbb"} 0.85pt, transparent 0.85pt);
      background-size: 14pt 14pt;
      background-position: 7pt 22pt;
      z-index: 1;
      pointer-events: none;
    }

    .cornell-label {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 6.5pt;
      font-weight: 600;
      letter-spacing: 0.12em;
      color: #6b7280;
      padding: 2pt 0 4pt 8pt;
      background: #ffffff;
      border-bottom: 0.5pt solid #e5e7eb;
    }

    .packet-content {
      width: ${contentWidthPct}%;
      position: relative;
      z-index: 2;
    }

    /* Header block */
    .packet-header {
      border-bottom: 1.5pt solid ${accent};
      padding-bottom: 10pt;
      margin-bottom: 14pt;
    }

    .packet-kicker {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 7pt;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: ${accent};
      margin-bottom: 4pt;
    }

    .packet-title {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 17pt;
      font-weight: 700;
      line-height: 1.2;
      color: #0d1117;
      margin: 0 0 6pt 0;
    }

    .packet-meta {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 7.5pt;
      color: #4b5563;
      display: flex;
      flex-wrap: wrap;
      gap: 10pt;
      margin-bottom: 10pt;
    }

    .decision-bar {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 8pt;
      font-weight: 500;
      background: ${accentSoft};
      border: 0.75pt solid ${calloutBorder};
      border-radius: 3pt;
      padding: 6pt 8pt;
      display: flex;
      flex-wrap: wrap;
      gap: 12pt;
      align-items: center;
      color: #111111;
    }

    .decision-bar strong {
      font-size: 7pt;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: ${accent};
    }

    .checkbox-item {
      display: inline-flex;
      align-items: center;
      gap: 4pt;
    }

    .checkbox-box {
      display: inline-block;
      width: 9pt;
      height: 9pt;
      border: 1pt solid #111111;
      border-radius: 1.5pt;
      background: #ffffff;
    }

    /* Typography */
    h2.section-heading {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 12pt;
      font-weight: 700;
      color: #0d1117;
      margin: 16pt 0 6pt 0;
      padding-bottom: 3pt;
      border-bottom: 0.6pt solid #d1d5db;
      break-after: avoid;
      page-break-after: avoid;
    }

    .section-num {
      display: inline-block;
      font-size: 9pt;
      font-weight: 700;
      color: ${accent};
      background: ${badgeBg};
      padding: 0.5pt 4pt;
      border-radius: 2pt;
      margin-right: 4pt;
      vertical-align: 0.5pt;
    }

    h3 {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 10.2pt;
      font-weight: 700;
      color: #1f2937;
      margin: 11pt 0 4pt 0;
      break-after: avoid;
      page-break-after: avoid;
    }

    h4 {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 9.5pt;
      font-weight: 600;
      color: #374151;
      margin: 8pt 0 3pt 0;
      break-after: avoid;
    }

    p {
      margin: 0 0 8pt 0;
      orphans: 3;
      widows: 3;
    }

    ul, ol {
      margin: 0 0 9pt 0;
      padding-left: 16pt;
    }

    li {
      margin-bottom: 3.5pt;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    blockquote {
      margin: 8pt 0 10pt 0;
      padding: 6pt 10pt;
      border-left: 2.5pt solid ${calloutBorder};
      background: ${accentSoft};
      color: #1f2937;
      font-size: 9.8pt;
      break-inside: avoid;
    }

    blockquote p:last-child {
      margin-bottom: 0;
    }

    .callout {
      margin: 9pt 0 11pt 0;
      padding: 6pt 9pt;
      border-radius: 2.5pt;
      font-size: 9.6pt;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .callout-title {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 7.4pt;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      margin-bottom: 3pt;
    }

    .callout-glyph {
      font-family: "SF Mono", "Menlo", monospace;
      margin-right: 3pt;
    }

    .callout-body p:last-child {
      margin-bottom: 0;
    }

    .callout-question {
      border-left: 2.5pt ${calloutPalette.question.style} ${calloutPalette.question.border};
      background: ${calloutPalette.question.bg};
    }
    .callout-question .callout-title { color: ${calloutPalette.question.title}; }

    .callout-assumption {
      border-left: 2.5pt ${calloutPalette.assumption.style} ${calloutPalette.assumption.border};
      background: ${calloutPalette.assumption.bg};
    }
    .callout-assumption .callout-title { color: ${calloutPalette.assumption.title}; }

    .callout-risk {
      border-left: 3pt ${calloutPalette.risk.style} ${calloutPalette.risk.border};
      background: ${calloutPalette.risk.bg};
    }
    .callout-risk .callout-title { color: ${calloutPalette.risk.title}; }

    .callout-decision {
      border-left: 2.5pt ${calloutPalette.decision.style} ${calloutPalette.decision.border};
      background: ${calloutPalette.decision.bg};
    }
    .callout-decision .callout-title { color: ${calloutPalette.decision.title}; }

    code {
      font-family: "SF Mono", "Menlo", "JetBrains Mono", monospace;
      font-size: 8.6pt;
      background: #f3f4f6;
      padding: 0.5pt 3pt;
      border-radius: 2pt;
    }

    .code-wrap {
      margin: 8pt 0 10pt 0;
      border: 0.6pt solid #d1d5db;
      border-left: 2pt solid ${accent};
      border-radius: 2pt;
      background: #f9fafb;
      break-inside: avoid;
    }

    .code-lang {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 6.5pt;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #6b7280;
      padding: 2pt 6pt;
      border-bottom: 0.5pt solid #e5e7eb;
    }

    pre {
      margin: 0;
      padding: 6pt 8pt;
      white-space: pre-wrap;
      word-break: break-word;
      overflow-wrap: anywhere;
    }

    pre code {
      background: none;
      padding: 0;
      font-size: 8pt;
      line-height: 1.42;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      margin: 8pt 0 10pt 0;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 8.3pt;
      line-height: 1.38;
      break-inside: avoid;
    }

    th, td {
      border: 0.5pt solid #cbd5e1;
      padding: 4pt 6pt;
      text-align: left;
      vertical-align: top;
    }

    th {
      background: ${accentSoft};
      font-weight: 700;
      color: #0d1117;
    }

    hr {
      border: 0;
      border-top: 0.75pt solid #d1d5db;
      margin: 12pt 0;
    }

    .diagram-block {
      margin: 10pt 0 12pt 0;
      padding: 8pt;
      border: 0.6pt solid #cbd5e1;
      border-radius: 3pt;
      background: #ffffff;
      break-inside: avoid;
      text-align: center;
    }

    .diagram-block svg {
      max-width: 100%;
      height: auto;
    }

    /* Full-width sketch page at the end */
    .sketch-page {
      page-break-before: always;
      break-before: page;
      break-inside: avoid;
      page-break-inside: avoid;
      position: relative;
      z-index: 5;
      background: #ffffff;
      width: 100%;
      height: ${sketchHeightPt}pt;
      max-height: ${sketchHeightPt}pt;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }

    .sketch-header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      border-bottom: 1pt solid ${accent};
      padding-bottom: 5pt;
      margin-bottom: 8pt;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
    }

    .sketch-title {
      font-size: 11pt;
      font-weight: 700;
      color: ${accent};
    }

    .sketch-hint {
      font-size: 7.5pt;
      color: #6b7280;
    }

    .sketch-canvas {
      flex: 1;
      background-image: radial-gradient(${dotColor} 0.75pt, transparent 0.75pt);
      background-size: 14pt 14pt;
      border: 0.5pt solid #e5e7eb;
      border-radius: 2pt;
    }
  </style>
  ${mermaidScript}
</head>
<body>
  ${cornellRailHtml}
  <main class="packet-content">
    <header class="packet-header">
      <div class="packet-kicker">AgentInk Review Packet</div>
      <h1 class="packet-title">${escapeHtml(title)}</h1>
      <div class="packet-meta">
        <span>Date: ${escapeHtml(dateLabel)}</span>
        <span>Device: ${escapeHtml(options.device.name)}</span>
        ${options.sourceFile ? `<span>Source: ${escapeHtml(path.basename(options.sourceFile))}</span>` : ""}
      </div>
      <div class="decision-bar">
        <strong>Verdict:</strong>
        <span class="checkbox-item"><span class="checkbox-box"></span> Approve</span>
        <span class="checkbox-item"><span class="checkbox-box"></span> Revise w/ notes</span>
        <span class="checkbox-item"><span class="checkbox-box"></span> Rethink</span>
      </div>
    </header>
    ${bodyHtml}
  </main>
  ${sketchPageHtml}
  ${mermaidInit}
</body>
</html>`;

  return { html, title };
}
