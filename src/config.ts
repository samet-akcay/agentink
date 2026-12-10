import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DeviceId } from "./devices.js";

export type TransportKind = "cloud" | "local" | "usb";
export type LayoutKind = "cornell" | "clean";
export type LayoutSetting = "auto" | LayoutKind;
export type ThemeId = "review" | "spec" | "editorial" | "minimal";
export type FontChoice = "serif" | "sans" | "mono";
export type FontSetting = "auto" | FontChoice;
export type MarginSize = "compact" | "normal" | "wide";
export type MarginSetting = "auto" | MarginSize;
export type SketchPageSetting = "auto" | boolean;
export type ColorMode = "auto" | "color" | "mono";
export type TokenSource = "env" | "keychain" | "file" | "none";

const KEYCHAIN_SERVICE = "agentink";
const KEYCHAIN_ACCOUNT = "remarkable-cloud";

export interface AgentInkConfig {
  /** Schema version for seamless default migrations */
  configVersion?: number;
  /** Strictly scoped folder on reMarkable Cloud / USB / Local Folder (safety boundary) */
  folder: string;
  /** Target tablet/paper size */
  device: DeviceId;
  /** Default transport */
  transport: TransportKind;
  /** Default styling theme */
  theme: ThemeId;
  /** Layout override ("auto" uses theme default) */
  layout: LayoutSetting;
  /** Font family override ("auto" uses theme default) */
  font: FontSetting;
  /** Optional base font size override in points */
  fontSize?: number;
  /** Page margin density ("auto" uses theme default) */
  margin: MarginSetting;
  /** Color rendering mode: auto (matches device capability), color, or mono */
  colorMode: ColorMode;
  /** Local sync directory used by the "local" transport */
  localDir: string;
  /** Base URL of reMarkable's USB web interface (used by the "usb" transport) */
  usbHost: string;
  /** Default send-back trigger for `watch` and `send --wait` ("tag:<name>" or "star") */
  watchTrigger: string;
  /** Append blank dotted sketch page ("auto" uses theme default) */
  appendSketchPage: SketchPageSetting;
}

export const DEFAULT_CONFIG: AgentInkConfig = {
  configVersion: 2,
  folder: "/AgentInk",
  device: "paper-pro",
  transport: "cloud",
  theme: "review",
  layout: "auto",
  font: "auto",
  margin: "auto",
  colorMode: "auto",
  localDir: path.join(os.homedir(), "AgentInk"),
  usbHost: "http://10.11.99.1",
  watchTrigger: "tag:agent",
  appendSketchPage: "auto",
};

export function resolveColorEnabled(colorMode: ColorMode, deviceSupportsColor: boolean): boolean {
  if (colorMode === "color") return true;
  if (colorMode === "mono") return false;
  return deviceSupportsColor;
}

export function getConfigDir(): string {
  return process.env.AGENTINK_CONFIG_DIR || path.join(os.homedir(), ".config", "agentink");
}

export function getConfigPath(): string {
  return path.join(getConfigDir(), "config.json");
}

export function getTokenPath(): string {
  return path.join(getConfigDir(), "token");
}

export function getCachePath(): string {
  return path.join(getConfigDir(), "cache.json");
}

