import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { compositeAnnotations } from "../src/annotations/compositor.js";
import {
  generateCompletionScript,
  handleHiddenCompletion,
} from "../src/completion.js";
import {
  loadConfig,
  normalizeFolderPath,
  resetConfig,
  resolveColorEnabled,
  saveConfig,
} from "../src/config.js";
import {
  getCachedDocumentNames,
  listDocuments,
  matchesWatchTrigger,
  parseWatchTrigger,
  pullDocument,
  recordCachedDocuments,
  renderMarkdownDocument,
  sendDocument,
  waitForDocument,
  watchDocuments,
} from "../src/core/index.js";
import type {
  CloudWatchBackend,
  PullResult,
  WatchableDocument,
  WatchSyncEvent,
  WatchTrigger,
} from "../src/transports/types.js";
import { findChromeBinary } from "../src/renderer/pdf.js";
import { getDeviceProfile } from "../src/devices.js";
import { handleMcpRequest } from "../src/mcp.js";
import { parseMarkdownFrontmatter } from "../src/renderer/frontmatter.js";
import { buildReviewPacketHtml } from "../src/renderer/template.js";
import { getThemePreset, THEME_IDS } from "../src/renderer/themes.js";
import { installAgentSetup } from "../src/setup.js";
import { LocalFolderTransport } from "../src/transports/local.js";
import { RemarkableUsbTransport } from "../src/transports/usb.js";

async function withTempConfigDir<T>(fn: (cfgDir: string) => T | Promise<T>): Promise<T> {
  const prevCfgDir = process.env.AGENTINK_CONFIG_DIR;
  const prevNoKeychain = process.env.AGENTINK_DISABLE_KEYCHAIN;
  const tmpCfg = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-cfg-"));
  process.env.AGENTINK_CONFIG_DIR = tmpCfg;
  process.env.AGENTINK_DISABLE_KEYCHAIN = "1";
  try {
    return await fn(tmpCfg);
  } finally {
    if (prevCfgDir === undefined) delete process.env.AGENTINK_CONFIG_DIR;
    else process.env.AGENTINK_CONFIG_DIR = prevCfgDir;
    if (prevNoKeychain === undefined) delete process.env.AGENTINK_DISABLE_KEYCHAIN;
    else process.env.AGENTINK_DISABLE_KEYCHAIN = prevNoKeychain;
    fs.rmSync(tmpCfg, { recursive: true, force: true });
  }
}

describe("folder sandboxing", () => {
  it("normalizes valid folder paths", () => {
    expect(normalizeFolderPath("AgentInk")).toBe("/AgentInk");
    expect(normalizeFolderPath("/AgentInk/")).toBe("/AgentInk");
    expect(normalizeFolderPath("/Work/Reviews/")).toBe("/Work/Reviews");
  });

  it("refuses root or traversal paths", () => {
    expect(() => normalizeFolderPath("/")).toThrow();
    expect(() => normalizeFolderPath("   /  ")).toThrow();
    expect(() => normalizeFolderPath("/AgentInk/../Secrets")).toThrow();
  });
});

