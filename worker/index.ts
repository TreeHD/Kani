import { DurableObject } from 'cloudflare:workers'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { deviceId } from '../shared/device'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import schema from '../schema.sql?raw'
type Env = {
  LIMIT: RateLimit
  DB: D1Database
  NOTES: R2Bucket
  ACCESS_ISSUER: string
  ACCESS_AUD: string
  ICE_SERVERS?: string
  TURN_KEY_ID?: string
  TURN_TOKEN?: string
}
const app = new Hono<{ Bindings: Env; Variables: { user: { id: string; email: string } } }>()
let jwks: ReturnType<typeof createRemoteJWKSet>
app.use('/api/member/*', async (c, next) => {
  const { ACCESS_ISSUER: issuer, ACCESS_AUD: audience } = c.env
  if (!issuer || !audience)
    return c.text('尚未設定 Cloudflare Access，請返回首頁使用訪客模式。', 503)
  const token = c.req.header('Cf-Access-Jwt-Assertion')
  if (!token) return c.text('Unauthorized', 401)
  try {
    jwks ??= createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs'))
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['sub', 'exp', 'email'],
    })
    if (typeof payload.email !== 'string' || !payload.sub) throw Error()
    c.set('user', { id: payload.sub, email: payload.email })
  } catch {
    return c.text('Unauthorized', 401)
  }
  c.header('Cache-Control', 'private, no-store')
  return next()
})
app.get('/api/member/login', async (c) => {
  await c.env.DB.exec(schema)
  await c.env.DB.prepare(
    'INSERT INTO members(id,last_login) VALUES(?,unixepoch()) ON CONFLICT(id) DO UPDATE SET last_login=unixepoch()',
  )
    .bind(c.get('user').id)
    .run()
  return c.redirect('/?member=1')
})
app.get('/api/member/me', (c) => c.json({ email: c.get('user').email }))
app.use('/api/member/note', bodyLimit({ maxSize: 12000 }))
app.on(['GET', 'PUT', 'DELETE'], '/api/member/note', async (c) => {
  const key = 'draft/' + c.get('user').id
  if (c.req.method === 'GET')
    return c.text((await (await c.env.NOTES.get(key))?.text()) ?? '', 200, {
      'Cache-Control': 'no-store',
    })
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.text('Forbidden', 403)
  if (c.req.method === 'DELETE') await c.env.NOTES.delete(key)
  else await c.env.NOTES.put(key, await c.req.text())
  return c.body(null, 204)
})
app.get('/api/config', (c) => c.json({ access: !!(c.env.ACCESS_AUD && c.env.ACCESS_ISSUER) }))
app.get('/api/ws/:room', async (c) => {
  const room = c.req.param('room')
  if (
    !/^[a-f0-9-]{36}$/.test(room) ||
    c.req.header('Origin') !== new URL(c.req.url).origin ||
    c.req.header('Upgrade') !== 'websocket'
  )
    return c.text('Invalid', 400)
  if (!(await c.env.LIMIT.limit({ key: c.req.header('CF-Connecting-IP') || 'local' })).success)
    return c.text('Rate limited', 429)
  const rooms = (c.executionCtx.exports as any).Room
  return rooms.getByName(room).fetch(c.req.raw)
})
export default app

