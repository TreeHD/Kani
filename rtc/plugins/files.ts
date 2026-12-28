import { Feature, type Port } from '../feature'
const limit = 128 * 1024 * 1024
const chunk = 16384
type Offer = { name: string; size: number }
type FileState = {
  incoming: Offer | undefined
  outgoing: string
  progress: number
  download: string
  filename: string
}
export class FileTransfer extends Feature<FileState> {
  readonly label = 'kani.file.v1'
  private file?: File
  private parts?: ArrayBuffer[]
  private count = 0
  constructor() {
    super({ incoming: undefined, outgoing: '', progress: 0, download: '', filename: '' })
  }
  offer(file?: File) {
    if (!file) return
    if (!this.port) return this.notice('請先連接另一台裝置')
    if (file.size > limit) return this.notice('單檔上限為 128 MB')
    if (this.state.outgoing || this.state.incoming) return this.notice('請先完成目前傳輸')
    this.file = file
    this.update({ outgoing: file.name, progress: 0 })
    this.send({ t: 'offer', name: file.name, size: file.size })
  }
  accept(ok: boolean) {
    if (!this.state.incoming || this.parts) return
    if (ok) {
      this.parts = []
      this.count = 0
      this.update({ progress: 0 })
    } else this.update({ incoming: undefined })
    this.send({ t: ok ? 'yes' : 'no' })
  }
  private async transmit(port: Port, file: File) {
    const dc = port.channel
    for (let i = 0; i < file.size; i += chunk) {
      while (dc.bufferedAmount > 524288 && dc.readyState === 'open')
        await new Promise((r) => setTimeout(r, 15))
      if (port !== this.port || dc.readyState !== 'open') return
      dc.send(await file.slice(i, i + chunk).arrayBuffer())
      const progress = Math.min(100, Math.round(((i + chunk) * 100) / file.size))
      if (progress !== this.state.progress) this.update({ progress })
    }
    port.send({ t: 'end' })
  }
  receive(m: any) {
    const { incoming, outgoing } = this.state
    if (m instanceof ArrayBuffer) {
      if (
        !this.parts ||
        !incoming ||
        !m.byteLength ||
        (this.count += m.byteLength) > incoming.size ||
        this.parts.length >= limit / chunk
      )
        throw Error('Invalid chunk')
      this.parts.push(m)
      const progress = Math.round((this.count * 100) / incoming.size)
      if (progress !== this.state.progress) this.update({ progress })
      return
    }
    switch (m.t) {
      case 'offer':
        if (
          incoming ||
          outgoing ||
          typeof m.name !== 'string' ||
          !m.name ||
          !Number.isSafeInteger(m.size) ||
          m.size < 0 ||
          m.size > limit
        ) {
          this.send({ t: 'no' })
          break
        }
        this.update({ incoming: { name: m.name.slice(0, 255), size: m.size } })
        break
      case 'yes':
        if (this.file && this.port) {
          const port = this.port
          this.transmit(port, this.file).catch(() => port.fail('檔案傳輸失敗'))
          this.file = undefined
        }
        break
      case 'no':
      case 'done':
        if (outgoing) {
          this.file = undefined
          this.update({ outgoing: '' })
          this.notice(m.t === 'done' ? '對方已收到檔案' : '對方未接受檔案')
        }
        break
      case 'end':
        if (!this.parts || !incoming || this.count !== incoming.size)
          throw Error('Incomplete transfer')
        this.dispose()
        this.update({
          download: URL.createObjectURL(new Blob(this.parts, { type: 'application/octet-stream' })),
          filename: incoming.name,
          incoming: undefined,
        })
        this.parts = undefined
        this.send({ t: 'done' })
    }
  }
  protected override closed() {
    this.file = this.parts = undefined
    this.update({ incoming: undefined, outgoing: '' })
  }
  override dispose() {
    URL.revokeObjectURL(this.state.download)
  }
}
