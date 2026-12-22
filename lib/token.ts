import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { AccessToken, TrackSource, type VideoGrant } from "livekit-server-sdk";
import { CAMERA_IDENTITY, type Role } from "./shared";
import type { Settings } from "./settings";

export { CAMERA_IDENTITY, type Role };

/** The only room. Chosen by the server, never by the browser. */
export const ROOM_NAME = "switchy-test";

/** Tokens are only checked when connecting, so a stream can outlast this. */
export const TOKEN_TTL_SECONDS = 10 * 60;

export function isRole(value: unknown): value is Role {
  return value === "camera" || value === "viewer";
}

/** Compares in constant time so the passcode can't be guessed by timing. */
export function passcodeMatches(given: unknown, expected: string): boolean {
  if (typeof given !== "string") return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * LiveKit grants any permission a token leaves out, so every publish and
 * subscribe permission is written explicitly.
 */
export function grantFor(role: Role): VideoGrant {
  if (role === "camera") {
    return {
      room: ROOM_NAME,
      roomJoin: true,
      canPublish: true,
      canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE],
      canPublishData: false,
      canSubscribe: false,
    };
  }
  return {
    room: ROOM_NAME,
    roomJoin: true,
    canPublish: false,
    canPublishData: false,
    canSubscribe: true,
  };
}

export function identityFor(role: Role): string {
  // Every camera shares one identity, so a second phone replaces the first
  // (LiveKit tells the first one DUPLICATE_IDENTITY).
  return role === "camera" ? CAMERA_IDENTITY : `viewer-${randomUUID()}`;
}

export async function createParticipantToken(
  role: Role,
  settings: Settings,
): Promise<string> {
  const token = new AccessToken(settings.apiKey, settings.apiSecret, {
    identity: identityFor(role),
    ttl: TOKEN_TTL_SECONDS,
  });
  token.addGrant(grantFor(role));
  return token.toJwt();
}
