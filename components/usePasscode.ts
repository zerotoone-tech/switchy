"use client";

import { useCallback, useEffect, useState } from "react";
import { forgetPasscode, loadPasscode, savePasscode } from "@/lib/client/passcode";

export const WRONG_PASSCODE = "Wrong passcode. Try again.";

/**
 * The remembered passcode, or null while one must be asked for.
 * `rejected` clears it and shows the form again with a message.
 */
export function usePasscode() {
  const [passcode, setPasscode] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // localStorage only exists in the browser, so read it after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPasscode(loadPasscode());
    setLoaded(true);
  }, []);

  const accept = useCallback((value: string) => {
    savePasscode(value);
    setError(null);
    setPasscode(value);
  }, []);

  const rejected = useCallback(() => {
    forgetPasscode();
    setError(WRONG_PASSCODE);
    setPasscode(null);
  }, []);

  return { loaded, passcode, error, accept, rejected };
}
