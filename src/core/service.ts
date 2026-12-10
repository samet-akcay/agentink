import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  getConfigPath,
  getTokenPath,
  loadConfig,
  loadTokenWithSource,
  normalizeFolderPath,
  resolveColorEnabled,
  type AgentInkConfig,
  type TokenSource,
  type TransportKind,
} from "../config.js";
import { getDeviceProfile, type DeviceProfile } from "../devices.js";
import { findChromeBinary, findRasterizerBinary } from "../renderer/pdf.js";
import type { ResolvedPacketStyle } from "../renderer/template.js";
import { RemarkableCloudTransport } from "../transports/cloud.js";
import { LocalFolderTransport } from "../transports/local.js";
import type { PullResult, PushResult, ReviewDocument, Transport } from "../transports/types.js";
import { RemarkableUsbTransport } from "../transports/usb.js";
import { recordCachedDocuments } from "./cache.js";
import {
  renderMarkdownDocument,
  sanitizeDocumentName,
  type PacketStyleInput,
} from "./render.js";

export function createTransport(
  kind: TransportKind,
  localDir: string,
  usbHost?: string
): Transport {
  if (kind === "local") return new LocalFolderTransport(localDir);
  if (kind === "usb") return new RemarkableUsbTransport(usbHost);
  return new RemarkableCloudTransport();
}

function validateTransport(kind?: string): TransportKind | undefined {
  if (kind === undefined) return undefined;
  if (kind === "cloud" || kind === "local" || kind === "usb") return kind;
  throw new Error(`Invalid transport "${kind}". Use "cloud", "local", or "usb".`);
}

export interface SendDocumentInput extends PacketStyleInput {
  markdown?: string;
  filePath?: string;
  name?: string;
  folder?: string;
  transport?: TransportKind | string;
  localDir?: string;
  usbHost?: string;
  replace?: boolean;
  savePdf?: string;
  dryRun?: boolean;
}

export interface SendDocumentResult {
  dryRun: boolean;
  id?: string;
  name: string;
  folder: string;
  location?: string;
  transport: TransportKind;
  device: string;
  bytes: number;
  savedPdf?: string;
  resolved?: ResolvedPacketStyle;
}

export async function sendDocument(input: SendDocumentInput): Promise<SendDocumentResult> {
  const cfg = loadConfig();
  const folder = normalizeFolderPath(input.folder ?? cfg.folder);
  const transportKind = validateTransport(input.transport) ?? cfg.transport;
  const localDir = input.localDir ?? cfg.localDir;
  const usbHost = input.usbHost ?? cfg.usbHost;

  let pdfBytes: Uint8Array;
  let docName: string;
  let deviceId = input.device ?? cfg.device;
  let resolved: ResolvedPacketStyle | undefined;

  if (input.filePath && path.extname(input.filePath).toLowerCase() === ".pdf") {
    const resolvedPdf = path.resolve(input.filePath);
    if (!fs.existsSync(resolvedPdf)) {
      throw new Error(`Input file not found: ${resolvedPdf}`);
    }
    pdfBytes = new Uint8Array(fs.readFileSync(resolvedPdf));
    docName = sanitizeDocumentName(
      input.name?.trim() || path.basename(resolvedPdf, path.extname(resolvedPdf))
    );
    deviceId = getDeviceProfile(deviceId).id;
  } else {
    const rendered = await renderMarkdownDocument(
      {
        ...input,
        markdown: input.markdown,
        filePath: input.filePath,
        writePdf: false,
        outPath: undefined,
      },
      cfg
    );
    pdfBytes = rendered.pdfBytes;
    docName = sanitizeDocumentName(input.name?.trim() || rendered.docName);
    deviceId = rendered.device.id;
    resolved = rendered.resolved;
  }

  let savedPdf: string | undefined;
  if (input.savePdf) {
    savedPdf = path.resolve(input.savePdf);
    fs.mkdirSync(path.dirname(savedPdf), { recursive: true });
    fs.writeFileSync(savedPdf, pdfBytes);
  }

  if (input.dryRun) {
    return {
      dryRun: true,
      name: docName,
      folder,
      transport: transportKind,
      device: deviceId,
      bytes: pdfBytes.byteLength,
      savedPdf,
      resolved,
    };
  }

  const transport = createTransport(transportKind, localDir, usbHost);
  const pushed: PushResult = await transport.push({
    name: docName,
    pdfBytes,
    folder,
    replace: Boolean(input.replace),
  });

  recordCachedDocuments([{ name: pushed.name, folder, transport: transportKind }]);

  return {
    dryRun: false,
    id: pushed.id,
    name: pushed.name,
    folder: pushed.folder,
    location: pushed.location,
    transport: transportKind,
    device: deviceId,
    bytes: pdfBytes.byteLength,
    savedPdf,
    resolved,
  };
}

