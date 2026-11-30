import fs from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { normalizeFolderPath } from "../config.js";
import { rasterizePdfToPngs } from "../renderer/pdf.js";
import type {
  PullOptions,
  PullResult,
  PushOptions,
  PushResult,
  ReviewDocument,
  Transport,
} from "./types.js";

export const DEFAULT_USB_HOST = "http://10.11.99.1";

interface UsbEntry {
  ID: string;
  Type: "DocumentType" | "CollectionType" | string;
  VisibleName?: string;
  VissibleName?: string;
  Parent?: string;
  ModifiedClient?: string;
  fileType?: string;
}

function entryName(entry: UsbEntry): string {
  return (entry.VisibleName ?? entry.VissibleName ?? "").trim();
}

function normalizeHost(host: string): string {
  const trimmed = host.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return trimmed;
}

function splitFolderSegments(folder: string): string[] {
  return normalizeFolderPath(folder).split("/").filter(Boolean);
}

function isPdfBuffer(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 // F
  );
}

export class RemarkableUsbTransport implements Transport {
  readonly kind = "usb" as const;
  readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(host?: string, timeoutMs = 15_000) {
    this.baseUrl = normalizeHost(host ?? process.env.AGENTINK_USB_HOST ?? DEFAULT_USB_HOST);
    this.timeoutMs = timeoutMs;
  }

