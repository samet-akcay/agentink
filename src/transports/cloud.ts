import fs from "node:fs";
import path from "node:path";
import {
  HashNotFoundError,
  register,
  remarkable,
  type CollectionEntry,
  type Content,
  type DocumentContent,
  type DocumentEntry,
  type Entry,
  type ItemRef,
  type LegacyDocumentContent,
  type PageTag,
  type RemarkableApi,
  type Tag,
} from "rmapi-js";
import { compositeAnnotations } from "../annotations/compositor.js";
import { loadToken, normalizeFolderPath, saveToken } from "../config.js";
import { rasterizePdfToPngs } from "../renderer/pdf.js";
import type {
  CloudWatchBackend,
  PullOptions,
  PullResult,
  PushOptions,
  PushResult,
  ReviewDocument,
  Transport,
  WatchableDocument,
  WatchSyncEvent,
  WatchTrigger,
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

function isDocumentContent(
  content: Content | undefined
): content is DocumentContent | LegacyDocumentContent {
  return Boolean(content && "fileType" in content && content.fileType !== undefined);
}

function parseTimestamp(ms?: string): string | undefined {
  if (!ms) return undefined;
  const num = Number(ms);
  if (Number.isFinite(num) && num > 0) {
    return new Date(num).toISOString();
  }
  return ms;
}

function extractTagNames(raw?: ReadonlyArray<Tag | PageTag | string> | null): string[] {
  if (!raw || raw.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const name = typeof item === "string" ? item : item?.name;
    if (typeof name === "string") {
      const trimmed = name.trim();
      const key = trimmed.toLowerCase();
      if (trimmed && !seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
    }
  }
  return out;
}

function normalizeTagArray(raw?: ReadonlyArray<Tag | string> | null): Tag[] {
  if (!raw || raw.length === 0) return [];
  const now = Date.now();
  const out: Tag[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      if (item.trim()) out.push({ name: item.trim(), timestamp: now });
    } else if (item && typeof item.name === "string" && item.name.trim()) {
      out.push({ name: item.name.trim(), timestamp: item.timestamp ?? now });
    }
  }
  return out;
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

export class RemarkableCloudTransport implements Transport, CloudWatchBackend {
  readonly kind = "cloud" as const;
  private apiPromise?: Promise<RemarkableApi>;
  private savedCache?: string;
  private readonly pageTagsByHash = new Map<string, string[]>();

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
      this.apiPromise = remarkable(
        token,
        this.savedCache ? { cache: this.savedCache } : undefined
      );
    }
    return this.apiPromise;
  }

  async resetSession(): Promise<void> {
    if (this.apiPromise) {
      try {
        const api = await this.apiPromise;
        this.savedCache = api.dumpCache();
      } catch {
        // Ignore errors when dumping cache from an expired/broken session
      }
      this.apiPromise = undefined;
    }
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
    const scopedFolder = normalizeFolderPath(folder);
    const { folderId, entries } = await this.resolveFolderId(api, scopedFolder, false);
    if (!folderId) return [];

    const docs = entries
      .filter((e): e is DocumentEntry => isDocument(e) && e.parent === folderId)
      .map<ReviewDocument>((e) => ({
        id: e.id,
        name: e.visibleName,
        folder: scopedFolder,
        lastModified: parseTimestamp(e.lastModified),
        pinned: Boolean(e.pinned),
        tags: extractTagNames(e.tags),
        source: "cloud",
      }));

    docs.sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? ""));
    return docs;
  }

  async listWatchableDocuments(
    folder: string,
    options: { includePageTags?: boolean } = {}
  ): Promise<WatchableDocument[]> {
    const api = await this.getApi();
    const scopedFolder = normalizeFolderPath(folder);
    const { folderId, entries } = await this.resolveFolderId(api, scopedFolder, false);
    if (!folderId) return [];

    const docs = entries.filter(
      (e): e is DocumentEntry => isDocument(e) && e.parent === folderId && e.fileType === "pdf"
    );

    const watchables: WatchableDocument[] = [];
    for (const entry of docs) {
      let pageTags: string[] = [];
      if (options.includePageTags) {
        const cached = this.pageTagsByHash.get(entry.hash);
        if (cached !== undefined) {
          pageTags = cached;
        } else {
          const content = await api.getContent(entry).catch(() => undefined);
          pageTags = isDocumentContent(content) ? extractTagNames(content.pageTags) : [];
          this.pageTagsByHash.set(entry.hash, pageTags);
        }
      }

      watchables.push({
        id: entry.id,
        hash: entry.hash,
        name: entry.visibleName,
        folder: scopedFolder,
        lastModified: parseTimestamp(entry.lastModified),
        pinned: Boolean(entry.pinned),
        tags: extractTagNames(entry.tags),
        pageTags,
        fileType: entry.fileType,
      });
    }

    watchables.sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? ""));
    return watchables;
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

  private async pullDocumentEntry(
    api: RemarkableApi,
    entry: DocumentEntry,
    scopedFolder: string,
    options: { outputDir: string; renderPngs?: boolean; pngDpi?: number }
  ): Promise<PullResult> {
    if (entry.fileType !== "pdf") {
      throw new Error(
        `Document "${entry.visibleName}" has type "${entry.fileType}". AgentInk supports annotated PDF review packets.`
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
        pinned: Boolean(entry.pinned),
        tags: extractTagNames(entry.tags),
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

  async pullByDocument(
    doc: WatchableDocument,
    options: { outputDir: string; renderPngs?: boolean; pngDpi?: number }
  ): Promise<PullResult> {
    const api = await this.getApi();
    const scopedFolder = normalizeFolderPath(doc.folder);
    const { folderId, entries } = await this.resolveFolderId(api, scopedFolder, false);
    if (!folderId) {
      throw new Error(`Scoped folder "${scopedFolder}" does not exist on reMarkable Cloud.`);
    }

    const entry = entries.find(
      (e): e is DocumentEntry => isDocument(e) && e.parent === folderId && e.id === doc.id
    );
    if (!entry) {
      throw new Error(`Document "${doc.name}" (${doc.id}) is no longer in ${scopedFolder}.`);
    }

    return this.pullDocumentEntry(api, entry, scopedFolder, options);
  }

  async acknowledgeDocument(
    doc: WatchableDocument,
    trigger: WatchTrigger | null,
    archiveFolder?: string
  ): Promise<{ acknowledged: boolean; archivedTo?: string }> {
    const api = await this.getApi();
    const scopedFolder = normalizeFolderPath(doc.folder);
    const normalizedArchive = archiveFolder ? normalizeFolderPath(archiveFolder) : undefined;

    const runOnce = async (): Promise<{ acknowledged: boolean; archivedTo?: string }> => {
      const { folderId, entries } = await this.resolveFolderId(api, scopedFolder, false);
      if (!folderId) return { acknowledged: false };

      const entry = entries.find(
        (e): e is DocumentEntry => isDocument(e) && e.parent === folderId && e.id === doc.id
      );
      if (!entry) return { acknowledged: false };

      let currentRef: ItemRef = { id: entry.id, hash: entry.hash };
      let acknowledged = false;

      if (trigger?.kind === "star") {
        if (entry.pinned) {
          currentRef = await api.star(currentRef, false, true);
          acknowledged = true;
        }
      } else if (trigger?.kind === "tag") {
        const needle = trigger.tag.toLowerCase();
        const content = await api.getContent(currentRef);
        if (isDocumentContent(content)) {
          const existingTags = normalizeTagArray(content.tags);
          const nextTags = existingTags.filter((t) => t.name.toLowerCase() !== needle);
          const existingPageTags: PageTag[] = Array.isArray(content.pageTags)
            ? content.pageTags
            : [];
          const nextPageTags = existingPageTags.filter(
            (t) => t.name.trim().toLowerCase() !== needle
          );

          const tagsChanged = nextTags.length !== existingTags.length;
          const pageTagsChanged = nextPageTags.length !== existingPageTags.length;

          if (tagsChanged || pageTagsChanged) {
            const patch: Partial<DocumentContent> = {};
            if (tagsChanged) patch.tags = nextTags;
            if (pageTagsChanged) patch.pageTags = nextPageTags;
            currentRef = await api.updateDocument(currentRef, patch, true);
            acknowledged = true;
          }
        }
      }

      let archivedTo: string | undefined;
      if (normalizedArchive && normalizedArchive.toLowerCase() !== scopedFolder.toLowerCase()) {
        const { folderId: archiveId } = await this.resolveFolderId(api, normalizedArchive, true);
        if (archiveId) {
          await api.move(currentRef, archiveId, true);
          archivedTo = normalizedArchive;
        }
      }

      return { acknowledged, archivedTo };
    };

    try {
      return await runOnce();
    } catch (err) {
      if (err instanceof HashNotFoundError) {
        return await runOnce();
      }
      throw err;
    }
  }

  async *listenSyncEvents(signal?: AbortSignal): AsyncGenerator<WatchSyncEvent> {
    const api = await this.getApi();
    const gen = api.listen();
    const onAbort = () => {
      void gen.return(undefined);
    };

    if (signal?.aborted) {
      await gen.return(undefined);
      return;
    }

    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      for await (const event of gen) {
        if (signal?.aborted) break;
        const sourceDeviceId = event.attributes?.sourceDeviceID;
        yield {
          sourceDeviceId,
          isSelf: Boolean(sourceDeviceId && sourceDeviceId === api.deviceId),
        };
      }
    } finally {
      signal?.removeEventListener("abort", onAbort);
      await gen.return(undefined).catch(() => {});
    }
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

    return this.pullDocumentEntry(api, matches[0], scopedFolder, {
      outputDir: options.outputDir,
      renderPngs: options.renderPngs,
      pngDpi: options.pngDpi,
    });
  }
}
