// AudioWorklet that turns any captured audio into 24 kHz mono PCM16 chunks of 100 ms,
// the format OpenAI's realtime transcription expects. Loaded from a Blob URL.
//
// Kept as a plain string so it can run inside the AudioWorklet scope without a bundler step
// (and so tests can evaluate the exact same code).

export const PCM_WORKLET_NAME = "legion-pcm-capture"

export const PCM_WORKLET_SOURCE = `
class LegionPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 24000;
    this.ratio = sampleRate / this.targetRate; // input samples per output sample
    this.t = 0;          // position of the next output sample, relative to the current block
    this.prev = 0;       // last (filtered) input sample of the previous block
    this.lp = 0;         // low-pass state (anti-aliasing before downsampling)
    // One-pole low-pass at ~10 kHz
    this.alpha = 1 - Math.exp((-2 * Math.PI * Math.min(10000, sampleRate / 2.4)) / sampleRate);
    this.size = 2400;    // 100 ms at 24 kHz
    this.chunk = new Int16Array(this.size);
    this.fill = 0;
    this.sumSq = 0;
  }

  push(v) {
    if (v > 1) v = 1; else if (v < -1) v = -1;
    this.chunk[this.fill++] = v < 0 ? v * 0x8000 : v * 0x7fff;
    this.sumSq += v * v;
    if (this.fill === this.size) {
      const level = Math.sqrt(this.sumSq / this.size);
      this.port.postMessage({ pcm: this.chunk.buffer, level }, [this.chunk.buffer]);
      this.chunk = new Int16Array(this.size);
      this.fill = 0;
      this.sumSq = 0;
    }
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0] || input[0].length === 0) return true;
    const frames = input[0].length;
    const channels = input.length;
    const mono = new Float32Array(frames);
    for (let c = 0; c < channels; c++) {
      const ch = input[c];
      for (let i = 0; i < frames; i++) mono[i] += ch[i] / channels;
    }
    for (let i = 0; i < frames; i++) {
      this.lp += this.alpha * (mono[i] - this.lp);
      mono[i] = this.lp;
    }
    // Linear interpolation; index -1 means "last sample of the previous block".
    let t = this.t;
    while (t < frames - 1) {
      const i = Math.floor(t);
      const f = t - i;
      const a = i < 0 ? this.prev : mono[i];
      const b = mono[i + 1];
      this.push(a + (b - a) * f);
      t += this.ratio;
    }
    this.t = t - frames;
    this.prev = mono[frames - 1];
    return true;
  }
}
registerProcessor("${PCM_WORKLET_NAME}", LegionPcmCapture);
`
