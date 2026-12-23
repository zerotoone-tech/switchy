"use client";

import QRCode from "qrcode";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loading } from "@/components/Loading";
import { Logo, Mark } from "@/components/Brand";
import { PasscodeForm } from "@/components/PasscodeForm";
import { usePasscode, WRONG_PASSCODE } from "@/components/usePasscode";
import { fetchToken } from "@/lib/client/token";
import { ViewerController, type ViewerState, type ViewerStats } from "@/lib/client/viewer";
import { CAMERA_SLOTS, type CameraSlot } from "@/lib/shared";

export function WatchScreen() {
  const { loaded, passcode, error, accept, rejected } = usePasscode();

  if (!loaded) return <Loading />;
  if (!passcode) {
    return (
      <PasscodeForm
        title="Watch"
        initialError={error}
        onSubmit={async (value) => {
          const result = await fetchToken({ role: "viewer" }, value);
          if (result.kind === "wrong-passcode") return WRONG_PASSCODE;
          if (result.kind === "error") return result.message;
          accept(value);
          return null;
        }}
      />
    );
  }
  return <Viewer passcode={passcode} onWrongPasscode={rejected} />;
}

function Viewer({ passcode, onWrongPasscode }: { passcode: string; onWrongPasscode: () => void }) {
  const [controller, setController] = useState<ViewerController | null>(null);

  useEffect(() => {
    const c = new ViewerController(passcode, onWrongPasscode);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setController(c);
    void c.connect();
    return () => c.dispose();
  }, [passcode, onWrongPasscode]);

  if (!controller) return null;
  return <ViewerView controller={controller} />;
}

function ViewerView({ controller }: { controller: ViewerController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    controller.setMainElements(videoRef.current, audioRef.current);
    return () => controller.setMainElements(null, null);
  }, [controller]);

  // Number keys switch cameras, also in full screen.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const slot = CAMERA_SLOTS.find((s) => String(s) === event.key);
      if (slot) controller.select(slot);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [controller]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current?.requestFullscreen();
  }, []);

  const watching = state.phase === "watching";

  return (
    <main className="watch">
      <div className="stage" ref={stageRef}>
        {/* Always mounted so the track can attach as soon as it arrives. */}
        <video ref={videoRef} className="stream" autoPlay playsInline muted hidden={!watching} />
        <audio ref={audioRef} autoPlay />

        {!watching && <Waiting phase={state.phase} error={state.error} />}

        {watching && (
          <>
            <span className="stage-label">Camera {state.selected}</span>
            <div className="watch-controls">
              <button className="primary" onClick={() => void controller.setMuted(!state.muted)}>
                {state.muted ? "🔇 Unmute" : "🔊 Mute"}
              </button>
              <button className="secondary" onClick={toggleFullscreen}>
                Full screen
              </button>
            </div>
          </>
        )}
      </div>
      {/* Mounted while connected so the tiles' videos are ready when a camera arrives. */}
      <Switcher controller={controller} state={state} />
      <StatsLine stats={state.stats} reconnecting={state.phase === "reconnecting"} />
    </main>
  );
}

function Switcher({ controller, state }: { controller: ViewerController; state: ViewerState }) {
  return (
    <div className="switcher" hidden={state.phase !== "watching"}>
      {CAMERA_SLOTS.map((slot) => (
        <Tile
          key={slot}
          slot={slot}
          controller={controller}
          live={state.live[slot]}
          selected={state.selected === slot}
        />
      ))}
      <p className="hint switcher-hint">Press 1 or 2 to switch</p>
    </div>
  );
}

type TileProps = {
  slot: CameraSlot;
  controller: ViewerController;
  live: boolean;
  selected: boolean;
};

function Tile({ slot, controller, live, selected }: TileProps) {
  const videoRef = useCallback(
    (el: HTMLVideoElement | null) => controller.setTileElement(slot, el),
    [controller, slot],
  );
  return (
    <button
      className={selected ? "tile selected" : "tile"}
      onClick={() => controller.select(slot)}
      disabled={!live}
      aria-pressed={selected}
    >
      <video ref={videoRef} autoPlay playsInline muted hidden={!live} />
      {!live && (
        <span className="tile-off">
          <CameraQr slot={slot} size={64} showUrl={false} />
          Not connected
        </span>
      )}
      <span className="tile-label">
        {slot} · Camera {slot}
      </span>
    </button>
  );
}

function Waiting({ phase, error }: { phase: string; error: string | null }) {
  if (phase === "connecting") return <div className="overlay">Connecting…</div>;
  if (phase === "reconnecting") {
    return (
      <div className="overlay">
        <p>Reconnecting…</p>
        {error && <p className="hint">{error}</p>}
      </div>
    );
  }
  return (
    <div className="overlay">
      <Logo height={44} />
      <h1>Waiting for a camera</h1>
      <p>Scan a code with a phone to use it as that camera. Up to two phones can stream.</p>
      <div className="qr-row">
        {CAMERA_SLOTS.map((slot) => (
          <div key={slot} className="qr-slot">
            <strong>Camera {slot}</strong>
            <CameraQr slot={slot} size={180} showUrl />
          </div>
        ))}
      </div>
    </div>
  );
}

function CameraQr({ slot, size, showUrl }: { slot: CameraSlot; size: number; showUrl: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [url, setUrl] = useState("");

  useEffect(() => {
    const target = `${window.location.origin}/camera?cam=${slot}`;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(target);
    QRCode.toDataURL(target, { margin: 1, width: size * 2 }).then(setSrc, () => setSrc(null));
  }, [slot, size]);

  return (
    <span className="qr">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} width={size} height={size} alt={`QR code for ${url}`} />}
      {showUrl && <code>{url}</code>}
    </span>
  );
}

function StatsLine({ stats, reconnecting }: { stats: ViewerStats | null; reconnecting: boolean }) {
  return (
    <div className="stats">
      <Mark size={18} decorative />
      <span>
        {reconnecting
          ? "Reconnecting…"
          : stats
            ? `${stats.width}×${stats.height} · ${stats.fps} fps · phone connection ${stats.phoneQuality} · your connection ${stats.yourQuality}`
            : "\u00a0"}
      </span>
    </div>
  );
}
