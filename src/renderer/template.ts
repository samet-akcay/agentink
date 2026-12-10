import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { marked } from "marked";
import {
  resolveColorEnabled,
  type ColorMode,
  type FontChoice,
  type LayoutKind,
  type MarginSize,
  type ThemeId,
} from "../config.js";
import type { DeviceProfile } from "../devices.js";
import { parseMarkdownFrontmatter } from "./frontmatter.js";
import { getThemePreset, type HeaderStyle } from "./themes.js";

const require = createRequire(import.meta.url);

export interface ResolvedPacketStyle {
  theme: ThemeId;
  layout: LayoutKind;
  font: FontChoice;
  fontSizePt: number;
  lineHeight: number;
  margin: MarginSize;
  colorEnabled: boolean;
  header: HeaderStyle;
  sectionNumbers: boolean;
  pageNumbers: boolean;
  appendSketchPage: boolean;
}

export interface PacketRenderOptions {
  markdown: string;
  title?: string;
  subtitle?: string;
  author?: string;
  sourceFile?: string;
  device: DeviceProfile;
  theme?: ThemeId;
  layout?: LayoutKind;
  font?: FontChoice;
  fontSizePt?: number;
  margin?: MarginSize;
  colorMode?: ColorMode;
  header?: boolean | HeaderStyle;
  sectionNumbers?: boolean;
  pageNumbers?: boolean;
  appendSketchPage?: boolean;
  customCss?: string;
  date?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function extractTitle(markdown: string, fallback: string): {
  title: string;
  hasH1: boolean;
  bodyMarkdown: string;
} {
  const match = markdown.match(/^\s*#\s+(.+?)\s*(?:\r?\n|$)/);
  if (!match) {
    return { title: fallback, hasH1: false, bodyMarkdown: markdown };
  }
  const title = match[1].trim();
  const bodyMarkdown = markdown.slice(match[0].length);
  return { title, hasH1: true, bodyMarkdown };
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
 * - Optional auto-numbered §1, §2... h2 headings for effortless margin cross-referencing
 * - Mermaid fenced code blocks converted to <div class="mermaid">
 * - Semantic callouts (> [!QUESTION], > [!ASSUMPTION], > [!RISK], > [!DECISION])
 */
function renderMarkdownBody(
  markdown: string,
  opts: { sectionNumbers: boolean }
): { html: string; hasMermaid: boolean } {
  let sectionIndex = 0;
  let hasMermaid = false;

  const renderer = new marked.Renderer();

  renderer.heading = function ({ tokens, depth }) {
    const text = this.parser.parseInline(tokens);
    if (depth === 2 && opts.sectionNumbers) {
      sectionIndex += 1;
      return `<h2 class="section-heading"><span class="section-num">§${sectionIndex}</span> ${text}</h2>\n`;
    }
    if (depth === 2) {
      return `<h2 class="section-heading">${text}</h2>\n`;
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

function resolveFontStacks(font: FontChoice, theme: ThemeId): {
  bodyFamily: string;
  headingFamily: string;
} {
  const sans = `-apple-system, BlinkMacSystemFont, "Inter", "Helvetica Neue", sans-serif`;
  const serif = `"Charter", "Iowan Old Style", "Georgia", serif`;
  const editorialSerif = `"Iowan Old Style", "Palatino", "Charter", "Georgia", serif`;
  const mono = `"SF Mono", "Menlo", "JetBrains Mono", monospace`;

  if (font === "mono") {
    return { bodyFamily: mono, headingFamily: mono };
  }
  if (font === "sans") {
    return { bodyFamily: sans, headingFamily: sans };
  }
  if (theme === "editorial") {
    return { bodyFamily: editorialSerif, headingFamily: editorialSerif };
  }
  return { bodyFamily: serif, headingFamily: sans };
}

function resolveMargins(
  margin: MarginSize,
  widthPt: number,
  pageNumbers: boolean
): { top: number; bottom: number; left: number; right: number } {
  const base =
    widthPt < 400
      ? margin === "compact"
        ? { top: 14, bottom: 16, left: 14, right: 14 }
        : margin === "wide"
          ? { top: 24, bottom: 26, left: 22, right: 22 }
          : { top: 18, bottom: 20, left: 16, right: 16 }
      : margin === "compact"
        ? { top: 20, bottom: 22, left: 18, right: 16 }
        : margin === "wide"
          ? { top: 38, bottom: 38, left: 40, right: 40 }
          : { top: 26, bottom: 28, left: 24, right: 22 };

  if (pageNumbers) {
    base.bottom = Math.max(base.bottom, widthPt < 400 ? 24 : 32);
  }
  return base;
}

function resolveHeaderStyle(
  requested: boolean | HeaderStyle | undefined,
  themeDefault: HeaderStyle
): HeaderStyle {
  if (requested === undefined) return themeDefault;
  if (requested === false) return "none";
  if (requested === true) return themeDefault === "none" ? "compact" : themeDefault;
  return requested;
}

export function buildReviewPacketHtml(options: PacketRenderOptions): {
  html: string;
  title: string;
  resolved: ResolvedPacketStyle;
} {
  const { frontmatter, body: rawBody } = parseMarkdownFrontmatter(options.markdown);
  const preset = getThemePreset(options.theme ?? frontmatter.theme ?? "review");

  const fallbackTitle = options.sourceFile
    ? path.basename(options.sourceFile, path.extname(options.sourceFile))
    : "Design Review";

  const extracted = extractTitle(rawBody, fallbackTitle);
  const title = options.title?.trim() || frontmatter.title?.trim() || extracted.title;
  const subtitle = options.subtitle?.trim() || frontmatter.subtitle?.trim();
  const author = options.author?.trim() || frontmatter.author?.trim();

  const resolvedLayout: LayoutKind = options.layout ?? frontmatter.layout ?? preset.layout;
  const resolvedFont: FontChoice = options.font ?? frontmatter.font ?? preset.font;
  const resolvedFontSize = options.fontSizePt ?? frontmatter.fontSize ?? preset.fontSizePt;
  const resolvedMargin: MarginSize = options.margin ?? frontmatter.margin ?? preset.margin;
  const resolvedColorMode: ColorMode = options.colorMode ?? frontmatter.colorMode ?? "auto";
  const color = resolveColorEnabled(resolvedColorMode, options.device.color);
  const resolvedHeader = resolveHeaderStyle(
    options.header !== undefined ? options.header : frontmatter.header,
    preset.header
  );
  const resolvedSectionNumbers =
    options.sectionNumbers ?? frontmatter.sectionNumbers ?? preset.sectionNumbers;
  const resolvedPageNumbers =
    options.pageNumbers ?? frontmatter.pageNumbers ?? preset.pageNumbers;
  const resolvedSketchPage =
    options.appendSketchPage ?? frontmatter.sketchPage ?? preset.sketchPage;

  // When header is "none" (e.g. minimal theme), keep natural Markdown # H1 flow unless overridden
  const bodyInput =
    resolvedHeader === "none"
      ? extracted.hasH1
        ? options.title || frontmatter.title
          ? `# ${title}\n\n${extracted.bodyMarkdown}`
          : rawBody
        : options.title || frontmatter.title
          ? `# ${title}\n\n${rawBody}`
          : rawBody
      : extracted.bodyMarkdown;

  const { html: bodyHtml, hasMermaid } = renderMarkdownBody(bodyInput, {
    sectionNumbers: resolvedSectionNumbers,
  });

  const dateLabel =
    options.date ??
    frontmatter.date ??
    new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });

  const { widthPt, heightPt } = options.device;
  const isCornell = resolvedLayout === "cornell" && widthPt >= 400;
  const { bodyFamily, headingFamily } = resolveFontStacks(resolvedFont, preset.id);
  const pad = resolveMargins(resolvedMargin, widthPt, resolvedPageNumbers);

  // Paper Pro muted e-ink palette vs crisp monochrome for RM2/Paper Pure or --mono
  const accent = color ? "#1d4e89" : "#111111";
  const accentSoft = color ? "#eef4fa" : "#f4f4f4";
  const calloutBorder = color ? "#2b6cb0" : "#333333";
  const badgeBg = color ? "#e8eff7" : "#efefef";
  const dotColor = color ? "#c5ced8" : "#cccccc";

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

  const sketchHeightPt = Math.max(240, heightPt - pad.top - pad.bottom - 16);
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

  let headerHtml = "";
  if (resolvedHeader === "review") {
    headerHtml = `
    <header class="packet-header">
      <div class="packet-kicker">AgentInk Review Packet</div>
      <h1 class="packet-title">${escapeHtml(title)}</h1>
      ${subtitle ? `<div class="packet-subtitle">${escapeHtml(subtitle)}</div>` : ""}
      <div class="packet-meta">
        <span>Date: ${escapeHtml(dateLabel)}</span>
        ${author ? `<span>Author: ${escapeHtml(author)}</span>` : ""}
        <span>Device: ${escapeHtml(options.device.name)}</span>
        ${options.sourceFile ? `<span>Source: ${escapeHtml(path.basename(options.sourceFile))}</span>` : ""}
      </div>
      <div class="decision-bar">
        <strong>Verdict:</strong>
        <span class="checkbox-item"><span class="checkbox-box"></span> Approve</span>
        <span class="checkbox-item"><span class="checkbox-box"></span> Revise w/ notes</span>
        <span class="checkbox-item"><span class="checkbox-box"></span> Rethink</span>
      </div>
    </header>`;
  } else if (resolvedHeader === "compact") {
    headerHtml = `
    <header class="packet-header packet-header-compact">
      <div class="packet-kicker">Technical Specification</div>
      <h1 class="packet-title">${escapeHtml(title)}</h1>
      ${subtitle ? `<div class="packet-subtitle">${escapeHtml(subtitle)}</div>` : ""}
      <div class="packet-meta">
        <span>Date: ${escapeHtml(dateLabel)}</span>
        ${author ? `<span>Author: ${escapeHtml(author)}</span>` : ""}
        <span>Device: ${escapeHtml(options.device.name)}</span>
        ${options.sourceFile ? `<span>Source: ${escapeHtml(path.basename(options.sourceFile))}</span>` : ""}
      </div>
    </header>`;
  } else if (resolvedHeader === "minimal") {
    const editorialMeta = [author, dateLabel]
      .filter((v): v is string => Boolean(v))
      .map(escapeHtml)
      .join(" · ");
    headerHtml = `
    <header class="editorial-header">
      <h1 class="editorial-title">${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="editorial-subtitle">${escapeHtml(subtitle)}</p>` : ""}
      ${editorialMeta ? `<div class="editorial-meta">${editorialMeta}</div>` : ""}
    </header>`;
  }

  const sketchPageHtml = resolvedSketchPage
    ? `
  <section class="sketch-page">
    <div class="sketch-header">
      <span class="sketch-title">Sketches &amp; Overall Feedback</span>
      <span class="sketch-hint">${escapeHtml(title)} · draw diagrams, open questions, or next steps</span>
    </div>
    <div class="sketch-canvas"></div>
  </section>`
    : "";

  const pageNumberCss = resolvedPageNumbers
    ? `
      @bottom-right {
        content: counter(page) " / " counter(pages);
        font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
        font-size: 7.5pt;
        color: #6b7280;
        vertical-align: top;
        padding-top: 6pt;
      }`
    : "";

  const safeCustomCss = options.customCss
    ? `\n  <style>\n    /* User custom stylesheet */\n    ${options.customCss.replace(/<\/style/gi, "<\\/style")}\n  </style>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: ${widthPt}pt ${heightPt}pt;
      margin: ${pad.top}pt ${pad.right}pt ${pad.bottom}pt ${pad.left}pt;${pageNumberCss}
    }

    * {
      box-sizing: border-box;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #111111;
      font-family: ${bodyFamily};
      font-size: ${resolvedFontSize}pt;
      line-height: ${preset.lineHeight};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    /* Repeating Cornell right-hand annotation column across every printed page */
    .cornell-rail {
      position: fixed;
      top: 0;
      right: 0;
      bottom: ${resolvedPageNumbers ? "18pt" : "16pt"};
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

    /* Review & compact header blocks */
    .packet-header {
      border-bottom: 1.5pt solid ${accent};
      padding-bottom: 10pt;
      margin-bottom: 14pt;
    }

    .packet-header-compact {
      padding-bottom: 6pt;
      margin-bottom: 12pt;
    }

    .packet-header-compact .packet-meta {
      margin-bottom: 0;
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
      font-family: ${headingFamily};
      font-size: 17pt;
      font-weight: 700;
      line-height: 1.2;
      color: #0d1117;
      margin: 0 0 6pt 0;
    }

    .packet-subtitle {
      font-family: ${bodyFamily};
      font-size: 10pt;
      color: #4b5563;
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

    /* Editorial header */
    .editorial-header {
      margin-bottom: 18pt;
      padding-bottom: 10pt;
      border-bottom: 0.75pt solid #d1d5db;
    }

    .editorial-title {
      font-family: ${headingFamily};
      font-size: 19pt;
      font-weight: 700;
      line-height: 1.18;
      color: #0d1117;
      margin: 0 0 6pt 0;
    }

    .editorial-subtitle {
      font-family: ${bodyFamily};
      font-size: 10.8pt;
      font-style: italic;
      color: #4b5563;
      margin: 0 0 8pt 0;
    }

    .editorial-meta {
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
      font-size: 8pt;
      color: #6b7280;
      letter-spacing: 0.02em;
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
    h1 {
      font-family: ${headingFamily};
      font-size: 16pt;
      font-weight: 700;
      line-height: 1.22;
      color: #0d1117;
      margin: 0 0 10pt 0;
    }

    h2, h2.section-heading {
      font-family: ${headingFamily};
      font-size: 12pt;
      font-weight: 700;
      color: #0d1117;
      margin: 16pt 0 6pt 0;
      padding-bottom: 3pt;
      border-bottom: 0.6pt solid #d1d5db;
      break-after: avoid;
      page-break-after: avoid;
    }

    .theme-editorial h2.section-heading {
      border-bottom: none;
      font-size: 12.5pt;
      margin-top: 18pt;
    }

    .section-num {
      display: inline-block;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif;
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
      font-family: ${headingFamily};
      font-size: 10.2pt;
      font-weight: 700;
      color: #1f2937;
      margin: 11pt 0 4pt 0;
      break-after: avoid;
      page-break-after: avoid;
    }

    h4 {
      font-family: ${headingFamily};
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

    img {
      max-width: 100%;
      height: auto;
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
  ${mermaidScript}${safeCustomCss}
</head>
<body class="theme-${preset.id}">
  ${cornellRailHtml}
  <main class="packet-content">
    ${headerHtml}
    ${bodyHtml}
  </main>
  ${sketchPageHtml}
  ${mermaidInit}
</body>
</html>`;

  return {
    html,
    title,
    resolved: {
      theme: preset.id,
      layout: resolvedLayout,
      font: resolvedFont,
      fontSizePt: resolvedFontSize,
      lineHeight: preset.lineHeight,
      margin: resolvedMargin,
      colorEnabled: color,
      header: resolvedHeader,
      sectionNumbers: resolvedSectionNumbers,
      pageNumbers: resolvedPageNumbers,
      appendSketchPage: resolvedSketchPage,
    },
  };
}
