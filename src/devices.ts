export type DeviceId = "paper-pro" | "paper-pro-move" | "rm2" | "paper-pure" | "a4" | "letter";

export interface DeviceProfile {
  id: DeviceId;
  name: string;
  /** Page width in CSS/PDF points (1 pt = 1/72 in) */
  widthPt: number;
  /** Page height in CSS/PDF points (1 pt = 1/72 in) */
  heightPt: number;
  /** Native panel pixel dimensions (portrait) */
  screenWidthPx: number;
  screenHeightPx: number;
  dpi: number;
  color: boolean;
}

export const DEVICES: Record<DeviceId, DeviceProfile> = {
  "paper-pro": {
    id: "paper-pro",
    name: "reMarkable Paper Pro (11.8\")",
    widthPt: 509,
    heightPt: 679,
    screenWidthPx: 1620,
    screenHeightPx: 2160,
    dpi: 229,
    color: true,
  },
  "paper-pro-move": {
    id: "paper-pro-move",
    name: "reMarkable Paper Pro Move (7.3\")",
    widthPt: 260,
    heightPt: 463,
    screenWidthPx: 954,
    screenHeightPx: 1696,
    dpi: 264,
    color: true,
  },
  rm2: {
    id: "rm2",
    name: "reMarkable 2 (10.3\")",
    widthPt: 447,
    heightPt: 596,
    screenWidthPx: 1404,
    screenHeightPx: 1872,
    dpi: 226,
    color: false,
  },
  "paper-pure": {
    id: "paper-pure",
    name: "reMarkable Paper Pure (10.3\")",
    widthPt: 447,
    heightPt: 596,
    screenWidthPx: 1404,
    screenHeightPx: 1872,
    dpi: 226,
    color: false,
  },
  a4: {
    id: "a4",
    name: "A4 (Print / Generic Tablet)",
    widthPt: 595,
    heightPt: 842,
    screenWidthPx: 1654,
    screenHeightPx: 2339,
    dpi: 200,
    color: true,
  },
  letter: {
    id: "letter",
    name: "US Letter (Print / Generic Tablet)",
    widthPt: 612,
    heightPt: 792,
    screenWidthPx: 1700,
    screenHeightPx: 2200,
    dpi: 200,
    color: true,
  },
};

export function getDeviceProfile(id: string): DeviceProfile {
  if (id in DEVICES) {
    return DEVICES[id as DeviceId];
  }
  const valid = Object.keys(DEVICES).join(", ");
  throw new Error(`Unknown device "${id}". Supported devices: ${valid}`);
}
