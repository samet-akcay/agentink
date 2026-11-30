import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { compositeAnnotations } from "../src/annotations/compositor.js";
import { normalizeFolderPath, resolveColorEnabled } from "../src/config.js";
import { getDeviceProfile } from "../src/devices.js";
import { handleMcpRequest } from "../src/mcp.js";
import { buildReviewPacketHtml } from "../src/renderer/template.js";
import { installAgentSetup } from "../src/setup.js";
import { LocalFolderTransport } from "../src/transports/local.js";
import { RemarkableUsbTransport } from "../src/transports/usb.js";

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

describe("review packet HTML template", () => {
  it("renders numbered sections, verdict checkboxes, Mermaid block, and Paper Pro page box", () => {
    const device = getDeviceProfile("paper-pro");
    const { html, title } = buildReviewPacketHtml({
      markdown: "# Auth Redesign\n\n## Goals\n\nKeep it simple.\n\n## Flow\n\n```mermaid\nflowchart TD\nA-->B\n```\n",
      device,
      layout: "cornell",
      appendSketchPage: true,
    });

    expect(title).toBe("Auth Redesign");
    expect(html).toContain("size: 509pt 679pt;");
    expect(html).toContain("§1");
    expect(html).toContain("§2");
    expect(html).toContain("NOTES &amp; REDLINES");
    expect(html).toContain("Sketches &amp; Overall Feedback");
    expect(html).toContain('<div class="mermaid">');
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
});

describe("agent setup installer", () => {
  it("installs SKILL.md into project directories and outputs MCP snippets", () => {
    const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-setup-"));
    try {
      const results = installAgentSetup({
        target: "all",
        projectDir: tmpProject,
      });
      expect(results).toHaveLength(3);
      for (const r of results) {
        expect(r.written).toBe(true);
        expect(fs.existsSync(r.skillPath)).toBe(true);
        expect(fs.readFileSync(r.skillPath, "utf8")).toContain("name: agentink");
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
            // Accidental blank page created by swiping past the last page — no redir, no rmPage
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

describe("local folder transport", () => {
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

    // Refuses root "/" folder via MCP too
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

    // Unknown tool returns JSON-RPC -32601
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
        res.end(
          JSON.stringify(
            docs.map(({ pdfBytes: _ignored, ...meta }) => meta)
          )
        );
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

      // Duplicate name is refused by default to avoid cluttering tablet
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
