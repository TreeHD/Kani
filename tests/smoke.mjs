import { plugins } from './plugins.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
try {
  const url = new URL('/', process.env.KANI_BASE_URL || 'http://localhost:4180/').href
  await plugins(browser, url)
  const a = await browser.newPage({ viewport: { width: 1340, height: 920 } })
  const b = await browser.newPage({ viewport: { width: 390, height: 844 } })
  for (const page of [a, b]) {
    page.setDefaultTimeout(7000)
    page.on('pageerror', console.log)
    page.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text())
    })
  }
  await a.goto(url)
  await a.waitForTimeout(900)
  await a.locator('link[rel=manifest]').waitFor({ state: 'attached' })
  await a.screenshot({ path: '/tmp/kani.png' })
  const id = await a.locator('code').innerText()
  await a.getByText('等待連線', { exact: true }).waitFor()
  await b.goto(url + 'room/' + id)
  await a.getByText('拒絕', { exact: true }).click()
  await b.getByText('房主已拒絕加入').waitFor()
  await b.reload()
  await a.getByText('允許加入').click()
  await b.getByText('已連線', { exact: true }).waitFor()
  console.log('manual connected')
  await b.getByText('剪貼簿', { exact: true }).click()
  await b.locator('textarea').fill('Kani 測試')
  await b.getByText('傳送文字').click()
  await a.getByText('Kani 測試').waitFor()
  const buf = Buffer.alloc(900000, 59)
  await a
    .locator('input[type=file]')
    .setInputFiles({ name: 'sample.bin', mimeType: 'application/octet-stream', buffer: buf })
  await b.getByText('接受檔案').click()
  const link = b.getByText('下載 sample.bin')
  await link.waitFor()
  assert(
    await link.evaluate(async (a) => {
      const data = new Uint8Array(await (await fetch(a.href)).arrayBuffer())
      return data.length === 900000 && data.every((n) => n === 59)
    }),
  )
  console.log('clipboard and file passed')
  await a.getByText('共享畫面', { exact: true }).click()
  await a.getByText('開始共享').click()
  await b.waitForFunction(() => document.querySelector('video')?.videoWidth > 0)
  console.log('video passed')
  await b.close()
  await a.getByText('等待連線', { exact: true }).waitFor()
  await a.locator('select').selectOption('auto')
  await a.waitForFunction(
    async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated',
    null,
    { timeout: 30000 },
  )
  await a.reload()
  await a.getByText('等待連線', { exact: true }).waitFor()
  assert.equal(await a.locator('code').innerText(), id)
  const c = await browser.newPage()
  await c.goto(url + 'room/' + id)
  await a.getByText('已連線', { exact: true }).waitFor()
  console.log('automatic connected')
  await c.close()
  await a.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await a.context().setOffline(true)
  await a.reload()
  await a.getByText('我的房間').waitFor()
  console.log('PWA offline passed')
} finally {
  await browser.close()
}
