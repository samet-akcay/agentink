import {
  PDFDocument,
  PDFPage,
  LineCapStyle,
  LineJoinStyle,
  rgb,
  type RGB,
} from "pdf-lib";
import {
  rmBrushes,
  rmColors,
  type Content,
  type Highlight,
  type RmBrushCode,
  type RmColorCode,
  type RmPage,
  type RmScene,
  type RmSceneItem,
  type RmSceneLayer,
  type RmV6Line,
} from "rmapi-js";

/**
 * Calibrated ink-to-PDF density for reMarkable firmware 3.x (v6).
 * reMarkable maps PDF pages into centered ink coordinates at ~227 DPI
 * (x centered at 0, y=0 at top of page).
 */
const RM_V6_INK_DPI = 227;
const RM_V6_PT_PER_UNIT = 72 / RM_V6_INK_DPI;

/** Legacy v3/v5 canvas dimensions (top-left origin) */
const RM_V5_WIDTH = 1404;
const RM_V5_HEIGHT = 1872;

export interface ExtractedHighlight {
  page: number;
  text: string;
  color?: string;
}

export interface CompositeResult {
  annotatedPdfBytes: Uint8Array;
  annotatedPageCount: number;
  totalPageCount: number;
  highlights: ExtractedHighlight[];
}

interface ResolvedStrokeStyle {
  color: RGB;
  opacity: number;
  widthMultiplier: number;
  skip: boolean;
}

const PALETTE_RGB: Record<string, RGB> = {
  black: rgb(0.08, 0.08, 0.1),
  gray: rgb(0.45, 0.47, 0.5),
  white: rgb(1, 1, 1),
  yellow: rgb(0.95, 0.82, 0.15),
  green: rgb(0.16, 0.56, 0.3),
  pink: rgb(0.88, 0.35, 0.55),
  blue: rgb(0.12, 0.36, 0.78),
  red: rgb(0.8, 0.16, 0.16),
  grayOverlap: rgb(0.55, 0.55, 0.58),
  cyan: rgb(0.06, 0.58, 0.72),
  magenta: rgb(0.74, 0.16, 0.56),
};

const HIGHLIGHT_COLOR_RGB: Record<number, { color: RGB; name: string }> = {
  1: { color: rgb(0.98, 0.88, 0.25), name: "yellow" },
  3: { color: rgb(0.98, 0.88, 0.25), name: "yellow" },
  4: { color: rgb(0.55, 0.88, 0.55), name: "green" },
  5: { color: rgb(0.98, 0.62, 0.76), name: "pink" },
  6: { color: rgb(0.55, 0.76, 0.98), name: "blue" },
  7: { color: rgb(0.96, 0.54, 0.5), name: "red" },
  8: { color: rgb(0.75, 0.75, 0.78), name: "gray" },
};

function unpackRgba(packed: number): { color: RGB; alpha: number } {
  // Stored as 0xAARRGGBB (little-endian BGRA)
  const a = ((packed >>> 24) & 0xff) / 255;
  const r = ((packed >>> 16) & 0xff) / 255;
  const g = ((packed >>> 8) & 0xff) / 255;
  const b = (packed & 0xff) / 255;
  return { color: rgb(r, g, b), alpha: a > 0 ? a : 0.35 };
}

function resolveStrokeStyle(
  brushCode: RmBrushCode,
  colorCode: RmColorCode,
  colorRgba?: number
): ResolvedStrokeStyle {
  const brushName = rmBrushes[brushCode];
  if (brushName === "eraser" || brushName === "eraseArea") {
    return { color: rgb(1, 1, 1), opacity: 0, widthMultiplier: 1, skip: true };
  }

  const isHighlighter = brushName === "highlighter";
  const isShader = brushName === "shader";
  const colorName = rmColors[colorCode];

  let color: RGB = PALETTE_RGB.black;
  let opacity = 0.95;

  if (colorRgba !== undefined && (colorName === "highlight" || isHighlighter || isShader)) {
    const unpacked = unpackRgba(colorRgba);
    color = unpacked.color;
    opacity = isHighlighter ? Math.min(unpacked.alpha, 0.36) : Math.min(unpacked.alpha, 0.45);
  } else if (colorName && colorName in PALETTE_RGB) {
    color = PALETTE_RGB[colorName];
    if (isHighlighter) opacity = 0.32;
    else if (isShader) opacity = 0.25;
  } else if (isHighlighter) {
    color = PALETTE_RGB.yellow;
    opacity = 0.32;
  }

  let widthMultiplier = 1.0;
  if (isHighlighter) widthMultiplier = 1.8;
  else if (isShader) widthMultiplier = 1.6;
  else if (brushName === "marker" || brushName === "brush") widthMultiplier = 1.15;
  else if (brushName === "fineliner" || brushName === "mechanicalPencil") widthMultiplier = 0.85;

  return { color, opacity, widthMultiplier, skip: false };
}

