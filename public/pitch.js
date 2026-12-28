// Two overlapping delay taps. d(delay)/dt = 1 - pitch ratio.
// Bypass at zero for low-latency vocal monitoring.
class Pitch extends AudioWorkletProcessor {
  constructor() {
    super()
    this.ring = new Float32Array(Math.ceil(sampleRate * 0.08))
    this.phase = 0
    this.pos = 0
    this.step = 0
    this.port.onmessage = (e) => {
      this.step = (1 - 2 ** (e.data / 12)) / (sampleRate * 0.05)
    }
  }
  process([input], [[out]]) {
    const buf = this.ring,
      n = buf.length
    const read = (p) => {
      const i = (this.pos + n - sampleRate * (0.005 + p * 0.05)) % n
      const k = Math.floor(i)
      return buf[k] + (i - k) * (buf[(k + 1) % n] - buf[k])
    }
    for (let i = 0; i < out.length; i++) {
      buf[this.pos] = input[0]?.[i] ?? 0
      this.phase = (this.phase + this.step + 1) % 1
      const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.phase)
      out[i] = this.step
        ? read(this.phase) * w + read((this.phase + 0.5) % 1) * (1 - w)
        : buf[this.pos]
      this.pos = (this.pos + 1) % n
    }
    return true
  }
}
registerProcessor('kani-pitch', Pitch)
