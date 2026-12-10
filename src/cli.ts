#!/usr/bin/env node
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { Argument, Command, Option } from "commander";
import {
  COMPLETION_SHELLS,
  generateCompletionScript,
  handleHiddenCompletion,
  installCompletionScript,
  type ShellKind,
} from "./completion.js";
import {
  loadConfig,
  normalizeFolderPath,
  resetConfig,
  resolveColorEnabled,
  saveConfig,
  type ColorMode,
  type FontSetting,
  type LayoutSetting,
  type MarginSetting,
  type SketchPageSetting,
  type ThemeId,
  type TransportKind,
} from "./config.js";
import {
  describeWatchTriggerAction,
  formatWatchTrigger,
  getStatus,
  listDocuments,
  parseWatchTrigger,
  pullDocument,
  renderMarkdownDocument,
  sendDocument,
  waitForDocument,
  watchDocuments,
  type WatchPullEvent,
} from "./core/index.js";
import { DEVICES, getDeviceProfile, type DeviceId } from "./devices.js";
import { startMcpStdioServer } from "./mcp.js";
import { THEME_IDS, THEMES, getThemePreset } from "./renderer/themes.js";
import { installAgentSetup, SETUP_TARGETS, type SetupTarget } from "./setup.js";
import { loginWithCode } from "./transports/cloud.js";
import { VERSION } from "./version.js";

const execFileAsync = promisify(execFile);

const DEVICE_IDS = Object.keys(DEVICES);
const TRANSPORT_IDS: readonly TransportKind[] = ["cloud", "usb", "local"];
const LAYOUT_IDS = ["cornell", "clean"] as const;
const FONT_IDS = ["serif", "sans", "mono"] as const;
const MARGIN_IDS = ["compact", "normal", "wide"] as const;
const COLOR_MODE_IDS: readonly ColorMode[] = ["auto", "color", "mono"];

interface SharedStyleCliOptions {
  title?: string;
  subtitle?: string;
  author?: string;
  theme?: string;
  device?: string;
  layout?: string;
  font?: string;
  fontSize?: string;
  margin?: string;
  colorMode?: string;
  color?: boolean;
  mono?: boolean;
  header?: boolean;
  sectionNumbers?: boolean;
  pageNumbers?: boolean;
  sketchPage?: boolean;
  css?: string;
}

function parseColorModeFlag(
  opts: { colorMode?: string; color?: boolean; mono?: boolean }
): ColorMode | undefined {
  if (opts.mono) return "mono";
  if (opts.color) return "color";
  if (opts.colorMode) {
    if (opts.colorMode !== "auto" && opts.colorMode !== "color" && opts.colorMode !== "mono") {
      throw new Error(`Invalid color mode "${opts.colorMode}". Use "auto", "color", or "mono".`);
    }
    return opts.colorMode;
  }
  return undefined;
}

function parsePositiveNumber(raw: string | undefined, flag: string): number | undefined {
  if (raw === undefined) return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`Invalid value for ${flag}: "${raw}". Expected a positive number.`);
  }
  return num;
}

