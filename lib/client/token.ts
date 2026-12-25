import type { Role } from "@/lib/shared";

export type TokenResult =
  | { kind: "ok"; serverUrl: string; token: string }
  | { kind: "wrong-passcode" }
  | { kind: "full"; message: string }
  | { kind: "error"; message: string };

/** Fetches a fresh token. Call it for every new connection: tokens last 10 minutes. */
export async function fetchToken(role: Role, passcode: string): Promise<TokenResult> {
  let res: Response;
  try {
    res = await fetch("/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role, passcode }),
      cache: "no-store",
    });
  } catch {
    return { kind: "error", message: "Couldn't reach the server. Check the connection." };
  }

  if (res.status === 401) return { kind: "wrong-passcode" };

  const body = await res.json().catch(() => null);
  if (res.status === 409) {
    return { kind: "full", message: body?.error ?? "Stream is full. Try again later." };
  }
  if (!res.ok || !body?.server_url || !body?.participant_token) {
    return { kind: "error", message: body?.error ?? `The server answered ${res.status}.` };
  }
  return { kind: "ok", serverUrl: body.server_url, token: body.participant_token };
}
