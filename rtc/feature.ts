import mitt from 'mitt'

export type Port = {
  channel: RTCDataChannel
  media?: RTCRtpTransceiver
  send: (payload: unknown) => void
  fail: (message: string) => void
}

export abstract class Feature<State extends object> {
  abstract readonly label: string
  readonly mediaKind?: 'audio' | 'video'
  protected port?: Port
  private events = mitt<{ change: State; notice: string }>()
  constructor(public state: State) {}
  on = this.events.on
  off = this.events.off
  protected update(patch: Partial<State>) {
    this.state = { ...this.state, ...patch }
    this.events.emit('change', this.state)
  }
  protected notice(message: string) {
    this.events.emit('notice', message)
  }
  protected send(payload: unknown) {
    if (this.port?.channel.readyState !== 'open') {
      this.notice('請先連接另一台裝置')
      return false
    }
    this.port.send(payload)
    return true
  }
  attach(port: Port) {
    this.port = port
    this.opened()
  }
  detach() {
    this.port = undefined
    this.closed()
  }
  protected opened() {}
  protected closed() {}
  dispose() {}
  abstract receive(payload: unknown): void
}