function parseNonNegativeNumber(raw: string | undefined, flag: string): number | undefined {
  if (raw === undefined) return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid value for ${flag}: "${raw}". Expected a non-negative number.`);
  }
  return num;
}

function createInterruptController(): {
  controller: AbortController;
  wasInterrupted: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let interrupted = false;
  const handler = () => {
    interrupted = true;
    controller.abort();
  };
  process.on("SIGINT", handler);
  process.on("SIGTERM", handler);
  return {
    controller,
    wasInterrupted: () => interrupted,
    cleanup: () => {
      process.off("SIGINT", handler);
      process.off("SIGTERM", handler);
    },
  };
}

function printPullSummary(event: WatchPullEvent): void {
  const pulled = event.pull;
  const receiptParts: string[] = [];
  if (event.acknowledged) {
    receiptParts.push(event.trigger === "star" ? "unstarred ★" : `cleared ${event.trigger}`);
  }
  if (event.archivedTo) {
    receiptParts.push(`moved → ${event.archivedTo}`);
  }
  const receiptNote = receiptParts.length > 0 ? ` (${receiptParts.join(", ")})` : "";
  console.log(`Pulled "${pulled.document.name}" from ${pulled.document.folder}${receiptNote}`);
  console.log(`  Annotated pages : ${pulled.annotatedPageCount} / ${pulled.totalPageCount}`);
  console.log(`  Annotated PDF   : ${pulled.annotatedPdfPath}`);
  if (pulled.highlights.length > 0) {
    console.log(`  Text highlights (${pulled.highlights.length}):`);
    for (const h of pulled.highlights) {
      console.log(`    [p.${h.page}] "${h.text}"`);
    }
  }
  if (pulled.pngPaths.length > 0) {
    console.log(`  Page PNGs (${pulled.pngPaths.length}):`);
    for (const p of pulled.pngPaths) {
      console.log(`    ${p}`);
    }
  }
}

async function readStdinUtf8(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : (chunk as Buffer));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function openInSystemViewer(filePath: string): Promise<void> {
  const resolved = path.resolve(filePath);
  if (process.platform === "darwin") {
    await execFileAsync("open", [resolved]);
    return;
  }
  if (process.platform === "win32") {
    const child = spawn("cmd", ["/c", "start", "", resolved], {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return;
  }
  const child = spawn("xdg-open", [resolved], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
}

function addStyleOptions(cmd: Command): Command {
  const group = "Styling Options:";
  return cmd
    .addOption(new Option("--title <title>", "Override document title").helpGroup(group))
    .addOption(new Option("--subtitle <text>", "Optional subtitle (editorial / spec headers)").helpGroup(group))
    .addOption(new Option("--author <name>", "Optional author shown in document header").helpGroup(group))
    .addOption(
      new Option("--theme <id>", "Styling preset")
        .choices([...THEME_IDS])
        .helpGroup(group)
    )
    .addOption(
      new Option("--device <id>", "Target device / paper profile")
        .choices(DEVICE_IDS)
        .helpGroup(group)
    )
    .addOption(
      new Option("--layout <layout>", "Page layout")
        .choices([...LAYOUT_IDS])
        .helpGroup(group)
    )
    .addOption(
      new Option("--font <family>", "Body font family")
        .choices([...FONT_IDS])
        .helpGroup(group)
    )
    .addOption(new Option("--font-size <pt>", "Base body font size in points (e.g. 10.5)").helpGroup(group))
    .addOption(
      new Option("--margin <size>", "Page margin density")
        .choices([...MARGIN_IDS])
        .helpGroup(group)
    )
    .addOption(
      new Option("--color-mode <mode>", "Color palette mode")
        .choices([...COLOR_MODE_IDS])
        .helpGroup(group)
    )
    .addOption(new Option("--color", "Force color palette even on monochrome devices").helpGroup(group))
    .addOption(new Option("--mono", "Force monochrome palette (RM2, Paper Pure, B&W print)").helpGroup(group))
    .addOption(new Option("--header", "Show document header banner").helpGroup(group))
    .addOption(new Option("--no-header", "Hide document header banner").helpGroup(group))
    .addOption(new Option("--section-numbers", "Prefix H2 headings with §1, §2…").helpGroup(group))
    .addOption(new Option("--no-section-numbers", "Disable §1, §2 section prefixes").helpGroup(group))
    .addOption(new Option("--page-numbers", "Show footer page numbers").helpGroup(group))
    .addOption(new Option("--no-page-numbers", "Hide footer page numbers").helpGroup(group))
    .addOption(new Option("--sketch-page", "Append trailing blank dotted sketch page").helpGroup(group))
    .addOption(new Option("--no-sketch-page", "Omit trailing blank dotted sketch page").helpGroup(group))
    .addOption(new Option("--css <file>", "Append custom CSS stylesheet").helpGroup(group));
}

function buildStylePayload(opts: SharedStyleCliOptions) {
  return {
    title: opts.title,
    subtitle: opts.subtitle,
    author: opts.author,
    theme: opts.theme,
    device: opts.device,
    layout: opts.layout,
    font: opts.font,
    fontSize: parsePositiveNumber(opts.fontSize, "--font-size"),
    margin: opts.margin,
    colorMode: parseColorModeFlag(opts),
    header: opts.header,
    sectionNumbers: opts.sectionNumbers,
    pageNumbers: opts.pageNumbers,
    sketchPage: opts.sketchPage,
    cssFile: opts.css,
  };
}

const program = new Command();

program
  .name("agentink")
  .description(
    "E-ink Markdown-to-PDF toolkit & paper-in-the-loop review workflow for reMarkable and AI coding agents."
  )
  .version(VERSION, "-V, --version", "Output version number")
  .helpCommand(false)
  .configureHelp({ sortOptions: false })
  .addHelpText(
    "after",
    `
Examples:
  $ agentink render notes.md --theme editorial -o notes.pdf --open
  $ agentink render spec.md --theme spec --device rm2 --mono
  $ agentink send proposal.md                        # push styled packet to /AgentInk
  $ agentink send proposal.md --wait                 # push, then auto-pull on "agent" tag
  $ agentink watch --notify                          # auto-pull any doc tagged "agent"
  $ agentink pull "proposal" --open                  # composite ink + open annotated PDF
  $ agentink pull --latest                           # pull the newest marked-up packet
  $ agentink completion zsh --install                # enable Tab autocomplete`
  );

// ── Documents ───────────────────────────────────────────────────────────────

const renderCmd = program
  .command("render")
  .alias("pdf")
  .helpGroup("Documents:")
  .description("Render a Markdown file (or stdin '-') to a styled e-ink PDF locally")
  .argument("<file>", "Markdown file path, or '-' to read from stdin")
  .addOption(new Option("-o, --out <path>", "Output PDF file path").helpGroup("Output Options:"))
  .addOption(new Option("--open", "Open rendered PDF in your default viewer").helpGroup("Output Options:"))
  .addOption(new Option("--png-dir <dir>", "Also rasterize pages to PNGs in this directory").helpGroup("Output Options:"))
  .addOption(new Option("--dpi <number>", "PNG preview DPI").default("150").helpGroup("Output Options:"))
  .addOption(new Option("--json", "Output JSON").helpGroup("Output Options:"))
  .addHelpText(
    "after",
    `
Examples:
  $ agentink render README.md -o readme.pdf --theme editorial --open
  $ agentink render design.md --theme spec --margin wide --page-numbers
  $ agentink render rfc.md --css ./print.css --png-dir ./preview
  $ cat notes.md | agentink render - --theme minimal -o notes.pdf`
  );

