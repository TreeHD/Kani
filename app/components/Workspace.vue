<script setup lang="ts">
import { useRoom } from '../composables/useRoom'
import {
  LogIn,
  Menu,
  MicVocal,
  PanelsTopLeft,
  Plus,
  Link2,
  QrCode,
  Copy,
  Folder,
  Clipboard,
  Monitor,
  ChevronDown,
  Users,
  ShieldCheck,
  X,
  Check,
  ArrowUpRight,
  Wifi,
  Cloud,
  Download,
  LogOut,
  RefreshCw,
} from '@lucide/vue'
import QR from 'qrcode'
const toast = ref('')
let timeout: number
function notify(s: string) {
  toast.value = s
  clearTimeout(timeout)
  timeout = window.setTimeout(() => (toast.value = ''), 3500)
}
const {
  id,
  host,
  auto,
  status,
  online,
  connected,
  device,
  karaoke,
  peer,
  pending,
  received,
  incoming,
  download,
  filename,
  outgoing,
  progress,
  local,
  remote,
  mode,
  decide,
  accept,
  offer,
  share,
  stop,
  leave,
  publish,
  clearText,
} = useRoom(notify)
// Keep the same room and mounted player when navigating between the two URLs.
const route = useRoute()
const isKtv = computed(() => route.params.view === 'ktv')
const home = host ? '/' : '/room/' + route.params.id
const ktv = host ? '/ktv' : home + '/ktv'
const url = computed(() => location.origin + '/room/' + id.value + (isKtv.value ? '/ktv' : ''))
useHead(() => ({ title: isKtv.value ? 'Kani · KTV' : 'Kani · 跨裝置傳輸' }))
const access = ref(false)
const qr = ref(''),
  dialog = ref(''),
  input = ref(''),
  tab = ref(0),
  draft = ref(''),
  email = ref(''),
  drag = ref(false),
  taking = ref(false),
  picker = ref<HTMLInputElement>()
