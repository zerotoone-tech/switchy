// Values used by both the server and the browser. Nothing secret goes here.

export type Role = "camera" | "viewer";

/** Every camera shares this identity, so a second phone replaces the first. */
export const CAMERA_IDENTITY = "camera";