addStyleOptions(renderCmd).action(
  async (
    file: string,
    opts: SharedStyleCliOptions & {
      out?: string;
      open?: boolean;
      pngDir?: string;
      dpi?: string;
      json?: boolean;
    }
  ) => {
    const isStdin = file === "-";
    const markdown = isStdin ? await readStdinUtf8() : undefined;
    const style = buildStylePayload(opts);

    const rendered = await renderMarkdownDocument({
      ...style,
      markdown,
      filePath: isStdin ? undefined : file,
      writePdf: true,
      outPath: opts.out,
      pngDir: opts.pngDir,
      dpi: parsePositiveNumber(opts.dpi, "--dpi") ?? 150,
    });

    if (opts.open && rendered.pdfPath) {
      await openInSystemViewer(rendered.pdfPath);
    }

    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            title: rendered.title,
            device: rendered.device.id,
            theme: rendered.resolved.theme,
            layout: rendered.resolved.layout,
            font: rendered.resolved.font,
            fontSizePt: rendered.resolved.fontSizePt,
            margin: rendered.resolved.margin,
            colorEnabled: rendered.resolved.colorEnabled,
            pageNumbers: rendered.resolved.pageNumbers,
            sectionNumbers: rendered.resolved.sectionNumbers,
            sketchPage: rendered.resolved.appendSketchPage,
            pdfPath: rendered.pdfPath,
            bytes: rendered.bytes,
            pngPaths: rendered.pngPaths,
          },
          null,
          2
        )
      );
      return;
    }

    console.log(
      `Rendered "${rendered.title}" (${rendered.resolved.theme} theme · ${rendered.device.name})`
    );
    console.log(`PDF: ${rendered.pdfPath} (${(rendered.bytes / 1024).toFixed(1)} KB)`);
    if (rendered.pngPaths.length > 0) {
      console.log(`Preview PNGs (${rendered.pngPaths.length}):`);
      for (const p of rendered.pngPaths) console.log(`  ${p}`);
    }
  }
);

const sendCmd = program
  .command("send")
  .helpGroup("Documents:")
  .description("Render Markdown (or push an existing PDF) to your tablet or sync folder")
  .argument("<file>", "Markdown/PDF file path, or '-' to read Markdown from stdin")
  .addOption(new Option("--name <name>", "Document name shown on tablet").helpGroup("Transport Options:"))
  .addOption(new Option("--folder <path>", "Override scoped folder (default: /AgentInk)").helpGroup("Transport Options:"))
  .addOption(
    new Option("--transport <kind>", "Transport backend")
      .choices([...TRANSPORT_IDS])
      .helpGroup("Transport Options:")
  )
  .addOption(new Option("--local-dir <dir>", "Override local folder base directory").helpGroup("Transport Options:"))
  .addOption(new Option("--usb-host <url>", "Override USB web interface host").helpGroup("Transport Options:"))
  .addOption(new Option("--replace", "Replace an existing document of the same name").helpGroup("Transport Options:"))
  .addOption(new Option("--save-pdf <path>", "Also save a local copy of the rendered PDF").helpGroup("Transport Options:"))
  .addOption(new Option("--dry-run", "Render and validate without uploading").helpGroup("Transport Options:"))
  .addOption(new Option("--json", "Output JSON").helpGroup("Transport Options:"))
  .addOption(
    new Option(
      "--wait",
      "Wait for tablet send-back trigger (default: tag:agent) and auto-pull annotations"
    ).helpGroup("Send-Back / Wait Options:")
  )
  .addOption(
    new Option(
      "--on <trigger>",
      'Override send-back trigger: "tag:<name>" or "star" (default: configured trigger)'
    ).helpGroup("Send-Back / Wait Options:")
  )
  .addOption(
    new Option("--wait-out <dir>", "Output directory when --wait pulls annotations")
      .default("./.agentink-review")
      .helpGroup("Send-Back / Wait Options:")
  )
  .addOption(
    new Option("--timeout <seconds>", "Optional wait timeout in seconds").helpGroup(
      "Send-Back / Wait Options:"
    )
  )
  .addOption(
    new Option(
      "--archive-folder <path>",
      "Move document to this scoped folder after --wait pulls it"
    ).helpGroup("Send-Back / Wait Options:")
  )
  .addOption(
    new Option("--no-ack", "Keep star/tag on the tablet after --wait pulls it").helpGroup(
      "Send-Back / Wait Options:"
    )
  )
  .addOption(
    new Option("--open", "Open pulled annotated PDF when --wait completes").helpGroup(
      "Send-Back / Wait Options:"
    )
  )
  .addOption(
    new Option("--notify", "Show a desktop notification when --wait receives feedback").helpGroup(
      "Send-Back / Wait Options:"
    )
  )
  .addOption(
    new Option("--dpi <number>", "PNG rasterization DPI when --wait pulls")
      .default("150")
      .helpGroup("Send-Back / Wait Options:")
  )
  .addOption(
    new Option("--no-png", "Skip PNG rasterization when --wait pulls").helpGroup(
      "Send-Back / Wait Options:"
    )
  )
  .addHelpText(
    "after",
    `
Examples:
  $ agentink send docs/rfc.md
  $ agentink send docs/rfc.md --wait                 # tag "agent" on reMarkable to send back
  $ agentink send docs/rfc.md --wait --on star --open
  $ agentink send article.md --theme editorial --device rm2
  $ agentink send proposal.md --replace --save-pdf ./proposal.pdf
  $ cat notes.md | agentink send - --name "Quick Note" --theme editorial`
  );

