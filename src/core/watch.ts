import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { loadConfig, normalizeFolderPath } from "../config.js";
import { RemarkableCloudTransport } from "../transports/cloud.js";
import type {
  CloudWatchBackend,
  PullResult,
  WatchableDocument,
  WatchTrigger,
} from "../transports/types.js";
import { recordCachedDocuments } from "./cache.js";
import { slugifyFilename } from "./render.js";

const execFileAsync = promisify(execFile);

export function parseWatchTrigger(raw?: string): WatchTrigger {
  const input = (raw ?? "tag:agent").trim();
  if (!input) return { kind: "tag", tag: "agent" };

  const lower = input.toLowerCase();
  if (lower === "star" || lower === "favorite" || lower === "pin") {
    return { kind: "star" };
  }

  if (lower.startsWith("tag:")) {
    const tag = input.slice(4).trim();
    if (!tag) {
      throw new Error('Tag trigger requires a non-empty tag name, e.g. "--on tag:agent".');
    }
    return { kind: "tag", tag };
  }

  throw new Error(
    `Invalid trigger "${raw}". Use "tag:<name>" (e.g. "tag:agent") or "star".`
  );
}

export function formatWatchTrigger(trigger: WatchTrigger): string {
  return trigger.kind === "star" ? "star" : `tag:${trigger.tag}`;
}

export function describeWatchTriggerAction(trigger: WatchTrigger): string {
  if (trigger.kind === "star") {
    return "Star (★) the document on your reMarkable";
  }
  return `Tag the document "${trigger.tag}" on your reMarkable`;
}

export function matchesWatchTrigger(doc: WatchableDocument, trigger: WatchTrigger): boolean {
  if (trigger.kind === "star") {
    return Boolean(doc.pinned);
  }
  const needle = trigger.tag.toLowerCase();
  return (
    doc.tags.some((t) => t.toLowerCase() === needle) ||
    doc.pageTags.some((t) => t.toLowerCase() === needle)
  );
}

export interface WatchPullEvent {
  trigger: string;
  pulledAt: string;
  acknowledged: boolean;
  archivedTo?: string;
  resultFile: string;
  pull: PullResult;
}

export interface WatchDocumentsOptions {
  folder?: string;
  trigger?: WatchTrigger | string;
  outputDir?: string;
  /** Put each pulled document in its own `<outputDir>/<slug>` folder (default true) */
  perDocSubdir?: boolean;
  renderPngs?: boolean;
  pngDpi?: number;
  /** Clear star/tag on the tablet after pulling as a visual delivery receipt (default true) */
  ack?: boolean;
  /** Optional scoped folder to move pulled documents into after acknowledging */
  archiveFolder?: string;
  /** Run one scan, pull all currently triggered documents, and exit */
  once?: boolean;
  /** Restrict matching to a specific document ID (used by `send --wait`) */
  targetDocId?: string;
  /** Restrict matching to a specific document name (fallback when ID unavailable) */
  targetDocName?: string;
  /** Stop automatically after handling this many documents */
  maxEvents?: number;
  /** Optional timeout in milliseconds */
  timeoutMs?: number;
  /** Fallback poll interval in ms in addition to WebSocket sync events (default 60_000; 0 disables) */
  pollIntervalMs?: number;
  /** Shell command to execute after each pull */
  execCommand?: string;
  /** Send a desktop notification on each pull */
  notify?: boolean;
  /** Abort signal to stop watching cleanly */
  signal?: AbortSignal;
  /** Optional injected backend (defaults to RemarkableCloudTransport; used in tests) */
  backend?: CloudWatchBackend;
  /** Callbacks for streaming CLI output or custom integrations */
  onPull?: (event: WatchPullEvent) => void | Promise<void>;
  onStatus?: (message: string) => void;
  onError?: (error: Error) => void;
}

export async function sendDesktopNotification(
  title: string,
  subtitle: string,
  body: string
): Promise<void> {
  try {
    if (process.platform === "darwin") {
      await execFileAsync("osascript", [
        "-e",
        "on run argv\ndisplay notification (item 3 of argv) with title (item 1 of argv) subtitle (item 2 of argv)\nend run",
        title,
        subtitle,
        body,
      ]);
      return;
    }
    if (process.platform === "linux") {
      await execFileAsync("notify-send", [`${title} — ${subtitle}`, body]);
    }
  } catch {
    // Notifications are best-effort; never interrupt watch mode
  }
}

