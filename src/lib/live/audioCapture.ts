// Captures the call audio (system "loopback") and optionally the microphone,
// and hands 100 ms chunks of 24 kHz PCM16 to a callback.

import { PCM_WORKLET_NAME, PCM_WORKLET_SOURCE } from "./pcmWorklet"

export type LiveSource = "system" | "mic"

interface Attached {
  stream: MediaStream
  src: MediaStreamAudioSourceNode
  node: AudioWorkletNode
  mute: GainNode
}

export function systemAudioHelp(platform: string): string {
  if (platform === "darwin") {
    return "Couldn't capture the call audio. On macOS 13 or newer, allow Legion Interview Assistant under System Settings → Privacy & Security → Screen & System Audio Recording, then restart the app. You can also turn on \"Transcribe my microphone\" in Settings and use speakers instead of headphones."
  }
  if (platform === "linux") {
    return "Capturing call audio isn't supported on Linux. Turn on \"Transcribe my microphone\" in Settings and use speakers instead of headphones."
  }
  return "Couldn't capture the call audio. Try again, or turn on \"Transcribe my microphone\" in Settings."
}

/**
 * Loads the PCM worklet. A data: URL works on every origin, including the file:// page of the
 * packaged app, where a blob: URL fails ("blob:null" can't be loaded). Blob is kept as a fallback.
 */
async function loadWorklet(ctx: AudioContext): Promise<void> {
  try {
    await ctx.audioWorklet.addModule(`data:text/javascript;charset=utf-8,${encodeURIComponent(PCM_WORKLET_SOURCE)}`)
  } catch {
    const url = URL.createObjectURL(new Blob([PCM_WORKLET_SOURCE], { type: "application/javascript" }))
    try {
      await ctx.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

export class AudioCapture {
  private ctx: AudioContext | null = null
  private moduleReady: Promise<void> | null = null
  private attached = new Map<LiveSource, Attached>()

  constructor(
    private readonly onChunk: (source: LiveSource, pcm: Int16Array) => void,
    private readonly onLevel: (source: LiveSource, level: number) => void,
    private readonly onEnded: (source: LiveSource) => void
  ) {}

  get sources(): LiveSource[] {
    return [...this.attached.keys()]
  }

  private async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      const ctx = new AudioContext()
      this.ctx = ctx
      this.moduleReady = loadWorklet(ctx)
    }
    await this.moduleReady
    if (this.ctx.state === "suspended") await this.ctx.resume()
    return this.ctx
  }

  /** The other side of the call. Main process answers getDisplayMedia with audio: "loopback". */
  async startSystem(platform: string): Promise<void> {
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        audio: true,
        // Chromium requires a video track; keep it slow and disabled.
        video: { frameRate: 1 }
      })
    } catch {
      throw new Error(systemAudioHelp(platform))
    }
    stream.getVideoTracks().forEach((t) => (t.enabled = false))
    const track = stream.getAudioTracks()[0]
    if (!track || track.readyState === "ended") {
      stream.getTracks().forEach((t) => t.stop())
      throw new Error(systemAudioHelp(platform))
    }
    await this.attach("system", stream)
  }

  /**
   * The member's microphone: the one picked in Settings, or the system default.
   * Returns true when the picked one wasn't available and the default was used instead.
   */
  async startMic(deviceId?: string): Promise<boolean> {
    const base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
    let stream: MediaStream
    let fellBack = false
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { ...base, deviceId: { exact: deviceId } } : base })
    } catch (err) {
      const name = (err as { name?: string })?.name
      if (!deviceId || (name !== "OverconstrainedError" && name !== "NotFoundError")) throw err
      // The picked microphone was unplugged: use the default one rather than none.
      stream = await navigator.mediaDevices.getUserMedia({ audio: base })
      fellBack = true
    }
    await this.attach("mic", stream)
    return fellBack
  }

  private async attach(source: LiveSource, stream: MediaStream): Promise<void> {
    const ctx = await this.ensureContext()
    const src = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()))
    const node = new AudioWorkletNode(ctx, PCM_WORKLET_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1]
    })
    node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
      this.onChunk(source, new Int16Array(e.data.pcm))
      this.onLevel(source, e.data.level)
    }
    // The worklet must be connected to the output to run; a zero gain keeps it silent
    // (playing the call audio back would cause echo).
    const mute = ctx.createGain()
    mute.gain.value = 0
    src.connect(node)
    node.connect(mute)
    mute.connect(ctx.destination)
    stream.getAudioTracks()[0]?.addEventListener("ended", () => this.onEnded(source))
    this.attached.set(source, { stream, src, node, mute })
  }

  stop(): void {
    for (const a of this.attached.values()) {
      a.node.port.onmessage = null
      try {
        a.src.disconnect()
        a.node.disconnect()
        a.mute.disconnect()
      } catch {
        /* already disconnected */
      }
      a.stream.getTracks().forEach((t) => t.stop())
    }
    this.attached.clear()
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined)
      this.ctx = null
      this.moduleReady = null
    }
  }
}