addStyleOptions(sendCmd).action(
  async (
    file: string,
    opts: SharedStyleCliOptions & {
      name?: string;
      folder?: string;
      transport?: string;
      localDir?: string;
      usbHost?: string;
      replace?: boolean;
      savePdf?: string;
      dryRun?: boolean;
      json?: boolean;
      wait?: boolean;
      on?: string;
      waitOut?: string;
      timeout?: string;
      archiveFolder?: string;
      ack?: boolean;
      open?: boolean;
      notify?: boolean;
      dpi?: string;
      png?: boolean;
    }
  ) => {
    const cfg = loadConfig();
    const resolvedTransport = (opts.transport ?? cfg.transport) as TransportKind;
    const trigger = opts.wait ? parseWatchTrigger(opts.on ?? cfg.watchTrigger) : undefined;
    const timeoutSec = opts.wait ? parsePositiveNumber(opts.timeout, "--timeout") : undefined;

    if (opts.wait) {
      if (opts.dryRun) {
        throw new Error("--wait cannot be combined with --dry-run.");
      }
      if (resolvedTransport !== "cloud") {
        throw new Error(
          `--wait requires the reMarkable Cloud transport (current transport: "${resolvedTransport}"). ` +
            "Pass --transport cloud or run `agentink config --transport cloud`."
        );
      }
    }

    const isStdin = file === "-";
    const markdown = isStdin ? await readStdinUtf8() : undefined;
    const style = buildStylePayload(opts);

    const res = await sendDocument({
      ...style,
      markdown,
      filePath: isStdin ? undefined : file,
      name: opts.name,
      folder: opts.folder,
      transport: opts.transport,
      localDir: opts.localDir,
      usbHost: opts.usbHost,
      replace: opts.replace,
      savePdf: opts.savePdf,
      dryRun: opts.dryRun,
    });

    if (opts.wait && trigger) {
      if (!opts.json) {
        console.log(`Sent "${res.name}" to ${res.location}`);
        console.log(
          `Waiting for send-back — ${describeWatchTriggerAction(trigger)} (Ctrl+C to cancel)…`
        );
      }

      const interrupt = createInterruptController();
      try {
        const pulledEvent = await waitForDocument({
          docId: res.id,
          docName: res.name,
          folder: res.folder,
          trigger,
          outputDir: opts.waitOut ?? "./.agentink-review",
          renderPngs: opts.png !== false,
          pngDpi: parsePositiveNumber(opts.dpi, "--dpi") ?? 150,
          ack: opts.ack !== false,
          archiveFolder: opts.archiveFolder,
          timeoutMs: timeoutSec ? timeoutSec * 1000 : undefined,
          notify: Boolean(opts.notify),
          signal: interrupt.controller.signal,
          onStatus: (msg) => {
            if (!opts.json) console.error(msg);
          },
          onError: (err) => {
            if (!opts.json) console.error(`Warning: ${err.message}`);
          },
        });

        if (opts.open) {
          await openInSystemViewer(pulledEvent.pull.annotatedPdfPath);
        }

        if (opts.json) {
          console.log(JSON.stringify({ sent: res, pulled: pulledEvent }, null, 2));
          return;
        }

        console.log("");
        printPullSummary(pulledEvent);
        return;
      } catch (err) {
        if (interrupt.wasInterrupted()) {
          if (!opts.json) {
            console.log(`\nStopped waiting. Pull later with: agentink pull "${res.name}"`);
          }
          return;
        }
        throw err;
      } finally {
        interrupt.cleanup();
      }
    }

    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    if (res.dryRun) {
      console.log(
        `[dry-run] Would send "${res.name}" (${(res.bytes / 1024).toFixed(1)} KB) to ${res.transport}:${res.folder}`
      );
      return;
    }

    const deviceName = getDeviceProfile(res.device).name;
    const styleLabel = res.resolved
      ? `${res.resolved.theme} theme, ${res.resolved.layout} layout`
      : "existing PDF";
    const defaultTrigger = parseWatchTrigger(cfg.watchTrigger);
    const triggerHint =
      defaultTrigger.kind === "star"
        ? "Star (★) it"
        : `tag it "${defaultTrigger.tag}"`;
    console.log(`Sent "${res.name}" to ${res.location}`);
    console.log(`Formatted for ${deviceName} (${styleLabel}, ${(res.bytes / 1024).toFixed(1)} KB).`);
    console.log(`When you finish marking it up, ${triggerHint} with \`agentink watch\` or run:`);
    console.log(`  agentink pull "${res.name}"`);
  }
);

