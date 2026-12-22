"use client";

import { useState, type FormEvent } from "react";
import { Mark } from "./Brand";

type Props = {
  title: string;
  /** Resolves to null when accepted, or a message to show. */
  onSubmit: (passcode: string) => Promise<string | null>;
  initialError?: string | null;
};

export function PasscodeForm({ title, onSubmit, initialError = null }: Props) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!passcode || busy) return;
    setBusy(true);
    setError(null);
    const message = await onSubmit(passcode);
    setBusy(false);
    if (message) {
      setError(message);
      setPasscode("");
    }
  }

  return (
    <main className="center">
      <form className="panel" onSubmit={handleSubmit}>
        <Mark size={40} />
        <h1>{title}</h1>
        <label htmlFor="passcode">Passcode</label>
        <input
          id="passcode"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" type="submit" disabled={!passcode || busy}>
          {busy ? "Checking…" : "Continue"}
        </button>
      </form>
    </main>
  );
}
