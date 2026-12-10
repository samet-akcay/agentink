export interface ReviewDocument {
  id: string;
  name: string;
  folder: string;
  lastModified?: string;
  hasAnnotations?: boolean;
  pinned?: boolean;
  tags?: string[];
  source: "cloud" | "local" | "usb";
}

export interface PushOptions {
  name: string;
  pdfBytes: Uint8Array;
  folder: string;
  replace?: boolean;
}

export interface PushResult {
  id: string;
  name: string;
  folder: string;
  location: string;
}

export interface PullOptions {
  /** Document name (exact or unique substring match inside the scoped folder) */
  query: string;
  folder: string;
  outputDir: string;
  /** Rasterize annotated pages to PNGs for multimodal AI vision */
  renderPngs?: boolean;
  /** DPI for rasterized PNGs (default 150 — crisp handwriting, reasonable image size) */
  pngDpi?: number;
}

export interface PullResult {
  document: ReviewDocument;
  originalPdfPath: string;
  annotatedPdfPath: string;
  pngPaths: string[];
  annotatedPageCount: number;
  totalPageCount: number;
  highlights: Array<{ page: number; text: string; color?: string }>;
}

export interface Transport {
  readonly kind: "cloud" | "local" | "usb";
  list(folder: string): Promise<ReviewDocument[]>;
  push(options: PushOptions): Promise<PushResult>;
  pull(options: PullOptions): Promise<PullResult>;
}

export type WatchTrigger =
  | { kind: "star" }
  | { kind: "tag"; tag: string };

export interface WatchableDocument {
  id: string;
  hash: string;
  name: string;
  folder: string;
  lastModified?: string;
  pinned: boolean;
  tags: string[];
  pageTags: string[];
  fileType: string;
}

export interface WatchSyncEvent {
  sourceDeviceId?: string;
  isSelf: boolean;
}

export interface CloudWatchBackend {
  listWatchableDocuments(
    folder: string,
    options?: { includePageTags?: boolean }
  ): Promise<WatchableDocument[]>;
  pullByDocument(
    doc: WatchableDocument,
    options: { outputDir: string; renderPngs?: boolean; pngDpi?: number }
  ): Promise<PullResult>;
  acknowledgeDocument(
    doc: WatchableDocument,
    trigger: WatchTrigger | null,
    archiveFolder?: string
  ): Promise<{ acknowledged: boolean; archivedTo?: string }>;
  listenSyncEvents(signal?: AbortSignal): AsyncIterable<WatchSyncEvent>;
  resetSession?(): Promise<void>;
}