program
  .command("pull")
  .helpGroup("Documents:")
  .description("Pull an annotated packet back, composite handwritten ink, and export page PNGs")
  .argument("[query]", "Document name or unique substring (omit when using --latest)")
  .option("--latest", "Pull the most recently modified document in the scoped folder")
  .option("-o, --out <dir>", "Output directory for annotated PDF & PNGs", "./.agentink-review")
  .option("--open", "Open pulled annotated PDF in your default viewer")
  .option("--folder <path>", "Override scoped folder (default: /AgentInk)")
  .addOption(new Option("--transport <kind>", "Transport backend").choices([...TRANSPORT_IDS]))
  .option("--local-dir <dir>", "Override local folder base directory")
  .option("--usb-host <url>", "Override USB web interface host")
  .option("--dpi <number>", "PNG rasterization DPI", "150")
  .option("--no-png", "Skip PNG rasterization (output annotated PDF only)")
  .option("--json", "Output JSON")
  .addHelpText(
    "after",
    `
Examples:
  $ agentink pull "Rate Limiter"
  $ agentink pull --latest --open
  $ agentink pull "Auth Spec" --no-png -o ./review-out`
  )
  .action(
    async (
      query: string | undefined,
      opts: {
        latest?: boolean;
        out: string;
        open?: boolean;
        folder?: string;
        transport?: string;
        localDir?: string;
        usbHost?: string;
        dpi?: string;
        png?: boolean;
        json?: boolean;
      }
    ) => {
      const pulled = await pullDocument({
        query,
        latest: Boolean(opts.latest),
        folder: opts.folder,
        transport: opts.transport,
        localDir: opts.localDir,
        usbHost: opts.usbHost,
        outputDir: opts.out,
        renderPngs: opts.png !== false,
        pngDpi: parsePositiveNumber(opts.dpi, "--dpi") ?? 150,
      });

      if (opts.open) {
        await openInSystemViewer(pulled.annotatedPdfPath);
      }

      if (opts.json) {
        console.log(JSON.stringify(pulled, null, 2));
        return;
      }

      console.log(`Pulled "${pulled.document.name}" from ${pulled.document.folder}`);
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
  .command("watch")
  .helpGroup("Documents:")
  .description(
    "Watch /AgentInk on reMarkable Cloud and auto-pull annotated packets when tagged or starred (★)"
  )
  .option("--on <trigger>", 'Override send-back trigger: "tag:<name>" or "star" (default: configured trigger)')
  .option("-o, --out <dir>", "Base output directory for pulled PDFs & PNGs", "./.agentink-review")
  .option("--folder <path>", "Override scoped folder (default: /AgentInk)")
  .option(
    "--archive-folder <path>",
    "Move pulled documents into this scoped folder (e.g. /AgentInk/Done)"
  )
  .option("--no-ack", "Keep tag/star intact after pulling instead of clearing it as a receipt")
  .option("--once", "Pull all currently triggered documents once and exit")
  .option("--timeout <seconds>", "Stop watching after N seconds")
  .option("--poll-interval <seconds>", "Fallback catch-up poll interval in seconds (0 disables)", "60")
  .option("--dpi <number>", "PNG rasterization DPI", "150")
  .option("--no-png", "Skip PNG rasterization (output annotated PDF only)")
  .option("--open", "Open each pulled annotated PDF in your default viewer")
  .option("--notify", "Show a desktop notification on each pull")
  .option(
    "--exec <command>",
    "Shell command to run on each pull (receives AGENTINK_JSON, AGENTINK_PDF_PATH, AGENTINK_PNG_PATHS, AGENTINK_RESULT_FILE)"
  )
  .option("--json", "Output one JSON object per pulled document (NDJSON)")
  .addHelpText(
    "after",
    `
Examples:
  $ agentink watch --notify
  $ agentink watch --out ~/Reviews --archive-folder /AgentInk/Done --notify
  $ agentink watch --on star --open
  $ agentink watch --once --json
  $ agentink watch --exec 'echo "Pulled $AGENTINK_DOC_NAME -> $AGENTINK_PDF_PATH"'`
  )
  .action(
    async (opts: {
      on?: string;
      out: string;
      folder?: string;
      archiveFolder?: string;
      ack?: boolean;
      once?: boolean;
      timeout?: string;
      pollInterval?: string;
      dpi?: string;
      png?: boolean;
      open?: boolean;
      notify?: boolean;
      exec?: string;
      json?: boolean;
    }) => {
      const cfg = loadConfig();
      const folder = normalizeFolderPath(opts.folder ?? cfg.folder);
      const trigger = parseWatchTrigger(opts.on ?? cfg.watchTrigger);
      const timeoutSec = parsePositiveNumber(opts.timeout, "--timeout");
      const pollSec = parseNonNegativeNumber(opts.pollInterval, "--poll-interval") ?? 60;

      if (!opts.json) {
        const mode = opts.once ? "Scanning once" : "Watching";
        console.log(
          `${mode} ${folder} for trigger "${formatWatchTrigger(trigger)}" — ${describeWatchTriggerAction(trigger)}.`
        );
        if (!opts.once) {
          console.log(`Saving pulled reviews to: ${path.resolve(opts.out)} (Ctrl+C to stop)`);
        }
      }

      const interrupt = createInterruptController();
      try {
        const pulledEvents = await watchDocuments({
          folder,
          trigger,
          outputDir: opts.out,
          perDocSubdir: true,
          renderPngs: opts.png !== false,
          pngDpi: parsePositiveNumber(opts.dpi, "--dpi") ?? 150,
          ack: opts.ack !== false,
          archiveFolder: opts.archiveFolder,
          once: Boolean(opts.once),
          timeoutMs: timeoutSec ? timeoutSec * 1000 : undefined,
          pollIntervalMs: pollSec * 1000,
          execCommand: opts.exec,
          notify: Boolean(opts.notify),
          signal: interrupt.controller.signal,
          onPull: async (event) => {
            if (opts.open) {
              await openInSystemViewer(event.pull.annotatedPdfPath);
            }
            if (opts.json) {
              console.log(JSON.stringify(event));
              return;
            }
            console.log("");
            printPullSummary(event);
          },
          onStatus: (msg) => {
            if (!opts.json) console.error(msg);
          },
          onError: (err) => {
            console.error(`Warning: ${err.message}`);
          },
        });

        if (opts.once && !opts.json && pulledEvents.length === 0) {
          console.log(
            `No documents matching trigger "${formatWatchTrigger(trigger)}" in ${folder}.`
          );
        }
      } catch (err) {
        if (interrupt.wasInterrupted()) {
          if (!opts.json) console.log("\nStopped watching.");
          return;
        }
        throw err;
      } finally {
        interrupt.cleanup();
      }
    }
  );

program
  .command("list")
  .alias("ls")
  .helpGroup("Documents:")
  .description("List review packets inside the scoped AgentInk folder")
  .option("--folder <path>", "Override scoped folder")
  .addOption(new Option("--transport <kind>", "Transport backend").choices([...TRANSPORT_IDS]))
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
      const res = await listDocuments({
        folder: opts.folder,
        transport: opts.transport,
        localDir: opts.localDir,
        usbHost: opts.usbHost,
      });

      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
        return;
      }

      const label =
        res.transport === "cloud"
          ? "reMarkable Cloud"
          : res.transport === "usb"
            ? `reMarkable USB (${opts.usbHost ?? loadConfig().usbHost})`
            : "Local Folder";
      console.log(`${label} — ${res.folder}`);
      if (res.documents.length === 0) {
        console.log("  (no documents found)");
        return;
      }
      for (const doc of res.documents) {
        const star = doc.pinned ? " ★" : "";
        const tagStr = doc.tags && doc.tags.length > 0 ? ` [${doc.tags.join(", ")}]` : "";
        const mod = doc.lastModified ? ` · ${doc.lastModified.slice(0, 16).replace("T", " ")}` : "";
        console.log(`  • ${doc.name}${star}${tagStr}${mod}`);
      }
    }
  );

