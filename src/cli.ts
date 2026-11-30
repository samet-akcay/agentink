#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import {
  getConfigPath,
  getTokenPath,
  loadConfig,
  loadTokenWithSource,
  normalizeFolderPath,
  resolveColorEnabled,
  saveConfig,
  type ColorMode,
  type LayoutKind,
  type TransportKind,
} from "./config.js";
import { DEVICES, getDeviceProfile, type DeviceId } from "./devices.js";
import { findChromeBinary, rasterizePdfToPngs, renderHtmlToPdf } from "./renderer/pdf.js";
import { buildReviewPacketHtml } from "./renderer/template.js";
import { startMcpStdioServer } from "./mcp.js";
import { installAgentSetup, type SetupTarget } from "./setup.js";
import { loginWithCode, RemarkableCloudTransport } from "./transports/cloud.js";
import { LocalFolderTransport } from "./transports/local.js";
import { RemarkableUsbTransport } from "./transports/usb.js";
import type { Transport } from "./transports/types.js";

function parseColorModeFlag(opts: {
  colorMode?: string;
  color?: boolean;
  mono?: boolean;
}, fallback: ColorMode): ColorMode {
  if (opts.mono) return "mono";
  if (opts.color) return "color";
  if (opts.colorMode) {
    if (opts.colorMode !== "auto" && opts.colorMode !== "color" && opts.colorMode !== "mono") {
      throw new Error(`Invalid color mode "${opts.colorMode}". Use "auto", "color", or "mono".`);
    }
    return opts.colorMode;
  }
  return fallback;
}

function createTransport(kind: TransportKind, localDir: string, usbHost?: string): Transport {
  if (kind === "local") {
    return new LocalFolderTransport(localDir);
  }
  if (kind === "usb") {
    return new RemarkableUsbTransport(usbHost);
  }
  return new RemarkableCloudTransport();
}

