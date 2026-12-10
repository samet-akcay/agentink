import type { ColorMode, FontChoice, LayoutKind, MarginSize, ThemeId } from "../config.js";
import { getDeviceProfile, type DeviceId } from "../devices.js";
import { getThemePreset } from "./themes.js";

export interface MarkdownFrontmatter {
  title?: string;
  subtitle?: string;
  author?: string;
  date?: string;
  theme?: ThemeId;
  device?: DeviceId;
  layout?: LayoutKind;
  font?: FontChoice;
  fontSize?: number;
  margin?: MarginSize;
  colorMode?: ColorMode;
  header?: boolean;
  sectionNumbers?: boolean;
  pageNumbers?: boolean;
  sketchPage?: boolean;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseBool(value: string, key: string): boolean {
  const lower = value.trim().toLowerCase();
  if (lower === "true" || lower === "yes" || lower === "on") return true;
  if (lower === "false" || lower === "no" || lower === "off") return false;
  throw new Error(`Invalid boolean for frontmatter "${key}": "${value}". Use true or false.`);
}

function parseNum(value: string, key: string): number {
  const num = Number(value.trim());
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`Invalid positive number for frontmatter "${key}": "${value}".`);
  }
  return num;
}

function normalizeKey(key: string): string {
  return key.trim().toLowerCase().replace(/[-_]/g, "");
}

/**
 * Parse flat YAML-style frontmatter at the top of a Markdown file.
 * Returns extracted frontmatter fields and the remaining Markdown body.
 */
export function parseMarkdownFrontmatter(rawMarkdown: string): {
  frontmatter: MarkdownFrontmatter;
  body: string;
} {
  const strippedBom = rawMarkdown.replace(/^\uFEFF/, "");
  const match = strippedBom.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { frontmatter: {}, body: rawMarkdown };
  }

  const block = match[1];
  const body = strippedBom.slice(match[0].length);
  const fm: MarkdownFrontmatter = {};

  for (const line of block.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;

    const rawKey = trimmed.slice(0, colonIdx).trim();
    const rawVal = unquote(trimmed.slice(colonIdx + 1));
    if (!rawVal) continue;

    switch (normalizeKey(rawKey)) {
      case "title":
        fm.title = rawVal;
        break;
      case "subtitle":
        fm.subtitle = rawVal;
        break;
      case "author":
        fm.author = rawVal;
        break;
      case "date":
        fm.date = rawVal;
        break;
      case "theme":
        fm.theme = getThemePreset(rawVal).id;
        break;
      case "device":
        fm.device = getDeviceProfile(rawVal).id;
        break;
      case "layout":
        if (rawVal !== "cornell" && rawVal !== "clean") {
          throw new Error(`Invalid frontmatter layout "${rawVal}". Use "cornell" or "clean".`);
        }
        fm.layout = rawVal;
        break;
      case "font":
        if (rawVal !== "serif" && rawVal !== "sans" && rawVal !== "mono") {
          throw new Error(`Invalid frontmatter font "${rawVal}". Use "serif", "sans", or "mono".`);
        }
        fm.font = rawVal;
        break;
      case "fontsize":
        fm.fontSize = parseNum(rawVal, rawKey);
        break;
      case "margin":
        if (rawVal !== "compact" && rawVal !== "normal" && rawVal !== "wide") {
          throw new Error(
            `Invalid frontmatter margin "${rawVal}". Use "compact", "normal", or "wide".`
          );
        }
        fm.margin = rawVal;
        break;
      case "colormode":
        if (rawVal !== "auto" && rawVal !== "color" && rawVal !== "mono") {
          throw new Error(
            `Invalid frontmatter color_mode "${rawVal}". Use "auto", "color", or "mono".`
          );
        }
        fm.colorMode = rawVal;
        break;
      case "header":
        fm.header = parseBool(rawVal, rawKey);
        break;
      case "sectionnumbers":
        fm.sectionNumbers = parseBool(rawVal, rawKey);
        break;
      case "pagenumbers":
        fm.pageNumbers = parseBool(rawVal, rawKey);
        break;
      case "sketchpage":
        fm.sketchPage = parseBool(rawVal, rawKey);
        break;
    }
  }

  return { frontmatter: fm, body };
}
