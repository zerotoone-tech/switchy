# Switchy: phone-to-laptop live stream PRD

Dec 22, 2026 · @Arjun

Open a web page on a phone, tap start, and watch that phone’s camera live in a laptop browser.

## Scope

This version proves one thing: a phone browser can send live video that someone else watches in a laptop browser, with nothing installed. It is the first piece of Switchy, which will later combine several phones into one directed stream.

**In this version**

- One phone streams its camera and microphone.
- One or more laptops watch live.
- The phone has a start and stop button.
- A shared passcode keeps strangers out.
- The site is deployed at a public HTTPS address.

**Not in this version**

- **Saving a video file.** Start and stop control the live stream only, and nothing is kept afterwards. LiveKit’s free plan includes only 60 minutes of cloud recording a month.
- Several cameras at once, switching, or an AI director.
- YouTube or any other publishing.
- User accounts, a database, or a native app.

## The two screens

The home page (`/`) has two large links: “Use this phone as the camera” and “Watch”. Both screens ask for the passcode once and remember it on that device.

### Phone: `/camera`

1. Enter the passcode and tap Continue. The browser asks for the camera and microphone.
2. The back camera’s preview fills the screen. Nothing is being sent yet.
3. Tap **Start streaming**. A red “Live” label and a running timer appear once the video is actually being sent.
4. Tap **Stop streaming**. Sending ends, the timer clears and the preview stays, ready to start again.

A second button switches between the back and front cameras, before or during a stream.

| Situation | What the phone does |
| --- | --- |
| Camera or microphone refused | Explains how to allow it in the browser’s settings, with a Try again button |
| Connecting | Shows “Connecting…” and ignores further taps on Start |
| Connection drops | Shows “Reconnecting…” and resumes by itself; after 30 seconds, also offers a Reconnect button |
| Person leaves the browser or locks the phone | On return, says the stream was interrupted, restarts the camera if it stopped, and resumes |
| Another phone starts streaming | Stops, and says another phone took over; does not reconnect by itself |
| Wrong passcode | Says so and asks again |

While live, the page keeps the screen awake with the Screen Wake Lock API and asks for the lock again when the person returns. If the lock is unavailable, it says to keep the screen on. The page works held upright or sideways.

### Laptop: `/watch`

1. Enter the passcode.
2. If no phone is live, the page says “Waiting for a camera” and shows a QR code for `/camera`.
3. When the phone starts, video appears by itself, with no refresh.
4. When the phone stops, the page returns to “Waiting for a camera”.

Video keeps its shape and is never cropped. Sound starts muted, with a clear Unmute button, because browsers block sound until a click and a laptop beside the phone would howl. There is also a full-screen button. A small line shows the current resolution, frames per second and connection quality. If the connection drops, the page shows “Reconnecting…”.

## How it works

The website serves the pages and hands out short-lived access tokens. Video never passes through it: the phone sends to LiveKit Cloud, and LiveKit sends to the laptop.

1. A page sends its role (`camera` or `viewer`) and the passcode to `POST /api/token`.
2. The server checks the passcode and returns a LiveKit token limited to that role.
3. The browser uses the token to connect straight to LiveKit.

**Stack:** Next.js (App Router) with TypeScript, `livekit-client` in the browser and `livekit-server-sdk` on the server. Use current stable versions and commit the lockfile. Use `livekit-client` directly; LiveKit’s ready-made meeting interface does not fit these screens.

### Token endpoint

Request: `{ "role": "camera" | "viewer", "passcode": string }`. Success returns `{ "server_url", "participant_token" }`.

| Setting | Camera | Viewer |
| --- | --- | --- |
| Identity | Always `camera` | `viewer-` plus a random ID |
| `canPublish` | true | false |
| `canPublishSources` | camera and microphone | not set |
| `canPublishData` | false | false |
| `canSubscribe` | false | true |

