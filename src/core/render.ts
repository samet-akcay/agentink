import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  loadConfig,
  type AgentInkConfig,
  type ColorMode,
  type FontChoice,
  type LayoutKind,
  type MarginSize,
  type ThemeId,
} from "../config.js";
import { getDeviceProfile, type DeviceProfile } from "../devices.js";
import { parseMarkdownFrontmatter } from "../renderer/frontmatter.js";
import { rasterizePdfToPngs, renderHtmlToPdf } from "../renderer/pdf.js";
import {
  buildReviewPacketHtml,
  type ResolvedPacketStyle,
} from "../renderer/template.js";
import { getThemePreset, type HeaderStyle } from "../renderer/themes.js";

export interface PacketStyleInput {
  title?: string;
  subtitle?: string;
  author?: string;
  theme?: ThemeId | string;
  device?: string;
  layout?: LayoutKind | string;
  font?: FontChoice | string;
  fontSize?: number;
  margin?: MarginSize | string;
  colorMode?: ColorMode | string;
  header?: boolean | HeaderStyle;
  sectionNumbers?: boolean;
  pageNumbers?: boolean;
  sketchPage?: boolean;
  cssFile?: string;
  customCss?: string;
}

export interface RenderDocumentInput extends PacketStyleInput {
  markdown?: string;
  filePath?: string;
  sourceName?: string;
  outPath?: string;
  pngDir?: string;
  dpi?: number;
  writePdf?: boolean;
}

export interface RenderDocumentResult {
  title: string;
  docName: string;
  device: DeviceProfile;
  resolved: ResolvedPacketStyle;
  pdfBytes: Uint8Array;
  pdfPath?: string;
  bytes: number;
  pngPaths: string[];
}

export function sanitizeDocumentName(rawName: string): string {
  const clean = rawName.trim().replace(/[\/\\:*?"<>|]/g, "-").slice(0, 120);
  return clean || "AgentInk Document";
}

export function slugifyFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "agentink-document";
}

function validateEnum<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  label: string
): T | undefined {
  if (value === undefined) return undefined;
  if ((allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new Error(`Invalid ${label} "${value}". Use one of: ${allowed.join(", ")}.`);
}

export function renderMarkdownDocument(
  input: RenderDocumentInput,
  cfg: AgentInkConfig = loadConfig()
): Promise<RenderDocumentResult> {
  return renderMarkdownDocumentInternal(input, cfg);
}

async function renderMarkdownDocumentInternal(
  input: RenderDocumentInput,
  cfg: AgentInkConfig
): Promise<RenderDocumentResult> {
  let markdown = input.markdown;
  let sourceFile = input.sourceName;

  if (input.filePath) {
    const resolvedInput = path.resolve(input.filePath);
    if (!fs.existsSync(resolvedInput)) {
      throw new Error(`Input file not found: ${resolvedInput}`);
    }
    markdown = fs.readFileSync(resolvedInput, "utf8");
    sourceFile = resolvedInput;
  }

  if (markdown === undefined) {
    throw new Error("Provide either `markdown` or `filePath`.");
  }

  const { frontmatter } = parseMarkdownFrontmatter(markdown);

  const device = getDeviceProfile(input.device ?? frontmatter.device ?? cfg.device);
  const themeId = getThemePreset(
    (input.theme ?? frontmatter.theme ?? cfg.theme) as string
  ).id;

  const layout =
    validateEnum(input.layout, ["cornell", "clean"], "layout") ??
    frontmatter.layout ??
    (cfg.layout === "auto" ? undefined : cfg.layout);

  const font =
    validateEnum(input.font, ["serif", "sans", "mono"], "font") ??
    frontmatter.font ??
    (cfg.font === "auto" ? undefined : cfg.font);

  const margin =
    validateEnum(input.margin, ["compact", "normal", "wide"], "margin") ??
    frontmatter.margin ??
    (cfg.margin === "auto" ? undefined : cfg.margin);

  const colorMode =
    validateEnum(input.colorMode, ["auto", "color", "mono"], "color mode") ??
    frontmatter.colorMode ??
    cfg.colorMode;

  const fontSizePt = input.fontSize ?? frontmatter.fontSize ?? cfg.fontSize;

  const appendSketchPage =
    input.sketchPage ??
    frontmatter.sketchPage ??
    (cfg.appendSketchPage === "auto" ? undefined : cfg.appendSketchPage);

  let customCss = input.customCss;
  if (input.cssFile) {
    const resolvedCss = path.resolve(input.cssFile);
    if (!fs.existsSync(resolvedCss)) {
      throw new Error(`Custom CSS file not found: ${resolvedCss}`);
    }
    const fileCss = fs.readFileSync(resolvedCss, "utf8");
    customCss = customCss ? `${customCss}\n${fileCss}` : fileCss;
  }

  const { html, title, resolved } = buildReviewPacketHtml({
    markdown,
    title: input.title,
    subtitle: input.subtitle,
    author: input.author,
    sourceFile,
    device,
    theme: themeId,
    layout,
    font,
    fontSizePt,
    margin,
    colorMode,
    header: input.header,
    sectionNumbers: input.sectionNumbers,
    pageNumbers: input.pageNumbers,
    appendSketchPage,
    customCss,
  });

  const pdfBytes = await renderHtmlToPdf(html);
  const docName = sanitizeDocumentName(
    title || (sourceFile ? path.basename(sourceFile, path.extname(sourceFile)) : "AgentInk Document")
  );

  let pdfPath: string | undefined;
  if (input.outPath || input.writePdf) {
    const defaultOut = sourceFile
      ? path.join(
          path.dirname(sourceFile),
          `${path.basename(sourceFile, path.extname(sourceFile))}.review.pdf`
        )
      : path.resolve(process.cwd(), `${slugifyFilename(docName)}.pdf`);
    pdfPath = path.resolve(input.outPath ?? defaultOut);
    fs.mkdirSync(path.dirname(pdfPath), { recursive: true });
    fs.writeFileSync(pdfPath, pdfBytes);
  }

  let pngPaths: string[] = [];
  if (input.pngDir) {
    const targetPngDir = path.resolve(input.pngDir);
    if (pdfPath) {
      pngPaths = await rasterizePdfToPngs(pdfPath, targetPngDir, {
        prefix: path.basename(pdfPath, ".pdf"),
        dpi: input.dpi ?? 150,
      });
    } else {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-png-"));
      try {
        const tmpPdf = path.join(tmpDir, `${slugifyFilename(docName)}.pdf`);
        fs.writeFileSync(tmpPdf, pdfBytes);
        pngPaths = await rasterizePdfToPngs(tmpPdf, targetPngDir, {
          prefix: slugifyFilename(docName),
          dpi: input.dpi ?? 150,
        });
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  }

  return {
    title,
    docName,
    device,
    resolved,
    pdfBytes,
    pdfPath,
    bytes: pdfBytes.byteLength,
    pngPaths,
  };
}
