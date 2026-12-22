import {
  ConnectionQuality,
  RemoteAudioTrack,
  RemoteVideoTrack,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";
import { CAMERA_IDENTITY } from "@/lib/shared";
import { Store } from "./store";
import { fetchToken } from "./token";

export type ViewerPhase = "connecting" | "waiting" | "watching" | "reconnecting" | "error";

export type ViewerStats = {
  width: number;
  height: number;
  fps: number;
  phoneQuality: ConnectionQuality;
  yourQuality: ConnectionQuality;
};

export type ViewerState = {
  phase: ViewerPhase;
  muted: boolean;
  stats: ViewerStats | null;
  error: string | null;
};

const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];

export class ViewerController extends Store<ViewerState> {
  private room: Room | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private videoTrack: RemoteVideoTrack | null = null;
  private audioTrack: RemoteAudioTrack | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;
  private lastFrames: { decoded: number; at: number } | null = null;
  private disposed = false;

  constructor(
    private passcode: string,
    private onWrongPasscode: () => void,
  ) {
    super({ phase: "connecting", muted: true, stats: null, error: null });
  }

  setElements(video: HTMLVideoElement | null, audio: HTMLAudioElement | null) {
    this.videoEl = video;
    this.audioEl = audio;
    this.refresh();
  }

  /** Connects with a fresh token. Used for the first connection and every retry. */
  async connect() {
    if (this.disposed) return;
    const result = await fetchToken("viewer", this.passcode);
    if (this.disposed) return;

    if (result.kind === "wrong-passcode") {
      this.onWrongPasscode();
      return;
    }
    if (result.kind === "error") {
      this.scheduleRetry(result.message);
      return;
    }

    const room = new Room({ adaptiveStream: true, dynacast: true });
    this.room = room;
    this.listen(room);

    try {
      await room.connect(result.serverUrl, result.token);
    } catch (error) {
      if (this.room !== room) return;
      this.room = null;
      this.scheduleRetry(error instanceof Error ? error.message : "Couldn't connect.");
      return;
    }
    if (this.room !== room) {
      room.disconnect();
      return;
    }
    this.retries = 0;
    this.set({ error: null });
    this.startStats();
    this.refresh();
  }

  /** Sound only plays after this click: browsers block it until the viewer acts. */
  async setMuted(muted: boolean) {
    this.set({ muted });
    this.applyAudio();
    if (!muted) await this.room?.startAudio().catch(() => {});
  }

  dispose() {
    this.disposed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.stopStats();
    this.room?.disconnect();
    this.room = null;
  }

  private listen(room: Room) {
    const update = () => {
      if (this.room === room) this.refresh();
    };
    room
      .on(RoomEvent.TrackSubscribed, update)
      .on(RoomEvent.TrackUnsubscribed, update)
      .on(RoomEvent.TrackMuted, update)
      .on(RoomEvent.TrackUnmuted, update)
      .on(RoomEvent.ParticipantConnected, update)
      .on(RoomEvent.ParticipantDisconnected, update)
      .on(RoomEvent.Reconnecting, () => {
        if (this.room === room) this.set({ phase: "reconnecting" });
      })
      .on(RoomEvent.Reconnected, update)
      .on(RoomEvent.Disconnected, () => {
        if (this.room !== room) return; // we left on purpose
        this.room = null;
        this.stopStats();
        this.detachAll();
        this.scheduleRetry(null);
      });
  }

  private scheduleRetry(error: string | null) {
    if (this.disposed) return;
    this.set({ phase: "reconnecting", stats: null, error });
    const delay = RETRY_DELAYS_MS[Math.min(this.retries, RETRY_DELAYS_MS.length - 1)];
    this.retries++;
    this.retryTimer = setTimeout(() => void this.connect(), delay);
  }

  /** Works out what to show from the room as it is now. */
  private refresh() {
    const room = this.room;
    if (!room) return;
    const camera = room.remoteParticipants.get(CAMERA_IDENTITY);
    const videoPub = camera?.getTrackPublication(Track.Source.Camera);
    const audioPub = camera?.getTrackPublication(Track.Source.Microphone);

    const video =
      videoPub?.isSubscribed && !videoPub.isMuted ? (videoPub.track as RemoteVideoTrack) : null;
    const audio = audioPub?.isSubscribed ? (audioPub.track as RemoteAudioTrack) : null;

    if (video !== this.videoTrack) {
      if (this.videoTrack && this.videoEl) this.videoTrack.detach(this.videoEl);
      this.videoTrack = video;
      this.lastFrames = null;
    }
    if (video && this.videoEl) video.attach(this.videoEl);

    if (audio !== this.audioTrack) {
      if (this.audioTrack && this.audioEl) this.audioTrack.detach(this.audioEl);
      this.audioTrack = audio;
    }
    this.applyAudio();

    this.set({ phase: video ? "watching" : "waiting", stats: video ? this.getState().stats : null });
  }

  private applyAudio() {
    if (!this.audioTrack || !this.audioEl) return;
    if (this.getState().muted) this.audioTrack.detach(this.audioEl);
    else this.audioTrack.attach(this.audioEl);
  }

  private detachAll() {
    if (this.videoTrack && this.videoEl) this.videoTrack.detach(this.videoEl);
    if (this.audioTrack && this.audioEl) this.audioTrack.detach(this.audioEl);
    this.videoTrack = null;
    this.audioTrack = null;
  }

  private startStats() {
    this.stopStats();
    this.statsTimer = setInterval(() => void this.sampleStats(), 1_000);
  }

  private stopStats() {
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = null;
  }

  private async sampleStats() {
    const room = this.room;
    const track = this.videoTrack;
    if (!room || !track) return;
    const stats = await track.getReceiverStats();
    if (!stats || track !== this.videoTrack) return;

    const now = performance.now();
    let fps = this.getState().stats?.fps ?? 0;
    if (this.lastFrames) {
      const seconds = (now - this.lastFrames.at) / 1000;
      fps = Math.round((stats.framesDecoded - this.lastFrames.decoded) / seconds);
    }
    this.lastFrames = { decoded: stats.framesDecoded, at: now };

    const camera = room.remoteParticipants.get(CAMERA_IDENTITY);
    this.set({
      stats: {
        width: stats.frameWidth ?? 0,
        height: stats.frameHeight ?? 0,
        fps: Math.max(0, fps),
        phoneQuality: camera?.connectionQuality ?? ConnectionQuality.Unknown,
        yourQuality: room.localParticipant.connectionQuality,
      },
    });
  }
}
