import { Feature } from '../rtc'

export class Ping extends Feature<{ roundTripMs: number | null }> {
  readonly label = 'example.ping.v1'
  constructor() {
    super({ roundTripMs: null })
  }
  ping() {
    this.send({ ping: performance.now() })
  }
  receive(value: unknown) {
    if (!value || typeof value !== 'object') return
    if ('ping' in value && typeof value.ping === 'number') this.send({ pong: value.ping })
    if ('pong' in value && typeof value.pong === 'number')
      this.update({ roundTripMs: performance.now() - value.pong })
  }
  protected override closed() {
    this.update({ roundTripMs: null })
  }
}
