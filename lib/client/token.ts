import type { CameraSlot } from "@/lib/shared";

export type TokenResult =
  | { kind: "ok"; serverUrl: string; token: string }
  | { kind: "wrong-passcode" }
  | { kind: "error"; message: string };

export type Who = { role: "camera"; slot: CameraSlot } | { role: "viewer" };

/** Fetches a fresh token. Call it for every new connection: tokens last 10 minutes. */
export async function fetchToken(who: Who, passcode: string): Promise<TokenResult> {
  let res: Response;
  try {
    res = await fetch("/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...who, passcode }),
      cache: "no-store",
    });
  } catch {
    return { kind: "error", message: "Couldn't reach the server. Check the connection." };
  }

  if (res.status === 401) return { kind: "wrong-passcode" };

  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.server_url || !body?.participant_token) {
    return { kind: "error", message: body?.error ?? `The server answered ${res.status}.` };
  }
  return { kind: "ok", serverUrl: body.server_url, token: body.participant_token };
}
