<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/switchy-logo-on-dark.svg">
    <img src="public/brand/switchy-logo.svg" alt="Switchy" height="56">
  </picture>
</h1>

Open a web page on a phone, tap start, and watch that phone's camera live in a
laptop browser. See [docs/PRD.md](docs/PRD.md) for scope and the build order.

Video goes phone → LiveKit Cloud → laptop. This site only serves the pages and
hands out short-lived LiveKit tokens from `POST /api/token`.

## Setup

1. Install Node.js 20.9 or newer, then run `npm install`.
2. Copy `.env.example` to `.env.local` and fill in the four values there:
   - `LIVEKIT_URL`: your LiveKit Cloud project URL (starts with `wss://`)
   - `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`: LiveKit Cloud → Settings → API keys
   - `APP_PASSCODE`: a long passcode you choose

   `.env.local` is ignored by Git. Never put these values in a commit, chat or
   screenshot, and never give them a `NEXT_PUBLIC_` prefix.

## Running locally

```shell
npm run dev        # http://localhost:3000
npm test           # automated tests for the token endpoint and settings check
npm run lint
npm run typecheck
```

## Brand files

The logo files live in `public/brand/`. The favicon and home-screen icons are
`app/favicon.ico`, `app/icon1.svg`, `app/icon2.png`, `app/apple-icon.png` and the
192/512 icons listed in `app/manifest.ts`.

## Token endpoint

`POST /api/token` with `{ "role": "camera" | "viewer", "passcode": "..." }`
returns `{ "server_url", "participant_token" }`.

| Status | When |
| --- | --- |
| 200 | Right passcode and role |
| 400 | Role is not `camera` or `viewer`, or the body isn't JSON |
| 401 | Wrong passcode |
| 500 | A setting is missing (the message names it, never its value) |

Tokens join room `switchy-test` and last 10 minutes. The camera can only publish
camera and microphone; viewers can only subscribe.
