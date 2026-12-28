import { Feature } from '../feature'
export class ScreenShare extends Feature<{ local?: MediaStream; remote?: MediaStream }> {
  readonly label = 'kani.screen.v1'
  override readonly mediaKind = 'video'
  constructor() {
    super({})
  }
  async share() {
    const port = this.port
    if (!port?.media) return this.notice('請先連接另一台裝置')
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true })
      if (this.port !== port) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      this.stop()
      this.update({ local: stream })
      const capture = stream.getVideoTracks()[0]!
      capture.onended = () => this.stop()
      await port.media.sender.replaceTrack(capture)
      if (port === this.port && stream === this.state.local) this.send(true)
    } catch {
      if (port === this.port) {
        this.stop()
        this.notice('無法分享，請確認瀏覽器支援並允許擷取畫面')
      }
    }
  }
  stop() {
    if (!this.state.local) return
    this.state.local.getTracks().forEach((t) => t.stop())
    this.update({ local: undefined })
    if (this.port) {
      void this.port.media?.sender.replaceTrack(null)
      this.send(false)
    }
  }
  receive(active: unknown) {
    const track = this.port?.media?.receiver.track
    this.update({ remote: active === true && track ? new MediaStream([track]) : undefined })
  }
  protected override closed() {
    this.stop()
    this.update({ remote: undefined })
  }
}
