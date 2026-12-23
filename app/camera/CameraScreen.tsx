"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Loading } from "@/components/Loading";
import { Mark } from "@/components/Brand";
import { PasscodeForm } from "@/components/PasscodeForm";
import { usePasscode, WRONG_PASSCODE } from "@/components/usePasscode";
import { CameraController, type CameraState, type MediaProblem } from "@/lib/client/camera";
import { fetchToken } from "@/lib/client/token";
import { CAMERA_SLOTS, type CameraSlot } from "@/lib/shared";
import { useSlot } from "./useSlot";

export function CameraScreen() {
  const { loaded, passcode, error, accept, rejected } = usePasscode();
  const [slot, setSlot] = useSlot();

  if (!loaded || slot === undefined) return <Loading />;
  if (slot === null) return <SlotPicker onPick={setSlot} />;
  if (!passcode) {
    return (
      <PasscodeForm
        title={`Use this phone as Camera ${slot}`}
        initialError={error}
        onSubmit={async (value) => {
          // Checking the passcode here means a wrong one never reaches the camera step.
          const result = await fetchToken({ role: "camera", slot }, value);
          if (result.kind === "wrong-passcode") return WRONG_PASSCODE;
          if (result.kind === "error") return result.message;
          accept(value);
          return null;
        }}
      />
    );
  }
  return (
    <Camera
      slot={slot}
      passcode={passcode}
      onWrongPasscode={rejected}
      onChangeSlot={() => setSlot(null)}
    />
  );
}

function SlotPicker({ onPick }: { onPick: (slot: CameraSlot) => void }) {
  return (
    <main className="center">
      <div className="panel">
        <Mark size={40} />
        <h1>Which camera is this phone?</h1>
        <p>Two phones can stream at once. Give each one a different number.</p>
        <div className="slot-picker">
          {CAMERA_SLOTS.map((s) => (
            <button key={s} className="primary" onClick={() => onPick(s)}>
              Camera {s}
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}

type CameraProps = {
  slot: CameraSlot;
  passcode: string;
  onWrongPasscode: () => void;
  onChangeSlot: () => void;
};

function Camera({ slot, passcode, onWrongPasscode, onChangeSlot }: CameraProps) {
  const [controller, setController] = useState<CameraController | null>(null);

  useEffect(() => {
    const c = new CameraController(slot, passcode, onWrongPasscode);
    // The controller owns the camera; React only renders its state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setController(c);
    void c.startCamera();
    return () => c.dispose();
  }, [slot, passcode, onWrongPasscode]);

  if (!controller) return null;
  return <CameraView controller={controller} slot={slot} onChangeSlot={onChangeSlot} />;
}

const EMPTY_SUBSCRIBE = () => () => {};

type CameraViewProps = { controller: CameraController; slot: CameraSlot; onChangeSlot: () => void };

function CameraView({ controller, slot, onChangeSlot }: CameraViewProps) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  const { phase, facing } = state;
  const previewRef = useCallback(
    (el: HTMLVideoElement | null) => controller.setPreviewElement(el),
    [controller],
  );

  if (phase === "media-error") {
    return <MediaError problem={state.mediaProblem} onRetry={() => void controller.startCamera()} />;
  }

  const streaming = phase === "live" || phase === "reconnecting";

  return (
    <main className="camera">
      <video
        ref={previewRef}
        className={facing === "user" ? "preview mirrored" : "preview"}
        autoPlay
        playsInline
        muted
      />

      <div className="camera-top">
        <div className="camera-top-row">
          <StatusBadge state={state} />
          <span className="badge">Camera {slot}</span>
          {!streaming && phase !== "connecting" && (
            <button className="link" onClick={onChangeSlot}>
              Change
            </button>
          )}
        </div>
        {state.wakeLockHeld === false && (
          <p className="hint">Keep the screen on: this browser can&apos;t stop it from sleeping.</p>
        )}
        {state.notice && <p className="notice">{state.notice}</p>}
      </div>

      <div className="camera-controls">
        <button
          className="secondary"
          onClick={() => void controller.switchCamera()}
          disabled={phase === "starting-camera" || state.switching}
        >
          {facing === "environment" ? "Front camera" : "Back camera"}
        </button>

        {streaming ? (
          <button className="stop" onClick={() => void controller.stop()}>
            Stop streaming
          </button>
        ) : (
          <button
            className="start"
            onClick={() => void controller.start()}
            disabled={phase !== "ready"}
          >
            {phase === "connecting" ? "Connecting…" : "Start streaming"}
          </button>
        )}
      </div>
    </main>
  );
}

function StatusBadge({ state }: { state: CameraState }) {
  switch (state.phase) {
    case "starting-camera":
      return <span className="badge">Starting camera…</span>;
    case "connecting":
      return <span className="badge">Connecting…</span>;
    case "reconnecting":
      return <span className="badge warn">Reconnecting…</span>;
    case "live":
      return (
        <span className="badge live">
          Live <Timer since={state.liveSince} />
        </span>
      );
    default:
      return <span className="badge">Not streaming</span>;
  }
}

function Timer({ since }: { since: number | null }) {
  const now = useSyncExternalStore(
    since ? subscribeToSeconds : EMPTY_SUBSCRIBE,
    () => Math.floor(Date.now() / 1000),
    () => 0,
  );
  if (!since) return null;
  const total = Math.max(0, now - Math.floor(since / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return <span className="timer">{h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`}</span>;
}

function subscribeToSeconds(onChange: () => void) {
  const id = setInterval(onChange, 500);
  return () => clearInterval(id);
}

function MediaError({ problem, onRetry }: { problem: MediaProblem | null; onRetry: () => void }) {
  return (
    <main className="center">
      <div className="panel">
        <Mark size={40} />
        <h1>Camera not available</h1>
        {problem === "permission" ? (
          <>
            <p>This page needs the camera and microphone. To allow them:</p>
            <ul>
              <li>
                <strong>iPhone (Safari):</strong> tap <strong>aA</strong> in the address bar, then
                Website Settings, and set Camera and Microphone to Allow.
              </li>
              <li>
                <strong>Android (Chrome):</strong> tap the icon left of the address, then
                Permissions, and allow Camera and Microphone.
              </li>
              <li>
                <strong>Laptop:</strong> click the icon left of the address and allow Camera and
                Microphone.
              </li>
            </ul>
          </>
        ) : problem === "not-found" ? (
          <p>No camera or microphone was found on this device.</p>
        ) : problem === "in-use" ? (
          <p>Another app is using the camera. Close it, then try again.</p>
        ) : (
          <p>The browser couldn&apos;t start the camera. Make sure the page address starts with https.</p>
        )}
        <button className="primary" onClick={onRetry}>
          Try again
        </button>
      </div>
    </main>
  );
}
