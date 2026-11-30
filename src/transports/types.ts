export interface ReviewDocument {
  id: string;
  name: string;
  folder: string;
  lastModified?: string;
  hasAnnotations?: boolean;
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
