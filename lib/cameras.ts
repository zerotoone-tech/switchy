import { RoomServiceClient, ServerError } from "livekit-server-sdk";
import { cameraNumber, MAX_CAMERAS } from "./shared";
import type { Settings } from "./settings";
import { ROOM_NAME } from "./token";

/** The lowest camera number nobody in the room is using, or null when all are taken. */
export async function freeCamera(settings: Settings): Promise<number | null> {
  const used = new Set((await identitiesInRoom(settings)).map(cameraNumber));
  for (let camera = 1; camera <= MAX_CAMERAS; camera++) {
    if (!used.has(camera)) return camera;
  }
  return null;
}

async function identitiesInRoom(settings: Settings): Promise<string[]> {
  const host = settings.livekitUrl.replace(/^wss:/, "https:");
  const client = new RoomServiceClient(host, settings.apiKey, settings.apiSecret);
  try {
    return (await client.listParticipants(ROOM_NAME)).map((p) => p.identity);
  } catch (error) {
    // LiveKit creates the room when the first person joins and removes it when empty.
    if (error instanceof ServerError && error.code === "not_found") return [];
    throw error;
  }
}
