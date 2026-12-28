# Kani

Nuxt 4 的 CSR 頁面與可安裝 PWA，使用 Tailwind、Hono、Cloudflare Workers、Durable Objects、D1 和 R2。使用者可直接以訪客身分進入。帳號功能透過 Cloudflare Access 接到既有身分提供者。

## 正式站與自動部署

[開啟 Kani](https://kani-webrtc.treexhd.workers.dev) · [GitHub](https://github.com/TreeHD/Kani)

Cloudflare Workers Builds 監看 TreeHD/Kani 的 main 分支。推送或合併至 main 後，Cloudflare 會在儲存庫根目錄執行 `npm run build`，成功後執行 `npx cf deploy --prebuilt`。其他分支不會部署到正式站。可在 Cloudflare 的 kani-webrtc → Builds 檢查建置狀態。

已安裝 Playwright Chromium 後，可用下列命令在正式站建立短暫測試房間並測試傳輸。

```sh
KANI_BASE_URL=https://kani-webrtc.treexhd.workers.dev npm test
```

## 本機執行

建議 Node 24.15 以上的 24.x 版本。使用 npm 與專案的 lockfile。

```sh
npm ci
npm run dev
```

開啟 http://localhost:4180 ，另用無痕視窗貼上邀請連結。此命令先產生 Nuxt 靜態檔，再以 Cloudflare Vite plugin 建置並預覽 Worker。修改後需重新啟動。手機跨裝置實測需可連線的 HTTPS 網址。

- 首頁是自己的房間。裝置金鑰保存於該網域的 localStorage，房間 UUID 從金鑰推導。清除網站資料、換瀏覽器或使用無痕視窗都會改變身分。請勿分享金鑰。相同設定檔請只開一個房主分頁。
- 每個房間同時一位房主、一位訪客。房主需保持在線。預設手動確認，改成自動後，知道固定連結的人都能在空位時加入。不要把自動加入連結公開張貼。加入他人房間時會離開自己的房間。
- 檔案經確認後才走 WebRTC。每次一個，單檔最多 128 MiB，接收端使用記憶體暫存。下一份完成前請先下載上一份。斷線無續傳。剪貼簿只支援文字，最多 3000 個 UTF-16 單位。寫入系統剪貼簿與擷取畫面都需使用者操作。
- 共享畫面只有影像，需瀏覽器支援 getDisplayMedia。離線時可以開啟已快取的介面，配對與傳輸需連網。

## 擴充 WebRTC

公開入口為 [rtc/index.ts](rtc/index.ts)，只依賴瀏覽器 API 與 mitt。與 UI 的接點在 [useRoom.ts](app/composables/useRoom.ts)。

| 模組 | 負責工作 |
| --- | --- |
| [RoomClient](rtc/room.ts) | 房間生命週期、加入決策、WebSocket 訊號傳送與事件 |
| [Peer](rtc/peer.ts) | SDP、ICE、資料通道、媒體收發器與連線逾時 |
| [Feature](rtc/feature.ts) | 外掛狀態、事件、通道綁定與清理 |
| [plugins](rtc/plugins) | 檔案、文字、螢幕共享各一個模組 |
| [Worker](worker/index.ts) | 每個房間一個 Durable Object，驗證房主、執行准入、協商功能、提供 ICE 設定 |

新增功能可從 [Ping 範例](examples/ping.ts) 開始。在 useRoom 建立實例，加入傳給 RoomClient 的 features 陣列，再把操作與狀態接到 UI。下方示範獨立使用。

```ts
import { RoomClient, TextTransfer } from './rtc'
import { Ping } from './examples/ping'

const ping = new Ping()
const room = new RoomClient({
  key: localStorage.kaniKey ||= crypto.randomUUID() + crypto.randomUUID(),
  endpoint: 'wss://' + location.host + '/api/ws/',
  name: '測試裝置',
  auto: false,
  // target: '另一台裝置的房間 UUID',  // 省略時成為房主
  features: [ping, new TextTransfer()],
})
room.on('change', state => console.log(state))
ping.on('change', state => console.log(state.roundTripMs))
await room.start()
// 房主收到 pending 時由介面呼叫 room.decide(true) 或 room.decide(false)
// 連線後呼叫 ping.ping()，頁面卸載時呼叫 room.dispose()
```

每個外掛都要有唯一且帶版本的 label。雙方只會開啟共同支援的通道，最多 24 個，每個名稱最多 64 字元。協定不相容時更換版本。新增雙方都支援的外掛不需改 Worker。連線前建立外掛，重連時使用新的 RoomClient。

- 使用 send 傳送小型 JSON，receive 驗證輸入型別與大小。單則 JSON 限 32768 個 UTF-16 單位，二進位分塊與背壓請參考 files.ts。
- 需要音訊或影像時宣告 mediaKind，透過 port.media 使用預先協商的收發器。自行處理權限與停止擷取。
- 使用 update 發出 change，notice 發出提示。closed 在每次斷線時清理，dispose 在銷毀房間時釋放資源。

## Cloudflare 設定

1. 在 cloudflare.config.ts 確認 Worker 名稱、D1 kani-users 與 R2 kani-notes。啟用 R2。首次成功登入會執行 schema.sql。D1 記錄 Access 主體和最近登入時間，R2 依主體儲存一份主動儲存的純文字草稿，直到覆寫或刪除。一般檔案與畫面不寫入這兩個服務。
2. 要啟用登入，在自訂網域建立 Cloudflare Access Self-hosted 應用程式，保護 /api/member/*，設定允許政策與身分提供者。要使用帳號密碼，請由身分提供者驗證。也可用 Access Email OTP。將 ACCESS_ISSUER 填為 https://團隊名稱.cloudflareaccess.com（結尾無斜線），ACCESS_AUD 填應用程式 AUD。Worker 用 jose 驗證 Access 簽章、issuer、audience 與有效期。留白時會員 API 關閉。若希望全站限會員，將 Access 套用到整個主機，並關閉任何未受保護的替代網域。
3. 預設使用 Cloudflare 公用 STUN。若要跨受限網路，請啟用配置檔中的 TURN_KEY_ID 與 TURN_TOKEN，設定 Cloudflare Realtime TURN 金鑰 ID，將 API token 放入 Worker Secret。伺服器在准入後簽發一小時有效的憑證。使用其他 STUN 或 TURN 時可啟用 ICE_SERVERS secret，值為 RTCIceServer JSON 陣列。此陣列會發給已配對的瀏覽器，勿放管理金鑰。公開服務務必限制 TURN 用量並監控費用。
4. 執行下列命令預檢。確認目標帳號以及部署範圍後，使用 npm run deploy 發布。預檢不會建立遠端資源。

```sh
npm run build
npx cf deploy --prebuilt --dry-run
```

## 測試

保持本機預覽執行，另開終端機。若已有 Chrome 可設定 CHROME 環境變數指定執行檔，省略安裝步驟。

```sh
npm run check
npx playwright install chromium
npm test
npm run test:access
```

瀏覽器測試包含不同外掛清單的協商、拒絕與允許、雙向資料、模擬畫面、固定 UUID、自動加入與離線開啟。Access 測試透過 Miniflare 和測試用 JWKS 執行，涵蓋無憑證、錯誤 AUD、登入、草稿隔離與刪除。正式 Access、TURN、實體手機及跨網路連線需另行驗證。

## 雙人 KTV

兩端都切到 KTV，貼上 YouTube 分享連結點歌。點歌者負責按播放、暫停及拖曳進度。房主可以切歌或移除任一首歌。遇到自動播放限制時，請在對方的播放器也按一次播放。可選附有字幕或已把歌詞放進畫面的影片。

兩端各用 YouTube 官方播放器。每 750 毫秒比對主唱進度，播放狀態改變時也會要求同步。跟隨端用近期最低往返時間估計單程延遲，主唱開麥時再考慮 WebRTC 音訊緩衝及估計的收音延遲。如果聽到人聲落後伴奏，可把「伴奏延後微調」往右移。廣告、緩衝、藍牙及網路不對稱都可能造成誤差。兩人同時開麥仍會聽到網路延遲。

調音只影響自己的麥克風。建議戴耳機，錄影時會關閉本機監聽。取得同意後按「本機錄影」，選目前分頁並分享分頁音訊，讓錄影包含看到的畫面與聽到的聲音。開麥才會錄到自己。若瀏覽器沒有提供分頁音訊，會直接混合雙方麥克風。選到其他有聲分頁可能漏掉對方。停止錄影後請在下一次錄影或離開前下載，錄影暫存在記憶體。

本機預覽啟動後，執行下列測試。Playwright 使用模擬播放器和兩個不同頻率的測試音，確認歌單、同步、輪唱及無分頁音訊時的錄影。實際 YouTube 播放、分頁音訊擷取和跨網路延遲需另用實機驗證。

```sh
KANI_BASE_URL=http://localhost:4180/ npm run test:karaoke
```