function walkLayerItems(
  layers: RmSceneLayer[],
  onLine: (line: RmV6Line) => void,
  onGlyph: (glyph: Extract<RmSceneItem, { kind: "glyph" }>["glyph"]) => void
): void {
  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const item of layer.items) {
      if (item.kind === "layer") {
        walkLayerItems([item.layer], onLine, onGlyph);
      } else if (item.kind === "line") {
        onLine(item.line);
      } else if (item.kind === "glyph") {
        onGlyph(item.glyph);
      }
    }
  }
}

function drawPolyline(
  page: PDFPage,
  points: Array<{ x: number; y: number }>,
  thicknessPt: number,
  color: RGB,
  opacity: number
): void {
  if (points.length === 0) return;

  if (points.length === 1) {
    page.drawCircle({
      x: points[0].x,
      y: points[0].y,
      size: Math.max(0.5, thicknessPt / 2),
      color,
      opacity,
    });
    return;
  }

  // Build SVG path in pdf-lib's top-down coordinate space for drawSvgPath
  // Wait: drawLine segments give exact PDF bottom-left coordinates and clean round caps.
  for (let i = 1; i < points.length; i += 1) {
    const p0 = points[i - 1];
    const p1 = points[i];
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    if (dx * dx + dy * dy < 0.01) continue;

    page.drawLine({
      start: p0,
      end: p1,
      thickness: thicknessPt,
      color,
      opacity,
      lineCap: LineCapStyle.Round,
    });
  }
}

function drawV6SceneOnPage(
  page: PDFPage,
  scene: RmScene,
  pageNumber: number,
  extractedHighlights: ExtractedHighlight[]
): boolean {
  const { width: pdfW, height: pdfH } = page.getSize();
  const toPdfX = (rmX: number) => pdfW / 2 + rmX * RM_V6_PT_PER_UNIT;
  const toPdfY = (rmY: number) => pdfH - rmY * RM_V6_PT_PER_UNIT;

  let drewAnything = false;

  const drawLine = (line: RmV6Line) => {
    const style = resolveStrokeStyle(line.tool, line.color, line.colorRgba);
    if (style.skip || line.points.length === 0) return;

    const avgWidth =
      line.points.reduce((sum, p) => sum + (p.width > 0 ? p.width : 4), 0) /
      line.points.length;

    // v6 point width is in quarter-device-pixels (approx); scale gently for legible vision output
    const baseThicknessPt = Math.max(
      0.7,
      Math.min(18, (avgWidth / 4) * line.thicknessScale * RM_V6_PT_PER_UNIT * style.widthMultiplier)
    );

    const mapped = line.points.map((p) => ({
      x: toPdfX(p.x),
      y: toPdfY(p.y),
    }));

    drawPolyline(page, mapped, baseThicknessPt, style.color, style.opacity);
    drewAnything = true;
  };

  const drawGlyph = (glyph: Extract<RmSceneItem, { kind: "glyph" }>["glyph"]) => {
    const style = resolveStrokeStyle(18, glyph.color, glyph.colorRgba);
    for (const rect of glyph.rectangles) {
      const x = toPdfX(rect.x);
      const yTop = toPdfY(rect.y);
      const w = rect.w * RM_V6_PT_PER_UNIT;
      const h = rect.h * RM_V6_PT_PER_UNIT;
      page.drawRectangle({
        x,
        y: yTop - h,
        width: w,
        height: h,
        color: style.color,
        opacity: 0.3,
      });
      drewAnything = true;
    }
    if (glyph.text?.trim()) {
      extractedHighlights.push({
        page: pageNumber,
        text: glyph.text.trim(),
        color: rmColors[glyph.color],
      });
    }
  };

  walkLayerItems(scene.layers(), drawLine, drawGlyph);
  return drewAnything;
}

function drawV5PageOnPage(page: PDFPage, rmPage: Extract<RmPage, { version: 3 | 5 }>): boolean {
  const { width: pdfW, height: pdfH } = page.getSize();
  const scale = Math.min(pdfW / RM_V5_WIDTH, pdfH / RM_V5_HEIGHT);
  const offsetX = (pdfW - RM_V5_WIDTH * scale) / 2;
  const offsetY = (pdfH - RM_V5_HEIGHT * scale) / 2;

  let drewAnything = false;

  for (const layer of rmPage.layers) {
    for (const line of layer.lines) {
      const style = resolveStrokeStyle(line.brushType, line.color);
      if (style.skip || line.points.length === 0) continue;

      const thicknessPt = Math.max(
        0.7,
        Math.min(14, line.brushBaseSize * 1.1 * style.widthMultiplier)
      );

      const mapped = line.points.map((p) => ({
        x: offsetX + p.x * scale,
        y: pdfH - offsetY - p.y * scale,
      }));

      drawPolyline(page, mapped, thicknessPt, style.color, style.opacity);
      drewAnything = true;
    }
  }

  return drewAnything;
}

