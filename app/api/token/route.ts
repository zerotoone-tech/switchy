import { readSettings } from "@/lib/settings";
import { createParticipantToken, isRole, passcodeMatches } from "@/lib/token";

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

  const { role, passcode } = (body ?? {}) as { role?: unknown; passcode?: unknown };

  if (!isRole(role)) {
    return error(400, 'role must be "camera" or "viewer".');
  }

  if (!passcodeMatches(passcode, settings.passcode)) {
    return error(401, "Wrong passcode.");
  }

  let participantToken: string;
  try {
    participantToken = await createParticipantToken(role, settings);
  } catch {
    return error(500, "Could not create a LiveKit token.");
  }

  return Response.json(
    { server_url: settings.livekitUrl, participant_token: participantToken },
    { headers: noStore },
  );
}
