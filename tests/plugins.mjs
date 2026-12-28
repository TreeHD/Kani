import { build } from 'esbuild'
import assert from 'node:assert/strict'
export async function plugins(browser, url) {
  const { outputFiles } = await build({
    stdin: {
      contents: "export * from './rtc';export * from './examples/ping'",
      resolveDir: process.cwd(),
    },
    format: 'iife',
    globalName: 'Kani',
    bundle: true,
    write: false,
  })
  const host = await browser.newPage(),
    guest = await browser.newPage()
  async function init(page, target) {
    await page.goto(url + 'api/config')
    await page.addScriptTag({ content: outputFiles[0].text })
    await page.evaluate((target) => {
      const { Ping, RoomClient, TextTransfer } = Kani
      window.ping = new Ping()
      window.room = new RoomClient({
        name: 'test',
        key: crypto.randomUUID(),
        target,
        auto: true,
        endpoint: (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/ws/',
        features: target ? [ping] : [new TextTransfer(), ping],
      })
      return room.start()
    }, target)
    await page.waitForFunction(() => room.state.online, null, { timeout: 6000 })
  }
  await init(host)
  await init(guest, await host.evaluate(() => room.state.id))
  await host.waitForFunction(() => room.state.connected, null, { timeout: 6000 })
  await host.evaluate(() => ping.ping())
  await host.waitForFunction(() => ping.state.roundTripMs !== null, null, { timeout: 6000 })
  assert(await host.evaluate(() => ping.state.roundTripMs >= 0))
  await Promise.all([host.close(), guest.close()])
  console.log('Custom plugin and mixed feature sets passed')
}
