import fs from "node:fs";
import path from "node:path";
import {
  register,
  remarkable,
  type CollectionEntry,
  type DocumentEntry,
  type Entry,
  type RemarkableApi,
} from "rmapi-js";
import { compositeAnnotations } from "../annotations/compositor.js";
import { loadToken, normalizeFolderPath, saveToken } from "../config.js";
import { rasterizePdfToPngs } from "../renderer/pdf.js";
import type {
  PullOptions,
  PullResult,
  PushOptions,
  PushResult,
  ReviewDocument,
  Transport,
} from "./types.js";

function splitFolderSegments(folder: string): string[] {
  const normalized = normalizeFolderPath(folder);
  return normalized.split("/").filter(Boolean);
}

function isCollection(entry: Entry): entry is CollectionEntry {
  return entry.type === "CollectionType" && entry.parent !== "trash";
}

function isDocument(entry: Entry): entry is DocumentEntry {
  return entry.type === "DocumentType" && entry.parent !== "trash";
}

function parseTimestamp(ms?: string): string | undefined {
  if (!ms) return undefined;
  const num = Number(ms);
  if (Number.isFinite(num) && num > 0) {
    return new Date(num).toISOString();
  }
  return ms;
}

export async function loginWithCode(code: string): Promise<{ tokenPath: string }> {
  const cleanCode = code.trim();
  if (cleanCode.length < 6) {
    throw new Error(
      "Invalid pairing code. Get an 8-character code from https://my.remarkable.com/device/desktop/connect"
    );
  }
  const deviceDesc =
    process.platform === "darwin"
      ? "desktop-macos"
      : process.platform === "win32"
        ? "desktop-windows"
        : "desktop-linux";

  const deviceToken = await register(cleanCode, { deviceDesc });
  const tokenPath = saveToken(deviceToken);
  return { tokenPath };
}

export class RemarkableCloudTransport implements Transport {
  readonly kind = "cloud" as const;
  private apiPromise?: Promise<RemarkableApi>;

  constructor(private readonly explicitToken?: string) {}

  private async getApi(): Promise<RemarkableApi> {
    if (!this.apiPromise) {
      const token = this.explicitToken ?? loadToken();
      if (!token) {
        throw new Error(
          "Not paired with reMarkable Cloud yet.\n" +
            "1. Open https://my.remarkable.com/device/desktop/connect\n" +
            "2. Run: agentink login <8-char-code>"
        );
      }
      this.apiPromise = remarkable(token);
    }
    return this.apiPromise;
  }

  /**
   * Resolve a folder path (e.g. "/AgentInk") to its collection ID.
   * Creates missing segments only when `createIfMissing` is true.
   */
  private async resolveFolderId(
    api: RemarkableApi,
    folder: string,
    createIfMissing: boolean
  ): Promise<{ folderId: string | null; entries: Entry[] }> {
    const segments = splitFolderSegments(folder);
    let entries = await api.listItems(true);
    let parentId = "";

    for (const segment of segments) {
      const found = entries.find(
        (e): e is CollectionEntry =>
          isCollection(e) &&
          (e.parent ?? "") === parentId &&
          e.visibleName.toLowerCase() === segment.toLowerCase()
      );

      if (found) {
        parentId = found.id;
      } else if (createIfMissing) {
        const created = await api.putFolder(segment, { parent: parentId }, true);
        parentId = created.id;
        entries = await api.listItems(true);
      } else {
        return { folderId: null, entries };
      }
    }

    return { folderId: parentId, entries };
  }