// ── Styling & Devices ───────────────────────────────────────────────────────

program
  .command("themes")
  .helpGroup("Styling & Devices:")
  .description("List built-in PDF styling presets and their defaults")
  .option("--json", "Output JSON")
  .action((opts: { json?: boolean }) => {
    const cfg = loadConfig();
    const list = THEME_IDS.map((id) => THEMES[id]);
    if (opts.json) {
      console.log(JSON.stringify({ defaultTheme: cfg.theme, themes: list }, null, 2));
      return;
    }

    console.log("Built-in PDF Themes");
    console.log("───────────────────");
    for (const t of list) {
      const marker = t.id === cfg.theme ? " (default)" : "";
      console.log(`\n  ${t.id}${marker} — ${t.name}`);
      console.log(`    ${t.description}`);
      console.log(
        `    layout=${t.layout}  font=${t.font} ${t.fontSizePt}pt  margin=${t.margin}  §-nums=${t.sectionNumbers ? "on" : "off"}  page-nums=${t.pageNumbers ? "on" : "off"}  sketch=${t.sketchPage ? "on" : "off"}`
      );
    }
  });

program
  .command("devices")
  .helpGroup("Styling & Devices:")
  .description("List supported tablet and paper device profiles")
  .option("--json", "Output JSON")
  .action((opts: { json?: boolean }) => {
    const cfg = loadConfig();
    const profiles = Object.values(DEVICES);
    if (opts.json) {
      console.log(JSON.stringify({ defaultDevice: cfg.device, devices: profiles }, null, 2));
      return;
    }

    console.log("Supported Device Profiles");
    console.log("─────────────────────────");
    for (const d of profiles) {
      const marker = d.id === cfg.device ? " (default)" : "";
      const palette = d.color ? "color" : "mono";
      console.log(
        `  ${d.id.padEnd(16)} ${d.name.padEnd(34)} ${d.widthPt}×${d.heightPt}pt  ${d.dpi}dpi  ${palette}${marker}`
      );
    }
  });

