export {
  DEFAULT_CONFIG,
  getConfigDir,
  getConfigPath,
  getTokenPath,
  loadConfig,
  loadToken,
  loadTokenWithSource,
  normalizeFolderPath,
  resolveColorEnabled,
  saveConfig,
  saveToken,
  type AgentInkConfig,
  type ColorMode,
  type LayoutKind,
  type TokenSource,
  type TransportKind,
} from "./config.js";
export { DEVICES, getDeviceProfile, type DeviceId, type DeviceProfile } from "./devices.js";
export { buildReviewPacketHtml, type PacketRenderOptions } from "./renderer/template.js";
export {
  findChromeBinary,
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
  buildMcpSnippet,
  getBundledSkillPath,
  installAgentSetup,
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
  PullOptions,
  PullResult,
  PushOptions,
  PushResult,
  ReviewDocument,
  Transport,
} from "./transports/types.js";