describe("themes, frontmatter, and template styling", () => {
  it("renders review theme with numbered sections, verdict checkboxes, Mermaid, and Paper Pro box", () => {
    const device = getDeviceProfile("paper-pro");
    const { html, title, resolved } = buildReviewPacketHtml({
      markdown: "# Auth Redesign\n\n## Goals\n\nKeep it simple.\n\n## Flow\n\n```mermaid\nflowchart TD\nA-->B\n```\n",
      device,
      theme: "review",
    });

    expect(title).toBe("Auth Redesign");
    expect(resolved.theme).toBe("review");
    expect(resolved.layout).toBe("cornell");
    expect(resolved.appendSketchPage).toBe(true);
    expect(html).toContain("size: 509pt 679pt;");
    expect(html).toContain("§1");
    expect(html).toContain("§2");
    expect(html).toContain("NOTES &amp; REDLINES");
    expect(html).toContain("Sketches &amp; Overall Feedback");
    expect(html).toContain('<div class="mermaid">');
  });

  it("supports editorial, spec, and minimal presets with distinct chrome and typography", () => {
    const rm2 = getDeviceProfile("rm2");

    const editorial = buildReviewPacketHtml({
      markdown: "# On Calm Software\n\n## Introduction\n\nLong-form essay prose.",
      device: rm2,
      theme: "editorial",
      author: "Samet Akcay",
      subtitle: "Notes on slow tools",
    });
    expect(editorial.resolved.layout).toBe("clean");
    expect(editorial.resolved.sectionNumbers).toBe(false);
    expect(editorial.resolved.pageNumbers).toBe(true);
    expect(editorial.resolved.appendSketchPage).toBe(false);
    expect(editorial.resolved.margin).toBe("wide");
    expect(editorial.html).toContain("editorial-header");
    expect(editorial.html).toContain("Samet Akcay");
    expect(editorial.html).toContain("@bottom-right");
    expect(editorial.html).not.toContain("NOTES &amp; REDLINES");
    expect(editorial.html).not.toContain("Approve");
    expect(editorial.html).not.toContain("§1");

    const spec = buildReviewPacketHtml({
      markdown: "# Gateway Spec\n\n## Overview\n\nDetails.",
      device: rm2,
      theme: "spec",
    });
    expect(spec.resolved.layout).toBe("clean");
    expect(spec.resolved.sectionNumbers).toBe(true);
    expect(spec.resolved.pageNumbers).toBe(true);
    expect(spec.resolved.appendSketchPage).toBe(false);
    expect(spec.html).toContain("Technical Specification");
    expect(spec.html).toContain("§1");
    expect(spec.html).not.toContain("Approve");

    const minimal = buildReviewPacketHtml({
      markdown: "# Plain Notes\n\n## Section A\n\nBody text.",
      device: rm2,
      theme: "minimal",
    });
    expect(minimal.resolved.header).toBe("none");
    expect(minimal.resolved.sectionNumbers).toBe(false);
    expect(minimal.resolved.pageNumbers).toBe(false);
    expect(minimal.html).toContain("<h1>Plain Notes</h1>");
    expect(minimal.html).not.toContain('<header class="packet-header');
    expect(minimal.html).not.toContain('<header class="editorial-header');
  });

  it("parses YAML frontmatter and respects CLI override precedence", () => {
    const md = [
      "---",
      "title: Frontmatter Title",
      "author: Ada Lovelace",
      "theme: editorial",
      "device: rm2",
      "font: mono",
      "font_size: 12",
      "margin: compact",
      "page_numbers: false",
      "---",
      "",
      "# Ignored H1 When Frontmatter Overrides",
      "",
      "Hello world.",
    ].join("\n");

    const parsed = parseMarkdownFrontmatter(md);
    expect(parsed.frontmatter).toMatchObject({
      title: "Frontmatter Title",
      author: "Ada Lovelace",
      theme: "editorial",
      device: "rm2",
      font: "mono",
      fontSize: 12,
      margin: "compact",
      pageNumbers: false,
    });

    const out = buildReviewPacketHtml({
      markdown: md,
      device: getDeviceProfile("rm2"),
      title: "CLI Title",
      font: "sans",
      customCss: "body { letter-spacing: 0.01em; }</style>",
    });
    expect(out.title).toBe("CLI Title");
    expect(out.resolved.theme).toBe("editorial");
    expect(out.resolved.font).toBe("sans");
    expect(out.resolved.fontSizePt).toBe(12);
    expect(out.resolved.margin).toBe("compact");
    expect(out.resolved.pageNumbers).toBe(false);
    expect(out.html).toContain("letter-spacing: 0.01em;");
    expect(out.html).toContain("<\\/style>");
  });

  it("throws on invalid frontmatter enum values", () => {
    expect(() =>
      parseMarkdownFrontmatter("---\ntheme: nonexistent\n---\n# Hi\n")
    ).toThrow(/Unknown theme/);
  });

  it("renders semantic callouts in both color and monochrome modes", () => {
    const paperPro = getDeviceProfile("paper-pro");
    const md = [
      "# Callout Test",
      "",
      "> [!QUESTION]",
      "> Should we split this into two services?",
      "",
      "> [!ASSUMPTION]",
      "> Latency budget is under 50ms.",
      "",
      "> [!RISK]",
      "> Token rotation requires zero downtime.",
    ].join("\n");

    const colorOut = buildReviewPacketHtml({
      markdown: md,
      device: paperPro,
      layout: "cornell",
      colorMode: "color",
      appendSketchPage: false,
    });
    expect(colorOut.html).toContain("callout-question");
    expect(colorOut.html).toContain("callout-assumption");
    expect(colorOut.html).toContain("callout-risk");
    expect(colorOut.html).toContain("#b45309");

    const monoOut = buildReviewPacketHtml({
      markdown: md,
      device: paperPro,
      layout: "cornell",
      colorMode: "mono",
      appendSketchPage: false,
    });
    expect(monoOut.html).toContain("callout-question");
    expect(monoOut.html).toContain("2.5pt dashed #111111");
    expect(monoOut.html).not.toContain("#b45309");

    expect(resolveColorEnabled("auto", true)).toBe(true);
    expect(resolveColorEnabled("auto", false)).toBe(false);
    expect(resolveColorEnabled("mono", true)).toBe(false);
    expect(resolveColorEnabled("color", false)).toBe(true);
  });

  it("exposes all four built-in themes cleanly", () => {
    expect(THEME_IDS).toEqual(["review", "spec", "editorial", "minimal"]);
    expect(getThemePreset("editorial").margin).toBe("wide");
  });
});

