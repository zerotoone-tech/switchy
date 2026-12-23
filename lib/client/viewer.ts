import {
  ConnectionQuality,
  RemoteAudioTrack,
  RemoteTrackPublication,
  RemoteVideoTrack,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";
import { CAMERA_SLOTS, cameraIdentity, type CameraSlot } from "@/lib/shared";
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
  /** Which slots have video right now. */
  live: Record<CameraSlot, boolean>;
  /** The camera on the main screen; null when none is live. */
  selected: CameraSlot | null;
  stats: ViewerStats | null;
  error: string | null;
};

const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];

const NONE_LIVE: Record<CameraSlot, boolean> = { 1: false, 2: false };

type Feed = { video: RemoteVideoTrack | null; audioPub: RemoteTrackPublication | null };

/**
 * Watches every camera slot. The selected camera fills the main screen with
 * sound; each live camera also plays in its own small tile so switching is
 * instant. Adaptive stream sends each element only the quality its size needs.
 */
export class ViewerController extends Store<ViewerState> {
  private room: Room | null = null;
  private mainEl: HTMLVideoElement | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private tileEls = new Map<CameraSlot, HTMLVideoElement>();
  /** What is attached where, so it can be detached when it changes. */
  private mainTrack: RemoteVideoTrack | null = null;
  private tileTracks = new Map<CameraSlot, RemoteVideoTrack>();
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
    super({
      phase: "connecting",
      muted: true,
      live: NONE_LIVE,
      selected: null,
      stats: null,
      error: null,
    });
  }

  setMainElements(video: HTMLVideoElement | null, audio: HTMLAudioElement | null) {
    if (this.mainTrack && this.mainEl) this.mainTrack.detach(this.mainEl);
    if (this.audioTrack && this.audioEl) this.audioTrack.detach(this.audioEl);
    this.mainTrack = null;
    this.audioTrack = null;
    this.mainEl = video;
    this.audioEl = audio;
    this.refresh();
  }

  setTileElement(slot: CameraSlot, el: HTMLVideoElement | null) {
    const old = this.tileEls.get(slot);
    const track = this.tileTracks.get(slot);
    if (old && track) track.detach(old);
    this.tileTracks.delete(slot);
    if (el) this.tileEls.set(slot, el);
    else this.tileEls.delete(slot);
    this.refresh();
  }

  /** Puts a live camera on the main screen. */
  select(slot: CameraSlot) {
    if (!this.getState().live[slot] || this.getState().selected === slot) return;
    this.set({ selected: slot, stats: null });
    this.lastFrames = null;
    this.refresh();
  }

  /** Connects with a fresh token. Used for the first connection and every retry. */
  async connect() {
    if (this.disposed) return;
    const result = await fetchToken({ role: "viewer" }, this.passcode);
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
    this.set({ phase: "reconnecting", live: NONE_LIVE, stats: null, error });
    const delay = RETRY_DELAYS_MS[Math.min(this.retries, RETRY_DELAYS_MS.length - 1)];
    this.retries++;
    this.retryTimer = setTimeout(() => void this.connect(), delay);
  }

  private feed(room: Room, slot: CameraSlot): Feed {
    const camera = room.remoteParticipants.get(cameraIdentity(slot));
    const videoPub = camera?.getTrackPublication(Track.Source.Camera);
    const audioPub = camera?.getTrackPublication(Track.Source.Microphone) ?? null;
    const video =
      videoPub?.isSubscribed && !videoPub.isMuted ? (videoPub.track as RemoteVideoTrack) : null;
    return { video, audioPub };
  }

  /** Works out what to show from the room as it is now. */
  private refresh() {
    const room = this.room;
    if (!room) return;

    const feeds = new Map(CAMERA_SLOTS.map((slot) => [slot, this.feed(room, slot)]));
    const live = { ...NONE_LIVE };
    for (const slot of CAMERA_SLOTS) live[slot] = feeds.get(slot)!.video !== null;

    // Keep the viewer's choice while that camera is live; otherwise show any live one.
    let selected = this.getState().selected;
    if (selected === null || !live[selected]) {
      selected = CAMERA_SLOTS.find((slot) => live[slot]) ?? null;
    }

    for (const slot of CAMERA_SLOTS) {
      const video = feeds.get(slot)!.video;
      const el = this.tileEls.get(slot);
      const old = this.tileTracks.get(slot) ?? null;
      if (old && old !== video && el) old.detach(el);
      if (video && el) {
        video.attach(el);
        this.tileTracks.set(slot, video);
      } else {
        this.tileTracks.delete(slot);
      }
    }

    const mainVideo = selected ? feeds.get(selected)!.video : null;
    if (mainVideo !== this.mainTrack) {
      if (this.mainTrack && this.mainEl) this.mainTrack.detach(this.mainEl);
      this.mainTrack = mainVideo;
      this.lastFrames = null;
    }
    if (mainVideo && this.mainEl) mainVideo.attach(this.mainEl);

    // Only the selected camera's sound is received; the other is paused at the server.
    let audio: RemoteAudioTrack | null = null;
    for (const slot of CAMERA_SLOTS) {
      const pub = feeds.get(slot)!.audioPub;
      if (!pub?.isSubscribed) continue;
      const wanted = slot === selected;
      if (pub.isEnabled !== wanted) pub.setEnabled(wanted);
      if (wanted) audio = pub.track as RemoteAudioTrack;
    }
    if (audio !== this.audioTrack) {
      if (this.audioTrack && this.audioEl) this.audioTrack.detach(this.audioEl);
      this.audioTrack = audio;
    }
    this.applyAudio();

    const changedCamera = selected !== this.getState().selected;
    this.set({
      phase: selected ? "watching" : "waiting",
      live,
      selected,
      stats: selected && !changedCamera ? this.getState().stats : null,
    });
  }

  private applyAudio() {
    if (!this.audioTrack || !this.audioEl) return;
    if (this.getState().muted) this.audioTrack.detach(this.audioEl);
    else this.audioTrack.attach(this.audioEl);
  }

  private detachAll() {
    if (this.mainTrack && this.mainEl) this.mainTrack.detach(this.mainEl);
    if (this.audioTrack && this.audioEl) this.audioTrack.detach(this.audioEl);
    for (const [slot, track] of this.tileTracks) {
      const el = this.tileEls.get(slot);
      if (el) track.detach(el);
    }
    this.mainTrack = null;
    this.audioTrack = null;
    this.tileTracks.clear();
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
    const track = this.mainTrack;
    const selected = this.getState().selected;
    if (!room || !track || !selected) return;
    const stats = await track.getReceiverStats();
    if (!stats || track !== this.mainTrack) return;

    // Frame rate needs two samples, so the first one after a switch shows nothing.
    const now = performance.now();
    const previous = this.lastFrames;
    this.lastFrames = { decoded: stats.framesDecoded, at: now };
    if (!previous) return;
    const fps = Math.round((stats.framesDecoded - previous.decoded) / ((now - previous.at) / 1000));

    const camera = room.remoteParticipants.get(cameraIdentity(selected));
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
