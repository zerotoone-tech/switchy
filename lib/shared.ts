// Values used by both the server and the browser. Nothing secret goes here.

export type Role = "camera" | "viewer";

/** How many phones can stream at once. They are numbered from 1. */
export const MAX_CAMERAS = 8;

/**
 * Each camera number has one fixed identity, and LiveKit allows an identity in
 * the room only once, so there can never be more than MAX_CAMERAS.
 */
export function cameraIdentity(camera: number): string {
  return `camera-${camera}`;
}

/** The camera number in an identity, or null if it isn't a camera's. */
export function cameraNumber(identity: string): number | null {
  const match = /^camera-([1-9]\d*)$/.exec(identity);
  const camera = Number(match?.[1]);
  return match && camera <= MAX_CAMERAS ? camera : null;
}