  /**
   * Safety check: list ONLY documents inside the configured scoped folder.
   * Never exposes documents from the rest of the user's reMarkable library.
   */
  async list(folder: string): Promise<ReviewDocument[]> {
    const api = await this.getApi();
    const { folderId, entries } = await this.resolveFolderId(api, folder, false);
    if (!folderId) return [];

    const docs = entries
      .filter((e): e is DocumentEntry => isDocument(e) && e.parent === folderId)
      .map<ReviewDocument>((e) => ({
        id: e.id,
        name: e.visibleName,
        folder: normalizeFolderPath(folder),
        lastModified: parseTimestamp(e.lastModified),
        source: "cloud",
      }));

    docs.sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? ""));
    return docs;
  }

  async checkConnection(folder: string): Promise<{
    deviceId: string;
    folderExists: boolean;
    docCountInFolder: number;
  }> {
    const api = await this.getApi();
    const { folderId, entries } = await this.resolveFolderId(api, folder, false);
    const docCountInFolder = folderId
      ? entries.filter((e) => isDocument(e) && e.parent === folderId).length
      : 0;
    return {
      deviceId: api.deviceId,
      folderExists: Boolean(folderId),
      docCountInFolder,
    };
  }

  async push(options: PushOptions): Promise<PushResult> {
    const api = await this.getApi();
    const scopedFolder = normalizeFolderPath(options.folder);
    const { folderId, entries } = await this.resolveFolderId(api, scopedFolder, true);
    if (!folderId) {
      throw new Error(`Failed to resolve or create scoped folder "${scopedFolder}".`);
    }

    const cleanName = options.name.replace(/\.pdf$/i, "").trim();
    const existing = entries.find(
      (e): e is DocumentEntry =>
        isDocument(e) &&
        e.parent === folderId &&
        e.visibleName.toLowerCase() === cleanName.toLowerCase()
    );

    if (existing) {
      if (!options.replace) {
        throw new Error(
          `Document "${cleanName}" already exists in ${scopedFolder}. ` +
            "Pass --replace to move the previous copy to trash and upload a fresh revision, or specify a new --name."
        );
      }
      // Scoped safety: only moves the matching doc inside the scoped folder to trash (recoverable on tablet)
      await api.delete(existing, true);
    }

    const ref = await api.putPdf(cleanName, options.pdfBytes, {
      parent: folderId,
      coverPageNumber: 0,
      zoomMode: "bestFit",
      refresh: true,
    });

    return {
      id: ref.id,
      name: cleanName,
      folder: scopedFolder,
      location: `remarkable:${scopedFolder}/${cleanName}`,
    };
  }

  async pull(options: PullOptions): Promise<PullResult> {
    const api = await this.getApi();
    const scopedFolder = normalizeFolderPath(options.folder);
    const { folderId, entries } = await this.resolveFolderId(api, scopedFolder, false);
    if (!folderId) {
      throw new Error(`Scoped folder "${scopedFolder}" does not exist on reMarkable Cloud yet.`);
    }

    const folderDocs = entries.filter(
      (e): e is DocumentEntry => isDocument(e) && e.parent === folderId
    );

    const q = options.query.toLowerCase().replace(/\.pdf$/i, "").trim();
    const exact = folderDocs.filter((d) => d.visibleName.toLowerCase() === q);
    const matches =
      exact.length === 1
        ? exact
        : folderDocs.filter((d) => d.visibleName.toLowerCase().includes(q));

    if (matches.length === 0) {
      const available = folderDocs.map((d) => `  - ${d.visibleName}`).join("\n");
      throw new Error(
        `No document matching "${options.query}" in ${scopedFolder}.` +
          (available ? `\nAvailable in ${scopedFolder}:\n${available}` : "")
      );
    }

    if (matches.length > 1) {
      const names = matches.map((m) => `  - ${m.visibleName}`).join("\n");
      throw new Error(`Ambiguous document "${options.query}" in ${scopedFolder}. Matches:\n${names}`);
    }

    const entry = matches[0];
    if (entry.fileType !== "pdf") {
      throw new Error(
        `Document "${entry.visibleName}" has type "${entry.fileType}". AgentInk v0.1 currently supports annotated PDF review packets.`
      );
    }

    const [originalPdfBytes, content, rmPages, highlightPages] = await Promise.all([
      api.getPdf(entry),
      api.getContent(entry).catch(() => undefined),
      api.getRmPages(entry),
      api.getHighlightPages(entry).catch(() => new Map()),
    ]);

    const composited = await compositeAnnotations({
      originalPdfBytes,
      content,
      rmPages,
      highlightPages,
    });

    fs.mkdirSync(options.outputDir, { recursive: true });
    const safeName = entry.visibleName.replace(/[\/\\:*?"<>|]/g, "-");
    const originalPdfPath = path.join(options.outputDir, `${safeName}.original.pdf`);
    const annotatedPdfPath = path.join(options.outputDir, `${safeName}.annotated.pdf`);

    fs.writeFileSync(originalPdfPath, originalPdfBytes);
    fs.writeFileSync(annotatedPdfPath, composited.annotatedPdfBytes);

    let pngPaths: string[] = [];
    if (options.renderPngs !== false) {
      pngPaths = await rasterizePdfToPngs(annotatedPdfPath, options.outputDir, {
        prefix: `${safeName}-page`,
        dpi: options.pngDpi ?? 150,
      });
    }

    return {
      document: {
        id: entry.id,
        name: entry.visibleName,
        folder: scopedFolder,
        lastModified: parseTimestamp(entry.lastModified),
        hasAnnotations: composited.annotatedPageCount > 0,
        source: "cloud",
      },
      originalPdfPath,
      annotatedPdfPath,
      pngPaths,
      annotatedPageCount: composited.annotatedPageCount,
      totalPageCount: composited.totalPageCount,
      highlights: composited.highlights,
    };
  }
}
