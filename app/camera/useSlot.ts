"use client";

import { useCallback, useSyncExternalStore } from "react";
import { isCameraSlot, type CameraSlot } from "@/lib/shared";

// The slot lives in the address (/camera?cam=1) so a QR code can choose it
// and a reload keeps it.

const CHANGED = "switchy-slot-changed";

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function read(): CameraSlot | null {
  const value = Number(new URLSearchParams(window.location.search).get("cam"));
  return isCameraSlot(value) ? value : null;
}

/** undefined until the page has loaded in the browser; null when no slot is chosen. */
export function useSlot(): [CameraSlot | null | undefined, (slot: CameraSlot | null) => void] {
  const slot = useSyncExternalStore(subscribe, read, () => undefined);
  const setSlot = useCallback((next: CameraSlot | null) => {
    const url = new URL(window.location.href);
    if (next === null) url.searchParams.delete("cam");
    else url.searchParams.set("cam", String(next));
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return [slot, setSlot];
}