describe("config defaults and migration", () => {
  it("migrates legacy v0.3.0 snapshot defaults to auto while preserving explicit overrides", async () => {
    await withTempConfigDir((cfgDir) => {
      // Simulate untouched v0.3.0 config snapshot
      fs.writeFileSync(
        path.join(cfgDir, "config.json"),
        JSON.stringify({
          folder: "/AgentInk",
          device: "rm2",
          transport: "local",
          layout: "cornell",
          appendSketchPage: true,
        })
      );
      const migrated = loadConfig();
      expect(migrated.device).toBe("rm2");
      expect(migrated.layout).toBe("auto");
      expect(migrated.appendSketchPage).toBe("auto");

      // Simulate v0.3.0 config where user explicitly chose clean + no sketch page
      fs.writeFileSync(
        path.join(cfgDir, "config.json"),
        JSON.stringify({
          folder: "/AgentInk",
          device: "rm2",
          transport: "local",
          layout: "clean",
          appendSketchPage: false,
        })
      );
      const preserved = loadConfig();
      expect(preserved.layout).toBe("clean");
      expect(preserved.appendSketchPage).toBe(false);

      saveConfig({ theme: "spec", margin: "wide" });
      expect(loadConfig().theme).toBe("spec");
      expect(loadConfig().margin).toBe("wide");

      const reset = resetConfig();
      expect(reset.theme).toBe("review");
      expect(reset.margin).toBe("auto");
    });
  });
});

describe("agent setup installer", () => {
  it("installs CLI-first SKILL.md into project directories and outputs optional MCP snippets", () => {
    const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-setup-"));
    try {
      const results = installAgentSetup({
        target: "all",
        projectDir: tmpProject,
      });
      expect(results).toHaveLength(5);
      for (const r of results) {
        expect(r.written).toBe(true);
        expect(fs.existsSync(r.skillPath)).toBe(true);
        const content = fs.readFileSync(r.skillPath, "utf8");
        expect(content).toContain("name: agentink");
        expect(content).toContain("agentink send");
        expect(r.mcpSnippet).toContain("agentink");
      }

      const opencode = results.find((r) => r.target === "opencode");
      expect(opencode).toBeDefined();
      expect(JSON.parse(opencode!.mcpSnippet)).toEqual({
        mcp: {
          servers: {
            agentink: {
              type: "local",
              command: ["npx", "-y", "agentink", "mcp"],
            },
          },
        },
      });
    } finally {
      fs.rmSync(tmpProject, { recursive: true, force: true });
    }
  });
});

describe("shell completion generator & document cache", () => {
  it("generates zsh, bash, and fish scripts covering commands, themes, devices, and docs", () => {
    for (const shell of ["zsh", "bash", "fish"] as const) {
      const script = generateCompletionScript(shell);
      expect(script).toContain("agentink");
      expect(script).toContain("editorial");
      expect(script).toContain("paper-pro");
      expect(script).toContain("__complete docs");
    }
  });

  it("records and returns cached document names for completion", async () => {
    await withTempConfigDir(() => {
      recordCachedDocuments([
        { name: "Rate Limiter RFC", folder: "/AgentInk", transport: "local" },
        { name: "Auth Redesign", folder: "/AgentInk", transport: "local" },
      ]);
      expect(getCachedDocumentNames()).toEqual(["Rate Limiter RFC", "Auth Redesign"]);
      expect(handleHiddenCompletion("docs")).toEqual(["Rate Limiter RFC", "Auth Redesign"]);
      expect(handleHiddenCompletion("themes")).toEqual(["review", "spec", "editorial", "minimal"]);
    });
  });
});

describe("annotation compositor", () => {
  it("preserves original pages and extracts legacy text highlights", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([509, 679]);
    const originalPdfBytes = await doc.save();

    const highlightPages = new Map([
      [
        "0",
        [
          [
            {
              text: "Safety-first folder sandboxing",
              color: 3,
              start: 0,
              length: 30,
              rects: [{ x: 40, y: 100, width: 200, height: 14 }],
            },
          ],
        ],
      ],
    ]);

    const result = await compositeAnnotations({
      originalPdfBytes,
      rmPages: new Map(),
      highlightPages,
    });

    expect(result.totalPageCount).toBe(1);
    expect(result.annotatedPageCount).toBe(1);
    expect(result.highlights).toHaveLength(1);
    expect(result.highlights[0].text).toBe("Safety-first folder sandboxing");
  });

  it("skips accidental swipe-past blank pages that have no ink", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([509, 679]);
    const originalPdfBytes = await doc.save();

    const result = await compositeAnnotations({
      originalPdfBytes,
      content: {
        cPages: {
          lastOpened: { timestamp: "1:1", value: "p1" },
          original: { timestamp: "1:1", value: 1 },
          pages: [
            { id: "p1", idx: { timestamp: "1:1", value: "ba" }, redir: { timestamp: "1:1", value: 0 } },
            { id: "p2-empty", idx: { timestamp: "1:2", value: "bb" } },
          ],
        },
      } as never,
      rmPages: new Map(),
      highlightPages: new Map(),
    });

    expect(result.totalPageCount).toBe(1);
  });
});

