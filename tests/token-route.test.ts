import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ParticipantInfo, RoomServiceClient, TokenVerifier, TwirpError } from "livekit-server-sdk";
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

const listParticipants = vi.spyOn(RoomServiceClient.prototype, "listParticipants");

function inRoom(...identities: string[]) {
  listParticipants.mockResolvedValue(identities.map((identity) => new ParticipantInfo({ identity })));
}

const logSpies: ReturnType<typeof vi.spyOn>[] = [];

beforeEach(() => {
  listParticipants.mockReset();
  inRoom();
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
    expect(claims.sub).toBe("camera-1");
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

  it.each([
    ["1 in an empty room", [], "camera-1"],
    ["the next number", ["camera-1", "camera-2"], "camera-3"],
    ["the lowest gap", ["camera-3", "camera-1", "camera-4"], "camera-2"],
    ["the last number", [1, 2, 3, 4, 5, 6, 7].map((n) => `camera-${n}`), "camera-8"],
    ["1 when only viewers are there", ["viewer-1", "viewer-2"], "camera-1"],
  ])("gives a camera %s", async (_label, identities, expected) => {
    inRoom(...identities);
    const res = await call({ role: "camera", passcode: env.APP_PASSCODE });
    expect((await decode((await res.json()).participant_token)).sub).toBe(expected);
    expect(listParticipants).toHaveBeenCalledWith("switchy-test");
  });

  it("returns 409 when all 8 cameras are taken, and works again once one leaves", async () => {
    const all = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `camera-${n}`);
    inRoom(...all);
    const full = await call({ role: "camera", passcode: env.APP_PASSCODE });
    expect(full.status).toBe(409);
    expect(await full.json()).toEqual({ error: "Stream is full. Try again later." });

    inRoom(...all.filter((id) => id !== "camera-5"));
    const res = await call({ role: "camera", passcode: env.APP_PASSCODE });
    expect((await decode((await res.json()).participant_token)).sub).toBe("camera-5");
  });

  it("lets viewers in when all cameras are taken", async () => {
    inRoom(...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `camera-${n}`));
    const res = await call({ role: "viewer", passcode: env.APP_PASSCODE });
    expect(res.status).toBe(200);
    expect(listParticipants).not.toHaveBeenCalled();
  });

  it("treats a room that doesn't exist yet as empty", async () => {
    listParticipants.mockRejectedValue(new TwirpError("Not Found", "no room", 404, "not_found"));
    const res = await call({ role: "camera", passcode: env.APP_PASSCODE });
    expect((await decode((await res.json()).participant_token)).sub).toBe("camera-1");
  });

  it("returns 502 when LiveKit can't say who is in the room", async () => {
    listParticipants.mockRejectedValue(new Error(`failed with ${env.LIVEKIT_API_SECRET}`));
    const res = await call({ role: "camera", passcode: env.APP_PASSCODE });
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body).not.toHaveProperty("participant_token");
    expect(JSON.stringify(body)).not.toContain(env.LIVEKIT_API_SECRET);
  });

  it("ignores a camera number sent by the browser", async () => {
    inRoom("camera-1");
    const res = await call({ role: "camera", slot: 1, passcode: env.APP_PASSCODE });
    expect((await decode((await res.json()).participant_token)).sub).toBe("camera-2");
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
    expect(listParticipants).not.toHaveBeenCalled();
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