async function ice(env: Env) {
  const servers = JSON.parse(env.ICE_SERVERS || '[{"urls":"stun:stun.cloudflare.com:3478"}]')
  if (env.TURN_KEY_ID && env.TURN_TOKEN) {
    const res = await fetch(
      'https://rtc.live.cloudflare.com/v1/turn/keys/' + env.TURN_KEY_ID + '/credentials/generate',
      {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.TURN_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 3600 }),
      },
    )
    if (!res.ok) throw Error('TURN unavailable')
    servers.push(...(await res.json<any>()).iceServers)
  }
  return servers
}
type Member = {
  role: 'new' | 'host' | 'waiting' | 'guest'
  room: string
  features?: string[]
  name?: string
  auto?: boolean
}
const info = (s: WebSocket): Member => s.deserializeAttachment()
const send = (s: WebSocket, msg: object) => s.send(JSON.stringify(msg))
export class Room extends DurableObject<Env> {
  find(role: Member['role']) {
    return this.ctx.getWebSockets().find((s) => s.readyState === 1 && info(s).role === role)
  }
  async fetch(req: Request) {
    if (this.ctx.getWebSockets().length >= 10) return new Response('Busy', { status: 429 })
    const [client, s] = Object.values(new WebSocketPair())
    this.ctx.acceptWebSocket(s)
    await this.ctx.storage.setAlarm(Date.now() + 60000)
    s.serializeAttachment({ room: new URL(req.url).pathname.split('/').pop(), role: 'new' })
    return new Response(null, { status: 101, webSocket: client })
  }
  async alarm() {
    for (const s of this.ctx.getWebSockets())
      if (['new', 'waiting'].includes(info(s).role)) s.close(4000, '等待逾時，請重試')
  }
  async admit(h: WebSocket, g: WebSocket) {
    g.serializeAttachment({ ...info(g), role: 'guest' })
    try {
      const features = info(h).features!.filter((label) => info(g).features?.includes(label))
      if (!features.length) {
        g.close(4000, '沒有相容的功能')
        send(h, { t: 'left' })
        return
      }
      const servers = await ice(this.env)
      if (this.find('guest') !== g || this.find('host') !== h) return
      send(h, { t: 'paired', features, name: info(g).name, servers })
      send(g, { t: 'paired', features, name: info(h).name, servers })
    } catch {
      g.close(4000, 'TURN 設定錯誤')
      send(h, { t: 'left' })
    }
  }
  async webSocketMessage(s: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > 64000) return s.close(4000, '格式錯誤')
    let m
    try {
      m = JSON.parse(raw)
    } catch {
      return s.close(4000, '格式錯誤')
    }
    const a = info(s)
    if (!m || typeof m.t !== 'string') return s.close(4000, '格式錯誤')
    if (a.role === 'new') {
      if (m?.t !== 'hello' || typeof m.name !== 'string') return s.close(4000, '無效請求')
      a.name = m.name.trim().slice(0, 32) || '訪客'
      if (
        !Array.isArray(m.features) ||
        !m.features.length ||
        m.features.length > 24 ||
        !m.features.every((f: unknown) => typeof f === 'string' && f.length <= 64)
      )
        return s.close(4000, '功能清單錯誤')
      a.features = m.features
      if (m.key) {
        const id = await deviceId(m.key)
        if (id !== a.room || this.find('host'))
          return s.close(4000, '房間已在其他分頁開啟或憑證無效')
        s.serializeAttachment({ ...a, role: 'host', auto: !!m.auto })
        send(s, { t: 'ready' })
      } else {
        const host = this.find('host')
        if (!host) return s.close(4000, '房主尚未上線')
        if (this.find('waiting') || this.find('guest')) return s.close(4000, '房間已滿')
        s.serializeAttachment({ ...a, role: 'waiting' })
        send(s, { t: 'waiting' })
        if (info(host).auto) await this.admit(host, s)
        else send(host, { t: 'ask', name: a.name })
      }
      return
    }
    if (a.role === 'host') {
      const waiting = this.find('waiting')
      if (m.t === 'mode') s.serializeAttachment({ ...a, auto: !!m.auto })
      if (waiting && (m.t === 'accept' || (m.t === 'mode' && m.auto))) return this.admit(s, waiting)
      if (m.t === 'reject') waiting?.close(4000, '房主已拒絕加入')
      if (m.t === 'kick') this.find('guest')?.close(4000, '房主已中斷連線')
    }
    if (m.t === 'signal' && (a.role === 'host' || a.role === 'guest'))
      this.find(a.role === 'host' ? 'guest' : 'host')?.send(raw)
  }
  webSocketClose(s: WebSocket) {
    const role = info(s).role
    if (role === 'host') {
      for (const p of this.ctx.getWebSockets()) if (p !== s) p.close(4000, '房主已離線')
    } else if (role !== 'new') {
      const host = this.find('host')
      if (host) send(host, { t: 'left' })
    }
  }
  webSocketError(s: WebSocket) {
    this.webSocketClose(s)
  }
}
