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
import type { CameraSlot } from "@/lib/shared";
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

export class CameraController extends Store<CameraState> {
  private video: LocalVideoTrack | null = null;
  private audio: LocalAudioTrack | null = null;
  private room: Room | null = null;
  private previewEl: HTMLVideoElement | null = null;
  private wakeLock: WakeLockSentinel | null = null;
  private disposed = false;

  constructor(
    private slot: CameraSlot,
    private passcode: string,
    private onWrongPasscode: () => void,
  ) {
    super({
      phase: "starting-camera",
      facing: "environment",
      switching: false,
      liveSince: null,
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
    if (this.getState().phase !== "ready" || !this.video || !this.audio) return;
    this.set({ phase: "connecting", notice: null });

    const result = await fetchToken({ role: "camera", slot: this.slot }, this.passcode);
    if (this.disposed) return;
    if (result.kind === "wrong-passcode") {
      this.set({ phase: "ready" });
      this.onWrongPasscode();
      return;
    }
    if (result.kind === "error") {
      this.set({ phase: "ready", notice: result.message });
      return;
    }

    const room = new Room({
      // Stop must leave the camera running so the preview stays.
      stopLocalTrackOnUnpublish: false,
      dynacast: true,
      publishDefaults: PUBLISH,
    });
    this.room = room;
    this.listen(room);

    try {
      await room.connect(result.serverUrl, result.token);
      await room.localParticipant.publishTrack(this.video, { source: Track.Source.Camera });
      await room.localParticipant.publishTrack(this.audio, { source: Track.Source.Microphone });
      await this.waitForFramesSent();
    } catch (error) {
      if (this.room !== room) return; // stopped or replaced meanwhile
      await this.leaveRoom();
      this.set({
        phase: "ready",
        notice: `Couldn't start the stream. ${error instanceof Error ? error.message : ""}`.trim(),
      });
      return;
    }

    if (this.room !== room || this.disposed) return;
    this.set({ phase: "live", liveSince: Date.now() });
    await this.acquireWakeLock();
  }

  async stop() {
    const { phase } = this.getState();
    if (phase !== "live" && phase !== "connecting" && phase !== "reconnecting") return;
    await this.leaveRoom();
    this.set({ phase: "ready", liveSince: null, notice: null });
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
        // Unexpected: keep the preview and let the person start again.
        // Build step 4 adds automatic recovery for each case.
        this.room = null;
        this.releaseWakeLock();
        this.set({
          phase: "ready",
          liveSince: null,
          notice:
            reason === DisconnectReason.DUPLICATE_IDENTITY
              ? `Another phone took over Camera ${this.slot}.`
              : "The stream was interrupted. Tap Start streaming to go live again.",
        });
      });
  }

  /** "Live" means video is actually leaving the phone, not just that we connected. */
  private async waitForFramesSent() {
    const deadline = Date.now() + FIRST_FRAMES_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const stats = await this.video?.getSenderStats();
      if (stats?.some((s) => s.framesSent > 0)) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("No video was sent.");
  }

  private async leaveRoom() {
    const room = this.room;
    this.room = null;
    this.releaseWakeLock();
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
