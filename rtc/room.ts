import mitt from 'mitt'
import { deviceId } from '../shared/device'
import { Peer } from './peer'
import type { Feature } from './feature'

type Options = {
  key: string
  name: string
  target?: string
  auto: boolean
  endpoint: string
  features: Feature<any>[]
}
export class RoomClient {
  state = {
    id: '',
    status: '連線中',
    auto: false,
    online: false,
    connected: false,
    peer: '',
    pending: '',
  }
  private events = mitt<{ change: RoomClient['state']; notice: string; left: void }>()
  on = this.events.on
  off = this.events.off
  private socket?: WebSocket
  private peer?: Peer
  private disposed = false
  constructor(private options: Options) {
    this.state.auto = options.auto
    const labels = options.features.map((f) => f.label)
    if (
      !labels.length ||
      labels.length > 24 ||
      labels.some((label) => !label || label.length > 64) ||
      new Set(labels).size !== labels.length
    )
      throw Error('Register unique features')
  }
  get host() {
    return !this.options.target
  }
  private update(patch: Partial<typeof this.state>) {
    this.state = { ...this.state, ...patch }
    this.events.emit('change', this.state)
  }
  private send(t: string, data: object = {}) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ t, ...data }))
  }
  mode(auto: boolean) {
    this.update({ auto })
    this.send('mode', { auto })
  }
  decide(ok: boolean) {
    this.send(ok ? 'accept' : 'reject')
    this.update({ pending: '' })
  }
  private reset() {
    this.peer?.close()
    this.peer = undefined
    this.update({ connected: false, pending: '', peer: '', status: '等待連線' })
  }
  leave() {
    if (this.host) {
      this.send('kick')
      this.reset()
    } else {
      this.events.emit('left')
      this.dispose()
    }
  }
  private async handle(m: any) {
    switch (m.t) {
      case 'ready':
        this.update({ online: true, status: '等待連線' })
        break
      case 'waiting':
        this.update({ online: true, status: '等待房主確認' })
        break
      case 'ask':
        this.update({ pending: m.name })
        break
      case 'left':
        this.reset()
        break
      case 'paired':
        this.update({ pending: '', peer: m.name, status: '正在建立連線' })
        this.peer = new Peer(
          m.servers,
          this.options.features.filter((f) => m.features.includes(f.label)),
          {
            signal: (data) => this.send('signal', data),
            ready: () => this.update({ connected: true, status: '已連線' }),
            fail: (reason) => {
              this.events.emit('notice', reason)
              this.leave()
            },
          },
        )
        if (this.host) await this.peer.offer()
        break
      case 'signal':
        await this.peer?.signal(m)
    }
  }
  async start() {
    if (this.socket || this.disposed) throw Error('Room already used')
    const { key, target, endpoint, name } = this.options
    const mine = await deviceId(key)
    const id = target || mine
    if (this.disposed) return
    if (target === mine) return this.events.emit('left')
    if (!/^[0-9a-f-]{36}$/.test(id)) {
      this.update({ status: '無效的房間 ID' })
      return
    }
    this.update({ id })
    const ws = (this.socket = new WebSocket(endpoint + id))
    ws.onopen = () =>
      this.send('hello', {
        features: this.options.features.map((f) => f.label),
        key: this.host ? key : undefined,
        name: name + ' ' + mine.slice(0, 4).toUpperCase(),
        auto: this.state.auto,
      })
    let queue = Promise.resolve()
    ws.onmessage = (e) => {
      queue = queue
        .then(() => {
          if (!this.disposed) return this.handle(JSON.parse(e.data))
        })
        .catch(() => {
          this.events.emit('notice', '連線失敗')
          this.leave()
        })
    }
    ws.onclose = (e) => {
      this.reset()
      this.update({ online: false, status: e.reason || '已離線' })
    }
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.socket?.close()
    this.reset()
    for (const f of this.options.features) f.dispose()
    this.events.all.clear()
  }
}
