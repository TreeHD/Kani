<script setup lang="ts">
import {
  AudioLines,
  ListMusic,
  Mic,
  MicOff,
  Radio,
  SkipForward,
  CircleStop,
  Video,
  Plus,
  X,
} from '@lucide/vue'
import { target, youtubeId, type Karaoke, type Position } from '../../rtc/plugins/karaoke'
import { Stage, Recording } from '../composables/stage'
const props = defineProps<{ room: Karaoke; connected: boolean }>()
const emit = defineEmits<{ notice: [string]; activity: [string] }>()
const room = props.room
const state = shallowRef(room.state)
const update = (s: typeof room.state) => (state.value = s)
room.on('change', update)
const current = computed(() => state.value.queue[0])
const mine = computed(() => current.value?.host === room.host)
const link = ref(''),
  search = ref(''),
  mount = ref<HTMLDivElement>(),
  speaker = ref<HTMLAudioElement>()
const ready = ref(false),
  error = ref(''),
  blocked = ref(false),
  drift = ref(0),
  ping = ref(0),
  reaction = ref('')
const settings = reactive({ voice: 100, key: 0, echo: 20, monitor: false, noise: true })
const offset = ref(0),
  mic = ref(false),
  busy = ref(false),
  recording = ref(false),
  capturing = ref(false)
const download = ref(''),
  filename = ref(''),
  tabSound = ref(false),
  muted = ref(false)
watch([mic, recording, state], () => {
  emit(
    'activity',
    [
      mic.value ? '開麥中' : '',
      recording.value ? '錄影中' : '',
      state.value.recording ? '對方錄影中' : '',
    ]
      .filter(Boolean)
      .join(' · '),
  )
})
let player: any,
  stage: Stage | undefined,
  rec: Recording | undefined,
  remote: MediaStream | undefined
let timer = 0,
  disposed = false,
  lastSeek = -Infinity,
  script: HTMLScriptElement | undefined
function add() {
  const video = youtubeId(link.value.trim())
  if (!video) return emit('notice', '請貼上 YouTube 影片連結')
  if (state.value.queue.length >= 30) return emit('notice', '歌單已滿 30 首')
  room.command({ type: 'add', song: { id: crypto.randomUUID(), video, host: room.host } })
  link.value = ''
}
function remove(id: string) {
  room.command({ type: 'remove', id })
}
function load() {
  error.value = ''
  ready.value = false
  blocked.value = false
  lastSeek = -Infinity
  drift.value = 0
  player?.destroy()
  player = undefined
  const song = current.value
  if (!song || !mount.value || disposed) return
  const yt = (window as any).YT
  if (!yt?.Player) {
    if (script) return
    ;(window as any).onYouTubeIframeAPIReady = load
    script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => {
      error.value = '無法連線到 YouTube'
      script?.remove()
      script = undefined
    }
    document.head.appendChild(script)
    return
  }
  const el = document.createElement('div')
  mount.value.replaceChildren(el)
  player = new yt.Player(el, {
    width: '100%',
    height: '100%',
    videoId: song.video,
    playerVars: { playsinline: 1, origin: location.origin, cc_load_policy: 1 },
    events: {
      onReady: ({ target }: any) => {
        if (player === target) {
          ready.value = true
          room.sync()
        }
      },
      onStateChange: ({ target, data }: any) => {
        if (player !== target) return
        if (data === 1) blocked.value = false
        if (data === 1 || data === 2 || data === 3) room.changed()
        if (data === 0 && mine.value) remove(song.id)
      },
      onAutoplayBlocked: () => (blocked.value = true),
      onError: () => (error.value = '影片無法嵌入或播放，請換一支影片'),
    },
  })
}
watch(() => current.value?.id, load, { flush: 'post' })
onMounted(load)
room.position = () => {
  if (!ready.value || !current.value || !mine.value) return
  const status = player.getPlayerState()
  if (status === -1) return
  return {
    id: current.value.id,
    time: player.getCurrentTime(),
    playing: status === 1,
    rate: player.getPlaybackRate(),
  }
}
let forceSync = false
function resync() {
  blocked.value = false
  forceSync = true
  lastSeek = -Infinity
  room.sync()
}
let jitter = 0.04,
  prevDelay = 0,
  prevCount = 0
