import { readSettings } from "@/lib/settings";
import { isCameraSlot, type CameraSlot } from "@/lib/shared";
import { createParticipantToken, isRole, passcodeMatches, type Participant } from "@/lib/token";

// Never log the passcode, a token or the secret from this file.

const noStore = { "Cache-Control": "no-store" };

function error(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: noStore });
}

export async function POST(request: Request) {
  const result = readSettings();
  if (!result.ok) {
    return error(500, `The server is missing a setting. ${result.problems.join(" ")}`);
  }
  const { settings } = result;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(400, "The request body must be JSON.");
  }

  const { role, slot, passcode } = (body ?? {}) as {
    role?: unknown;
    slot?: unknown;
    passcode?: unknown;
  };

  if (!isRole(role)) {
    return error(400, 'role must be "camera" or "viewer".');
  }
  if (role === "camera" && !isCameraSlot(slot)) {
    return error(400, "slot must be 1 or 2 for a camera.");
  }
  const who: Participant = role === "camera" ? { role, slot: slot as CameraSlot } : { role };

  if (!passcodeMatches(passcode, settings.passcode)) {
    return error(401, "Wrong passcode.");
  }

  let participantToken: string;
  try {
    participantToken = await createParticipantToken(who, settings);
  } catch {
    return error(500, "Could not create a LiveKit token.");
  }

  return Response.json(
    { server_url: settings.livekitUrl, participant_token: participantToken },
    { headers: noStore },
  );
}