describe("local folder transport & core service round-trip", () => {
  it("pushes, lists, and pulls PDFs inside a scoped folder", async () => {
    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-test-"));
    try {
      const transport = new LocalFolderTransport(tmpBase);
      const doc = await PDFDocument.create();
      doc.addPage([509, 679]);
      const pdfBytes = await doc.save();

      const pushed = await transport.push({
        name: "Test Proposal",
        pdfBytes,
        folder: "/AgentInk",
      });
      expect(fs.existsSync(pushed.location)).toBe(true);

      const docs = await transport.list("/AgentInk");
      expect(docs).toHaveLength(1);
      expect(docs[0].name).toBe("Test Proposal");

      const outDir = path.join(tmpBase, "out");
      const pulled = await transport.pull({
        query: "Test",
        folder: "/AgentInk",
        outputDir: outDir,
        renderPngs: false,
      });
      expect(fs.existsSync(pulled.annotatedPdfPath)).toBe(true);
    } finally {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    }
  });

  it("renders markdown to PDF, sends to local transport, lists, and pulls --latest", async () => {
    const hasChrome = await findChromeBinary().then(
      () => true,
      () => false
    );
    if (!hasChrome) return;

    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-core-e2e-"));
    await withTempConfigDir(async () => {
      try {
        saveConfig({
          transport: "local",
          localDir: tmpBase,
          folder: "/AgentInk",
        });

        const mdPath = path.join(tmpBase, "notes.md");
        fs.writeFileSync(mdPath, "# Quick Note\n\n## Idea\n\nTest end-to-end rendering.", "utf8");

        const outPdf = path.join(tmpBase, "notes.editorial.pdf");
        const rendered = await renderMarkdownDocument({
          filePath: mdPath,
          theme: "editorial",
          outPath: outPdf,
        });
        expect(fs.existsSync(outPdf)).toBe(true);
        expect(rendered.bytes).toBeGreaterThan(1000);
        const loaded = await PDFDocument.load(rendered.pdfBytes);
        expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);

        const sent = await sendDocument({
          filePath: mdPath,
          theme: "spec",
        });
        expect(sent.name).toBe("Quick Note");

        const listed = await listDocuments();
        expect(listed.documents.map((d) => d.name)).toContain("Quick Note");
        expect(getCachedDocumentNames()).toContain("Quick Note");

        const pulled = await pullDocument({
          latest: true,
          outputDir: path.join(tmpBase, "pulled"),
          renderPngs: false,
        });
        expect(pulled.document.name).toBe("Quick Note");
        expect(fs.existsSync(pulled.annotatedPdfPath)).toBe(true);
      } finally {
        fs.rmSync(tmpBase, { recursive: true, force: true });
      }
    });
  }, 30_000);
});

describe("MCP server protocol handler", () => {
  it("handles initialize, notifications, tools/list, and sandboxed error handling", async () => {
    const init = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });
    expect(init?.id).toBe(1);
    expect((init?.result as { protocolVersion: string }).protocolVersion).toBe("2025-03-26");

    const notif = await handleMcpRequest({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    expect(notif).toBeNull();

    const list = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
    });
    const tools = (list?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      "send_for_review",
      "list_reviews",
      "pull_review",
      "agentink_status",
    ]);

    const badFolder = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "list_reviews",
        arguments: { folder: "/", transport: "local" },
      },
    });
    expect((badFolder?.result as { isError?: boolean }).isError).toBe(true);

    const unknown = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "delete_everything", arguments: {} },
    });
    expect(unknown?.error?.code).toBe(-32601);
  });
});

