import fs from "node:fs";
import readline from "node:readline";
import { getStatus, listDocuments, pullDocument, sendDocument } from "./core/service.js";
import { DEVICES } from "./devices.js";
import { THEME_IDS } from "./renderer/themes.js";
import { VERSION } from "./version.js";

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
  version: VERSION,
};

const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const DEVICE_ENUM = Object.keys(DEVICES);

export const MCP_TOOLS = [
  {
    name: "send_for_review",
    description:
      "Render a Markdown design proposal or document (or push an existing PDF) into an e-ink-calibrated PDF using one of AgentInk's themes (review, spec, editorial, minimal) and push it to the user's reMarkable tablet or local sync folder.",
    inputSchema: {
      type: "object",
      properties: {
        markdown: {
          type: "string",
          description:
            "Markdown content of the document. Provide either `markdown` or `filePath`.",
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
        theme: {
          type: "string",
          enum: THEME_IDS,
          description: "Styling theme preset (review, spec, editorial, minimal).",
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
        font: {
          type: "string",
          enum: ["serif", "sans", "mono"],
          description: "Body font family override.",
        },
        fontSize: {
          type: "number",
          description: "Base body font size in points.",
        },
        margin: {
          type: "string",
          enum: ["compact", "normal", "wide"],
          description: "Page margin density.",
        },
        colorMode: {
          type: "string",
          enum: ["auto", "color", "mono"],
          description:
            "Color mode: auto (matches device), color (muted e-ink accents), or mono (grayscale + badge patterns).",
        },
        header: {
          type: "boolean",
          description: "Show or hide the document header banner.",
        },
        sectionNumbers: {
          type: "boolean",
          description: "Toggle automatic §1, §2 section prefixes.",
        },
        pageNumbers: {
          type: "boolean",
          description: "Toggle footer page numbers.",
        },
        sketchPage: {
          type: "boolean",
          description: "Append a blank dotted Sketches & Overall Feedback page at the end.",
        },
        cssFile: {
          type: "string",
          description: "Optional path to a custom CSS stylesheet.",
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
      "List documents inside the configured scoped AgentInk folder (default /AgentInk). Strictly sandboxed — never accesses other folders.",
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
      "Pull an annotated review packet back from reMarkable Cloud (or USB / Local Folder), composite handwritten v6/v5 ink strokes and text highlights onto the PDF, rasterize pages to PNG, and return both metadata and page images directly for visual review. Always summarize handwritten notes in a Review Digest and confirm before mutating code unless the user ticked Approve.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Exact name or unique substring of the review packet inside the scoped folder (optional if `latest` is true).",
        },
        latest: {
          type: "boolean",
          description: "Pull the most recently modified document in the scoped folder.",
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
    },
  },
  {
    name: "agentink_status",
    description:
      "Check AgentInk configuration, device profile, Chrome PDF renderer and poppler availability, and reMarkable Cloud/USB pairing status.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
] as const;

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
  const markdown = typeof args.markdown === "string" ? args.markdown : undefined;
  const filePath = asString(args.filePath);

  if (!markdown && !filePath) {
    return {
      isError: true,
      content: [
        { type: "text", text: "Provide either `markdown` (inline content) or `filePath` (.md or .pdf)." },
      ],
    };
  }

  const res = await sendDocument({
    markdown,
    filePath,
    name: asString(args.name),
    title: asString(args.title),
    theme: asString(args.theme),
    device: asString(args.device),
    layout: asString(args.layout),
    font: asString(args.font),
    fontSize: asNumber(args.fontSize),
    margin: asString(args.margin),
    colorMode: asString(args.colorMode),
    header: asBoolean(args.header),
    sectionNumbers: asBoolean(args.sectionNumbers),
    pageNumbers: asBoolean(args.pageNumbers),
    sketchPage: asBoolean(args.sketchPage),
    cssFile: asString(args.cssFile),
    folder: asString(args.folder),
    transport: asString(args.transport),
    replace: asBoolean(args.replace),
    dryRun: asBoolean(args.dryRun),
  });

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          res.dryRun
            ? res
            : {
                status: "sent",
                ...res,
              },
          null,
          2
        ),
      },
    ],
  };
}

async function handleListReviews(args: Record<string, unknown>): Promise<McpToolResult> {
  const res = await listDocuments({
    folder: asString(args.folder),
    transport: asString(args.transport),
  });

  return {
    content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
  };
}

async function handlePullReview(args: Record<string, unknown>): Promise<McpToolResult> {
  const query = asString(args.query);
  const latest = asBoolean(args.latest);
  if (!query && !latest) {
    return {
      isError: true,
      content: [{ type: "text", text: "Provide either `query` or `latest: true`." }],
    };
  }

  const includeImages = asBoolean(args.includeImages) ?? true;
  const pulled = await pullDocument({
    query,
    latest,
    folder: asString(args.folder),
    transport: asString(args.transport),
    outputDir: asString(args.outputDir),
    renderPngs: includeImages,
    pngDpi: asNumber(args.dpi) ?? 150,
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
  const report = await getStatus();
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({ server: SERVER_INFO, ...report }, null, 2),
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
