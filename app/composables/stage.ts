export type Settings = {
  key: number
  echo: number
  voice: number
  monitor: boolean
  noise: boolean
}
export class Stage {
  ctx = new AudioContext({ latencyHint: 'interactive' })
  private voice = this.ctx.createGain()
  private wet = this.ctx.createGain()
  private monitor = this.ctx.createGain()
  private mix = this.ctx.createMediaStreamDestination()
  private pitch?: AudioWorkletNode
  private mic?: MediaStream
  private disposed = false
  constructor(private settings: Settings) {}
  get output() {
    return this.mix.stream
  }
  async start(ended: () => void) {
    const c = this.ctx
    await c.resume()
    await c.audioWorklet.addModule('/pitch.js')
    if (this.disposed) return
    const mic = await navigator.mediaDevices.getUserMedia({ audio: this.constraints() })
    if (this.disposed) {
      mic.getTracks().forEach((t) => t.stop())
      return
    }
    this.mic = mic
    mic.getAudioTracks()[0]!.onended = ended
    this.pitch = new AudioWorkletNode(c, 'kani-pitch', {
      channelCount: 1,
      channelCountMode: 'explicit',
    })
    c.createMediaStreamSource(mic).connect(this.pitch).connect(this.voice)
    const repeat = c.createDelay()
    repeat.delayTime.value = 0.21
    this.voice.connect(repeat).connect(this.wet)
    this.wet.connect(repeat)
    const limiter = c.createDynamicsCompressor()
    limiter.threshold.value = -8
    limiter.ratio.value = 12
    limiter.connect(this.mix)
    for (const node of [this.voice, this.wet]) {
      node.connect(this.monitor)
      node.connect(limiter)
    }
    this.monitor.connect(c.destination)
    this.configure()
    return this.output.getAudioTracks()[0]
  }
  configure() {
    const s = this.settings
    this.pitch?.port.postMessage(s.key)
    this.voice.gain.value = s.voice / 100
    this.wet.gain.value = s.echo / 100
    this.monitor.gain.value = s.monitor ? 1 : 0
  }
  constraints() {
    return { noiseSuppression: this.settings.noise, echoCancellation: true, autoGainControl: false }
  }
  async noise() {
    await this.mic?.getAudioTracks()[0]?.applyConstraints(this.constraints())
  }
  close() {
    this.disposed = true
    this.mic?.getTracks().forEach((t) => t.stop())
    this.output.getTracks().forEach((t) => t.stop())
    void this.ctx.close()
  }
}

export class Recording {
  private ctx = new AudioContext()
  private mix = this.ctx.createMediaStreamDestination()
  private mic?: MediaStreamAudioSourceNode
  private screen?: MediaStream
  private recorder?: MediaRecorder
  private closed = false
  setMic(stream?: MediaStream) {
    this.mic?.disconnect()
    if (stream) {
      this.mic = this.ctx.createMediaStreamSource(stream)
      this.mic.connect(this.mix)
    }
  }
  async start(remote: MediaStream | undefined, ended: () => void, save: (file: Blob) => void) {
    const screen = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { suppressLocalAudioPlayback: false } as MediaTrackConstraints,
      preferCurrentTab: true,
    } as DisplayMediaStreamOptions)
    if (this.closed) {
      screen.getTracks().forEach((t) => t.stop())
      return
    }
    this.screen = screen
    await this.ctx.resume()
    if (this.closed) return
    const video = screen.getVideoTracks()[0]!
    video.onended = ended
    // Current tab audio includes the peer. Without it, take the RTC track directly.
    const tab = !!screen.getAudioTracks().length
    const sound = tab ? screen : remote
    if (sound) this.ctx.createMediaStreamSource(sound).connect(this.mix)
    const r = (this.recorder = new MediaRecorder(
      new MediaStream([video, ...this.mix.stream.getAudioTracks()]),
    ))
    const chunks: Blob[] = []
    r.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data)
    }
    r.onstop = () => {
      if (chunks.length) save(new Blob(chunks, { type: r.mimeType || chunks[0]!.type }))
      if (!this.closed) ended()
    }
    r.start(1000)
    return tab
  }
  close() {
    this.closed = true
    if (this.recorder?.state === 'recording') this.recorder.stop()
    this.screen?.getTracks().forEach((t) => t.stop())
    void this.ctx.close()
  }
}