describe("reMarkable USB transport", () => {
  it("lists, pushes, guards duplicates, and pulls rendered PDFs over HTTP", async () => {
    const sampleDoc = await PDFDocument.create();
    sampleDoc.addPage([509, 679]);
    const samplePdfBytes = await sampleDoc.save();

    const folderId = "folder-agentink-1";
    const docs: Array<{
      ID: string;
      Type: string;
      VissibleName: string;
      Parent: string;
      ModifiedClient: string;
      fileType: string;
      pdfBytes: Uint8Array;
    }> = [];

    const server = http.createServer((req, res) => {
      const url = req.url ?? "/";

      if (req.method === "GET" && url === "/documents/") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify([
            {
              ID: folderId,
              Type: "CollectionType",
              VissibleName: "AgentInk",
              Parent: "",
            },
          ])
        );
        return;
      }

      if (req.method === "GET" && url === `/documents/${folderId}`) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(docs.map(({ pdfBytes: _ignored, ...meta }) => meta)));
        return;
      }

      if (req.method === "POST" && url === "/upload") {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const raw = Buffer.concat(chunks).toString("latin1");
          const match = raw.match(/filename="([^"]+)"/);
          const filename = match?.[1] ?? "Uploaded.pdf";
          const id = `doc-${docs.length + 1}`;
          docs.push({
            ID: id,
            Type: "DocumentType",
            VissibleName: filename.replace(/\.pdf$/i, ""),
            Parent: folderId,
            ModifiedClient: new Date().toISOString(),
            fileType: "pdf",
            pdfBytes: samplePdfBytes,
          });
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end("ok");
        });
        return;
      }

      const dlMatch = url.match(/^\/download\/([^/]+)\/placeholder$/);
      if (req.method === "GET" && dlMatch) {
        const found = docs.find((d) => d.ID === dlMatch[1]);
        if (!found) {
          res.writeHead(404);
          res.end();
          return;
        }
        res.writeHead(200, { "Content-Type": "application/pdf" });
        res.end(Buffer.from(found.pdfBytes));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("Failed to bind test HTTP server");
    }

    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-usb-test-"));
    try {
      const usb = new RemarkableUsbTransport(`http://127.0.0.1:${address.port}`);

      const status = await usb.checkConnection("/AgentInk");
      expect(status.reachable).toBe(true);
      expect(status.folderExists).toBe(true);
      expect(status.docCountInFolder).toBe(0);

      const pushed = await usb.push({
        name: "USB Design Spec",
        pdfBytes: samplePdfBytes,
        folder: "/AgentInk",
      });
      expect(pushed.location).toBe("usb:/AgentInk/USB Design Spec");

      await expect(
        usb.push({
          name: "USB Design Spec",
          pdfBytes: samplePdfBytes,
          folder: "/AgentInk",
        })
      ).rejects.toThrow(/already exists/);

      const listed = await usb.list("/AgentInk");
      expect(listed).toHaveLength(1);
      expect(listed[0].source).toBe("usb");

      const pulled = await usb.pull({
        query: "USB Design",
        folder: "/AgentInk",
        outputDir: tmpOut,
        renderPngs: false,
      });
      expect(pulled.totalPageCount).toBe(1);
      expect(fs.existsSync(pulled.annotatedPdfPath)).toBe(true);
    } finally {
      server.close();
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  });
});

