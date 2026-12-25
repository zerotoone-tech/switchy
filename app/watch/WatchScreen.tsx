"use client";

import QRCode from "qrcode";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loading } from "@/components/Loading";
import { Logo, Mark } from "@/components/Brand";
import { PasscodeForm } from "@/components/PasscodeForm";
import { usePasscode, WRONG_PASSCODE } from "@/components/usePasscode";
import { fetchToken } from "@/lib/client/token";
import { ViewerController, type ViewerState, type ViewerStats } from "@/lib/client/viewer";
import { MAX_CAMERAS } from "@/lib/shared";

export function WatchScreen() {
  const { loaded, passcode, error, accept, rejected } = usePasscode();

  if (!loaded) return <Loading />;
  if (!passcode) {
    return (
      <PasscodeForm
        title="Watch"
        initialError={error}
        onSubmit={async (value) => {
          const result = await fetchToken("viewer", value);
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
      // Only a live camera's number does anything.
      if (/^[1-9]$/.test(event.key)) controller.select(Number(event.key));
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
      <Switcher controller={controller} state={state} />
      <StatsLine stats={state.stats} reconnecting={state.phase === "reconnecting"} />
    </main>
  );
}

function Switcher({ controller, state }: { controller: ViewerController; state: ViewerState }) {
  return (
    <div className="switcher" hidden={state.phase !== "watching"}>
      {state.live.map((camera) => (
        <Tile
          key={camera}
          camera={camera}
          controller={controller}
          selected={state.selected === camera}
        />
      ))}
      {state.live.length < MAX_CAMERAS && (
        <div className="tile tile-code">
          <CameraQr size={64} showUrl={false} />
          Scan to add a camera
        </div>
      )}
      <p className="hint switcher-hint">Press 1 to {MAX_CAMERAS} to switch</p>
    </div>
  );
}

type TileProps = { camera: number; controller: ViewerController; selected: boolean };

function Tile({ camera, controller, selected }: TileProps) {
  const videoRef = useCallback(
    (el: HTMLVideoElement | null) => controller.setTileElement(camera, el),
    [controller, camera],
  );
  return (
    <button
      className={selected ? "tile selected" : "tile"}
      onClick={() => controller.select(camera)}
      aria-pressed={selected}
    >
      <video ref={videoRef} autoPlay playsInline muted />
      <span className="tile-label">
        {camera} · Camera {camera}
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
      <p>Scan the code with a phone to use it as a camera. Up to {MAX_CAMERAS} phones can stream.</p>
      <CameraQr size={180} showUrl />
    </div>
  );
}

function CameraQr({ size, showUrl }: { size: number; showUrl: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [url, setUrl] = useState("");

  useEffect(() => {
    const target = `${window.location.origin}/camera`;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(target);
    QRCode.toDataURL(target, { margin: 1, width: size * 2 }).then(setSrc, () => setSrc(null));
  }, [size]);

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