export async function runWatchExecHook(
  command: string,
  event: WatchPullEvent
): Promise<{ stdout: string; stderr: string }> {
  const payload = JSON.stringify(event);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    AGENTINK_DOC_NAME: event.pull.document.name,
    AGENTINK_DOC_ID: event.pull.document.id,
    AGENTINK_FOLDER: event.pull.document.folder,
    AGENTINK_TRIGGER: event.trigger,
    AGENTINK_PDF_PATH: event.pull.annotatedPdfPath,
    AGENTINK_ORIGINAL_PDF_PATH: event.pull.originalPdfPath,
    AGENTINK_OUT_DIR: path.dirname(event.pull.annotatedPdfPath),
    AGENTINK_PNG_PATHS: event.pull.pngPaths.join("\n"),
    AGENTINK_PNG_PATHS_JSON: JSON.stringify(event.pull.pngPaths),
    AGENTINK_RESULT_FILE: event.resultFile,
    AGENTINK_JSON: payload,
  };

  if (process.platform === "win32") {
    return execFileAsync("cmd.exe", ["/d", "/s", "/c", command], {
      env,
      maxBuffer: 10 * 1024 * 1024,
    });
  }

  return execFileAsync("/bin/sh", ["-c", command], {
    env,
    maxBuffer: 10 * 1024 * 1024,
  });
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function writePullMetadataFile(
  targetDir: string,
  docName: string,
  event: Omit<WatchPullEvent, "resultFile">
): string {
  const resultFile = path.join(targetDir, `${slugifyFilename(docName)}.pull.json`);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(
    resultFile,
    JSON.stringify({ ...event, resultFile }, null, 2) + "\n",
    "utf8"
  );
  return resultFile;
}

export async function watchDocuments(
  options: WatchDocumentsOptions = {}
): Promise<WatchPullEvent[]> {
  const cfg = loadConfig();
  const folder = normalizeFolderPath(options.folder ?? cfg.folder);
  const archiveFolder = options.archiveFolder
    ? normalizeFolderPath(options.archiveFolder)
    : undefined;
  const trigger =
    options.trigger === undefined
      ? parseWatchTrigger(cfg.watchTrigger)
      : typeof options.trigger === "string"
        ? parseWatchTrigger(options.trigger)
        : options.trigger;

  const backend = options.backend ?? new RemarkableCloudTransport();
  const baseOutDir = path.resolve(options.outputDir ?? "./.agentink-review");
  const perDocSubdir = options.perDocSubdir ?? true;
  const ack = options.ack ?? true;
  const pollIntervalMs = options.pollIntervalMs ?? 60_000;

  const controller = new AbortController();
  let timedOut = false;

  const forwardAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener("abort", forwardAbort, { once: true });
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  if (options.timeoutMs && options.timeoutMs > 0) {
    timeoutHandle = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, options.timeoutMs);
  }

  const events: WatchPullEvent[] = [];
  const handledHashes = new Map<string, string>();
  let scanning = false;
  let scanPending = false;

  const matchesTarget = (doc: WatchableDocument): boolean => {
    if (options.targetDocId) return doc.id === options.targetDocId;
    if (options.targetDocName) {
      return doc.name.toLowerCase() === options.targetDocName.toLowerCase();
    }
    return true;
  };

  const scanOnce = async (): Promise<void> => {
    if (controller.signal.aborted) return;
    if (scanning) {
      scanPending = true;
      return;
    }

    scanning = true;
    try {
      do {
        scanPending = false;
        if (controller.signal.aborted) break;

        const docs = await backend.listWatchableDocuments(folder, {
          includePageTags: trigger.kind === "tag",
        });

        for (const doc of docs) {
          if (controller.signal.aborted) break;
          if (!matchesTarget(doc)) continue;
          if (!matchesWatchTrigger(doc, trigger)) continue;
          if (handledHashes.get(doc.id) === doc.hash) continue;

          const docOutDir = perDocSubdir
            ? path.join(baseOutDir, slugifyFilename(doc.name))
            : baseOutDir;

          const pull = await backend.pullByDocument(doc, {
            outputDir: docOutDir,
            renderPngs: options.renderPngs ?? true,
            pngDpi: options.pngDpi ?? 150,
          });

          recordCachedDocuments([{ name: pull.document.name, folder, transport: "cloud" }]);
          handledHashes.set(doc.id, doc.hash);

          let acknowledged = false;
          let archivedTo: string | undefined;
          if (ack || archiveFolder) {
            const receipt = await backend.acknowledgeDocument(
              doc,
              ack ? trigger : null,
              archiveFolder
            );
            acknowledged = receipt.acknowledged;
            archivedTo = receipt.archivedTo;
          }

          const baseEvent: Omit<WatchPullEvent, "resultFile"> = {
            trigger: formatWatchTrigger(trigger),
            pulledAt: new Date().toISOString(),
            acknowledged,
            archivedTo,
            pull,
          };
          const resultFile = writePullMetadataFile(docOutDir, pull.document.name, baseEvent);
          const fullEvent: WatchPullEvent = { ...baseEvent, resultFile };

          events.push(fullEvent);

          if (options.notify) {
            const summary = `${pull.annotatedPageCount}/${pull.totalPageCount} annotated page(s) saved`;
            await sendDesktopNotification("AgentInk", `Pulled "${pull.document.name}"`, summary);
          }

          if (options.onPull) {
            await options.onPull(fullEvent);
          }

          if (options.execCommand) {
            try {
              await runWatchExecHook(options.execCommand, fullEvent);
            } catch (err) {
              const hookErr = err instanceof Error ? err : new Error(String(err));
              options.onError?.(new Error(`--exec hook failed for "${pull.document.name}": ${hookErr.message}`));
            }
          }

          if (options.maxEvents && events.length >= options.maxEvents) {
            controller.abort();
            break;
          }
        }
      } while (scanPending && !controller.signal.aborted);
    } finally {
      scanning = false;
    }
  };

  try {
    // Immediate catch-up scan (catches docs triggered while laptop was offline/asleep)
    await scanOnce();

    if (options.once || controller.signal.aborted) {
      if (timedOut && options.maxEvents && events.length < options.maxEvents) {
        const secs = Math.round((options.timeoutMs ?? 0) / 1000);
        throw new Error(
          `Timed out after ${secs}s waiting for trigger "${formatWatchTrigger(trigger)}" in ${folder}.`
        );
      }
      return events;
    }

    // Optional fallback poll timer for sleep/wake resilience
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    if (pollIntervalMs > 0) {
      pollTimer = setInterval(() => {
        if (!controller.signal.aborted) {
          void scanOnce().catch((err: unknown) => {
            options.onError?.(err instanceof Error ? err : new Error(String(err)));
          });
        }
      }, pollIntervalMs);
    }

    let backoffMs = 2_000;
    try {
      while (!controller.signal.aborted) {
        try {
          for await (const syncEvent of backend.listenSyncEvents(controller.signal)) {
            if (controller.signal.aborted) break;
            backoffMs = 2_000;
            if (syncEvent.isSelf) continue;
            await scanOnce();
          }
          // If the generator ends cleanly without abort (e.g., server closed stream), reconnect
          if (!controller.signal.aborted) {
            await backend.resetSession?.();
            await abortableSleep(backoffMs, controller.signal);
            backoffMs = Math.min(backoffMs * 2, 30_000);
            if (!controller.signal.aborted) {
              await scanOnce();
            }
          }
        } catch (err) {
          if (controller.signal.aborted) break;
          const error = err instanceof Error ? err : new Error(String(err));
          options.onError?.(error);
          options.onStatus?.(
            `Cloud listener disconnected (${error.message}); refreshing session and retrying in ${Math.round(backoffMs / 1000)}s…`
          );
          await backend.resetSession?.();
          await abortableSleep(backoffMs, controller.signal);
          backoffMs = Math.min(backoffMs * 2, 30_000);
          if (!controller.signal.aborted) {
            await scanOnce().catch((scanErr: unknown) => {
              options.onError?.(scanErr instanceof Error ? scanErr : new Error(String(scanErr)));
            });
          }
        }
      }
    } finally {
      if (pollTimer) clearInterval(pollTimer);
    }

    if (timedOut && options.maxEvents && events.length < options.maxEvents) {
      const secs = Math.round((options.timeoutMs ?? 0) / 1000);
      throw new Error(
        `Timed out after ${secs}s waiting for trigger "${formatWatchTrigger(trigger)}" in ${folder}.`
      );
    }

    return events;
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    if (options.signal) {
      options.signal.removeEventListener("abort", forwardAbort);
    }
  }
}

