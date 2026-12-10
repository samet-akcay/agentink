export {
  DEFAULT_CONFIG,
  getCachePath,
  getConfigDir,
  getConfigPath,
  getTokenPath,
  loadConfig,
  loadToken,
  loadTokenWithSource,
  normalizeFolderPath,
  resetConfig,
  resolveColorEnabled,
  saveConfig,
  saveToken,
  type AgentInkConfig,
  type ColorMode,
  type FontChoice,
  type FontSetting,
  type LayoutKind,
  type LayoutSetting,
  type MarginSetting,
  type MarginSize,
  type SketchPageSetting,
  type ThemeId,
  type TokenSource,
  type TransportKind,
} from "./config.js";
export { DEVICES, getDeviceProfile, type DeviceId, type DeviceProfile } from "./devices.js";
export {
  getThemePreset,
  THEME_IDS,
  THEMES,
  type HeaderStyle,
  type ThemePreset,
} from "./renderer/themes.js";
export { parseMarkdownFrontmatter, type MarkdownFrontmatter } from "./renderer/frontmatter.js";
export {
  buildReviewPacketHtml,
  type PacketRenderOptions,
  type ResolvedPacketStyle,
} from "./renderer/template.js";
export {
  findChromeBinary,
  findRasterizerBinary,
  rasterizePdfToPngs,
  renderHtmlToPdf,
  type HtmlToPdfOptions,
  type RasterizeOptions,
} from "./renderer/pdf.js";
export {
  compositeAnnotations,
  type CompositeResult,
  type ExtractedHighlight,
} from "./annotations/compositor.js";
export {
  getCachedDocumentNames,
  recordCachedDocuments,
  renderMarkdownDocument,
  sanitizeDocumentName,
  slugifyFilename,
  createTransport,
  describeWatchTriggerAction,
  formatWatchTrigger,
  getStatus,
  listDocuments,
  matchesWatchTrigger,
  parseWatchTrigger,
  pullDocument,
  runWatchExecHook,
  sendDesktopNotification,
  sendDocument,
  waitForDocument,
  watchDocuments,
  type CachedDocumentEntry,
  type ListDocumentsInput,
  type ListDocumentsResult,
  type PacketStyleInput,
  type PullDocumentInput,
  type RenderDocumentInput,
  type RenderDocumentResult,
  type SendDocumentInput,
  type SendDocumentResult,
  type StatusReport,
  type WaitForDocumentOptions,
  type WatchDocumentsOptions,
  type WatchPullEvent,
} from "./core/index.js";
export {
  COMPLETION_SHELLS,
  generateCompletionScript,
  handleHiddenCompletion,
  installCompletionScript,
  type ShellKind,
} from "./completion.js";
export {
  buildMcpSnippet,
  getBundledSkillPath,
  installAgentSetup,
  SETUP_TARGETS,
  type IndividualSetupTarget,
  type SetupActionResult,
  type SetupTarget,
} from "./setup.js";
export {
  handleMcpRequest,
  MCP_TOOLS,
  startMcpStdioServer,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from "./mcp.js";
export { loginWithCode, RemarkableCloudTransport } from "./transports/cloud.js";
export { LocalFolderTransport } from "./transports/local.js";
export { DEFAULT_USB_HOST, RemarkableUsbTransport } from "./transports/usb.js";
export type {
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
} from "./transports/types.js";
export { VERSION } from "./version.js";
