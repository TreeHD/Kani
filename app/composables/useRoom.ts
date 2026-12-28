import { Karaoke } from '../../rtc/plugins/karaoke'
import { RoomClient, FileTransfer, ScreenShare, TextTransfer } from '../../rtc'
export function useRoom(notify: (msg: string) => void) {
  const route = useRoute()
  const device = /Android|iPhone|iPad/.test(navigator.userAgent) ? '行動裝置' : '電腦'
  const files = new FileTransfer(),
    screen = new ScreenShare(),
    text = new TextTransfer()
  const karaoke = new Karaoke(!route.params.id)
  const features = [files, screen, text, karaoke]
  karaoke.on('notice', notify)
  const room = new RoomClient({
    key: (localStorage.kaniKey ||= crypto.randomUUID() + crypto.randomUUID()),
    name: device,
    target: route.params.id as string | undefined,
    auto: localStorage.mode === 'auto',
    endpoint: (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/ws/',
    features,
  })
  const state = shallowReactive({
    ...room.state,
    ...files.state,
    ...text.state,
    local: screen.state.local,
    remote: screen.state.remote,
  })
  const patch = (change: object) => Object.assign(state, change)
  room.on('change', patch)
  room.on('notice', notify)
  files.on('change', patch)
  files.on('notice', notify)
  screen.on('change', patch)
  screen.on('notice', notify)
  text.on('change', patch)
  text.on('notice', notify)

  room.on('left', () => location.replace('/'))
  onMounted(() => room.start().catch(() => (state.status = '請透過 HTTPS 開啟')))
  onBeforeUnmount(() => room.dispose())
  return {
    ...toRefs(state),
    device,
    karaoke,
    host: room.host,
    mode: (auto: boolean) => {
      localStorage.mode = auto ? 'auto' : 'manual'
      room.mode(auto)
    },
    decide: room.decide.bind(room),
    leave: room.leave.bind(room),
    accept: files.accept.bind(files),
    offer: files.offer.bind(files),
    share: screen.share.bind(screen),
    stop: screen.stop.bind(screen),
    publish: text.publish.bind(text),
    clearText: text.clear.bind(text),
  }
}