export interface WaitForDocumentOptions {
  docId?: string;
  docName: string;
  folder?: string;
  trigger?: WatchTrigger | string;
  outputDir?: string;
  renderPngs?: boolean;
  pngDpi?: number;
  ack?: boolean;
  archiveFolder?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  notify?: boolean;
  signal?: AbortSignal;
  backend?: CloudWatchBackend;
  onStatus?: (message: string) => void;
  onError?: (error: Error) => void;
}

export async function waitForDocument(
  options: WaitForDocumentOptions
): Promise<WatchPullEvent> {
  const results = await watchDocuments({
    folder: options.folder,
    trigger: options.trigger,
    outputDir: options.outputDir ?? "./.agentink-review",
    perDocSubdir: false,
    renderPngs: options.renderPngs,
    pngDpi: options.pngDpi,
    ack: options.ack,
    archiveFolder: options.archiveFolder,
    targetDocId: options.docId,
    targetDocName: options.docName,
    maxEvents: 1,
    timeoutMs: options.timeoutMs,
    pollIntervalMs: options.pollIntervalMs,
    notify: options.notify,
    signal: options.signal,
    backend: options.backend,
    onStatus: options.onStatus,
    onError: options.onError,
  });

  if (results.length === 0) {
    throw new Error(`Stopped waiting for "${options.docName}" before it was triggered.`);
  }
  return results[0];
}