describe("watch and send --wait triggers", () => {
  function createMockWatchBackend(initialDocs: WatchableDocument[]) {
    const docs = initialDocs.map((d) => ({ ...d, tags: [...d.tags], pageTags: [...d.pageTags] }));
    const ackCalls: Array<{
      id: string;
      trigger: WatchTrigger | null;
      archiveFolder?: string;
    }> = [];
    const pullCalls: string[] = [];
    let resetCalls = 0;
    let failFirstListen = false;

    const eventQueue: WatchSyncEvent[] = [];
    let notifyWaiter: (() => void) | null = null;

    const pushSyncEvent = (ev: WatchSyncEvent) => {
      eventQueue.push(ev);
      if (notifyWaiter) {
        const wake = notifyWaiter;
        notifyWaiter = null;
        wake();
      }
    };

    const backend: CloudWatchBackend = {
      async listWatchableDocuments(folder) {
        return docs
          .filter((d) => d.folder === folder)
          .map((d) => ({ ...d, tags: [...d.tags], pageTags: [...d.pageTags] }));
      },
      async pullByDocument(doc, options): Promise<PullResult> {
        pullCalls.push(`${doc.id}:${doc.hash}`);
        fs.mkdirSync(options.outputDir, { recursive: true });
        const pdfPath = path.join(options.outputDir, `${doc.name}.annotated.pdf`);
        fs.writeFileSync(pdfPath, "%PDF-1.4\n%mock\n");
        return {
          document: {
            id: doc.id,
            name: doc.name,
            folder: doc.folder,
            lastModified: doc.lastModified,
            hasAnnotations: true,
            pinned: doc.pinned,
            tags: [...doc.tags],
            source: "cloud",
          },
          originalPdfPath: pdfPath,
          annotatedPdfPath: pdfPath,
          pngPaths: [],
          annotatedPageCount: 1,
          totalPageCount: 2,
          highlights: [],
        };
      },
      async acknowledgeDocument(doc, trigger, archiveFolder) {
        ackCalls.push({ id: doc.id, trigger, archiveFolder });
        const found = docs.find((d) => d.id === doc.id);
        let acknowledged = false;
        if (found && trigger?.kind === "star" && found.pinned) {
          found.pinned = false;
          acknowledged = true;
        } else if (found && trigger?.kind === "tag") {
          const needle = trigger.tag.toLowerCase();
          const before = found.tags.length + found.pageTags.length;
          found.tags = found.tags.filter((t) => t.toLowerCase() !== needle);
          found.pageTags = found.pageTags.filter((t) => t.toLowerCase() !== needle);
          acknowledged = found.tags.length + found.pageTags.length < before;
        }
        if (found && archiveFolder) {
          found.folder = archiveFolder;
        }
        return { acknowledged, archivedTo: archiveFolder };
      },
      async *listenSyncEvents(signal) {
        if (failFirstListen) {
          failFirstListen = false;
          throw new Error("session token expired");
        }
        while (!signal?.aborted) {
          if (eventQueue.length > 0) {
            yield eventQueue.shift()!;
            continue;
          }
          await new Promise<void>((resolve) => {
            const onAbort = () => {
              notifyWaiter = null;
              resolve();
            };
            signal?.addEventListener("abort", onAbort, { once: true });
            notifyWaiter = () => {
              signal?.removeEventListener("abort", onAbort);
              resolve();
            };
          });
        }
      },
      async resetSession() {
        resetCalls += 1;
      },
    };

    return {
      backend,
      docs,
      ackCalls,
      pullCalls,
      pushSyncEvent,
      getResetCalls: () => resetCalls,
      setFailFirstListen: (v: boolean) => {
        failFirstListen = v;
      },
    };
  }

  it("parses and matches star and tag triggers (including page tags)", () => {
    expect(parseWatchTrigger()).toEqual({ kind: "tag", tag: "agent" });
    expect(parseWatchTrigger("star")).toEqual({ kind: "star" });
    expect(parseWatchTrigger("FAVORITE")).toEqual({ kind: "star" });
    expect(parseWatchTrigger("tag:send-back")).toEqual({ kind: "tag", tag: "send-back" });
    expect(() => parseWatchTrigger("tag:")).toThrow(/non-empty/);
    expect(() => parseWatchTrigger("bogus")).toThrow(/Invalid trigger/);

    const doc: WatchableDocument = {
      id: "d1",
      hash: "h1",
      name: "Spec",
      folder: "/AgentInk",
      pinned: true,
      tags: ["RFC"],
      pageTags: ["Send-Back"],
      fileType: "pdf",
    };

    expect(matchesWatchTrigger(doc, { kind: "star" })).toBe(true);
    expect(matchesWatchTrigger(doc, { kind: "tag", tag: "rfc" })).toBe(true);
    expect(matchesWatchTrigger(doc, { kind: "tag", tag: "send-back" })).toBe(true);
    expect(matchesWatchTrigger(doc, { kind: "tag", tag: "other" })).toBe(false);
  });

  it("pulls starred docs in --once mode, sends ack + archive receipt, and runs --exec hook", async () => {
    await withTempConfigDir(async () => {
      const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-watch-once-"));
      const hookMarker = path.join(tmpOut, "hook-output.txt");
      try {
        const mock = createMockWatchBackend([
          {
            id: "doc-1",
            hash: "hash-1",
            name: "Auth RFC",
            folder: "/AgentInk",
            pinned: true,
            tags: [],
            pageTags: [],
            fileType: "pdf",
          },
          {
            id: "doc-2",
            hash: "hash-2",
            name: "Unstarred Draft",
            folder: "/AgentInk",
            pinned: false,
            tags: [],
            pageTags: [],
            fileType: "pdf",
          },
        ]);

        const events = await watchDocuments({
          folder: "/AgentInk",
          trigger: "star",
          outputDir: tmpOut,
          archiveFolder: "/AgentInk/Done",
          once: true,
          renderPngs: false,
          execCommand: `printf '%s|%s' "$AGENTINK_DOC_NAME" "$AGENTINK_RESULT_FILE" > "${hookMarker}"`,
          backend: mock.backend,
        });

        expect(events).toHaveLength(1);
        expect(events[0].pull.document.name).toBe("Auth RFC");
        expect(events[0].acknowledged).toBe(true);
        expect(events[0].archivedTo).toBe("/AgentInk/Done");
        expect(fs.existsSync(events[0].resultFile)).toBe(true);
        expect(mock.docs[0].pinned).toBe(false);
        expect(mock.docs[0].folder).toBe("/AgentInk/Done");
        expect(mock.ackCalls).toHaveLength(1);

        const hookContent = fs.readFileSync(hookMarker, "utf8");
        expect(hookContent).toContain("Auth RFC|");
        expect(hookContent).toContain(".pull.json");
      } finally {
        fs.rmSync(tmpOut, { recursive: true, force: true });
      }
    });
  });

  it("supports live WebSocket sync events, ignores self events, and deduplicates with --no-ack", async () => {
    await withTempConfigDir(async () => {
      const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-watch-live-"));
      try {
        const mock = createMockWatchBackend([
          {
            id: "doc-live",
            hash: "h-v1",
            name: "Live Spec",
            folder: "/AgentInk",
            pinned: false,
            tags: [],
            pageTags: [],
            fileType: "pdf",
          },
        ]);

        const controller = new AbortController();
        const pulledNames: string[] = [];

        const watchPromise = watchDocuments({
          folder: "/AgentInk",
          trigger: "tag:ready",
          outputDir: tmpOut,
          ack: false,
          renderPngs: false,
          pollIntervalMs: 0,
          signal: controller.signal,
          backend: mock.backend,
          onPull: (ev) => {
            pulledNames.push(`${ev.pull.document.name}:${mock.docs[0].hash}`);
            if (pulledNames.length === 2) {
              controller.abort();
            }
          },
        });

        await new Promise((r) => setTimeout(r, 30));

        // Tag document via pageTag and emit a self-device event first (should be ignored)
        mock.docs[0].pageTags = ["ready"];
        mock.pushSyncEvent({ sourceDeviceId: "self", isSelf: true });
        await new Promise((r) => setTimeout(r, 30));
        expect(pulledNames).toHaveLength(0);

        // Remote device sync event triggers first pull
        mock.pushSyncEvent({ sourceDeviceId: "tablet", isSelf: false });
        await new Promise((r) => setTimeout(r, 40));
        expect(pulledNames).toEqual(["Live Spec:h-v1"]);

        // Another sync with same hash shouldn't duplicate even though ack=false
        mock.pushSyncEvent({ sourceDeviceId: "tablet", isSelf: false });
        await new Promise((r) => setTimeout(r, 40));
        expect(pulledNames).toEqual(["Live Spec:h-v1"]);

        // New edit updates hash -> triggers second pull and stops controller
        mock.docs[0].hash = "h-v2";
        mock.pushSyncEvent({ sourceDeviceId: "tablet", isSelf: false });

        const events = await watchPromise;
        expect(events).toHaveLength(2);
        expect(mock.ackCalls).toHaveLength(0);
      } finally {
        fs.rmSync(tmpOut, { recursive: true, force: true });
      }
    });
  });

  it("waitForDocument defaults to tag:agent, respects config.watchTrigger, and targets only the sent doc", async () => {
    await withTempConfigDir(async () => {
      const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-wait-"));
      try {
        expect(loadConfig().watchTrigger).toBe("tag:agent");

        const mock = createMockWatchBackend([
          {
            id: "other-doc",
            hash: "h-other",
            name: "Other Tagged Doc",
            folder: "/AgentInk",
            pinned: true,
            tags: ["agent"],
            pageTags: [],
            fileType: "pdf",
          },
          {
            id: "target-doc",
            hash: "h-target",
            name: "My Proposal",
            folder: "/AgentInk",
            pinned: false,
            tags: [],
            pageTags: [],
            fileType: "pdf",
          },
        ]);

        // 1) Times out if target stays untagged (even though other-doc HAS tag "agent")
        await expect(
          waitForDocument({
            docId: "target-doc",
            docName: "My Proposal",
            folder: "/AgentInk",
            outputDir: tmpOut,
            renderPngs: false,
            pollIntervalMs: 0,
            timeoutMs: 80,
            backend: mock.backend,
          })
        ).rejects.toThrow(/Timed out/);
        expect(mock.pullCalls).toHaveLength(0);

        // 2) Succeeds the moment target-doc is tagged "agent" (default trigger)
        const waitPromise = waitForDocument({
          docId: "target-doc",
          docName: "My Proposal",
          folder: "/AgentInk",
          outputDir: tmpOut,
          renderPngs: false,
          pollIntervalMs: 0,
          backend: mock.backend,
        });

        await new Promise((r) => setTimeout(r, 30));
        mock.docs[1].tags = ["agent"];
        mock.pushSyncEvent({ sourceDeviceId: "tablet", isSelf: false });

        const result = await waitPromise;
        expect(result.trigger).toBe("tag:agent");
        expect(result.pull.document.id).toBe("target-doc");
        expect(result.acknowledged).toBe(true);
        expect(mock.docs[1].tags).toEqual([]);
        expect(mock.docs[0].tags).toEqual(["agent"]); // Untouched!

        // 3) Respects configured watchTrigger = "star" when trigger arg is omitted
        saveConfig({ watchTrigger: "star" });
        mock.docs[1].hash = "h-target-2";
        const waitStarPromise = waitForDocument({
          docId: "target-doc",
          docName: "My Proposal",
          folder: "/AgentInk",
          outputDir: tmpOut,
          renderPngs: false,
          pollIntervalMs: 0,
          backend: mock.backend,
        });

        await new Promise((r) => setTimeout(r, 30));
        mock.docs[1].pinned = true;
        mock.pushSyncEvent({ sourceDeviceId: "tablet", isSelf: false });

        const starResult = await waitStarPromise;
        expect(starResult.trigger).toBe("star");
        expect(starResult.acknowledged).toBe(true);
        expect(mock.docs[1].pinned).toBe(false);
      } finally {
        fs.rmSync(tmpOut, { recursive: true, force: true });
      }
    });
  });

  it("recovers from listener disconnect by resetting session and scanning again", async () => {
    await withTempConfigDir(async () => {
      const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-watch-recover-"));
      try {
        const mock = createMockWatchBackend([
          {
            id: "doc-rec",
            hash: "h1",
            name: "Recovered Doc",
            folder: "/AgentInk",
            pinned: false,
            tags: [],
            pageTags: [],
            fileType: "pdf",
          },
        ]);
        mock.setFailFirstListen(true);

        const waitPromise = waitForDocument({
          docId: "doc-rec",
          docName: "Recovered Doc",
          folder: "/AgentInk",
          outputDir: tmpOut,
          renderPngs: false,
          pollIntervalMs: 0,
          backend: mock.backend,
        });

        // Tag while listener is recovering during backoff
        setTimeout(() => {
          mock.docs[0].pageTags = ["agent"];
        }, 100);

        const ev = await waitPromise;
        expect(ev.pull.document.name).toBe("Recovered Doc");
        expect(mock.getResetCalls()).toBeGreaterThanOrEqual(1);
      } finally {
        fs.rmSync(tmpOut, { recursive: true, force: true });
      }
    });
  }, 10_000);
});