// ── Setup & Sync ────────────────────────────────────────────────────────────

program
  .command("login")
  .helpGroup("Setup & Sync:")
  .description(
    "Pair with reMarkable Cloud using an 8-character code from https://my.remarkable.com/device/desktop/connect"
  )
  .argument("<code>", "8-character one-time pairing code")
  .action(async (code: string) => {
    const { tokenPath } = await loginWithCode(code);
    console.log(`Paired with reMarkable Cloud.`);
    console.log(`Device token saved to: ${tokenPath}`);
    console.log(`Run \`agentink status\` to verify connectivity.`);
  });

program
  .command("status")
  .alias("doctor")
  .helpGroup("Setup & Sync:")
  .description("Check config, Chrome PDF renderer, poppler/gs, and Cloud/USB connectivity")
  .option("--usb-host <url>", "Override USB web interface host (default http://10.11.99.1)")
  .option("--json", "Output JSON")
  .action(async (opts: { usbHost?: string; json?: boolean }) => {
    const report = await getStatus({ usbHost: opts.usbHost });
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
      return;
    }

    const cfg = report.config;
    const preset = getThemePreset(cfg.theme);
    console.log("AgentInk Status");
    console.log("───────────────");
    console.log(`Transport  : ${cfg.transport}`);
    console.log(
      `Device     : ${report.deviceProfile.name} (${report.deviceProfile.widthPt}×${report.deviceProfile.heightPt}pt)`
    );
    console.log(
      `Theme      : ${cfg.theme} (layout=${cfg.layout === "auto" ? `auto→${preset.layout}` : cfg.layout}, font=${cfg.font === "auto" ? `auto→${preset.font}` : cfg.font}, margin=${cfg.margin === "auto" ? `auto→${preset.margin}` : cfg.margin}, color=${cfg.colorMode}→${report.colorEnabled ? "color" : "mono"})`
    );
    console.log(`Folder     : ${cfg.folder} (sandboxed scope)`);
    console.log(`Trigger    : ${cfg.watchTrigger} (for \`watch\` / \`send --wait\`)`);
    console.log(`Local dir  : ${cfg.localDir}`);
    console.log(`USB host   : ${opts.usbHost ?? cfg.usbHost}`);
    console.log(`Chrome     : ${report.chrome.ok ? `OK (${report.chrome.path})` : `MISSING — ${report.chrome.error}`}`);
    console.log(
      `Rasterizer : ${report.rasterizer.ok ? `OK (${report.rasterizer.tool}: ${report.rasterizer.path})` : `MISSING — ${report.rasterizer.error}`}`
    );
    if (!report.tokenConfigured) {
      console.log(`Cloud      : Not paired (run \`agentink login <code>\`)`);
    } else if (report.cloud.connected) {
      console.log(
        `Cloud      : Connected via ${report.tokenSource} (device ${report.cloud.deviceId}, ${report.cloud.docCountInFolder} doc(s) in ${cfg.folder})`
      );
    } else {
      console.log(`Cloud      : Error (${report.tokenSource}) — ${report.cloud.error}`);
    }
    if (report.usb) {
      if (report.usb.reachable) {
        console.log(
          `USB        : Connected (${report.usb.host}, ${report.usb.folderExists ? `${report.usb.docCountInFolder} doc(s) in ${cfg.folder}` : `folder ${cfg.folder} not created on tablet yet`})`
        );
      } else {
        console.log(`USB        : Not reachable at ${report.usb.host}`);
      }
    }
  });

