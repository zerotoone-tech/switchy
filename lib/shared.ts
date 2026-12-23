// Values used by both the server and the browser. Nothing secret goes here.

export type Role = "camera" | "viewer";

/** Up to two phones stream at once; each takes one numbered slot. */
export const CAMERA_SLOTS = [1, 2] as const;
export type CameraSlot = (typeof CAMERA_SLOTS)[number];

export function isCameraSlot(value: unknown): value is CameraSlot {
  return CAMERA_SLOTS.includes(value as CameraSlot);
}

/**
 * Each slot has one fixed identity, so a second phone on the same slot
 * replaces the first (LiveKit tells the first one DUPLICATE_IDENTITY).
 */
export function cameraIdentity(slot: CameraSlot): string {
  return `camera-${slot}`;
}