describe("CLI smoke checks", () => {
  it("displays grouped help, completion scripts, and lists themes/devices cleanly", () => {
    const help = execFileSync("npx", ["tsx", "src/cli.ts", "-h"], { encoding: "utf8" });
    expect(help).toContain("Documents:");
    expect(help).toContain("watch");
    expect(help).toContain("Styling & Devices:");
    expect(help).toContain("Setup & Sync:");
    expect(help).toContain("completion");

    const watchHelp = execFileSync("npx", ["tsx", "src/cli.ts", "watch", "-h"], {
      encoding: "utf8",
    });
    expect(watchHelp).toContain("--on <trigger>");
    expect(watchHelp).toContain("--archive-folder");
    expect(watchHelp).toContain("--exec <command>");

    const themesOut = execFileSync("npx", ["tsx", "src/cli.ts", "themes", "--json"], {
      encoding: "utf8",
    });
    const themesJson = JSON.parse(themesOut) as { themes: Array<{ id: string }> };
    expect(themesJson.themes.map((t) => t.id)).toEqual([
      "review",
      "spec",
      "editorial",
      "minimal",
    ]);

    const devicesOut = execFileSync("npx", ["tsx", "src/cli.ts", "devices", "--json"], {
      encoding: "utf8",
    });
    const devicesJson = JSON.parse(devicesOut) as { devices: Array<{ id: string }> };
    expect(devicesJson.devices.map((d) => d.id)).toContain("paper-pro");

    const zshComp = execFileSync("npx", ["tsx", "src/cli.ts", "completion", "zsh"], {
      encoding: "utf8",
    });
    expect(zshComp).toContain("#compdef agentink");
    expect(zshComp).toContain("watch");
  }, 20_000);

  it("supports stdin rendering (`agentink render -`) with custom theme", async () => {
    const hasChrome = await findChromeBinary().then(
      () => true,
      () => false
    );
    if (!hasChrome) return;

    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-cli-stdin-"));
    try {
      const outPdf = path.join(tmpOut, "stdin-doc.pdf");
      const out = execFileSync(
        "npx",
        ["tsx", "src/cli.ts", "render", "-", "--theme", "editorial", "-o", outPdf, "--json"],
        {
          input: "# Stdin Essay\n\n## Section\n\nPiped directly into agentink.",
          encoding: "utf8",
        }
      );
      const parsed = JSON.parse(out) as { theme: string; pdfPath: string; bytes: number };
      expect(parsed.theme).toBe("editorial");
      expect(parsed.pdfPath).toBe(outPdf);
      expect(parsed.bytes).toBeGreaterThan(1000);
      expect(fs.existsSync(outPdf)).toBe(true);
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  }, 20_000);
});
