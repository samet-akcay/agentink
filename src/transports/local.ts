import fs from "node:fs";
import path from "node:path";
import { rasterizePdfToPngs } from "../renderer/pdf.js";
import type {
  PullOptions,
  PullResult,
  PushOptions,
  PushResult,
  ReviewDocument,
  Transport,
} from "./types.js";

function sanitizeFilename(name: string): string {
  const base = name.replace(/\.pdf$/i, "").trim();
  const safe = base.replace(/[\/\\:*?"<>|]/g, "-");
  if (!safe) throw new Error(`Invalid document name: "${name}"`);
  return `${safe}.pdf`;
}

export class LocalFolderTransport implements Transport {
  readonly kind = "local" as const;

  constructor(private readonly baseDir: string) {}

  private resolveFolderDir(folder: string): string {
    const cleanRel = folder.replace(/^\/+/, "");
    const resolved = path.resolve(this.baseDir, cleanRel);
    const root = path.resolve(this.baseDir);
    if (!resolved.startsWith(root)) {
      throw new Error(`Folder "${folder}" escapes local base directory "${root}"`);
    }
    return resolved;
  }

  async list(folder: string): Promise<ReviewDocument[]> {
    const dir = this.resolveFolderDir(folder);
    if (!fs.existsSync(dir)) return [];

    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const docs: ReviewDocument[] = [];

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".pdf")) continue;
      const fullPath = path.join(dir, entry.name);
      const stat = fs.statSync(fullPath);
      docs.push({
        id: fullPath,
        name: entry.name.replace(/\.pdf$/i, ""),
        folder,
        lastModified: stat.mtime.toISOString(),
        source: "local",
      });
    }

    docs.sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? ""));
    return docs;
  }

  async push(options: PushOptions): Promise<PushResult> {
    const dir = this.resolveFolderDir(options.folder);
    fs.mkdirSync(dir, { recursive: true });

    const filename = sanitizeFilename(options.name);
    const destPath = path.join(dir, filename);

    if (fs.existsSync(destPath) && !options.replace) {
      throw new Error(
        `Document "${options.name}" already exists at ${destPath}. Pass --replace to overwrite or pick a new --name.`
      );
    }

    fs.writeFileSync(destPath, options.pdfBytes);
    return {
      id: destPath,
      name: filename.replace(/\.pdf$/i, ""),
      folder: options.folder,
      location: destPath,
    };
  }

  async pull(options: PullOptions): Promise<PullResult> {
    const docs = await this.list(options.folder);
    const q = options.query.toLowerCase().replace(/\.pdf$/i, "");

    const exact = docs.filter((d) => d.name.toLowerCase() === q);
    const matches =
      exact.length === 1
        ? exact
        : docs.filter((d) => d.name.toLowerCase().includes(q));

    if (matches.length === 0) {
      throw new Error(
        `No PDF matching "${options.query}" found in ${this.resolveFolderDir(options.folder)}`
      );
    }
    if (matches.length > 1) {
      const names = matches.map((m) => `  - ${m.name}`).join("\n");
      throw new Error(`Ambiguous document "${options.query}". Matches:\n${names}`);
    }

    const doc = matches[0];
    fs.mkdirSync(options.outputDir, { recursive: true });

    const safeName = doc.name.replace(/[\/\\:*?"<>|]/g, "-");
    const annotatedPdfPath = path.join(options.outputDir, `${safeName}.annotated.pdf`);
    fs.copyFileSync(doc.id, annotatedPdfPath);

    let pngPaths: string[] = [];
    if (options.renderPngs !== false) {
      pngPaths = await rasterizePdfToPngs(annotatedPdfPath, options.outputDir, {
        prefix: `${safeName}-page`,
        dpi: options.pngDpi ?? 150,
      });
    }

    return {
      document: doc,
      originalPdfPath: doc.id,
      annotatedPdfPath,
      pngPaths,
      annotatedPageCount: pngPaths.length,
      totalPageCount: pngPaths.length,
      highlights: [],
    };
  }
}
