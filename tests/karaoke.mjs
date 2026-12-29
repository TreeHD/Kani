import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ],
})
const url = process.env.KANI_BASE_URL || 'http://localhost:4180/'
try {
  const a = await browser.newPage()
  const b = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  for (const page of [a, b]) {
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e)
    })
    await page.addInitScript(() => {
      window.YT = {
        Player: class {
          constructor(el, opts) {
            this.id = opts.videoId
            this.time = 0
            this.status = -1
            window.player = this
            queueMicrotask(() => opts.events.onReady({ target: this }))
          }
          getCurrentTime() {
            return this.time
          }
          getPlayerState() {
            return this.status
          }
          getPlaybackRate() {
            return 1
          }
          playVideo() {
            this.status = 1
          }
          pauseVideo() {
            this.status = 2
          }
          seekTo(t) {
            this.time = t
          }
          destroy() {}
        },
      }
    })
  }
  await a.goto(url)
  await a.getByText('等待連線', { exact: true }).waitFor()
  const guest = url + 'room/' + (await a.locator('code').innerText())
  await b.goto(guest + '/ktv')
  await a.getByText('允許加入').click()
  await b.getByText('雙人歌房', { exact: true }).waitFor()
  await a.locator('.sidebar').getByText('KTV', { exact: true }).click()
  await a.waitForURL(url + 'ktv')
  await a.getByText('雙人歌房', { exact: true }).waitFor()
  assert(!(await a.locator('.transfer').isVisible()))
  async function add(p, id) {
    await p.getByPlaceholder('貼上 YouTube 影片連結').fill('https://youtu.be/' + id + '?t=5')
    await p.getByText('點歌', { exact: true }).click()
    await a.locator('.ktv ol').getByText(id).waitFor()
  }
  await add(b, 'test_video1')
  await add(a, 'test_video2')
  await b.evaluate(() => {
    player.time = 27
    player.playVideo()
  })
  await a.waitForFunction(() => player.status === 1 && Math.abs(player.time - 27) < 0.2)
  await b.evaluate(() => {
    player.time = 12
    player.pauseVideo()
  })
  await a.waitForFunction(() => player.status === 2 && player.time === 12)
  for (const p of [a, b]) {
    await p.evaluate(
      (frequency) => {
        const ctx = new AudioContext()
        const out = ctx.createMediaStreamDestination()
        const tone = ctx.createOscillator()
        tone.frequency.value = frequency
        const gain = ctx.createGain()
        gain.gain.value = 0.12
        tone.connect(gain).connect(out)
        tone.start()
        navigator.mediaDevices.getUserMedia = async () => out.stream
        const display = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices)
        navigator.mediaDevices.getDisplayMedia = () => display({ video: true, audio: false })
      },
      p === a ? 440 : 880,
    )
    await p.getByText('開麥', { exact: true }).click()
    await p.getByText('關麥', { exact: true }).waitFor()
  }
  await b.getByText('對方已開麥').waitFor()
  await b.waitForFunction(() => document.querySelector('audio').currentTime > 0.1)
  await b.getByText('本機錄影', { exact: true }).click()
  await b.getByText('停止錄影', { exact: true }).waitFor()
  await a.getByText('● 對方正在錄影').waitFor()
  const menu = b.getByRole('button', { name: '開啟選單' })
  await menu.click()
  await b.getByRole('dialog', { name: '頁面選單' }).waitFor()
  await b.keyboard.press('Escape')
  await b.locator('#page-menu').waitFor({ state: 'hidden' })
  await menu.click()
  await b.locator('.sidebar').getByText('房間', { exact: true }).click()
  await b.waitForURL(guest)
  await b.locator('.transfer').waitFor()
  await b
    .locator('.mobile-activity')
    .filter({ hasText: /錄影中/ })
    .waitFor()
  await b.locator('#page-menu').waitFor({ state: 'hidden' })
  await menu.click()
  await b.locator('.sidebar').getByText('KTV', { exact: true }).click()
  await b.waitForURL(guest + '/ktv')
  await b.goBack()
  await b.waitForURL(guest)
  await b.goForward()
  await b.waitForURL(guest + '/ktv')
  await b.getByText('關麥', { exact: true }).waitFor()
  assert.equal(await b.locator('.ktv ol li').count(), 2)
  await b.waitForTimeout(1600)
  await b.getByText('停止錄影', { exact: true }).click()
  const file = b.getByText('下載錄影')
  await file.waitFor()
  assert(await file.evaluate(async (a) => (await (await fetch(a.href)).blob()).size > 1000))
  const levels = await file.evaluate(async (a) => {
    const ctx = new AudioContext()
    const v = document.createElement('video')
    v.src = a.href
    const meter = ctx.createAnalyser()
    meter.fftSize = 4096
    ctx.createMediaElementSource(v).connect(meter)
    await v.play()
    await new Promise((resolve) => setTimeout(resolve, 650))
    const bins = new Float32Array(meter.frequencyBinCount)
    meter.getFloatFrequencyData(bins)
    v.pause()
    const levels = [440, 880].map((hz) => bins[Math.round((hz * meter.fftSize) / ctx.sampleRate)])
    await ctx.close()
    return { width: v.videoWidth, levels }
  })
  console.log('Recorded video width and tone levels (dB)', levels)
  assert(levels.width > 0 && levels.levels.every((level) => level > -55))
  await a.getByText('切歌', { exact: true }).click()
  await b.waitForFunction(() => player.id === 'test_video2')
  await a.evaluate(() => {
    player.time = 44
    player.playVideo()
  })
  await b.waitForFunction(() => player.status === 1 && Math.abs(player.time - 44) < 0.65)
  assert(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await b.close()
  await a.locator('.title').getByText('等待連線', { exact: true }).waitFor()
  await a.getByText('開麥', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('KTV queue, leader switch, sync, microphones, recording and cleanup passed')
} finally {
  await browser.close()
}
