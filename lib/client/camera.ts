import {
  createLocalTracks,
  DisconnectReason,
  LocalAudioTrack,
  LocalVideoTrack,
  MediaDeviceFailure,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
} from "livekit-client";
import { cameraNumber } from "@/lib/shared";
import { Store } from "./store";
import { fetchToken } from "./token";

export type Facing = "environment" | "user";

export type CameraPhase =
  | "starting-camera" // asking for the camera and microphone
  | "media-error" // refused or unavailable
  | "ready" // preview showing, nothing sent
  | "connecting"
  | "live"
  | "reconnecting";

export type MediaProblem = "permission" | "not-found" | "in-use" | "other";

export type CameraState = {
  phase: CameraPhase;
  facing: Facing;
  switching: boolean;
  liveSince: number | null;
  /** This phone's number while it is live; null otherwise. */
  camera: number | null;
  mediaProblem: MediaProblem | null;
  notice: string | null;
  /** null while not live; false when the screen may sleep. */
  wakeLockHeld: boolean | null;
};

const CAPTURE = { width: 1280, height: 720, frameRate: 30 };

/** Three simulcast copies; together they stay near 2 Mbps (1.4 + 0.45 + 0.16). */
const PUBLISH = {
  simulcast: true,
  videoEncoding: { maxBitrate: 1_400_000, maxFramerate: 30 },
  videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
};

/** Calls, not events: these filters flatten crowd noise and pump the level. */
const AUDIO = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

const FIRST_FRAMES_TIMEOUT_MS = 10_000;

/** Enough for every phone to tap Start at the same moment and still get a number. */
const MAX_NUMBER_TRIES = 12;

type ConnectOutcome =
  | { kind: "live"; camera: number | null }
  | { kind: "number-taken" }
  | { kind: "failed"; message: string };

/** Spreads out phones that collided so they don't pick the same number again. */
function randomPause() {
  return new Promise((r) => setTimeout(r, 200 + Math.random() * 800));
}

export class CameraController extends Store<CameraState> {
  private video: LocalVideoTrack | null = null;
  private audio: LocalAudioTrack | null = null;
  private room: Room | null = null;
  private previewEl: HTMLVideoElement | null = null;
  private wakeLock: WakeLockSentinel | null = null;
  private disposed = false;
  /** Goes up on every start and stop, so an older attempt knows to give up. */
  private attempt = 0;

  constructor(
    private passcode: string,
    private onWrongPasscode: () => void,
  ) {
    super({
      phase: "starting-camera",
      facing: "environment",
      switching: false,
      liveSince: null,
      camera: null,
      mediaProblem: null,
      notice: null,
      wakeLockHeld: null,
    });
    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  /** Asks for the camera and microphone and shows the preview. */
  async startCamera() {
    this.set({ phase: "starting-camera", mediaProblem: null });
    try {
      const tracks = await createLocalTracks({
        audio: AUDIO,
        video: { facingMode: this.getState().facing, resolution: CAPTURE },
      });
      if (this.disposed) {
        tracks.forEach((t) => t.stop());
        return;
      }
      this.video = tracks.find((t) => t.kind === Track.Kind.Video) as LocalVideoTrack;
      this.audio = tracks.find((t) => t.kind === Track.Kind.Audio) as LocalAudioTrack;
      if (this.previewEl) this.video.attach(this.previewEl);
      this.set({ phase: "ready" });
    } catch (error) {
      if (this.disposed) return;
      const failure = MediaDeviceFailure.getFailure(error);
      const mediaProblem: MediaProblem =
        failure === MediaDeviceFailure.PermissionDenied
          ? "permission"
          : failure === MediaDeviceFailure.NotFound
            ? "not-found"
            : failure === MediaDeviceFailure.DeviceInUse
              ? "in-use"
              : "other";
      this.set({ phase: "media-error", mediaProblem });
    }
  }

  setPreviewElement(el: HTMLVideoElement | null) {
    if (this.previewEl && this.video) this.video.detach(this.previewEl);
    this.previewEl = el;
    if (el && this.video) this.video.attach(el);
  }

  async start() {
    if (this.getState().phase !== "ready") return;
    this.set({ phase: "connecting", notice: null });
    await this.goLive();
  }

  /**
   * Gets a camera number and streams. If another phone got the same number at
   * the same moment, LiveKit disconnects one of them, which asks for another.
   */
  private async goLive() {
    const attempt = ++this.attempt;
    for (let tries = 0; tries < MAX_NUMBER_TRIES; tries++) {
      if (tries > 0) await randomPause();
      if (this.attempt !== attempt) return; // stopped meanwhile

      const result = await fetchToken("camera", this.passcode);
      if (this.attempt !== attempt) return;
      if (result.kind === "wrong-passcode") {
        this.backToReady(null);
        this.onWrongPasscode();
        return;
      }
      if (result.kind !== "ok") {
        this.backToReady(result.message);
        return;
      }

      const outcome = await this.connect(result.serverUrl, result.token);
      if (this.attempt !== attempt) return;
      if (outcome.kind === "live") {
        // A phone that only changed number keeps its running timer.
        this.set({
          phase: "live",
          camera: outcome.camera,
          liveSince: this.getState().liveSince ?? Date.now(),
        });
        if (!this.wakeLock) await this.acquireWakeLock();
        return;
      }
      await this.disconnectRoom();
      if (this.attempt !== attempt) return;
      if (outcome.kind === "failed") {
        this.backToReady(`Couldn't start the stream. ${outcome.message}`.trim());
        return;
      }
    }
    this.backToReady("Couldn't get a camera number. Tap Start streaming to try again.");
  }

  private async connect(serverUrl: string, token: string): Promise<ConnectOutcome> {
    const { video, audio } = this;
    if (!video || !audio) return { kind: "failed", message: "The camera isn't ready." };

    const room = new Room({
      // Stop must leave the camera running so the preview stays.
      stopLocalTrackOnUnpublish: false,
      dynacast: true,
      publishDefaults: PUBLISH,
    });
    this.room = room;

    let lost = false;
    let numberTaken = false;
    const disconnected = new Promise<never>((_, reject) => {
      room.once(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        lost = true;
        numberTaken = reason === DisconnectReason.DUPLICATE_IDENTITY;
        reject(new Error("The connection was lost."));
      });
    });
    // Publishing into a room that is gone would time out and stop the camera.
    const checkConnected = () => {
      if (lost) throw new Error("The connection was lost.");
    };
    const publish = async () => {
      await room.connect(serverUrl, token);
      checkConnected();
      await room.localParticipant.publishTrack(video, { source: Track.Source.Camera });
      checkConnected();
      await room.localParticipant.publishTrack(audio, { source: Track.Source.Microphone });
      await this.waitForFramesSent(checkConnected);
    };

    try {
      await Promise.race([publish(), disconnected]);
      checkConnected();
    } catch (error) {
      if (numberTaken) return { kind: "number-taken" };
      return { kind: "failed", message: error instanceof Error ? error.message : "" };
    }
    this.listen(room);
    return { kind: "live", camera: cameraNumber(room.localParticipant.identity) };
  }