function defaultDocName(inputPath: string, extractedTitle?: string): string {
  const base = extractedTitle?.trim() || path.basename(inputPath, path.extname(inputPath));
  return base.replace(/[\/\\:*?"<>|]/g, "-").slice(0, 120);
}

const program = new Command();

program
  .name("agentink")
  .description(
    "Paper-in-the-loop design review for AI coding agents — push e-ink review packets to reMarkable and pull handwritten markup back."
  )
  .version("0.3.0");

program
  .command("login <code>")
  .description(
    "Pair with reMarkable Cloud using an 8-character code from https://my.remarkable.com/device/desktop/connect"
  )
  .action(async (code: string) => {
    const { tokenPath } = await loginWithCode(code);
    console.log(`Paired with reMarkable Cloud.`);
    console.log(`Device token saved to: ${tokenPath}`);
    console.log(`Run \`agentink status\` to verify connectivity.`);
  });

program
  .command("status")
  .alias("doctor")
  .description("Check configuration, Chrome PDF renderer, and reMarkable Cloud / USB connectivity")
  .option("--usb-host <url>", "Override USB web interface host (default http://10.11.99.1)")
  .option("--json", "Output JSON")
  .action(async (opts: { usbHost?: string; json?: boolean }) => {
    const cfg = loadConfig();
    const tokenInfo = loadTokenWithSource();
    const tokenPresent = Boolean(tokenInfo.token);

    let chromePath: string | null = null;
    let chromeError: string | null = null;
    try {
      chromePath = await findChromeBinary();
    } catch (err) {
      chromeError = err instanceof Error ? err.message : String(err);
    }

    let cloud: {
      connected: boolean;
      deviceId?: string;
      folderExists?: boolean;
      docCountInFolder?: number;
      error?: string;
    } = { connected: false };

    if (tokenPresent) {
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

    let usb: {
      reachable: boolean;
      host: string;
      folderExists?: boolean;
      docCountInFolder?: number;
      error?: string;
    } | null = null;

    if (cfg.transport === "usb" || opts.usbHost) {
      const usbTransport = new RemarkableUsbTransport(opts.usbHost ?? cfg.usbHost, 3_000);
      try {
        const info = await usbTransport.checkConnection(cfg.folder);
        usb = info;
      } catch (err) {
        usb = {
          reachable: false,
          host: usbTransport.baseUrl,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    const report = {
      configPath: getConfigPath(),
      tokenPath: getTokenPath(),
      tokenConfigured: tokenPresent,
      tokenSource: tokenInfo.source,
      config: cfg,
      deviceProfile: getDeviceProfile(cfg.device),
      chrome: chromePath ? { ok: true, path: chromePath } : { ok: false, error: chromeError },
      cloud,
      usb,
    };

    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }

    console.log("AgentInk Status");
    console.log("───────────────");
    console.log(`Transport : ${cfg.transport}`);
    console.log(`Device    : ${report.deviceProfile.name} (${report.deviceProfile.widthPt}×${report.deviceProfile.heightPt}pt)`);
    console.log(`Layout    : ${cfg.layout} (sketch page: ${cfg.appendSketchPage ? "on" : "off"}, color: ${cfg.colorMode} → ${resolveColorEnabled(cfg.colorMode, report.deviceProfile.color) ? "color" : "mono"})`);
    console.log(`Folder    : ${cfg.folder} (sandboxed scope)`);
    console.log(`Local dir : ${cfg.localDir}`);
    console.log(`USB host  : ${opts.usbHost ?? cfg.usbHost}`);
    console.log(`Chrome    : ${chromePath ? `OK (${chromePath})` : `MISSING — ${chromeError}`}`);
    if (!tokenPresent) {
      console.log(`Cloud     : Not paired (run \`agentink login <code>\`)`);
    } else if (cloud.connected) {
      console.log(
        `Cloud     : Connected via ${tokenInfo.source} (device ${cloud.deviceId}, ${cloud.docCountInFolder} doc(s) in ${cfg.folder})`
      );
    } else {
      console.log(`Cloud     : Error (${tokenInfo.source}) — ${cloud.error}`);
    }
    if (usb) {
      if (usb.reachable) {
        console.log(
          `USB       : Connected (${usb.host}, ${usb.folderExists ? `${usb.docCountInFolder} doc(s) in ${cfg.folder}` : `folder ${cfg.folder} not created on tablet yet`})`
        );
      } else {
        console.log(`USB       : Not reachable at ${usb.host}`);
      }
    }
  });

program
  .command("config")
  .description("View or update AgentInk defaults")
  .option("--device <id>", `Target device (${Object.keys(DEVICES).join(", ")})`)
  .option("--folder <path>", "Scoped folder on reMarkable Cloud (default: /AgentInk)")
  .option("--layout <layout>", "Review packet layout: cornell | clean")
  .option("--color-mode <mode>", "Color mode: auto | color | mono")
  .option("--transport <kind>", "Default transport: cloud | local | usb")
  .option("--local-dir <dir>", "Base directory for local folder transport")
  .option("--usb-host <url>", "USB web interface URL (default: http://10.11.99.1)")
  .option("--sketch-page <bool>", "Append dotted sketch page (true | false)")
  .action(
    (opts: {
      device?: string;
      folder?: string;
      layout?: string;
      colorMode?: string;
      transport?: string;
      localDir?: string;
      usbHost?: string;
      sketchPage?: string;
    }) => {
      const updates: Partial<ReturnType<typeof loadConfig>> = {};
      if (opts.device) {
        getDeviceProfile(opts.device);
        updates.device = opts.device as DeviceId;
      }
      if (opts.folder) {
        updates.folder = normalizeFolderPath(opts.folder);
      }
      if (opts.layout) {
        if (opts.layout !== "cornell" && opts.layout !== "clean") {
          throw new Error(`Invalid layout "${opts.layout}". Use "cornell" or "clean".`);
        }
        updates.layout = opts.layout as LayoutKind;
      }
      if (opts.colorMode) {
        updates.colorMode = parseColorModeFlag({ colorMode: opts.colorMode }, "auto");
      }
      if (opts.transport) {
        if (opts.transport !== "cloud" && opts.transport !== "local" && opts.transport !== "usb") {
          throw new Error(`Invalid transport "${opts.transport}". Use "cloud", "local", or "usb".`);
        }
        updates.transport = opts.transport as TransportKind;
      }
      if (opts.localDir) {
        updates.localDir = path.resolve(opts.localDir);
      }
      if (opts.usbHost) {
        updates.usbHost = opts.usbHost.trim();
      }
      if (opts.sketchPage !== undefined) {
        updates.appendSketchPage = opts.sketchPage === "true" || opts.sketchPage === "1";
      }

      const cfg = Object.keys(updates).length > 0 ? saveConfig(updates) : loadConfig();
      console.log(JSON.stringify(cfg, null, 2));
    }
  );

program
  .command("render <file>")
  .description("Render a Markdown file into an e-ink Review Packet PDF locally (without uploading)")
  .option("-o, --out <path>", "Output PDF file path")
  .option("--title <title>", "Override document title")
  .option("--device <id>", "Target device profile")
  .option("--layout <layout>", "Layout: cornell | clean")
  .option("--color-mode <mode>", "Color mode: auto | color | mono")
  .option("--color", "Force color palette even on monochrome device profiles")
  .option("--mono", "Force monochrome palette (great for RM2, Paper Pure, B&W printing)")
  .option("--no-sketch-page", "Omit the trailing blank dotted sketch page")
  .option("--png-dir <dir>", "Also rasterize pages to PNGs in this directory for preview")
  .option("--dpi <number>", "PNG preview DPI", "150")
  .option("--json", "Output JSON")
  .action(
    async (
      file: string,
      opts: {
        out?: string;
        title?: string;
        device?: string;
        layout?: string;
        colorMode?: string;
        color?: boolean;
        mono?: boolean;
        sketchPage?: boolean;
        pngDir?: string;
        dpi?: string;
        json?: boolean;
      }
    ) => {
      const cfg = loadConfig();
      const inputPath = path.resolve(file);
      if (!fs.existsSync(inputPath)) {
        throw new Error(`Input file not found: ${inputPath}`);
      }

      const markdown = fs.readFileSync(inputPath, "utf8");
      const device = getDeviceProfile(opts.device ?? cfg.device);
      const layout = (opts.layout ?? cfg.layout) as LayoutKind;
      const colorMode = parseColorModeFlag(opts, cfg.colorMode);
      const appendSketchPage = opts.sketchPage ?? cfg.appendSketchPage;

      const { html, title } = buildReviewPacketHtml({
        markdown,
        title: opts.title,
        sourceFile: inputPath,
        device,
        layout,
        colorMode,
        appendSketchPage,
      });

      const pdfBytes = await renderHtmlToPdf(html);
      const outPath = path.resolve(
        opts.out ?? path.join(path.dirname(inputPath), `${path.basename(inputPath, path.extname(inputPath))}.review.pdf`)
      );
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, pdfBytes);

      let pngPaths: string[] = [];
      if (opts.pngDir) {
        pngPaths = await rasterizePdfToPngs(outPath, path.resolve(opts.pngDir), {
          prefix: path.basename(outPath, ".pdf"),
          dpi: Number(opts.dpi) || 150,
        });
      }

      const result = {
        title,
        device: device.id,
        layout,
        pdfPath: outPath,
        bytes: pdfBytes.byteLength,
        pngPaths,
      };

      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }

      console.log(`Rendered "${title}" for ${device.name}`);
      console.log(`PDF: ${outPath} (${(pdfBytes.byteLength / 1024).toFixed(1)} KB)`);
      if (pngPaths.length > 0) {
        console.log(`Preview PNGs (${pngPaths.length}):`);
        for (const p of pngPaths) console.log(`  ${p}`);
      }
    }
  );

program
  .command("list")
  .alias("ls")
  .description("List review packets inside the scoped AgentInk folder")
  .option("--folder <path>", "Override scoped folder")
  .option("--transport <kind>", "Transport: cloud | local | usb")
  .option("--local-dir <dir>", "Override local folder base directory")
  .option("--usb-host <url>", "Override USB web interface host")
  .option("--json", "Output JSON")
  .action(
    async (opts: {
      folder?: string;
      transport?: string;
      localDir?: string;
      usbHost?: string;
      json?: boolean;
    }) => {
      const cfg = loadConfig();
      const folder = normalizeFolderPath(opts.folder ?? cfg.folder);
      const transportKind = (opts.transport ?? cfg.transport) as TransportKind;
      const transport = createTransport(
        transportKind,
        opts.localDir ?? cfg.localDir,
        opts.usbHost ?? cfg.usbHost
      );
      const docs = await transport.list(folder);

      if (opts.json) {
        console.log(JSON.stringify({ transport: transportKind, folder, documents: docs }, null, 2));
        return;
      }

      const label =
        transportKind === "cloud"
          ? "reMarkable Cloud"
          : transportKind === "usb"
            ? `reMarkable USB (${opts.usbHost ?? cfg.usbHost})`
            : "Local Folder";
      console.log(`${label} — ${folder}`);
      if (docs.length === 0) {
        console.log("  (no review packets found)");
        return;
      }
      for (const doc of docs) {
        const mod = doc.lastModified ? ` · ${doc.lastModified.slice(0, 16).replace("T", " ")}` : "";
        console.log(`  • ${doc.name}${mod}`);
      }
    }
  );

program
  .command("send <file>")
  .description("Render a Markdown proposal (or send an existing PDF) to your tablet for review")
  .option("--name <name>", "Document name shown on tablet")
  .option("--title <title>", "Override cover title (Markdown inputs)")
  .option("--device <id>", "Target device profile")
  .option("--layout <layout>", "Layout: cornell | clean")
  .option("--color-mode <mode>", "Color mode: auto | color | mono")
  .option("--color", "Force color palette")
  .option("--mono", "Force monochrome palette")
  .option("--no-sketch-page", "Omit the trailing dotted sketch page")
  .option("--folder <path>", "Override scoped folder (default: /AgentInk)")
  .option("--transport <kind>", "Transport: cloud | local | usb")
  .option("--local-dir <dir>", "Override local folder base directory")
  .option("--usb-host <url>", "Override USB web interface host")
  .option("--replace", "Replace an existing document of the same name in the scoped folder")
  .option("--save-pdf <path>", "Also save a local copy of the rendered PDF")
  .option("--dry-run", "Render the PDF and verify target without uploading")
  .option("--json", "Output JSON")
  .action(
    async (
      file: string,
      opts: {
        name?: string;
        title?: string;
        device?: string;
        layout?: string;
        colorMode?: string;
        color?: boolean;
        mono?: boolean;
        sketchPage?: boolean;
        folder?: string;
        transport?: string;
        localDir?: string;
        usbHost?: string;
        replace?: boolean;
        savePdf?: string;
        dryRun?: boolean;
        json?: boolean;
      }
    ) => {
      const cfg = loadConfig();
      const inputPath = path.resolve(file);
      if (!fs.existsSync(inputPath)) {
        throw new Error(`Input file not found: ${inputPath}`);
      }

      const ext = path.extname(inputPath).toLowerCase();
      const device = getDeviceProfile(opts.device ?? cfg.device);
      const layout = (opts.layout ?? cfg.layout) as LayoutKind;
      const colorMode = parseColorModeFlag(opts, cfg.colorMode);
      const folder = normalizeFolderPath(opts.folder ?? cfg.folder);
      const transportKind = (opts.transport ?? cfg.transport) as TransportKind;

      let pdfBytes: Uint8Array;
      let docName: string;

      if (ext === ".pdf") {
        pdfBytes = new Uint8Array(fs.readFileSync(inputPath));
        docName = opts.name?.trim() || defaultDocName(inputPath);
      } else {
        const markdown = fs.readFileSync(inputPath, "utf8");
        const { html, title } = buildReviewPacketHtml({
          markdown,
          title: opts.title,
          sourceFile: inputPath,
          device,
          layout,
          colorMode,
          appendSketchPage: opts.sketchPage ?? cfg.appendSketchPage,
        });
        pdfBytes = await renderHtmlToPdf(html);
        docName = opts.name?.trim() || defaultDocName(inputPath, title);
      }

      if (opts.savePdf) {
        const savePath = path.resolve(opts.savePdf);
        fs.mkdirSync(path.dirname(savePath), { recursive: true });
        fs.writeFileSync(savePath, pdfBytes);
      }

      if (opts.dryRun) {
        const dryResult = {
          dryRun: true,
          name: docName,
          folder,
          transport: transportKind,
          device: device.id,
          bytes: pdfBytes.byteLength,
          savedPdf: opts.savePdf ? path.resolve(opts.savePdf) : undefined,
        };
        if (opts.json) {
          console.log(JSON.stringify(dryResult, null, 2));
        } else {
          console.log(`[dry-run] Would send "${docName}" (${(pdfBytes.byteLength / 1024).toFixed(1)} KB) to ${transportKind}:${folder}`);
        }
        return;
      }

      const transport = createTransport(
        transportKind,
        opts.localDir ?? cfg.localDir,
        opts.usbHost ?? cfg.usbHost
      );
      const pushed = await transport.push({
        name: docName,
        pdfBytes,
        folder,
        replace: Boolean(opts.replace),
      });

      if (opts.json) {
        console.log(JSON.stringify({ ...pushed, transport: transportKind, device: device.id, bytes: pdfBytes.byteLength }, null, 2));
        return;
      }

      console.log(`Sent "${pushed.name}" to ${pushed.location}`);
      console.log(`Formatted for ${device.name} (${layout} layout, ${(pdfBytes.byteLength / 1024).toFixed(1)} KB).`);
      console.log(`When you finish marking it up, pull it back with:`);
      console.log(`  agentink pull "${pushed.name}"`);
    }
  );

program
  .command("pull <query>")
  .description("Pull an annotated review packet back, composite handwritten ink onto the PDF, and render page PNGs")
  .option("-o, --out <dir>", "Output directory for annotated PDF & PNGs", "./.agentink-review")
  .option("--folder <path>", "Override scoped folder (default: /AgentInk)")
  .option("--transport <kind>", "Transport: cloud | local | usb")
  .option("--local-dir <dir>", "Override local folder base directory")
  .option("--usb-host <url>", "Override USB web interface host")
  .option("--dpi <number>", "PNG rasterization DPI", "150")
  .option("--no-png", "Skip PNG rasterization (output annotated PDF only)")
  .option("--json", "Output JSON")
  .action(
    async (
      query: string,
      opts: {
        out: string;
        folder?: string;
        transport?: string;
        localDir?: string;
        usbHost?: string;
        dpi?: string;
        png?: boolean;
        json?: boolean;
      }
    ) => {
      const cfg = loadConfig();
      const folder = normalizeFolderPath(opts.folder ?? cfg.folder);
      const transportKind = (opts.transport ?? cfg.transport) as TransportKind;
      const transport = createTransport(
        transportKind,
        opts.localDir ?? cfg.localDir,
        opts.usbHost ?? cfg.usbHost
      );
      const outputDir = path.resolve(opts.out);

      const pulled = await transport.pull({
        query,
        folder,
        outputDir,
        renderPngs: opts.png !== false,
        pngDpi: Number(opts.dpi) || 150,
      });

      if (opts.json) {
        console.log(JSON.stringify(pulled, null, 2));
        return;
      }

      console.log(`Pulled "${pulled.document.name}" from ${folder}`);
      console.log(`Annotated pages : ${pulled.annotatedPageCount} / ${pulled.totalPageCount}`);
      console.log(`Annotated PDF   : ${pulled.annotatedPdfPath}`);
      if (pulled.highlights.length > 0) {
        console.log(`Text highlights (${pulled.highlights.length}):`);
        for (const h of pulled.highlights) {
          console.log(`  [p.${h.page}] "${h.text}"`);
        }
      }
      if (pulled.pngPaths.length > 0) {
        console.log(`Page PNGs (${pulled.pngPaths.length}):`);
        for (const p of pulled.pngPaths) {
          console.log(`  ${p}`);
        }
      }
    }
  );

program
  .command("setup <target>")
  .description("Install the AgentInk SKILL.md and print the MCP server config for opencode, claude, codex, or all")
  .option("--project [dir]", "Install skill inside a project directory instead of global user config")
  .option("--local-dev", "Generate MCP config pointing to this local checkout instead of `npx -y agentink`")
  .option("--dry-run", "Show what would be written without creating files")
  .option("--json", "Output JSON")
  .action(
    (
      target: string,
      opts: { project?: boolean | string; localDev?: boolean; dryRun?: boolean; json?: boolean }
    ) => {
      if (target !== "opencode" && target !== "claude" && target !== "codex" && target !== "all") {
        throw new Error(`Unknown target "${target}". Choose one of: opencode, claude, codex, all`);
      }

      const projectDir =
        opts.project === true
          ? process.cwd()
          : typeof opts.project === "string"
            ? opts.project
            : undefined;

      const cliDistPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), "cli.js");
      const mcpCommand = opts.localDev
        ? ["node", cliDistPath, "mcp"]
        : ["npx", "-y", "agentink", "mcp"];

      const results = installAgentSetup({
        target: target as SetupTarget,
        projectDir,
        dryRun: Boolean(opts.dryRun),
        mcpCommand,
      });

      if (opts.json) {
        console.log(JSON.stringify({ results }, null, 2));
        return;
      }

      for (const r of results) {
        const status = r.written ? "Installed skill" : "[dry-run] Would install skill";
        console.log(`${status} (${r.target}): ${r.skillPath}`);
        console.log(`\nMCP config snippet for ${r.target}:`);
        console.log(r.mcpSnippet);
        console.log("");
      }
    }
  );

program
  .command("mcp")
  .description("Start the AgentInk MCP server over stdio (for OpenCode, Claude Code, Codex, Cursor)")
  .action(async () => {
    await startMcpStdioServer();
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${message}`);
  process.exitCode = 1;
});
