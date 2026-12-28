import assert from 'node:assert/strict'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { generateKeyPair, exportJWK, SignJWT } from 'jose'

const { publicKey, privateKey } = await generateKeyPair('RS256')
const keys = [{ ...(await exportJWK(publicKey)), kid: 'local' }]
const issuer = 'https://test.cloudflareaccess.com'
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    scriptPath: '.cloudflare/output/v1/workers/default/bundle/index.js',
    compatibilityDate: '2026-06-01',
    bindings: { ACCESS_ISSUER: issuer, ACCESS_AUD: 'test' },
    d1Databases: ['DB'],
    r2Buckets: ['NOTES'],
    outboundService: (req) => {
      assert.equal(req.url, issuer + '/cdn-cgi/access/certs')
      return Response.json({ keys })
    },
  }),
)
const origin = 'https://local.test'
async function call(path, user, method = 'GET', body, audience = 'test') {
  const headers = { Origin: origin }
  if (user)
    headers['Cf-Access-Jwt-Assertion'] = await new SignJWT({ email: user + '@local.test' })
      .setProtectedHeader({ alg: 'RS256', kid: 'local' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(user)
      .setExpirationTime('2m')
      .sign(privateKey)
  return mf.dispatchFetch(origin + '/api/member/' + path, {
    method,
    headers,
    body,
    redirect: 'manual',
  })
}
try {
  assert.equal((await call('me')).status, 401)
  assert.equal((await call('me', 'one', 'GET', undefined, 'wrong')).status, 401)
  assert.equal((await call('login', 'one')).status, 302)
  assert.equal(
    (await (await mf.getD1Database('DB')).prepare('select id from members').first()).id,
    'one',
  )
  assert.equal((await call('note', 'one', 'PUT', 'hello')).status, 204)
  assert.equal(await (await call('note', 'two')).text(), '')
  assert.equal(await (await call('note', 'one')).text(), 'hello')
  assert.equal((await call('note', 'one', 'DELETE')).status, 204)
  assert.equal(await (await call('note', 'one')).text(), '')
  console.log('Access JWT, D1, R2 isolation passed')
} finally {
  await mf.dispose()
}
