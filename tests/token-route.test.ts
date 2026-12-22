import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TokenVerifier } from "livekit-server-sdk";
import { POST } from "@/app/api/token/route";

const env = {
  LIVEKIT_URL: "wss://example.livekit.cloud",
  LIVEKIT_API_KEY: "test-key",
  LIVEKIT_API_SECRET: "test-secret-that-is-long-enough-for-hs256",
  APP_PASSCODE: "correct horse battery staple",
};

function call(body: unknown) {
  return POST(
    new Request("http://localhost/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

async function decode(token: string) {
  return new TokenVerifier(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET).verify(token);
}

const logSpies: ReturnType<typeof vi.spyOn>[] = [];

beforeEach(() => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    logSpies.push(vi.spyOn(console, method).mockImplementation(() => {}));
  }
});

afterEach(() => {
  // Nothing secret may ever reach the logs.
  const logged = JSON.stringify(logSpies.flatMap((spy) => spy.mock.calls));
  expect(logged).not.toContain(env.APP_PASSCODE);
  expect(logged).not.toContain(env.LIVEKIT_API_SECRET);
  expect(logged).not.toContain("eyJ"); // any JWT
  logSpies.splice(0).forEach((spy) => spy.mockRestore());
  vi.unstubAllEnvs();
});

describe("POST /api/token", () => {
  it("gives the camera a publish-only token for camera and microphone", async () => {
    const res = await call({ role: "camera", passcode: env.APP_PASSCODE });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["participant_token", "server_url"]);
    expect(body.server_url).toBe(env.LIVEKIT_URL);

    const claims = await decode(body.participant_token);
    expect(claims.sub).toBe("camera");
    expect(claims.video).toEqual({
      room: "switchy-test",
      roomJoin: true,
      canPublish: true,
      canPublishSources: ["camera", "microphone"],
      canPublishData: false,
      canSubscribe: false,
    });
    expect(claims.exp! - claims.nbf!).toBe(600);
  });

  it("gives each viewer a subscribe-only token with its own identity", async () => {
    const first = await (await call({ role: "viewer", passcode: env.APP_PASSCODE })).json();
    const second = await (await call({ role: "viewer", passcode: env.APP_PASSCODE })).json();

    const a = await decode(first.participant_token);
    const b = await decode(second.participant_token);

    expect(a.sub).toMatch(/^viewer-[0-9a-f-]{36}$/);
    expect(b.sub).toMatch(/^viewer-/);
    expect(a.sub).not.toBe(b.sub);
    expect(a.video).toEqual({
      room: "switchy-test",
      roomJoin: true,
      canPublish: false,
      canPublishData: false,
      canSubscribe: true,
    });
    expect(a.video).not.toHaveProperty("canPublishSources");
    expect(a.exp! - a.nbf!).toBe(600);
  });

  it("ignores a room sent by the browser", async () => {
    const res = await call({ role: "viewer", passcode: env.APP_PASSCODE, room: "other" });
    const claims = await decode((await res.json()).participant_token);
    expect(claims.video?.room).toBe("switchy-test");
  });

  it.each([
    ["a wrong passcode", "nope"],
    ["an empty passcode", ""],
    ["a missing passcode", undefined],
    ["a non-string passcode", 12345],
  ])("returns 401 for %s", async (_label, passcode) => {
    for (const role of ["camera", "viewer"]) {
      const res = await call({ role, passcode });
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).not.toHaveProperty("participant_token");
    }
  });

  it.each([["admin"], [""], [undefined], [["camera"]]])(
    "returns 400 for role %j",
    async (role) => {
      const res = await call({ role, passcode: env.APP_PASSCODE });
      expect(res.status).toBe(400);
      expect(await res.json()).not.toHaveProperty("participant_token");
    },
  );

  it("returns 400 for a body that is not JSON", async () => {
    const res = await call("not json");
    expect(res.status).toBe(400);
  });

  it.each(Object.keys(env))("returns 500 with a plain message when %s is missing", async (name) => {
    vi.stubEnv(name, "");
    const res = await call({ role: "camera", passcode: env.APP_PASSCODE });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain(`${name} is not set.`);
    expect(body).not.toHaveProperty("participant_token");
    for (const value of Object.values(env)) expect(JSON.stringify(body)).not.toContain(value);
  });
});