  async stop() {
    const { phase } = this.getState();
    if (phase !== "live" && phase !== "connecting" && phase !== "reconnecting") return;
    this.attempt++;
    await this.disconnectRoom();
    this.backToReady(null);
  }

  async switchCamera() {
    if (!this.video || this.getState().switching) return;
    const facing: Facing = this.getState().facing === "environment" ? "user" : "environment";
    this.set({ switching: true });
    try {
      await this.video.restartTrack({ facingMode: facing, resolution: CAPTURE });
      this.set({ facing, switching: false });
    } catch {
      this.set({ switching: false, notice: "Couldn't switch cameras." });
    }
  }

  dispose() {
    this.disposed = true;
    this.attempt++;
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.releaseWakeLock();
    this.room?.disconnect(true);
    this.room = null;
    this.video?.stop();
    this.audio?.stop();
  }

  private listen(room: Room) {
    room
      .on(RoomEvent.Reconnecting, () => {
        if (this.room === room) this.set({ phase: "reconnecting" });
      })
      .on(RoomEvent.Reconnected, () => {
        if (this.room === room) this.set({ phase: "live" });
      })
      .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        if (this.room !== room) return; // Stop clears this.room first
        this.room = null;
        if (reason === DisconnectReason.DUPLICATE_IDENTITY) {
          // Another phone got this number at the same moment: carry on with another.
          this.set({ phase: "reconnecting", camera: null });
          void this.goLive();
          return;
        }
        // Unexpected: keep the preview and let the person start again.
        // Build step 4 adds automatic recovery for each case.
        this.backToReady("The stream was interrupted. Tap Start streaming to go live again.");
      });
  }

  /** "Live" means video is actually leaving the phone, not just that we connected. */
  private async waitForFramesSent(checkConnected: () => void) {
    const deadline = Date.now() + FIRST_FRAMES_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const stats = await this.video?.getSenderStats();
      checkConnected();
      if (stats?.some((s) => s.framesSent > 0)) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("No video was sent.");
  }

  /** Not streaming any more; the preview stays. */
  private backToReady(notice: string | null) {
    this.releaseWakeLock();
    this.set({ phase: "ready", liveSince: null, camera: null, notice });
  }

  private async disconnectRoom() {
    const room = this.room;
    this.room = null;
    await room?.disconnect(false); // false: keep the camera running
  }

  private async acquireWakeLock() {
    if (!("wakeLock" in navigator)) {
      this.set({ wakeLockHeld: false });
      return;
    }
    try {
      this.wakeLock = await navigator.wakeLock.request("screen");
      this.wakeLock.addEventListener("release", () => {
        this.wakeLock = null;
        if (this.isStreaming()) this.set({ wakeLockHeld: false });
      });
      this.set({ wakeLockHeld: true });
    } catch {
      this.set({ wakeLockHeld: false });
    }
  }

  private releaseWakeLock() {
    const lock = this.wakeLock;
    this.wakeLock = null;
    lock?.release().catch(() => {});
    this.set({ wakeLockHeld: null });
  }

  private isStreaming() {
    const { phase } = this.getState();
    return phase === "live" || phase === "reconnecting";
  }

  private onVisibilityChange = () => {
    // Browsers drop the wake lock when the page is hidden; ask again on return.
    if (document.visibilityState === "visible" && this.isStreaming() && !this.wakeLock) {
      void this.acquireWakeLock();
    }
  };
}