async function stats() {
  const receiver = room.receiver
  if (!receiver || !state.value.singing) return
  const report = await receiver.getStats()
  report.forEach((s) => {
    if (s.type !== 'inbound-rtp' || !s.jitterBufferEmittedCount) return
    const count = s.jitterBufferEmittedCount - prevCount
    if (count > 0) jitter = Math.min(0.4, Math.max(0, (s.jitterBufferDelay - prevDelay) / count))
    prevCount = s.jitterBufferEmittedCount
    prevDelay = s.jitterBufferDelay
  })
}
const statsTimer = window.setInterval(() => stats().catch(() => {}), 2000)
function follow(p: Position, oneWay: number) {
  if (!ready.value || blocked.value || error.value) return
  ping.value = Math.round(oneWay * 2000)
  const lag = state.value.singing ? oneWay + jitter + 0.04 + offset.value / 1000 : 0
  const goal = target(p, oneWay, lag)
  const status = player.getPlayerState()
  drift.value = Math.round((player.getCurrentTime() - goal) * 1000)
  if (player.getPlaybackRate() !== p.rate) player.setPlaybackRate(p.rate)
  if (status === 3 && p.playing) return
  if (!p.playing && (status === 1 || status === 3)) player.pauseVideo()
  if (
    Math.abs(drift.value) > (forceSync ? 10 : p.playing ? 140 : 90) &&
    performance.now() - lastSeek > 1600
  ) {
    player.seekTo(goal, true)
    lastSeek = performance.now()
  }
  forceSync = false
  if (p.playing && status !== 1) player.playVideo()
}
room.follow = follow
function cheer(emoji: string) {
  reaction.value = emoji
  clearTimeout(timer)
  timer = window.setTimeout(() => (reaction.value = ''), 1500)
}
room.react = cheer
function sendCheer(emoji: string) {
  cheer(emoji)
  room.clap(emoji)
}
function listen() {
  if (!speaker.value || !room.receiver) return
  if (!remote) remote = new MediaStream([room.receiver.track])
  speaker.value.srcObject = remote
  speaker.value
    .play()
    .then(() => (muted.value = false))
    .catch(() => (muted.value = true))
}
watch(
  () => props.connected,
  (connected) => {
    stopMic()
    stopRecording()
    remote = undefined
    jitter = 0.04
    prevCount = prevDelay = 0
    if (connected) listen()
    else if (speaker.value) speaker.value.srcObject = null
  },
)
onMounted(listen)
watch(settings, () => stage?.configure())
watch(
  () => settings.noise,
  () => stage?.noise().catch(() => emit('notice', '裝置不支援切換降噪')),
)
async function sing() {
  busy.value = true
  try {
    const session = (stage = new Stage(settings))
    const track = await session.start(stopMic)
    if (stage !== session || !track) return
    await room.publish(track)
    if (stage !== session) return
    rec?.setMic(session.output)
    mic.value = true
  } catch {
    stopMic()
    emit('notice', '無法開麥，請檢查麥克風權限與音訊支援')
  } finally {
    busy.value = false
  }
}
function stopMic() {
  if (!stage) return
  rec?.setMic()
  stage.close()
  stage = undefined
  mic.value = false
  void room.publish(null).catch(() => {})
}
async function record() {
  capturing.value = true
  try {
    settings.monitor = false
    const session = (rec = new Recording())
    const sound = await session.start(remote, stopRecording, (file) => {
      if (disposed) return
      URL.revokeObjectURL(download.value)
      download.value = URL.createObjectURL(file)
      filename.value = 'Kani-' + Date.now() + (file.type.includes('mp4') ? '.mp4' : '.webm')
    })
    if (session !== rec) return
    tabSound.value = !!sound
    session.setMic(stage?.output)
    recording.value = true
    room.recording(true)
  } catch {
    stopRecording()
    emit('notice', '錄影取消或瀏覽器不支援，請使用桌面版 Chrome')
  } finally {
    capturing.value = false
  }
}
function stopRecording() {
  if (recording.value) room.recording(false)
  rec?.close()
  rec = undefined
  recording.value = false
}
onBeforeUnmount(() => {
  disposed = true
  room.off('change', update)
  room.position = room.follow = room.react = undefined
  stopMic()
  stopRecording()
  player?.destroy()
  if ((window as any).onYouTubeIframeAPIReady === load)
    delete (window as any).onYouTubeIframeAPIReady
  clearInterval(statsTimer)
  clearTimeout(timer)
  URL.revokeObjectURL(download.value)
})
</script>
<template>
  <div class="ktv">
    <section class="console-panel">
      <audio ref="speaker" autoplay />
      <div class="line">
        <strong><Radio /> {{ connected ? '雙人歌房' : '單人練唱' }}</strong>
        <span>{{ state.singing ? '對方已開麥' : '建議戴耳機' }}</span>
        <button v-if="muted" @click="listen">收聽對方</button>
      </div>
      <b v-if="state.recording" class="text-red-600">● 對方正在錄影</b>
      <div v-if="!current" class="stage idle">
        <AudioLines :size="56" />
        <h2>點一首歌，開始唱</h2>
        <p>貼上 YouTube 連結，和朋友輪流當主唱。</p>
      </div>
      <div ref="mount" v-show="current" class="stage"></div>
      <div v-if="current" class="line">
        <b>{{ mine ? '你主唱 · 用播放器控制進度' : '跟隨對方 · 同步誤差 ' + drift + ' ms' }}</b>
        <button v-if="mine || room.host" @click="remove(current.id)"><SkipForward />切歌</button>
        <button v-if="!mine" @click="resync">重新同步</button>
      </div>
      <p v-if="error">{{ error }} <button @click="load">重試</button></p>
      <p v-if="blocked">請在播放器內按播放，啟用同步。</p>
      <label v-if="current && !mine && state.singing"
        >伴奏延後微調 {{ offset }} ms · 網路來回約 {{ ping }} ms
        <input
          v-model.number="offset"
          @change="resync"
          type="range"
          min="-300"
          max="600"
          step="10"
        />
      </label>
      <div class="line">
        <button :disabled="busy" :class="mic ? 'dark' : 'coral'" @click="mic ? stopMic() : sing()">
          <MicOff v-if="mic" /><Mic v-else />{{ mic ? '關麥' : '開麥' }}
        </button>
        <button v-for="emoji in ['👏', '🔥', '💖']" :key="emoji" @click="sendCheer(emoji)">
          {{ emoji }}
        </button>
        <span class="cheer">{{ reaction }}</span>
      </div>
      <details>
        <summary>人聲調音 · Echo、升降 Key、降噪</summary>
        <label
          >人聲 {{ settings.voice }}%<input v-model.number="settings.voice" type="range" max="180"
        /></label>
        <label
          >Echo {{ settings.echo }}%<input v-model.number="settings.echo" type="range" max="65"
        /></label>
        <label
          >人聲 Key {{ settings.key
          }}<input v-model.number="settings.key" type="range" min="-6" max="6"
        /></label>
        <div class="line">
          <label><input type="checkbox" v-model="settings.noise" /> 降噪</label>
          <label
            ><input type="checkbox" :disabled="recording || capturing" v-model="settings.monitor" />
            耳機監聽</label
          >
        </div>
      </details>
      <div class="line">
        <button
          :disabled="capturing"
          :class="{ coral: recording }"
          @click="recording ? stopRecording() : record()"
        >
          <CircleStop v-if="recording" /><Video v-else />{{ recording ? '停止錄影' : '本機錄影' }}
        </button>
        <a v-if="download" :href="download" :download="filename">下載錄影</a>
      </div>
      <p>
        {{
          recording
            ? tabSound
              ? '錄製中 · 分享音訊與自己的麥克風'
              : '錄製中 · 僅雙方麥克風與畫面'
            : '請先取得對方同意，選目前分頁並勾選分享音訊。要錄自己請開麥。'
        }}
      </p>
    </section>
    <section class="playlist">
      <h2 class="line"><ListMusic />點歌台</h2>
      <form class="line" @submit.prevent="add">
        <input v-model="link" placeholder="貼上 YouTube 影片連結" required />
        <button class="dark" :disabled="!room.host && !state.ready"><Plus />點歌</button>
      </form>
      <div class="line">
        <input v-model="search" placeholder="歌名或歌手" />
        <a
          v-for="kind in ['伴奏', '歌詞版', 'MV']"
          :key="kind"
          target="_blank"
          rel="noopener noreferrer"
          :href="
            'https://www.youtube.com/results?search_query=' +
            encodeURIComponent(search + ' ' + kind)
          "
          >{{ kind }} ↗</a
        >
      </div>
      <p>在 YouTube 選歌，複製分享連結回來點歌。點歌者主唱，下首由主唱按播放。</p>
      <h2 class="line queue-label">
        房間歌單 <small>{{ state.queue.length }} / 30</small>
      </h2>
      <ol v-if="state.queue.length">
        <li class="line" v-for="(song, i) in state.queue" :key="song.id">
          <b
            >{{ i === 0 ? '現正' : '#' + (i + 1) }} ·
            {{ song.host === room.host ? '我' : '對方' }}</b
          >
          <a target="_blank" rel="noopener noreferrer" :href="'https://youtu.be/' + song.video"
            >{{ song.video }} ↗</a
          >
          <button
            v-if="room.host || song.host === room.host"
            aria-label="移除歌曲"
            @click="remove(song.id)"
          >
            <X />
          </button>
        </li>
      </ol>
      <p v-if="!state.queue.length" class="empty">目前還沒有歌曲</p>
    </section>
  </div>
