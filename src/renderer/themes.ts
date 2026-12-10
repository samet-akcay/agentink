import type { FontChoice, LayoutKind, MarginSize, ThemeId } from "../config.js";

export type HeaderStyle = "review" | "compact" | "minimal" | "none";

export interface ThemePreset {
  id: ThemeId;
  name: string;
  description: string;
  layout: LayoutKind;
  header: HeaderStyle;
  sectionNumbers: boolean;
  pageNumbers: boolean;
  sketchPage: boolean;
  font: FontChoice;
  fontSizePt: number;
  lineHeight: number;
  margin: MarginSize;
}

export const THEMES: Record<ThemeId, ThemePreset> = {
  review: {
    id: "review",
    name: "Review Packet",
    description:
      "Paper-in-the-loop design review: Cornell margin, Verdict bar, § sections, sketch page",
    layout: "cornell",
    header: "review",
    sectionNumbers: true,
    pageNumbers: false,
    sketchPage: true,
    font: "serif",
    fontSizePt: 10.5,
    lineHeight: 1.52,
    margin: "normal",
  },
  spec: {
    id: "spec",
    name: "Technical Spec",
    description:
      "Clean full-width RFC & architecture doc: sans headings, § sections, page numbers",
    layout: "clean",
    header: "compact",
    sectionNumbers: true,
    pageNumbers: true,
    sketchPage: false,
    font: "sans",
    fontSizePt: 10,
    lineHeight: 1.48,
    margin: "normal",
  },
  editorial: {
    id: "editorial",
    name: "Editorial",
    description:
      "Long-form reading (articles, essays, papers): refined serif, wide margins, page numbers",
    layout: "clean",
    header: "minimal",
    sectionNumbers: false,
    pageNumbers: true,
    sketchPage: false,
    font: "serif",
    fontSizePt: 11,
    lineHeight: 1.62,
    margin: "wide",
  },
  minimal: {
    id: "minimal",
    name: "Minimal",
    description:
      "Plain Markdown-to-PDF: neutral typography, full width, zero extra chrome",
    layout: "clean",
    header: "none",
    sectionNumbers: false,
    pageNumbers: false,
    sketchPage: false,
    font: "sans",
    fontSizePt: 10.5,
    lineHeight: 1.5,
    margin: "normal",
  },
};

export const THEME_IDS = Object.keys(THEMES) as ThemeId[];

export function getThemePreset(id: string): ThemePreset {
  if (id in THEMES) {
    return THEMES[id as ThemeId];
  }
  throw new Error(`Unknown theme "${id}". Supported themes: ${THEME_IDS.join(", ")}`);
}