function ensureConfigDir(): void {
  const dir = getConfigDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

export function loadConfig(): AgentInkConfig {
  const configPath = getConfigPath();
  if (!fs.existsSync(configPath)) {
    return { ...DEFAULT_CONFIG };
  }
  const raw = fs.readFileSync(configPath, "utf8");
  const parsed = JSON.parse(raw) as Partial<AgentInkConfig>;

  // Migrate v0.3.0 snapshot defaults ("cornell" + true when theme wasn't saved yet) to "auto"
  // so selecting --theme editorial|spec|minimal works as expected while preserving explicit user changes.
  let layout: LayoutSetting = parsed.layout ?? DEFAULT_CONFIG.layout;
  let appendSketchPage: SketchPageSetting =
    parsed.appendSketchPage ?? DEFAULT_CONFIG.appendSketchPage;

  if (parsed.configVersion === undefined && parsed.theme === undefined) {
    if (parsed.layout === "cornell") layout = "auto";
    if (parsed.appendSketchPage === true) appendSketchPage = "auto";
  }

  return {
    ...DEFAULT_CONFIG,
    ...parsed,
    configVersion: 2,
    layout,
    appendSketchPage,
    folder: normalizeFolderPath(parsed.folder ?? DEFAULT_CONFIG.folder),
  };
}

export function saveConfig(partial: Partial<AgentInkConfig>): AgentInkConfig {
  ensureConfigDir();
  const merged: AgentInkConfig = {
    ...loadConfig(),
    ...partial,
    configVersion: 2,
  };
  if (merged.fontSize === undefined) {
    delete merged.fontSize;
  }
  merged.folder = normalizeFolderPath(merged.folder);
  fs.writeFileSync(getConfigPath(), JSON.stringify(merged, null, 2) + "\n", { mode: 0o600 });
  return merged;
}

export function resetConfig(): AgentInkConfig {
  ensureConfigDir();
  const clean: AgentInkConfig = { ...DEFAULT_CONFIG };
  fs.writeFileSync(getConfigPath(), JSON.stringify(clean, null, 2) + "\n", { mode: 0o600 });
  return clean;
}

/**
 * Normalize and validate the scoped folder path.
 * Refuses root ("/") so AgentInk always stays sandboxed to a dedicated folder.
 */
export function normalizeFolderPath(folder: string): string {
  const trimmed = folder.trim().replace(/\/+$/, "");
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  if (withLeading === "/" || withLeading.includes("..")) {
    throw new Error(
      `Invalid scoped folder "${folder}". AgentInk requires a dedicated folder path like "/AgentInk".`
    );
  }
  return withLeading;
}

function canUseMacKeychain(): boolean {
  return process.platform === "darwin" && process.env.AGENTINK_DISABLE_KEYCHAIN !== "1";
}

function readMacKeychainToken(): string | null {
  if (!canUseMacKeychain()) return null;
  try {
    const out = execFileSync(
      "/usr/bin/security",
      ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    );
    const trimmed = out.trim();
    return trimmed || null;
  } catch {
    return null;
  }
}

function writeMacKeychainToken(token: string): boolean {
  if (!canUseMacKeychain()) return false;
  try {
    execFileSync(
      "/usr/bin/security",
      [
        "add-generic-password",
        "-U",
        "-s",
        KEYCHAIN_SERVICE,
        "-a",
        KEYCHAIN_ACCOUNT,
        "-w",
        token.trim(),
      ],
      { stdio: ["ignore", "ignore", "ignore"] }
    );
    return true;
  } catch {
    return false;
  }
}

export function loadTokenWithSource(): { token: string | null; source: TokenSource } {
  const envToken = process.env.AGENTINK_TOKEN?.trim();
  if (envToken) return { token: envToken, source: "env" };

  const keychainToken = readMacKeychainToken();
  if (keychainToken) return { token: keychainToken, source: "keychain" };

  const tokenPath = getTokenPath();
  if (fs.existsSync(tokenPath)) {
    const fileToken = fs.readFileSync(tokenPath, "utf8").trim();
    if (fileToken) return { token: fileToken, source: "file" };
  }

  return { token: null, source: "none" };
}

export function loadToken(): string | null {
  return loadTokenWithSource().token;
}

/**
 * Save device token into macOS Keychain when available, falling back to a 0600 file.
 * Returns a human-readable description of where the token was stored.
 */
export function saveToken(token: string): string {
  const clean = token.trim();
  if (writeMacKeychainToken(clean)) {
    const legacyPath = getTokenPath();
    if (fs.existsSync(legacyPath)) {
      fs.rmSync(legacyPath, { force: true });
    }
    return `macOS Keychain (service "${KEYCHAIN_SERVICE}", account "${KEYCHAIN_ACCOUNT}")`;
  }

  ensureConfigDir();
  const tokenPath = getTokenPath();
  fs.writeFileSync(tokenPath, clean + "\n", { mode: 0o600 });
  fs.chmodSync(tokenPath, 0o600);
  return tokenPath;
}
