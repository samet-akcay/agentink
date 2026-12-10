import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const CHROME_CANDIDATES_DARWIN = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
];

const CHROME_CANDIDATES_LINUX = [
  "google-chrome",
  "google-chrome-stable",
  "chromium",
  "chromium-browser",
  "microsoft-edge",
];

async function commandExists(cmd: string): Promise<string | null> {
  if (cmd.includes(path.sep)) {
    return fs.existsSync(cmd) ? cmd : null;
  }
  try {
    const { stdout } = await execFileAsync("which", [cmd]);
    const found = stdout.trim().split("\n")[0];
    return found || null;
  } catch {
    return null;
  }
}

export async function findChromeBinary(): Promise<string> {
  const fromEnv = process.env.AGENTINK_CHROME || process.env.CHROME_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;

  const candidates =
    process.platform === "darwin" ? CHROME_CANDIDATES_DARWIN : CHROME_CANDIDATES_LINUX;

  for (const candidate of candidates) {
    const found = await commandExists(candidate);
    if (found) return found;
  }

  throw new Error(
    "Could not find Chrome, Chromium, Brave, or Edge for PDF rendering. " +
      "Install Google Chrome (`brew install --cask google-chrome` on macOS) or set AGENTINK_CHROME=/path/to/chrome."
  );
}

export async function findRasterizerBinary(): Promise<{
  tool: "pdftoppm" | "gs";
  path: string;
}> {
  const pdftoppm = await commandExists("pdftoppm");
  if (pdftoppm) return { tool: "pdftoppm", path: pdftoppm };

  const gs = await commandExists("gs");
  if (gs) return { tool: "gs", path: gs };

  throw new Error(
    "Neither `pdftoppm` (poppler) nor `gs` (Ghostscript) was found for rendering PDF pages to PNG. " +
      "Install poppler (`brew install poppler` on macOS or `apt install poppler-utils` on Linux)."
  );
}

export interface HtmlToPdfOptions {
  /** Extra milliseconds to let Mermaid/JS render before printing */
  virtualTimeBudgetMs?: number;
}

export async function renderHtmlToPdf(
  html: string,
  options: HtmlToPdfOptions = {}
): Promise<Uint8Array> {
  const chrome = await findChromeBinary();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agentink-render-"));
  const profileDir = path.join(tmpDir, "chrome-profile");
  const htmlPath = path.join(tmpDir, "packet.html");
  const pdfPath = path.join(tmpDir, "packet.pdf");

  try {
    fs.mkdirSync(profileDir, { recursive: true });
    fs.writeFileSync(htmlPath, html, "utf8");

    const hasMermaid = html.includes('class="mermaid"');
    const budgetMs = options.virtualTimeBudgetMs ?? (hasMermaid ? 5000 : 800);

    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-first-run",
      "--no-default-browser-check",
      `--user-data-dir=${profileDir}`,
      "--allow-file-access-from-files",
      "--no-pdf-header-footer",
      `--virtual-time-budget=${budgetMs}`,
      `--print-to-pdf=${pdfPath}`,
      `file://${htmlPath}`,
    ];

    await execFileAsync(chrome, args, { timeout: 60_000, maxBuffer: 10 * 1024 * 1024 });

    if (!fs.existsSync(pdfPath)) {
      throw new Error("Headless Chrome exited without producing a PDF file.");
    }

    return new Uint8Array(fs.readFileSync(pdfPath));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export interface RasterizeOptions {
  prefix?: string;
  dpi?: number;
}

export async function rasterizePdfToPngs(
  pdfPath: string,
  outputDir: string,
  options: RasterizeOptions = {}
): Promise<string[]> {
  fs.mkdirSync(outputDir, { recursive: true });
  const prefix = options.prefix ?? "page";
  const dpi = options.dpi ?? 150;

  const rasterizer = await findRasterizerBinary();
  if (rasterizer.tool === "pdftoppm") {
    const outPrefix = path.join(outputDir, prefix);
    await execFileAsync(
      rasterizer.path,
      ["-png", "-r", String(dpi), pdfPath, outPrefix],
      { timeout: 60_000 }
    );
    return collectGeneratedPngs(outputDir, prefix);
  }

  const outPattern = path.join(outputDir, `${prefix}-%02d.png`);
  await execFileAsync(
    rasterizer.path,
    [
      "-dSAFER",
      "-dBATCH",
      "-dNOPAUSE",
      "-sDEVICE=png16m",
      `-r${dpi}`,
      `-sOutputFile=${outPattern}`,
      pdfPath,
    ],
    { timeout: 60_000 }
  );
  return collectGeneratedPngs(outputDir, prefix);
}

function collectGeneratedPngs(outputDir: string, prefix: string): string[] {
  return fs
    .readdirSync(outputDir)
    .filter((name) => name.startsWith(`${prefix}-`) && name.endsWith(".png"))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((name) => path.join(outputDir, name));
}