const tabs = [
  { name: '檔案', icon: Folder },
  { name: '剪貼簿', icon: Clipboard },
  { name: '共享畫面', icon: Monitor },
]
const activity = ref('')
const compact = window.matchMedia('(max-width: 767px)')
const mobile = ref(compact.matches)
const drawer = ref<HTMLElement>()
function closeMenu() {
  if (drawer.value instanceof HTMLDialogElement) drawer.value.close()
}
function openMenu() {
  if (drawer.value instanceof HTMLDialogElement) drawer.value.showModal()
}
function resizeMenu() {
  closeMenu()
  mobile.value = compact.matches
}
compact.addEventListener('change', resizeMenu)
onBeforeUnmount(() => compact.removeEventListener('change', resizeMenu))
watch([isKtv, pending, incoming], closeMenu)
const visited = ref(false)
const songCount = ref(0)
karaoke.on('change', (s) => {
  songCount.value = s.queue.length
  if (s.recording && !isKtv.value) notify('對方正在錄影')
})
watch(
  isKtv,
  (active) => {
    if (active) visited.value = true
  },
  { immediate: true },
)
watch(url, async (link) => (qr.value = await QR.toDataURL(link, { width: 320, margin: 2 })))
watch(incoming, () => (taking.value = false))
function join() {
  const match = input.value
    .trim()
    .match(
      /^(?:https?:\/\/[^/]+\/room\/)?([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(\/ktv)?\/?$/i,
    )
  if (!match) return notify('請輸入有效的房間 ID 或邀請連結')
  if (match[1] === id.value) return notify('這是你目前的房間')
  location.assign('/room/' + match[1]!.toLowerCase() + (match[2] || isKtv.value ? '/ktv' : ''))
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    notify('已複製到剪貼簿')
  } catch {
    notify('請允許剪貼簿權限或手動複製')
  }
}
function choose() {
  if (!connected.value) return notify('請先邀請裝置或加入房間')
  picker.value?.click()
}
function dropFile(event: DragEvent) {
  drag.value = false
  offer(event.dataTransfer?.files[0])
}
function acceptFile() {
  taking.value = true
  accept(true)
}
function pick() {
  offer(picker.value?.files?.[0])
  if (picker.value) picker.value.value = ''
}
async function paste() {
  try {
    draft.value = (await navigator.clipboard.readText()).slice(0, 3000)
  } catch {
    notify('請手動貼上文字')
  }
}
async function note(method: string) {
  try {
    const r = await fetch('/api/member/note', {
      method,
      body: method === 'PUT' ? draft.value : undefined,
      redirect: 'error',
    })
    if (!r.ok) throw Error()
    if (method === 'GET') draft.value = await r.text()
    notify(
      method === 'DELETE' ? '已刪除雲端草稿' : method === 'GET' ? '已讀取草稿' : '已儲存至雲端',
    )
  } catch {
    notify('操作失敗，請重新登入')
  }
}
onMounted(async () => {
  try {
    access.value = (await (await fetch('/api/config')).json()).access
  } catch {
    return
  }
  if (location.search === '?member=1') {
    localStorage.member = '1'
    history.replaceState(null, '', '/')
  }
  if (localStorage.member)
    try {
      email.value = (await (await fetch('/api/member/me', { redirect: 'error' })).json()).email
    } catch {
      delete localStorage.member
    }
})
function logout() {
  delete localStorage.member
  location.assign('/cdn-cgi/access/logout')
}
function reload() {
  location.reload()
}
</script>
<template>
  <header>
    <nav class="wrap flex items-center justify-between">
      <NuxtLink :to="home" class="brand flex items-center"
        ><img src="/kani.svg" width="49" alt="" />Kani</NuxtLink
      >
      <div class="flex items-center gap-5">
        <span class="network hidden sm:flex"
          ><i :class="{ off: !online }" />{{ online ? '服務已連線' : '尚未連線' }}</span
        >
        <button v-if="email" @click="dialog = 'account'"><Cloud />我的帳號</button>
        <a v-else-if="access" class="btn" href="/api/member/login"><LogIn />登入</a>
        <button v-else @click="dialog = 'guest'"><LogIn />登入</button>
        <button
          v-if="mobile"
          aria-label="開啟選單"
          aria-haspopup="dialog"
          aria-controls="page-menu"
          @click="openMenu"
        >
          <Menu />
        </button>
      </div>
    </nav>
  </header>
  <div class="wrap shell">
    <component
      :is="mobile ? 'dialog' : 'aside'"
      id="page-menu"
      ref="drawer"
      aria-label="頁面選單"
      @click.self="closeMenu"
    >
      <nav class="sidebar" aria-label="切換頁面" @click="closeMenu">
        <div v-if="mobile" class="flex items-center justify-between mb-4" @click.stop>
          <h2>切換頁面</h2>
          <button aria-label="關閉選單" @click="closeMenu"><X /></button>
        </div>
        <NuxtLink
          :to="home"
          :aria-current="!isKtv ? 'page' : undefined"
          :class="{ selected: !isKtv }"
          ><PanelsTopLeft />房間</NuxtLink
        >
        <NuxtLink :to="ktv" :aria-current="isKtv ? 'page' : undefined" :class="{ selected: isKtv }"
          ><MicVocal /><span>KTV</span><small v-if="songCount">{{ songCount }}</small></NuxtLink
        >
        <NuxtLink v-if="activity" :to="ktv" class="activity">● {{ activity }}</NuxtLink>
      </nav>
    </component>
    <main class="min-w-0">
      <NuxtLink v-if="mobile && activity" :to="ktv" class="mobile-activity"
        >● {{ activity }}</NuxtLink
      >
      <div class="title flex justify-between items-center">
        <div>
          <h1>{{ isKtv ? 'KTV' : host ? '我的房間' : '加入的房間' }}</h1>
          <p>
            {{
              isKtv
                ? status + (peer ? ' · ' + peer : '')
                : host
                  ? '邀請其他裝置，分享檔案、文字和畫面。'
                  : '正在使用其他裝置的房間。'
            }}
          </p>
        </div>
        <button v-if="isKtv && host" class="dark" :disabled="!id" @click="copy(url)">
          <Link2 />邀請合唱
        </button>
        <button v-else-if="host" class="dark" @click="dialog = 'join'"><Plus />加入房間</button>
        <a v-else class="btn dark" href="/"><LogOut />離開房間</a>
      </div>
      <KaraokeRoom
        v-if="visited"
        v-show="isKtv"
        @activity="activity = $event"
        :room="karaoke"
        :connected="connected"
        @notice="notify"
      />
      <div v-show="!isKtv" class="grid md:grid-cols-2 gap-6">
        <section>
          <div class="scene">
            <img src="/bay.svg" alt="" /><span class="badge"
              ><i :class="{ off: !online }" />{{ status }}</span
            >
          </div>
          <div class="pad">
            <div class="flex items-center justify-between">
              <h2>房間 ID</h2>
              <button v-if="!online" class="plain" @click="reload"><RefreshCw />重試</button>
            </div>
            <div class="uuid flex items-center justify-between">
              <code>{{ id }}</code><button class="plain" title="複製房間 ID" @click="copy(id)">
                <Copy />
              </button>
            </div>
            <div class="grid grid-cols-2 gap-3 mt-4">
              <button class="coral" @click="copy(url)"><Link2 />複製連結</button
              ><button @click="dialog = 'qr'"><QrCode />分享 QR Code</button>
            </div>
            <div v-if="host" class="policy flex items-center justify-between">
              <span class="flex items-center gap-2"><ShieldCheck />加入方式</span
              ><label
                ><select
                  aria-label="加入方式"
                  :value="auto ? 'auto' : 'manual'"
                  @change="mode(($event.target as HTMLSelectElement).value === 'auto')"
                >
                  <option value="manual">手動確認</option>
                  <option value="auto">自動加入</option></select
                ><ChevronDown
              /></label>
            </div>
            <p v-else class="policy">離開後可返回自己的房間</p>
          </div>
        </section>
        <section class="transfer flex flex-col">
          <h2>傳輸中心</h2>
          <div class="tabs flex">
            <button
              v-for="(item, i) in tabs"
              :key="i"
              :class="{ active: tab === i }"
              @click="tab = i"
            >
              <component :is="item.icon" />{{ item.name }}
            </button>
          </div>
          <div
            v-if="tab === 0"
            class="drop flex flex-col items-center justify-center"
            :class="{ drag }"
            @dragover.prevent="drag = true"
            @dragleave="drag = false"
            @drop.prevent="dropFile"
            @click="choose"
          >
            <img src="/files.svg" width="120" alt="" />
            <h3>拖放檔案到這裡</h3>
            <p>支援所有格式，單檔最大 128 MB</p>
            <button>選擇檔案</button>
          </div>
          <input ref="picker" hidden type="file" @change="pick" />
          <div v-if="tab === 1" class="flex-1 flex flex-col gap-3 mt-5">
            <textarea
              v-model="draft"
              placeholder="輸入或貼上要傳送的文字…"
              maxlength="3000"
              class="flex-1"
            />
            <div class="flex gap-2">
              <button @click="paste">貼上</button
              ><button
                class="coral flex-1"
                :disabled="!connected || !draft"
                @click="publish(draft)"
              >
                傳送文字<ArrowUpRight />
              </button>
            </div>
            <div v-if="email" class="flex flex-wrap gap-3">
              <button
                v-for="(name, m) in { PUT: '儲存雲端草稿', GET: '讀取草稿', DELETE: '刪除草稿' }"
                :key="m"
                class="plain"
                @click="note(m)"
              >
                {{ name }}
              </button>
            </div>
          </div>
          <div v-if="tab === 2" class="drop flex flex-col gap-4 items-center justify-center">
            <video v-if="local" :srcObject="local" muted autoplay playsinline /><Monitor
              v-else
              :size="56"
            />
            <p>{{ local ? '正在分享畫面' : '選擇要分享的分頁、視窗或螢幕' }}</p>
            <button @click="local ? stop() : share()">{{ local ? '停止分享' : '開始共享' }}</button>
          </div>
          <p class="hint"><ShieldCheck />WebRTC 加密傳輸</p>
        </section>
      </div>
      <section class="devices">
        <div class="flex items-center gap-3">
          <Users />
          <h2>連線裝置</h2>
          <b>{{ connected ? 2 : 1 }}</b>
        </div>
        <div class="row">
          <span class="icon"><Monitor /></span><strong>這台{{ device }}</strong
          ><small>我</small
          ><span class="ml-auto network"
            ><i :class="{ off: !online }" />{{ online ? '在線' : '離線' }}</span
          >
        </div>
        <div v-if="peer" class="row">
          <Wifi />{{ peer }}<button class="ml-auto" @click="leave">中斷連線</button>
        </div>
        <div v-if="outgoing || taking" class="row">
          {{ outgoing || incoming?.name }}<progress :value="progress" max="100" />{{ progress }}%
        </div>
        <div v-if="download" class="row">
          <a class="btn coral" :href="download" :download="filename"
            ><Download />下載 {{ filename }}</a
          >
        </div>
        <div v-if="received" class="row">
          <pre>{{ received }}</pre>
          <button @click="copy(received)">複製文字</button><button @click="clearText"><X /></button>
        </div>
        <div v-if="local" class="row">正在分享畫面<button @click="stop">停止分享</button></div>
        <video v-if="remote" :srcObject="remote" autoplay playsinline controls />
      </section>
    </main>
  </div>
  <div v-if="dialog || pending || (incoming && !taking)" class="overlay">
    <section class="modal" role="dialog">
      <template v-if="pending"
        ><h2>{{ pending }} 想加入房間</h2>
        <p>請確認這是你要連線的裝置。</p>
        <div class="flex gap-3">
          <button @click="decide(false)">拒絕</button
          ><button class="coral" @click="decide(true)"><Check />允許加入</button>
        </div></template
      >
      <template v-else-if="incoming && !taking"
        ><h2>收到檔案邀請</h2>
        <p>{{ incoming.name }} · {{ incoming.size }} bytes</p>
        <div class="flex gap-3">
          <button @click="accept(false)">拒絕</button
          ><button class="coral" @click="acceptFile">接受檔案</button>
        </div></template
      >
      <template v-else
        ><button class="plain absolute top-5 right-5" aria-label="關閉" @click="dialog = ''">
          <X />
        </button>
        <form v-if="dialog === 'join'" @submit.prevent="join">
          <h2>加入房間</h2>
          <input v-model="input" placeholder="貼上房間 ID 或邀請連結" required /><button
            class="dark w-full"
          >
            加入
          </button>
        </form>
        <template v-if="dialog === 'qr'"
          ><h2>掃描加入房間</h2>
          <img :src="qr" class="mx-auto" alt="房間 QR Code" />
          <p>{{ url }}</p>
          <button class="coral w-full" @click="copy(url)">複製連結</button></template
        >
        <template v-if="dialog === 'guest'"
          ><h2>訪客模式</h2>
          <p>本站尚未啟用 Cloudflare Access 登入。你仍可建立房間、加入房間與傳輸內容。</p>
          <button @click="dialog = ''">繼續使用</button></template
        >
        <template v-if="dialog === 'account'"
          ><h2>Cloudflare Access</h2>
          <p>{{ email }}</p>
          <button @click="logout">登出</button></template
        >
      </template>
    </section>
  </div>
  <div v-if="toast" class="toast" role="status">{{ toast }}</div>
</template>
