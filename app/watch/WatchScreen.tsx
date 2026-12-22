"use client";

import QRCode from "qrcode";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loading } from "@/components/Loading";
import { Logo, Mark } from "@/components/Brand";
import { PasscodeForm } from "@/components/PasscodeForm";
import { usePasscode, WRONG_PASSCODE } from "@/components/usePasscode";
import { fetchToken } from "@/lib/client/token";
import { ViewerController, type ViewerStats } from "@/lib/client/viewer";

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
    controller.setElements(videoRef.current, audioRef.current);
    return () => controller.setElements(null, null);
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
          <div className="watch-controls">
            <button className="primary" onClick={() => void controller.setMuted(!state.muted)}>
              {state.muted ? "🔇 Unmute" : "🔊 Mute"}
            </button>
            <button className="secondary" onClick={toggleFullscreen}>
              Full screen
            </button>
          </div>
        )}
      </div>
      <StatsLine stats={state.stats} reconnecting={state.phase === "reconnecting"} />
    </main>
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
      <p>Scan this with the phone to open the camera page:</p>
      <CameraQr />
    </div>
  );
}

function CameraQr() {
  const [src, setSrc] = useState<string | null>(null);
  const [url, setUrl] = useState("");

  useEffect(() => {
    const target = `${window.location.origin}/camera`;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(target);
    QRCode.toDataURL(target, { margin: 1, width: 220 }).then(setSrc, () => setSrc(null));
  }, []);

  return (
    <div className="qr">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} width={220} height={220} alt={`QR code for ${url}`} />}
      <code>{url}</code>
    </div>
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