function drawLegacyHighlightsOnPage(
  page: PDFPage,
  groups: Highlight[][],
  pageNumber: number,
  extractedHighlights: ExtractedHighlight[]
): boolean {
  const { height: pdfH } = page.getSize();
  let drewAnything = false;

  for (const group of groups) {
    for (const hl of group) {
      const colorInfo = HIGHLIGHT_COLOR_RGB[hl.color] ?? HIGHLIGHT_COLOR_RGB[3];
      for (const rect of hl.rects) {
        page.drawRectangle({
          x: rect.x,
          y: pdfH - rect.y - rect.height,
          width: rect.width,
          height: rect.height,
          color: colorInfo.color,
          opacity: 0.3,
        });
        drewAnything = true;
      }
      if (hl.text?.trim()) {
        extractedHighlights.push({
          page: pageNumber,
          text: hl.text.trim(),
          color: colorInfo.name,
        });
      }
    }
  }

  return drewAnything;
}

interface OrderedPageSlot {
  pageId: string;
  /** 0-based index into original PDF pages, or undefined if user inserted a blank page */
  pdfPageIndex?: number;
}

function resolvePageOrder(content: Content | undefined, originalPdfPageCount: number): OrderedPageSlot[] {
  if (content && "cPages" in content && content.cPages?.pages?.length) {
    const active = content.cPages.pages
      .filter((p) => p.deleted?.value !== 1)
      .sort((a, b) => a.idx.value.localeCompare(b.idx.value));

    return active.map((p) => ({
      pageId: p.id,
      pdfPageIndex: p.redir?.value,
    }));
  }

  if (content && "pages" in content && Array.isArray(content.pages) && content.pages.length > 0) {
    const redir = "redirectionPageMap" in content ? content.redirectionPageMap : undefined;
    return content.pages.map((id, i) => ({
      pageId: id,
      pdfPageIndex: redir?.[i] ?? (i < originalPdfPageCount ? i : undefined),
    }));
  }

  return Array.from({ length: originalPdfPageCount }, (_, i) => ({
    pageId: String(i),
    pdfPageIndex: i,
  }));
}

/**
 * Composite reMarkable v6/v5 ink strokes and text highlights onto an original PDF.
 * Handles user-inserted blank pages and preserves page order from `.content`.
 */
export async function compositeAnnotations(params: {
  originalPdfBytes: Uint8Array;
  content?: Content;
  rmPages: Map<string, RmPage>;
  highlightPages: Map<string, Highlight[][]>;
}): Promise<CompositeResult> {
  const srcDoc = await PDFDocument.load(params.originalPdfBytes);
  const outDoc = await PDFDocument.create();
  const srcCount = srcDoc.getPageCount();

  // Default size for any user-inserted blank sketch pages
  const defaultSize = srcCount > 0 ? srcDoc.getPage(0).getSize() : { width: 509, height: 679 };

  const slots = resolvePageOrder(params.content, srcCount);
  const extractedHighlights: ExtractedHighlight[] = [];
  let annotatedPageCount = 0;

  // Keep LineJoinStyle imported/available if needed later
  void LineJoinStyle;

  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    const hasOriginalPage =
      slot.pdfPageIndex !== undefined &&
      slot.pdfPageIndex >= 0 &&
      slot.pdfPageIndex < srcCount;

    const legacyHighlights = params.highlightPages.get(slot.pageId);
    const rmPage = params.rmPages.get(slot.pageId);

    // Skip accidental swipe-past empty blank pages that have neither PDF content nor ink/highlights
    if (!hasOriginalPage && !rmPage && !legacyHighlights?.length) {
      continue;
    }

    const pageNumber = outDoc.getPageCount() + 1;

    let page: PDFPage;
    if (hasOriginalPage && slot.pdfPageIndex !== undefined) {
      const [copied] = await outDoc.copyPages(srcDoc, [slot.pdfPageIndex]);
      page = outDoc.addPage(copied);
    } else {
      page = outDoc.addPage([defaultSize.width, defaultSize.height]);
    }

    let pageHasInk = false;

    if (legacyHighlights?.length) {
      if (drawLegacyHighlightsOnPage(page, legacyHighlights, pageNumber, extractedHighlights)) {
        pageHasInk = true;
      }
    }

    if (rmPage) {
      if (rmPage.version === 6) {
        if (drawV6SceneOnPage(page, rmPage, pageNumber, extractedHighlights)) {
          pageHasInk = true;
        }
      } else {
        if (drawV5PageOnPage(page, rmPage)) {
          pageHasInk = true;
        }
      }
    }

    if (pageHasInk) {
      annotatedPageCount += 1;
    }
  }

  const annotatedPdfBytes = await outDoc.save();
  return {
    annotatedPdfBytes,
    annotatedPageCount,
    totalPageCount: outDoc.getPageCount(),
    highlights: extractedHighlights,
  };
}
