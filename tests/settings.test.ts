import { describe, expect, it } from "vitest";
import { readSettings, SETTING_NAMES } from "@/lib/settings";

const full = {
  LIVEKIT_URL: "wss://example.livekit.cloud",
  LIVEKIT_API_KEY: "test-key",
  LIVEKIT_API_SECRET: "test-secret-that-is-long-enough-for-hs256",
  APP_PASSCODE: "correct horse battery staple",
};

describe("readSettings", () => {
  it("accepts a complete set", () => {
    const result = readSettings(full);
    expect(result.ok).toBe(true);
  });

  it.each(SETTING_NAMES)("reports %s when it is missing", (name) => {
    const result = readSettings({ ...full, [name]: undefined });
    expect(result).toEqual({ ok: false, problems: [`${name} is not set.`] });
  });

  it("treats a blank value as missing", () => {
    const result = readSettings({ ...full, APP_PASSCODE: "   " });
    expect(result).toEqual({ ok: false, problems: ["APP_PASSCODE is not set."] });
  });

  it("rejects a LiveKit URL that is not wss://", () => {
    const result = readSettings({ ...full, LIVEKIT_URL: "https://example.livekit.cloud" });
    expect(result).toEqual({ ok: false, problems: ["LIVEKIT_URL must start with wss://."] });
  });

  it("never echoes a value in its problems", () => {
    const result = readSettings({ ...full, LIVEKIT_URL: "http://secret-host" });
    expect(JSON.stringify(result)).not.toContain("secret-host");
  });
});