export interface ListDocumentsInput {
  folder?: string;
  transport?: TransportKind | string;
  localDir?: string;
  usbHost?: string;
}

export interface ListDocumentsResult {
  transport: TransportKind;
  folder: string;
  documents: ReviewDocument[];
}

export async function listDocuments(input: ListDocumentsInput = {}): Promise<ListDocumentsResult> {
  const cfg = loadConfig();
  const folder = normalizeFolderPath(input.folder ?? cfg.folder);
  const transportKind = validateTransport(input.transport) ?? cfg.transport;
  const transport = createTransport(
    transportKind,
    input.localDir ?? cfg.localDir,
    input.usbHost ?? cfg.usbHost
  );

  const documents = await transport.list(folder);
  recordCachedDocuments(
    documents.map((d) => ({ name: d.name, folder, transport: transportKind }))
  );

  return { transport: transportKind, folder, documents };
}

export interface PullDocumentInput {
  query?: string;
  latest?: boolean;
  folder?: string;
  transport?: TransportKind | string;
  localDir?: string;
  usbHost?: string;
  outputDir?: string;
  renderPngs?: boolean;
  pngDpi?: number;
}

export async function pullDocument(input: PullDocumentInput): Promise<PullResult> {
  const cfg = loadConfig();
  const folder = normalizeFolderPath(input.folder ?? cfg.folder);
  const transportKind = validateTransport(input.transport) ?? cfg.transport;
  const transport = createTransport(
    transportKind,
    input.localDir ?? cfg.localDir,
    input.usbHost ?? cfg.usbHost
  );

  let query = input.query?.trim();
  if (input.latest) {
    const docs = await transport.list(folder);
    if (docs.length === 0) {
      throw new Error(`No review packets found in ${folder} (${transportKind}).`);
    }
    query = docs[0].name;
  }

  if (!query) {
    throw new Error("Provide a document query or pass --latest to pull the most recent document.");
  }

  const outputDir = input.outputDir
    ? path.resolve(input.outputDir)
    : fs.mkdtempSync(path.join(os.tmpdir(), "agentink-pull-"));

  const pulled = await transport.pull({
    query,
    folder,
    outputDir,
    renderPngs: input.renderPngs ?? true,
    pngDpi: input.pngDpi ?? 150,
  });

  recordCachedDocuments([{ name: pulled.document.name, folder, transport: transportKind }]);
  return pulled;
}

export interface StatusReport {
  configPath: string;
  tokenPath: string;
  tokenConfigured: boolean;
  tokenSource: TokenSource;
  config: AgentInkConfig;
  deviceProfile: DeviceProfile;
  colorEnabled: boolean;
  chrome: { ok: boolean; path?: string; error?: string };
  rasterizer: { ok: boolean; tool?: "pdftoppm" | "gs"; path?: string; error?: string };
  cloud: {
    connected: boolean;
    deviceId?: string;
    folderExists?: boolean;
    docCountInFolder?: number;
    error?: string;
  };
  usb: {
    reachable: boolean;
    host: string;
    folderExists?: boolean;
    docCountInFolder?: number;
    error?: string;
  } | null;
}

export async function getStatus(opts: { usbHost?: string } = {}): Promise<StatusReport> {
  const cfg = loadConfig();
  const deviceProfile = getDeviceProfile(cfg.device);
  const tokenInfo = loadTokenWithSource();
  const tokenConfigured = Boolean(tokenInfo.token);

  let chrome: StatusReport["chrome"];
  try {
    chrome = { ok: true, path: await findChromeBinary() };
  } catch (err) {
    chrome = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  let rasterizer: StatusReport["rasterizer"];
  try {
    const found = await findRasterizerBinary();
    rasterizer = { ok: true, tool: found.tool, path: found.path };
  } catch (err) {
    rasterizer = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  let cloud: StatusReport["cloud"] = { connected: false };
  if (tokenConfigured) {
    try {
      const transport = new RemarkableCloudTransport();
      const info = await transport.checkConnection(cfg.folder);
      cloud = { connected: true, ...info };
    } catch (err) {
      cloud = {
        connected: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  let usb: StatusReport["usb"] = null;
  if (cfg.transport === "usb" || opts.usbHost) {
    const usbTransport = new RemarkableUsbTransport(opts.usbHost ?? cfg.usbHost, 3_000);
    try {
      usb = await usbTransport.checkConnection(cfg.folder);
    } catch (err) {
      usb = {
        reachable: false,
        host: usbTransport.baseUrl,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return {
    configPath: getConfigPath(),
    tokenPath: getTokenPath(),
    tokenConfigured,
    tokenSource: tokenInfo.source,
    config: cfg,
    deviceProfile,
    colorEnabled: resolveColorEnabled(cfg.colorMode, deviceProfile.color),
    chrome,
    rasterizer,
    cloud,
    usb,
  };
}