- The room is always `switchy-test`, chosen by the server and never by the browser.
- Tokens last 10 minutes. LiveKit [checks expiry only when connecting](https://docs.livekit.io/frontends/reference/tokens-grants.md), so longer streams keep running. Fetch a new token for every new connection.
- LiveKit grants any permission left out, so write each `false` explicitly.
- Because every camera has the same identity, a second phone replaces the first. LiveKit reports this to the first phone as `DUPLICATE_IDENTITY`.
- Return 400 for a bad role, 401 for a wrong passcode, and 500 with a plain message if a setting is missing. Never log the passcode, a token or the secret.

### Video settings

- Capture 1280×720 at 30 frames a second, back camera first (`facingMode: "environment"`).
- Send at most about 2 Mbps, with simulcast on so a slow viewer gets a smaller copy.
- Turn off echo cancellation, noise suppression and automatic gain, which are tuned for calls, not events.
- Keep the camera running after Stop so the preview stays. Set LiveKit’s `stopLocalTrackOnUnpublish` to false.
- Switch cameras with the video track’s `restartTrack({ facingMode })`.

### Known phone limits

Code cannot fix these, so the page must recover from them.

- On iPhones, [leaving the browser stops the video, and Safari recovers poorly from a network switch](https://docs.aws.amazon.com/ivs/latest/RealTimeUserGuide/broadcast-web-known-issues.md), such as Wi-Fi to cellular. If automatic reconnection fails, make a new connection with a new token.
- Browsers [allow the camera only on HTTPS pages or localhost](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). A phone opening `http://` plus the laptop’s local address will not work.

## Deployment

Deploy on Vercel, connected to the GitHub repo, so each push to `main` updates the live site. It runs Next.js without extra setup and provides the HTTPS address phones need.

Vercel’s free Hobby plan is [limited to personal or non-commercial use](https://vercel.com/terms). Move to a paid plan, or another host, before using Switchy with customers. Render also has a free plan, but it [sleeps after 15 minutes and takes about a minute to wake](https://render.com/docs/free).

### Settings

| Name | Value |
| --- | --- |
| `LIVEKIT_URL` | The project URL from LiveKit, starting with `wss://` |
| `LIVEKIT_API_KEY` | From LiveKit, under Manage API keys |
| `LIVEKIT_API_SECRET` | From the same place |
| `APP_PASSCODE` | A long passcode Arjun chooses |

- On the laptop, these live in `.env.local`, which Git must ignore. Commit an `.env.example` with names only.
- On Vercel, Arjun adds them under the project’s environment variables.
- None may start with `NEXT_PUBLIC_`, which would expose it to every visitor.
- Arjun types the values in. They never go in a chat, prompt, commit or screenshot.

### Free-plan limits

LiveKit’s free plan [includes 5,000 participant minutes and 50 GB of outgoing data a month](https://livekit.com/pricing.md). One phone and one laptop use two participant minutes per minute, which allows about 41 hours of testing a month. At 2 Mbps, that is roughly 38 GB.

## Build order

1. **Token endpoint.** Create the app, the settings check and `/api/token`, with automated tests for both roles, a wrong passcode, a bad role and missing settings.
2. **Both screens on one laptop.** Stream from `/camera` in one tab to `/watch` in another, using the laptop’s webcam on `localhost`.
3. **Deploy.** Put the site on Vercel and open it on a real phone.
4. **Phone problems.** Handle every situation in the phone table, then run the tests below.

The README covers setup, running locally, deploying and the test list.

## Done when

Every test passes on a real iPhone in Safari, with the laptop in Chrome. Repeat tests 1–4 on an Android phone in Chrome if one is available. The time limits are our targets, not vendor promises.

| Test | Passes when |
| --- | --- |
| 1. Start on Wi-Fi | Video reaches the laptop within 5 seconds of tapping Start |
| 2. Delay: film a running stopwatch and compare it with the laptop | The laptop is less than 2 seconds behind |
| 3. Stop, then start again, five times | The laptop follows each time, with no refresh |
| 4. Phone on cellular, laptop on Wi-Fi | Video plays for 10 minutes |
| 5. Lock the phone for 20 seconds, then return | Video resumes within 10 seconds of returning, with at most one tap |
| 6. Turn off the phone’s Wi-Fi mid-stream, leaving cellular on | Video resumes within 30 seconds, with at most one tap |
| 7. Close the phone’s browser tab | The laptop shows “Waiting for a camera” within 30 seconds |
| 8. Stream for 30 minutes | The phone’s screen stays on; note battery used, heat and any drops |
| 9. Wrong passcode on either screen | No video is sent or shown |
| 10. Search the site’s browser code and Git history for the secret | Nothing is found |

Passing this does not prove a full game. The 90-minute park test with several phones comes later.

## Hand it to Claude Code

Save this PRD in the repo as `docs/PRD.md`. From the repo folder, connect [LiveKit’s documentation](https://docs.livekit.io/intro/coding-agents.md) once:

```shell
claude mcp add --transport http livekit-docs https://docs.livekit.io/mcp
```

Then start Claude Code and paste:

```text
Read docs/PRD.md and build it in the order it gives. Check LiveKit's current
docs instead of relying on memory. Stay inside the scope. Stop after each build
step, show me how to try it, and wait for my go-ahead. Never ask me to paste
keys or the passcode into chat: tell me which file or Vercel setting to put
them in.
```

## Assumptions to confirm

- [ ] Start and stop control the live stream only; no video file is saved. (Arjun)
- [ ] One shared passcode is enough protection for this test. (Arjun)
- [ ] Vercel is fine as the host for this test. (Arjun)
