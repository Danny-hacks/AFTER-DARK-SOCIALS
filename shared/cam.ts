/** ACCESS CAM values shared by the camera page and the server. */
export const CAM_RATIOS = {
  "9x16": { width: 1080, height: 1920, label: "9:16" },
  "3x4": { width: 1080, height: 1440, label: "3:4" },
} as const;

export type CamRatio = keyof typeof CAM_RATIOS;

export const CAM_MAX_BYTES = 15 * 1024 * 1024;
export const CAM_MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const CAM_MAX_VIDEO_SECONDS = 30;
export const CAM_MAX_PER_DEVICE = 20;
export const CAM_CAPTION_MAX = 60;

export type CamKind = "photo" | "video";

export interface CamItem {
  id: string;
  type: CamKind;
  ratio: CamRatio;
  displayName: string | null;
  caption: string | null;
  createdAt: string;
}

export interface CamInfo {
  name: string;
  date: string;
  venue: string;
  open: boolean;
  validKey: boolean;
}

export const camImage = (id: string, variant: "display" | "thumb") => `/api/cam/media/${id}/${variant}`;

export const CAM_STAT_KINDS = ["camera", "gallery", "view", "save", "share"] as const;
export type CamStatKind = (typeof CAM_STAT_KINDS)[number];
export interface CamStatCount {
  times: number;
  phones: number;
}
export interface CamStats {
  camera: CamStatCount;
  gallery: CamStatCount;
  view: CamStatCount;
  save: CamStatCount;
  share: CamStatCount;
  posts: number;
  posters: number;
  media: Record<string, { view: number; save: number; share: number }>;
}