program
  .command("config")
  .helpGroup("Setup & Sync:")
  .description("View or update AgentInk defaults")
  .addOption(new Option("--theme <id>", "Default theme").choices([...THEME_IDS]))
  .addOption(new Option("--device <id>", "Target device").choices(DEVICE_IDS))
  .addOption(new Option("--layout <layout>", "Default layout").choices(["auto", ...LAYOUT_IDS]))
  .addOption(new Option("--font <family>", "Default font family").choices(["auto", ...FONT_IDS]))
  .option("--font-size <pt>", "Default base font size in points (or 'auto' to inherit from theme)")
  .addOption(new Option("--margin <size>", "Default page margin").choices(["auto", ...MARGIN_IDS]))
  .addOption(new Option("--color-mode <mode>", "Default color mode").choices([...COLOR_MODE_IDS]))
  .addOption(new Option("--sketch-page <setting>", "Default sketch page").choices(["auto", "true", "false"]))
  .option("--folder <path>", "Scoped folder on reMarkable Cloud (default: /AgentInk)")
  .option("--trigger <trigger>", 'Default watch/wait send-back trigger: "tag:<name>" or "star" (default: tag:agent)')
  .addOption(new Option("--transport <kind>", "Default transport").choices([...TRANSPORT_IDS]))
  .option("--local-dir <dir>", "Base directory for local folder transport")
  .option("--usb-host <url>", "USB web interface URL (default: http://10.11.99.1)")
  .option("--reset", "Reset configuration to factory defaults")
  .action(
    (opts: {
      theme?: string;
      device?: string;
      layout?: string;
      font?: string;
      fontSize?: string;
      margin?: string;
      colorMode?: string;
      sketchPage?: string;
      folder?: string;
      trigger?: string;
      transport?: string;
      localDir?: string;
      usbHost?: string;
      reset?: boolean;
    }) => {
      if (opts.reset) {
        console.log(JSON.stringify(resetConfig(), null, 2));
        return;
      }

      const updates: Partial<ReturnType<typeof loadConfig>> = {};
      if (opts.theme) {
        updates.theme = getThemePreset(opts.theme).id as ThemeId;
      }
      if (opts.device) {
        updates.device = getDeviceProfile(opts.device).id as DeviceId;
      }
      if (opts.folder) {
        updates.folder = normalizeFolderPath(opts.folder);
      }
      if (opts.trigger) {
        updates.watchTrigger = formatWatchTrigger(parseWatchTrigger(opts.trigger));
      }
      if (opts.layout) {
        updates.layout = opts.layout as LayoutSetting;
      }
      if (opts.font) {
        updates.font = opts.font as FontSetting;
      }
      if (opts.fontSize !== undefined) {
        updates.fontSize =
          opts.fontSize.toLowerCase() === "auto"
            ? undefined
            : parsePositiveNumber(opts.fontSize, "--font-size");
      }
      if (opts.margin) {
        updates.margin = opts.margin as MarginSetting;
      }
      if (opts.colorMode) {
        updates.colorMode = opts.colorMode as ColorMode;
      }
      if (opts.transport) {
        updates.transport = opts.transport as TransportKind;
      }
      if (opts.localDir) {
        updates.localDir = path.resolve(opts.localDir);
      }
      if (opts.usbHost) {
        updates.usbHost = opts.usbHost.trim();
      }
      if (opts.sketchPage !== undefined) {
        updates.appendSketchPage =
          opts.sketchPage === "auto"
            ? ("auto" as SketchPageSetting)
            : opts.sketchPage === "true";
      }

      const cfg = Object.keys(updates).length > 0 ? saveConfig(updates) : loadConfig();
      console.log(JSON.stringify(cfg, null, 2));
    }
  );

program
  .command("setup")
  .helpGroup("Setup & Sync:")
  .description("Install the CLI-first AgentInk SKILL.md for coding agents")
  .addArgument(new Argument("<target>", "Agent target").choices([...SETUP_TARGETS]))
  .option("--project [dir]", "Install skill inside a project directory instead of global user config")
  .option("--mcp", "Also print optional MCP server config snippet")
  .option("--local-dev", "Generate MCP snippet pointing to this local checkout")
  .option("--dry-run", "Show what would be written without creating files")
  .option("--json", "Output JSON")
  .action(
    (
      target: string,
      opts: {
        project?: boolean | string;
        mcp?: boolean;
        localDev?: boolean;
        dryRun?: boolean;
        json?: boolean;
      }
    ) => {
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
        if (opts.mcp) {
          console.log(`\nOptional MCP config snippet for ${r.target}:`);
          console.log(r.mcpSnippet);
          console.log("");
        }
      }
      if (!opts.mcp) {
        console.log(
          `\nNote: The installed SKILL.md calls the \`agentink\` CLI directly (no MCP setup needed). Pass \`--mcp\` if you also want MCP server snippets.`
        );
      }
    }
  );

program
  .command("completion")
  .helpGroup("Setup & Sync:")
  .description("Generate or install shell autocomplete scripts (zsh, bash, fish)")
  .addArgument(new Argument("<shell>", "Target shell").choices([...COMPLETION_SHELLS]))
  .option("--install", "Write completion file to standard user completion directory")
  .addHelpText(
    "after",
    `
Examples:
  $ agentink completion zsh --install
  $ eval "$(agentink completion zsh)"
  $ agentink completion bash --install
  $ agentink completion fish --install`
  )
  .action((shell: ShellKind, opts: { install?: boolean }) => {
    if (opts.install) {
      const installed = installCompletionScript(shell);
      console.log(`Installed ${installed.shell} completion: ${installed.path}`);
      console.log(installed.instructions);
      return;
    }
    process.stdout.write(generateCompletionScript(shell));
  });

// Hidden dynamic completion endpoint for `agentink pull <TAB>` etc.
program
  .command("__complete", { hidden: true })
  .argument("<context>")
  .action((context: string) => {
    const items = handleHiddenCompletion(context);
    if (items.length > 0) {
      process.stdout.write(items.join("\n") + "\n");
    }
  });

// ── Integrations ────────────────────────────────────────────────────────────

program
  .command("mcp")
  .helpGroup("Integrations:")
  .description("Start the optional AgentInk MCP server over stdio (for MCP-only clients)")
  .action(async () => {
    await startMcpStdioServer();
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${message}`);
  process.exitCode = 1;
});