  private async fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Could not reach reMarkable USB web interface at ${this.baseUrl} (${msg}).\n` +
          "Make sure:\n" +
          "  1. Your reMarkable is connected via USB-C and unlocked\n" +
          "  2. Settings → Storage → USB web interface is toggled ON"
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async listDirectory(folderId?: string): Promise<UsbEntry[]> {
    const endpoint = folderId
      ? `${this.baseUrl}/documents/${encodeURIComponent(folderId)}`
      : `${this.baseUrl}/documents/`;

    const res = await this.fetchWithTimeout(endpoint, { method: "GET" });
    if (!res.ok) {
      throw new Error(`USB web interface returned HTTP ${res.status} for ${endpoint}`);
    }
    const json = (await res.json()) as unknown;
    if (!Array.isArray(json)) {
      throw new Error(`Unexpected response from ${endpoint} (expected JSON array)`);
    }
    return json as UsbEntry[];
  }

  /**
   * Walks the folder hierarchy from root to locate the scoped folder (e.g. "/AgentInk").
   * Listing the final folder also sets xochitl's active folder context for subsequent uploads.
   */
  private async resolveFolder(
    folder: string
  ): Promise<{ folderId: string | null; entries: UsbEntry[] }> {
    const segments = splitFolderSegments(folder);
    let entries = await this.listDirectory();
    let currentId: string | null = null;

    for (const segment of segments) {
      const match = entries.find(
        (e) => e.Type === "CollectionType" && entryName(e).toLowerCase() === segment.toLowerCase()
      );
      if (!match) {
        return { folderId: null, entries: [] };
      }
      currentId = match.ID;
      entries = await this.listDirectory(currentId);
    }

    return { folderId: currentId, entries };
  }

  async checkConnection(folder: string): Promise<{
    reachable: boolean;
    host: string;
    folderExists: boolean;
    docCountInFolder: number;
  }> {
    const { folderId, entries } = await this.resolveFolder(folder);
    const docCountInFolder = folderId
      ? entries.filter((e) => e.Type === "DocumentType").length
      : 0;
    return {
      reachable: true,
      host: this.baseUrl,
      folderExists: Boolean(folderId),
      docCountInFolder,
    };
  }

  async list(folder: string): Promise<ReviewDocument[]> {
    const scopedFolder = normalizeFolderPath(folder);
    const { folderId, entries } = await this.resolveFolder(scopedFolder);
    if (!folderId) return [];

    const docs: ReviewDocument[] = entries
      .filter((e) => e.Type === "DocumentType")
      .map((e) => ({
        id: e.ID,
        name: entryName(e),
        folder: scopedFolder,
        lastModified: e.ModifiedClient,
        source: "usb" as const,
      }));

    docs.sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? ""));
    return docs;
  }

  async push(options: PushOptions): Promise<PushResult> {
    const scopedFolder = normalizeFolderPath(options.folder);
    const { folderId, entries } = await this.resolveFolder(scopedFolder);

    if (!folderId) {
      throw new Error(
        `Folder "${scopedFolder}" does not exist on your reMarkable tablet yet.\n` +
          `Because reMarkable's USB web interface cannot create folders, create "${scopedFolder.replace(/^\//, "")}" once on your tablet and re-run.`
      );
    }

    const cleanName = options.name.replace(/\.pdf$/i, "").trim();
    const existing = entries.find(
      (e) => e.Type === "DocumentType" && entryName(e).toLowerCase() === cleanName.toLowerCase()
    );

    if (existing && !options.replace) {
      throw new Error(
        `Document "${cleanName}" already exists in ${scopedFolder} on your tablet. ` +
          "USB upload cannot delete old copies — pick a new --name (e.g. \"v2\") or pass --replace to upload a second copy."
      );
    }

    // Re-list target folder immediately before upload so xochitl places the file inside it
    await this.listDirectory(folderId);

    const filename = `${cleanName.replace(/[\/\\:*?"<>|]/g, "-")}.pdf`;
    const form = new FormData();
    const pdfBlob = new Blob([new Uint8Array(options.pdfBytes)], { type: "application/pdf" });
    form.append("file", pdfBlob, filename);

    const res = await this.fetchWithTimeout(`${this.baseUrl}/upload`, {
      method: "POST",
      headers: {
        Origin: this.baseUrl,
        Referer: `${this.baseUrl}/`,
      },
      body: form,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`USB upload failed (HTTP ${res.status}): ${body || res.statusText}`);
    }

    // Re-list the folder to discover the newly created document ID
    const afterEntries = await this.listDirectory(folderId).catch(() => [] as UsbEntry[]);
    const created = afterEntries.find(
      (e) => e.Type === "DocumentType" && entryName(e).toLowerCase() === cleanName.toLowerCase()
    );

    return {
      id: created?.ID ?? cleanName,
      name: cleanName,
      folder: scopedFolder,
      location: `usb:${scopedFolder}/${cleanName}`,
    };
  }

  private async downloadRenderedPdf(docId: string): Promise<Uint8Array> {
    // Firmware 3.x serves the tablet-rendered annotated PDF at /download/{id}/placeholder (and /pdf on some versions)
    const paths = [
      `${this.baseUrl}/download/${encodeURIComponent(docId)}/placeholder`,
      `${this.baseUrl}/download/${encodeURIComponent(docId)}/pdf`,
    ];

    let lastErr = "";
    for (const url of paths) {
      const res = await this.fetchWithTimeout(url, { method: "GET" });
      if (!res.ok) {
        lastErr = `HTTP ${res.status} at ${url}`;
        continue;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (isPdfBuffer(bytes)) {
        return bytes;
      }
      lastErr = `Non-PDF payload returned from ${url}`;
    }

    throw new Error(`Failed to download rendered PDF for document ${docId}: ${lastErr}`);
  }

  async pull(options: PullOptions): Promise<PullResult> {
    const scopedFolder = normalizeFolderPath(options.folder);
    const docs = await this.list(scopedFolder);

    const q = options.query.toLowerCase().replace(/\.pdf$/i, "").trim();
    const exact = docs.filter((d) => d.name.toLowerCase() === q);
    const matches =
      exact.length === 1 ? exact : docs.filter((d) => d.name.toLowerCase().includes(q));

    if (matches.length === 0) {
      const available = docs.map((d) => `  - ${d.name}`).join("\n");
      throw new Error(
        `No document matching "${options.query}" in ${scopedFolder} over USB.` +
          (available ? `\nAvailable in ${scopedFolder}:\n${available}` : "")
      );
    }

    if (matches.length > 1) {
      const names = matches.map((m) => `  - ${m.name}`).join("\n");
      throw new Error(`Ambiguous document "${options.query}" in ${scopedFolder}. Matches:\n${names}`);
    }

    const doc = matches[0];
    const pdfBytes = await this.downloadRenderedPdf(doc.id);

    fs.mkdirSync(options.outputDir, { recursive: true });
    const safeName = doc.name.replace(/[\/\\:*?"<>|]/g, "-");
    const annotatedPdfPath = path.join(options.outputDir, `${safeName}.annotated.pdf`);
    fs.writeFileSync(annotatedPdfPath, pdfBytes);

    let totalPageCount = 0;
    try {
      const loaded = await PDFDocument.load(pdfBytes);
      totalPageCount = loaded.getPageCount();
    } catch {
      totalPageCount = 0;
    }

    let pngPaths: string[] = [];
    if (options.renderPngs !== false) {
      pngPaths = await rasterizePdfToPngs(annotatedPdfPath, options.outputDir, {
        prefix: `${safeName}-page`,
        dpi: options.pngDpi ?? 150,
      });
      if (totalPageCount === 0) totalPageCount = pngPaths.length;
    }

    return {
      document: {
        ...doc,
        hasAnnotations: true,
      },
      originalPdfPath: annotatedPdfPath,
      annotatedPdfPath,
      pngPaths,
      annotatedPageCount: totalPageCount,
      totalPageCount,
      highlights: [],
    };
  }
}
