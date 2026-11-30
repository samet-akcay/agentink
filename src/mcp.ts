import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import {
  loadConfig,
  loadTokenWithSource,
  normalizeFolderPath,
  resolveColorEnabled,
  type ColorMode,
  type LayoutKind,
  type TransportKind,
} from "./config.js";
import { DEVICES, getDeviceProfile } from "./devices.js";
import { findChromeBinary, renderHtmlToPdf } from "./renderer/pdf.js";
import { buildReviewPacketHtml } from "./renderer/template.js";
import { RemarkableCloudTransport } from "./transports/cloud.js";
import { LocalFolderTransport } from "./transports/local.js";
import { RemarkableUsbTransport } from "./transports/usb.js";
import type { Transport } from "./transports/types.js";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

type McpContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

interface McpToolResult {
  content: McpContentBlock[];
  isError?: boolean;
}

const SERVER_INFO = {
  name: "agentink",
  version: "0.3.0",
};

const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

const DEVICE_ENUM = Object.keys(DEVICES);

export const MCP_TOOLS = [
  {
    name: "send_for_review",
    description:
      "Render a Markdown design proposal (or existing PDF) into an e-ink-calibrated Review Packet (with Cornell annotation margin, numbered § sections, Verdict checkboxes, Mermaid diagrams, and semantic callouts) and push it to the user's reMarkable tablet or local sync folder.",
    inputSchema: {
      type: "object",
      properties: {
        markdown: {
          type: "string",
          description:
            "Markdown content of the design proposal. Provide either `markdown` or `filePath`.",
        },
        filePath: {
          type: "string",
          description:
            "Path to a local .md or .pdf file to render/push. Provide either `markdown` or `filePath`.",
        },
        name: {
          type: "string",
          description: "Document name shown on the tablet (defaults to title or filename).",
        },
        title: {
          type: "string",
          description: "Optional cover title override for Markdown packets.",
        },
        device: {
          type: "string",
          enum: DEVICE_ENUM,
          description: "Target device profile (defaults to configured device, e.g. paper-pro).",
        },
        layout: {
          type: "string",
          enum: ["cornell", "clean"],
          description: "Page layout: cornell (30% right-hand dotted margin) or clean (full width).",
        },
        colorMode: {
          type: "string",
          enum: ["auto", "color", "mono"],
          description:
            "Color mode: auto (matches device), color (muted e-ink accents), or mono (grayscale + badge patterns).",
        },
        sketchPage: {
          type: "boolean",
          description: "Append a blank dotted Sketches & Overall Feedback page at the end.",
        },
        folder: {
          type: "string",
          description:
            "Scoped folder on reMarkable Cloud or Local Folder (default /AgentInk; root '/' is refused).",
        },
        transport: {
          type: "string",
          enum: ["cloud", "local", "usb"],
          description: "Override configured transport (cloud | local | usb).",
        },
        replace: {
          type: "boolean",
          description:
            "If true, moves an existing document with the same name inside the scoped folder to trash before uploading.",
        },
        dryRun: {
          type: "boolean",
          description: "If true, renders and validates without uploading.",
        },
      },
    },
  },
  {
    name: "list_reviews",
    description:
      "List review packets inside the configured scoped AgentInk folder (default /AgentInk). Strictly sandboxed — never accesses other folders.",
    inputSchema: {
      type: "object",
      properties: {
        folder: {
          type: "string",
          description: "Scoped folder path (default /AgentInk).",
        },
        transport: {
          type: "string",
          enum: ["cloud", "local", "usb"],
          description: "Override configured transport (cloud | local | usb).",
        },
      },
    },
  },
  {
    name: "pull_review",
    description:
      "Pull an annotated review packet back from reMarkable Cloud (or Local Folder), composite handwritten v6/v5 ink strokes and text highlights onto the PDF, rasterize pages to PNG, and return both metadata and page images directly for visual review. Always summarize handwritten notes in a Review Digest and confirm before mutating code unless the user ticked Approve.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Exact name or unique substring of the review packet inside the scoped folder.",
        },
        folder: {
          type: "string",
          description: "Scoped folder path (default /AgentInk).",
        },
        transport: {
          type: "string",
          enum: ["cloud", "local", "usb"],
          description: "Override configured transport (cloud | local | usb).",
        },
        outputDir: {
          type: "string",
          description:
            "Optional directory to store the pulled annotated PDF and page PNGs (defaults to a temp directory).",
        },
        dpi: {
          type: "number",
          description: "PNG rasterization DPI (default 150).",
        },
        includeImages: {
          type: "boolean",
          description: "Return rendered page PNGs as MCP image blocks (default true).",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "agentink_status",
    description:
      "Check AgentInk configuration, device profile, Chrome PDF renderer availability, and reMarkable Cloud pairing status.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
] as const;

function createTransport(kind: TransportKind, localDir: string, usbHost?: string): Transport {
  if (kind === "local") return new LocalFolderTransport(localDir);
  if (kind === "usb") return new RemarkableUsbTransport(usbHost);
  return new RemarkableCloudTransport();
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

async function handleSendForReview(args: Record<string, unknown>): Promise<McpToolResult> {
  const cfg = loadConfig();
  const markdownArg = typeof args.markdown === "string" ? args.markdown : undefined;
  const filePathArg = asString(args.filePath);

  if (!markdownArg && !filePathArg) {
    return {
      isError: true,
      content: [
        { type: "text", text: "Provide either `markdown` (inline content) or `filePath` (.md or .pdf)." },
      ],
    };
  }

  const device = getDeviceProfile(asString(args.device) ?? cfg.device);
  const layout = (asString(args.layout) ?? cfg.layout) as LayoutKind;
  if (layout !== "cornell" && layout !== "clean") {
    throw new Error(`Invalid layout "${layout}". Use "cornell" or "clean".`);
  }

  const colorMode = (asString(args.colorMode) ?? cfg.colorMode) as ColorMode;
  if (colorMode !== "auto" && colorMode !== "color" && colorMode !== "mono") {
    throw new Error(`Invalid colorMode "${colorMode}". Use "auto", "color", or "mono".`);
  }

  const folder = normalizeFolderPath(asString(args.folder) ?? cfg.folder);
  const transportKind = (asString(args.transport) ?? cfg.transport) as TransportKind;
  const appendSketchPage = asBoolean(args.sketchPage) ?? cfg.appendSketchPage;
  const replace = asBoolean(args.replace) ?? false;
  const dryRun = asBoolean(args.dryRun) ?? false;
  const explicitName = asString(args.name);
  const explicitTitle = asString(args.title);

  let pdfBytes: Uint8Array;
  let docName: string;

  if (filePathArg) {
    const resolved = path.resolve(filePathArg);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Input file not found: ${resolved}`);
    }
    const ext = path.extname(resolved).toLowerCase();
    if (ext === ".pdf") {
      pdfBytes = new Uint8Array(fs.readFileSync(resolved));
      docName = explicitName ?? path.basename(resolved, ext);
    } else {
      const md = fs.readFileSync(resolved, "utf8");
      const { html, title } = buildReviewPacketHtml({
        markdown: md,
        title: explicitTitle,
        sourceFile: resolved,
        device,
        layout,
        colorMode,
        appendSketchPage,
      });
      pdfBytes = await renderHtmlToPdf(html);
      docName = explicitName ?? title;
    }
  } else {
    const { html, title } = buildReviewPacketHtml({
      markdown: markdownArg!,
      title: explicitTitle,
      device,
      layout,
      colorMode,
      appendSketchPage,
    });
    pdfBytes = await renderHtmlToPdf(html);
    docName = explicitName ?? title;
  }

  docName = docName.replace(/[\/\\:*?"<>|]/g, "-").slice(0, 120);

  if (dryRun) {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              dryRun: true,
              name: docName,
              folder,
              transport: transportKind,
              device: device.id,
              layout,
              colorEnabled: resolveColorEnabled(colorMode, device.color),
              bytes: pdfBytes.byteLength,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  const transport = createTransport(transportKind, cfg.localDir, cfg.usbHost);
  const pushed = await transport.push({
    name: docName,
    pdfBytes,
    folder,
    replace,
  });

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            status: "sent",
            ...pushed,
            transport: transportKind,
            device: device.id,
            layout,
            colorEnabled: resolveColorEnabled(colorMode, device.color),
            bytes: pdfBytes.byteLength,
          },
          null,
          2
        ),
      },
    ],
  };
}

async function handleListReviews(args: Record<string, unknown>): Promise<McpToolResult> {
  const cfg = loadConfig();
  const folder = normalizeFolderPath(asString(args.folder) ?? cfg.folder);
  const transportKind = (asString(args.transport) ?? cfg.transport) as TransportKind;
  const transport = createTransport(transportKind, cfg.localDir, cfg.usbHost);
  const documents = await transport.list(folder);

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({ transport: transportKind, folder, documents }, null, 2),
      },
    ],
  };
}

async function handlePullReview(args: Record<string, unknown>): Promise<McpToolResult> {
  const query = asString(args.query);
  if (!query) {
    return {
      isError: true,
      content: [{ type: "text", text: "Missing required parameter: `query`." }],
    };
  }

  const cfg = loadConfig();
  const folder = normalizeFolderPath(asString(args.folder) ?? cfg.folder);
  const transportKind = (asString(args.transport) ?? cfg.transport) as TransportKind;
  const includeImages = asBoolean(args.includeImages) ?? true;
  const dpi = asNumber(args.dpi) ?? 150;

  const outputDir = asString(args.outputDir)
    ? path.resolve(asString(args.outputDir)!)
    : fs.mkdtempSync(path.join(os.tmpdir(), "agentink-mcp-pull-"));

  const transport = createTransport(transportKind, cfg.localDir, cfg.usbHost);
  const pulled = await transport.pull({
    query,
    folder,
    outputDir,
    renderPngs: includeImages,
    pngDpi: dpi,
  });

  const blocks: McpContentBlock[] = [
    {
      type: "text",
      text: JSON.stringify(
        {
          document: pulled.document,
          annotatedPageCount: pulled.annotatedPageCount,
          totalPageCount: pulled.totalPageCount,
          highlights: pulled.highlights,
          annotatedPdfPath: pulled.annotatedPdfPath,
          pngPaths: pulled.pngPaths,
          guidance:
            "Inspect every returned page image (including Page 1 Verdict checkboxes, Cornell margin notes, arrows, cross-outs, and the sketch page). Present a concise Review Digest grouped by § section and confirm before editing code unless Approve is ticked with no conflicting notes.",
        },
        null,
        2
      ),
    },
  ];

  if (includeImages) {
    for (const pngPath of pulled.pngPaths) {
      const data = fs.readFileSync(pngPath).toString("base64");
      blocks.push({
        type: "image",
        mimeType: "image/png",
        data,
      });
    }
  }

  return { content: blocks };
}

async function handleStatus(): Promise<McpToolResult> {
  const cfg = loadConfig();
  const deviceProfile = getDeviceProfile(cfg.device);
  const tokenInfo = loadTokenWithSource();
  const tokenConfigured = Boolean(tokenInfo.token);

  let chrome: { ok: boolean; path?: string; error?: string };
  try {
    chrome = { ok: true, path: await findChromeBinary() };
  } catch (err) {
    chrome = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  let cloud: {
    connected: boolean;
    deviceId?: string;
    folderExists?: boolean;
    docCountInFolder?: number;
    error?: string;
  } = { connected: false };

  if (tokenConfigured) {
    try {
      const transport = new RemarkableCloudTransport();
      const info = await transport.checkConnection(cfg.folder);
      cloud = { connected: true, ...info };
    } catch (err) {
      cloud = { connected: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  let usb: {
    reachable: boolean;
    host: string;
    folderExists?: boolean;
    docCountInFolder?: number;
    error?: string;
  } | null = null;

  if (cfg.transport === "usb") {
    const usbTransport = new RemarkableUsbTransport(cfg.usbHost, 3_000);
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
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            server: SERVER_INFO,
            config: cfg,
            deviceProfile,
            colorEnabled: resolveColorEnabled(cfg.colorMode, deviceProfile.color),
            chrome,
            tokenConfigured,
            tokenSource: tokenInfo.source,
            cloud,
            usb,
          },
          null,
          2
        ),
      },
    ],
  };
}

export async function handleMcpRequest(msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const isNotification = msg.id === undefined;

  if (msg.method === "notifications/initialized" || msg.method.startsWith("notifications/")) {
    return null;
  }

  const id = msg.id ?? null;

  if (msg.method === "initialize") {
    const clientVersion =
      typeof msg.params?.protocolVersion === "string"
        ? msg.params.protocolVersion
        : DEFAULT_PROTOCOL_VERSION;
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: clientVersion,
        capabilities: {
          tools: {},
        },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (msg.method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (msg.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    };
  }

  if (msg.method === "tools/call") {
    const name = typeof msg.params?.name === "string" ? msg.params.name : "";
    const toolArgs =
      msg.params?.arguments && typeof msg.params.arguments === "object"
        ? (msg.params.arguments as Record<string, unknown>)
        : {};

    try {
      let result: McpToolResult;
      switch (name) {
        case "send_for_review":
          result = await handleSendForReview(toolArgs);
          break;
        case "list_reviews":
          result = await handleListReviews(toolArgs);
          break;
        case "pull_review":
          result = await handlePullReview(toolArgs);
          break;
        case "agentink_status":
          result = await handleStatus();
          break;
        default:
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Unknown tool: ${name}` },
          };
      }
      return { jsonrpc: "2.0", id, result };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: `Error: ${message}` }],
        },
      };
    }
  }

  if (isNotification) return null;

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${msg.method}` },
  };
}

export async function startMcpStdioServer(): Promise<void> {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  const writeResponse = (res: JsonRpcResponse): void => {
    process.stdout.write(JSON.stringify(res) + "\n");
  };

  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let parsed: JsonRpcRequest;
    try {
      parsed = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      writeResponse({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
      continue;
    }

    const response = await handleMcpRequest(parsed);
    if (response) {
      writeResponse(response);
    }
  }
}
