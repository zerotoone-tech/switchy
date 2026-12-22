// Server-only settings. None of these may start with NEXT_PUBLIC_, which would
// ship them to every visitor's browser.

export const SETTING_NAMES = [
  "LIVEKIT_URL",
  "LIVEKIT_API_KEY",
  "LIVEKIT_API_SECRET",
  "APP_PASSCODE",
] as const;

export type SettingName = (typeof SETTING_NAMES)[number];

export type Settings = {
  livekitUrl: string;
  apiKey: string;
  apiSecret: string;
  passcode: string;
};

export type SettingsResult =
  | { ok: true; settings: Settings }
  | { ok: false; problems: string[] };

/**
 * Reads and checks the settings. Problems name the setting, never its value.
 */
export function readSettings(
  env: Record<string, string | undefined> = process.env,
): SettingsResult {
  const problems: string[] = [];
  const value = (name: SettingName) => (env[name] ?? "").trim();

  for (const name of SETTING_NAMES) {
    if (!value(name)) problems.push(`${name} is not set.`);
  }

  const url = value("LIVEKIT_URL");
  if (url && !url.startsWith("wss://")) {
    problems.push("LIVEKIT_URL must start with wss://.");
  }

  if (problems.length > 0) return { ok: false, problems };

  return {
    ok: true,
    settings: {
      livekitUrl: url,
      apiKey: value("LIVEKIT_API_KEY"),
      apiSecret: value("LIVEKIT_API_SECRET"),
      passcode: value("APP_PASSCODE"),
    },
  };
}
