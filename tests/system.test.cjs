const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { randomUUID } = require('node:crypto')
const { setTimeout: sleep } = require('node:timers/promises')
process.env.PAPERDECK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'paperdeck-test-'))
const { fixture } = require('./fixture.cjs')
const { Manager } = require('../dist/manager')
const { serve } = require('../dist/main')
const { choose, upstream } = require('../dist/compat')
const { cacheFor, forget } = require('../dist/vault')
const { backoff, planSchema, action } = require('../dist/model')
const profile = (name) => ({ name, auth: 'offline', reconnect: true })
async function until(fn, timeout = 12000, why = () => null) {
  const deadline = Date.now() + timeout
  while (!fn()) {
    if (Date.now() > deadline) throw Error('timeout ' + JSON.stringify(why()))
    await sleep(80)
  }
}
test('协议选择与输入限制', () => {
  assert.equal(upstream.nativeData262, false)
  assert.equal(choose('auto', 776).experimental, true)
  assert.equal(choose('26.1', 775).experimental, false)
  assert.throws(() => choose('26.1', 776))
  assert.throws(() => choose('auto', 9999))
  assert.throws(() => planSchema.parse({ name: 'x', steps: [{ op: 'eval' }] }))
  assert.throws(() => action.parse({ op: 'chat', text: 'one\n/two' }))
  assert.ok(backoff(0) >= 4000 && backoff(50) < 121000)
})
test('Windows 当前用户 DPAPI 加密、跨实例解密和清除', { skip: process.platform !== 'win32' }, async () => {
  const id = randomUUID(),
    args = { username: 'local', cacheName: 'live' }
  const cache = cacheFor(id)(args)
  const secret = 'unit-test-' + randomUUID()
  await cache.setCached({ test: secret })
  const file = path.join(process.env.PAPERDECK_DATA, 'vault', id + '-live.dpapi')
  assert.equal(Buffer.from(fs.readFileSync(file, 'utf8'), 'base64').includes(secret), false)
  assert.equal((await cacheFor(id)(args).getCached()).test, secret)
  forget(id)
  assert.equal(fs.existsSync(file), false)
})
test('本机管理接口、来源限制与配置持久化', async (t) => {
  const { http, manager } = serve(0)
  t.after(() => http.close())
  await once(http, 'listening')
  const base = 'http://127.0.0.1:' + http.address().port
  assert.equal(http.address().address, '127.0.0.1')
  assert.equal((await fetch(base + '/api', { method: 'POST' })).status, 403)
  assert.equal((await fetch(base, { headers: { origin: 'https://example.org' } })).status, 403)
  const home = await fetch(base)
  const key = (await home.text()).match(/name="deck" content="([a-f0-9]{64})"/)?.[1]
  assert.ok(key)
  for (const file of ['app.js', 'style.css', 'preview.js', 'logo.svg'])
    assert.equal((await fetch(base + '/' + file)).status, 200)
  assert.equal((await fetch(base + '/data/config.json')).status, 404)
  const api = async (body) =>
    fetch(base + '/api', {
      method: 'POST',
      headers: { 'x-deck-key': key, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const snap = await (await api({ op: 'snapshot' })).json()
  assert.equal(snap.limit, 6)
  assert.equal(
    (await api({ op: 'server', data: { host: 'example.org/path', port: 9, version: 'auto' } })).status,
    400,
  )
  const bot = manager.upsert(profile('SaveMe'))
  assert.equal(new Manager().get(bot.id).profile.name, 'SaveMe')
  assert.throws(() => manager.upsert(profile('saveme')))
  manager.remove(bot.id)
  assert.equal(new Manager().slots.size, 0)
  for (let i = 0; i < 6; i++) manager.upsert(profile('TestBot' + i))
  assert.throws(() => manager.upsert(profile('Overflow')))
  for (const id of manager.slots.keys()) manager.remove(id)
})
test('双假人协议 776 实际收发、预览、断言报告和断线重连', { timeout: 60000 }, async (t) => {
  const peer = await fixture()
  const m = new Manager()
  m.setServer({ host: '127.0.0.1', port: peer.port, version: 'auto' })
  const ids = ['LocalOne', 'LocalTwo'].map((name) => m.upsert(profile(name)).id)
  const slots = m.select(ids)
  const why = () => ({
    logs: m.logs.slice(-10),
    errors: peer.errors,
    packets: peer.packets.slice(-5).map((p) => p.name),
  })
  t.after(() => {
    for (const s of slots) m.stop(s)
    peer.server.close()
  })
  for (const s of slots) m.start(s)
  await until(() => slots.every((s) => s.info?.health === 20), 16000, why)
  const one = slots[0]
  const frame = await one.send('view')
  assert.ok(frame.palette.includes('grass_block'))
  assert.equal(Buffer.from(frame.grid, 'base64').length, 41 * 25 * 41 * 2)
  assert.ok(one.info.entities.some((e) => e.id === 99))
  assert.equal(one.info.slots[36]?.name, 'stone')
  const run = async (targets, steps) => {
    const id = m.run(targets, { name: 'Loopback', steps })
    await until(() => m.history().some((r) => r.id === id), 24000, why)
    return m.report(id)
  }
  const report = await run(ids, [
    { op: 'command', text: '/deck-test' },
    ...['chat', 'title', 'subtitle', 'actionBar'].map((event, i) => ({
      op: 'expect',
      event,
      contains: 'fixture-' + ['chat', 'title', 'subtitle', 'bar'][i],
      timeout: 2000,
    })),
    { op: 'state', field: 'health', compare: 'changed' },
    { op: 'item', item: 'stone', count: 7, compare: 'eq' },
    { op: 'item', item: 'stone', compare: 'changed' },
    { op: 'look', yaw: 35, pitch: 20 },
    { op: 'move', keys: ['forward', 'sprint'], ms: 320 },
    { op: 'state', field: 'x', compare: 'changed', timeout: 1200 },
  ])
  assert.equal(report.ok, true, JSON.stringify([report.results, why()]))
  await sleep(300)
  const interactions = await run(
    [one.profile.id],
    [
      { op: 'goto', x: 8, y: 64, z: 8, range: 0, timeout: 6000 },
      { op: 'entity', target: '#99' },
      { op: 'attack', target: 'cow' },
      { op: 'hotbar', index: 1 },
      { op: 'use', ms: 150 },
      { op: 'open', x: 8, y: 64, z: 6 },
      { op: 'expect', event: 'window', contains: 'Test chest' },
      { op: 'click', slot: 0 },
      { op: 'click', slot: 1 },
      { op: 'close' },
      { op: 'place', x: 8, y: 64, z: 6, face: 'south' },
      { op: 'dig', x: 8, y: 64, z: 7 },
      { op: 'chat', text: 'integration' },
    ],
  )
  assert.equal(interactions.ok, true, JSON.stringify([interactions.results, why()]))
  await sleep(300)
  for (const name of [
    'position',
    'use_entity',
    'attack',
    'use_item',
    'window_click',
    'block_place',
    'block_dig',
    'chat_message',
    'chat_command',
  ]) {
    assert.ok(
      peer.packets.some((p) => p.name === name),
      '缺少 ' + name + ' ' + [...new Set(peer.packets.map((p) => p.name))],
    )
  }
  const bad = await run(
    [one.profile.id],
    [{ op: 'expect', event: 'title', contains: 'fixture-title', timeout: 300 }],
  )
  assert.equal(bad.ok, false)
  assert.match(bad.results[0].error, /超时/)
  const first = one.child
  peer.clients.get('LocalOne').socket.destroy()
  await until(() => one.phase === 'retry', 4000, why)
  await until(() => one.phase === 'online' && one.child !== first, 11000, why)
  for (const s of slots) m.stop(s)
  await until(() => slots.every((s) => s.phase === 'offline'), 4000, why)
  assert.deepEqual(peer.errors, [])
})
