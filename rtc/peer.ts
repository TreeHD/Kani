import type { Feature } from './feature'
type Signal = {
  candidate?: RTCIceCandidateInit
  description?: RTCSessionDescriptionInit
  media?: string[]
}
type Hooks = { signal: (data: Signal) => void; ready: () => void; fail: (reason: string) => void }
export class Peer {
  private pc: RTCPeerConnection
  private channels = new Map<string, RTCDataChannel>()
  private media = new Map<string, RTCRtpTransceiver>()
  private closed = false
  private opened = new Set<string>()
  private timer: ReturnType<typeof setTimeout>
  constructor(
    servers: RTCIceServer[],
    private features: Feature<any>[],
    private hooks: Hooks,
  ) {
    const pc = (this.pc = new RTCPeerConnection({ iceServers: servers }))
    this.timer = setTimeout(() => this.fail('連線逾時，請檢查 TURN 設定'), 30000)
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && !this.closed) hooks.signal({ candidate: candidate.toJSON() })
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.fail('裝置連線失敗')
    }
    pc.ondatachannel = (e) => this.bind(e.channel)
  }
  private fail = (reason: string) => {
    if (!this.closed) this.hooks.fail(reason)
  }
  private bind(channel: RTCDataChannel) {
    const feature = this.features.find((f) => f.label === channel.label)
    if (!feature || this.channels.has(channel.label) || this.closed) {
      channel.close()
      return
    }
    this.channels.set(channel.label, channel)
    channel.binaryType = 'arraybuffer'
    const open = () => {
      if (this.closed) return
      feature.attach({
        channel,
        media: this.media.get(channel.label),
        send: (payload) => channel.send(JSON.stringify(payload)),
        fail: this.fail,
      })
      this.opened.add(channel.label)
      if (this.opened.size === this.features.length) {
        clearTimeout(this.timer)
        this.hooks.ready()
      }
    }
    channel.onopen = open
    channel.onclose = () => this.fail('傳輸通道已中斷')
    channel.onmessage = ({ data }) => {
      if (this.closed) return
      try {
        if (typeof data === 'string' && data.length > 32768) throw Error()
        feature.receive(typeof data === 'string' ? JSON.parse(data) : data)
      } catch {
        this.fail('無效的傳輸資料')
      }
    }
    // Remote in-band channels can already be open when ondatachannel fires.
    if (channel.readyState === 'open') {
      channel.onopen = null
      open()
    }
  }
  async offer() {
    for (const feature of this.features) {
      if (feature.mediaKind)
        this.media.set(
          feature.label,
          this.pc.addTransceiver(feature.mediaKind, { direction: 'sendrecv' }),
        )
      this.bind(this.pc.createDataChannel(feature.label))
    }
    await this.description()
  }
  private async description() {
    await this.pc.setLocalDescription()
    if (!this.closed)
      this.hooks.signal({ description: this.pc.localDescription!, media: [...this.media.keys()] })
  }
  async signal({ candidate, description, media }: Signal) {
    if (candidate) return this.pc.addIceCandidate(candidate)
    if (!description) return
    await this.pc.setRemoteDescription(description)
    if (description.type === 'offer') {
      this.pc.getTransceivers().forEach((t, i) => {
        const label = media?.[i]
        if (
          !label ||
          !this.features.some((f) => f.label === label && f.mediaKind === t.receiver.track.kind)
        )
          throw Error('Incompatible media')
        this.media.set(label, t)
        t.direction = 'sendrecv'
      })
      await this.description()
    }
  }
  close() {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.timer)
    for (const f of this.features) f.detach()
    this.pc.close()
  }
}