</template>
<style scoped>
.ktv {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(350px, 1fr);
  align-items: start;
  gap: 22px;
  font-size: 14px;
  min-width: 0;
}
.ktv section {
  display: grid;
  gap: 16px;
  padding: 22px;
}
.ktv h2 {
  font-size: 18px;
}
.queue-label {
  border-top: 1px solid var(--line);
  padding-top: 18px;
}
.empty {
  padding: 32px 0;
  text-align: center;
  background: #faf9f5;
  border-radius: 12px;
}
.idle {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: white;
  background: radial-gradient(ellipse at 90% 110%, #834452, transparent 65%), #182e46;
}
.idle svg {
  color: #ff9477;
  margin-bottom: 16px;
}
.idle p {
  color: #e0e5ed;
  margin-top: 5px;
  text-align: center;
}
@media (max-width: 950px) {
  .ktv {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }
  .ktv section {
    padding: 16px;
  }
  .ktv:has(.idle) .playlist {
    order: -1;
  }
}
.line,
strong,
label {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.line > span,
.line > b:first-child {
  margin-right: auto;
}
strong,
a {
  color: #c64431;
}
.stage {
  background-color: #152839;
  border-radius: 14px;
  overflow: hidden;
  aspect-ratio: 16/9;
  min-height: 200px;
  width: 100%;
}
button {
  padding: 0 12px;
  min-height: 38px;
}
.ktv input {
  padding: 9px;
  min-width: 0;
  flex: 1;
  accent-color: #ed563d;
}
.ktv input[type='checkbox'] {
  width: auto;
}
details,
ol {
  padding: 12px;
  border-radius: 14px;
  background: #f6f5f2;
}
summary {
  cursor: pointer;
  font-weight: bold;
}
details > label,
details > .line {
  margin-top: 12px;
}
ol {
  max-height: 200px;
  overflow: auto;
}
li + li {
  margin-top: 8px;
}
p {
  font-size: 13px;
  color: #59697b;
}
.cheer {
  font-size: 26px;
}
</style>
