import { Feature } from '../feature'

export type Song = { id: string; video: string; host: boolean }
export type Position = { id: string; time: number; playing: boolean; rate: number }
export function youtubeId(input: string) {
  try {
    const u = new URL(/^https?:\/\//i.test(input) ? input : 'https://' + input)
    const [, path, id] = u.pathname.split('/')
    const token =
      u.hostname === 'youtu.be'
        ? path
        : /^(?:(?:www|m|music)\.)?youtube\.com$/.test(u.hostname)
          ? path === 'watch'
            ? u.searchParams.get('v')
            : ['shorts', 'live', 'embed'].includes(path!)
              ? id
              : null
          : null
    if (token && /^[\w-]{11}$/.test(token)) return token
  } catch {}
}
function validSong(s: Song) {
  return (
    s &&
    typeof s.host === 'boolean' &&
    typeof s.id === 'string' &&
    /^[a-f0-9-]{36}$/.test(s.id) &&
    typeof s.video === 'string' &&
    /^[\w-]{11}$/.test(s.video)
  )
}

// Polling measures round trip using one monotonic clock. Subtract time spent
// answering, then estimate one-way travel from the lowest recent RTT.
export function target(p: Position, oneWay: number, voiceLag: number) {
  return Math.max(0, p.time + (p.playing ? (oneWay - voiceLag) * p.rate : 0))
}
export class Karaoke extends Feature<{
  queue: Song[]
  ready: boolean
  singing: boolean
  recording: boolean
}> {
  readonly label = 'kani.karaoke.v1'
  override readonly mediaKind = 'audio'
  position?: () => Position | undefined
  follow?: (p: Position, oneWay: number) => void
  react?: (emoji: string) => void
  private samples: number[] = []
  private sent = 0
  private timer = 0
  constructor(readonly host: boolean) {
    super({ queue: [], ready: false, singing: false, recording: false })
  }
  get receiver() {
    return this.port?.media?.receiver
  }
  get first() {
    return this.state.queue[0]
  }
  protected override opened() {
    this.update({ ready: true })
    if (this.host) this.broadcast()
    this.timer = window.setInterval(() => this.sync(), 750)
  }
  sync() {
    if (this.port && this.first && this.first.host !== this.host) {
      this.sent = performance.now()
      this.send({ type: 'poll', sent: this.sent })
    }
  }
  protected override closed() {
    clearInterval(this.timer)
    this.samples = []
    this.update({ ready: false, queue: [], singing: false, recording: false })
  }
  private broadcast() {
    if (this.port) this.send({ type: 'state', queue: this.state.queue })
  }
  private apply(m: any, host: boolean) {
    if (
      m.type === 'add' &&
      validSong(m.song) &&
      this.state.queue.length < 30 &&
      !this.state.queue.some((s) => s.id === m.song.id)
    ) {
      const { id, video } = m.song
      this.update({ queue: [...this.state.queue, { id, video, host }] })
    } else if (
      m.type === 'remove' &&
      this.state.queue.some((s) => s.id === m.id && (host || !s.host))
    ) {
      this.update({ queue: this.state.queue.filter((s) => s.id !== m.id) })
    } else return
    this.broadcast()
  }
  command(m: object) {
    if (this.host) this.apply(m, true)
    else this.send(m)
  }
  async publish(track: MediaStreamTrack | null) {
    const port = this.port
    if (!port?.media) return
    await port.media.sender.replaceTrack(track)
    if (port === this.port) this.send({ type: 'mic', active: !!track })
  }
  changed() {
    if (this.port && this.first?.host === this.host) this.send({ type: 'changed' })
  }
  recording(active: boolean) {
    if (this.port) this.send({ type: 'recording', active })
  }
  clap(emoji: string) {
    if (this.port) this.send({ type: 'clap', emoji })
  }
  receive(m: any) {
    if (!m) return
    if (m.type === 'poll' && this.first?.host === this.host && Number.isFinite(m.sent)) {
      const start = performance.now()
      const p = this.position?.()
      if (p) this.send({ type: 'reply', p, sent: m.sent, cost: performance.now() - start })
    } else if (
      m.type === 'reply' &&
      this.first &&
      this.first.host !== this.host &&
      m.sent === this.sent
    ) {
      const p = m.p as Position
      const rtt = performance.now() - this.sent - m.cost
      if (
        !p ||
        p.id !== this.first.id ||
        !Number.isFinite(p.time) ||
        p.time < 0 ||
        p.time > 86400 ||
        !Number.isFinite(p.rate) ||
        p.rate < 0.25 ||
        p.rate > 4 ||
        typeof p.playing !== 'boolean' ||
        !(rtt >= 0 && rtt < 750)
      )
        return
      this.samples.push(rtt)
      if (this.samples.length > 10) this.samples.shift()
      this.follow?.(p, Math.min(...this.samples) / 2000)
    } else if (m.type === 'clap' && ['👏', '🔥', '💖'].includes(m.emoji)) this.react?.(m.emoji)
    else if (m.type === 'mic') this.update({ singing: m.active === true })
    else if (m.type === 'recording') this.update({ recording: m.active === true })
    else if (m.type === 'changed') this.sync()
    else if (this.host) this.apply(m, false)
    else if (
      m.type === 'state' &&
      Array.isArray(m.queue) &&
      m.queue.length <= 30 &&
      m.queue.every(validSong)
    ) {
      this.update({ queue: m.queue.map(({ id, video, host }: Song) => ({ id, video, host })) })
    }
  }
}
