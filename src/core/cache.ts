import fs from "node:fs";
import path from "node:path";
import { getCachePath, type TransportKind } from "../config.js";

export interface CachedDocumentEntry {
  name: string;
  folder: string;
  transport: TransportKind;
  updatedAt: string;
}

interface CacheFile {
  documents: CachedDocumentEntry[];
}

function readCacheFile(): CacheFile {
  try {
    const cachePath = getCachePath();
    if (!fs.existsSync(cachePath)) return { documents: [] };
    const raw = JSON.parse(fs.readFileSync(cachePath, "utf8")) as Partial<CacheFile>;
    if (!Array.isArray(raw.documents)) return { documents: [] };
    return { documents: raw.documents };
  } catch {
    return { documents: [] };
  }
}

export function recordCachedDocuments(
  entries: Array<{ name: string; folder: string; transport: TransportKind }>
): void {
  if (entries.length === 0) return;
  try {
    const cachePath = getCachePath();
    fs.mkdirSync(path.dirname(cachePath), { recursive: true, mode: 0o700 });
    const existing = readCacheFile().documents;
    const map = new Map<string, CachedDocumentEntry>();
    for (const item of existing) {
      map.set(`${item.transport}:${item.folder}:${item.name}`, item);
    }
    const now = new Date().toISOString();
    for (const entry of entries) {
      map.set(`${entry.transport}:${entry.folder}:${entry.name}`, {
        ...entry,
        updatedAt: now,
      });
    }
    const merged = Array.from(map.values())
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 100);
    fs.writeFileSync(cachePath, JSON.stringify({ documents: merged }, null, 2) + "\n", {
      mode: 0o600,
    });
  } catch {
    // Best-effort cache for shell completion; never fail primary operations
  }
}

export function getCachedDocumentNames(filter?: {
  folder?: string;
  transport?: TransportKind;
}): string[] {
  const docs = readCacheFile().documents;
  const seen = new Set<string>();
  const names: string[] = [];

  for (const doc of docs) {
    if (filter?.folder && doc.folder !== filter.folder) continue;
    if (filter?.transport && doc.transport !== filter.transport) continue;
    if (!seen.has(doc.name)) {
      seen.add(doc.name);
      names.push(doc.name);
    }
  }
  return names;
}
