import { Feature } from '../feature'
export class TextTransfer extends Feature<{ received: string }> {
  readonly label = 'kani.text.v1'
  constructor() {
    super({ received: '' })
  }
  publish(text: string) {
    if (text && this.send(text.slice(0, 3000))) this.notice('已送出文字')
  }
  clear() {
    this.update({ received: '' })
  }
  receive(text: unknown) {
    if (typeof text === 'string') this.update({ received: text.slice(0, 3000) })
  }
}
