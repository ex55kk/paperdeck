import './compat'
import { createBot, Bot } from 'mineflayer'
import { pathfinder } from 'mineflayer-pathfinder'
import { Controller, readable } from './control'
import { cacheFor } from './vault'
import { Profile, Server, message, action, planSchema } from './model'
import { connect } from 'node:net'

function tell(data: object) {
  if (process.connected) process.send?.(data)
}
let bot: Bot,
  control: Controller | undefined,
  done = false,
  joined = false
let authenticated = false,
  microsoft = false
function end(reason: string, retry = true) {
  if (done) return
  done = true
  tell({ type: 'end', reason: reason.slice(0, 400), retry })
  try {
    bot?.end('quit')
  } catch {}
  setTimeout(() => process.exit(0), 150)
}
function fail(e: unknown) {
  end(
    microsoft && !authenticated ? '微软登录失败，请检查账户授权、网络与 Windows 加密缓存' : message(e),
    false,
  )
}
process.on('uncaughtException', fail)
process.on('unhandledRejection', fail)
process.on('disconnect', () => process.exit(0))

function start(profile: Profile, server: Server) {
  microsoft = profile.auth === 'microsoft'
  const options = {
    ...server,
    username: profile.name,
    auth: profile.auth,
    logErrors: false,
    hideErrors: true,
    profilesFolder: microsoft ? cacheFor(profile.id) : false,
    onMsaCode: (d: { user_code: string; expires_in: number }) =>
      tell({ type: 'code', code: d.user_code, expires: Date.now() + 1000 * d.expires_in }),
    connect: (client: any) => {
      authenticated = true
      client.setSocket(connect(server.port, server.host))
    },
    viewDistance: 'tiny',
    clientSettings: { viewDistance: 4 },
  }
  // minecraft-protocol passes profilesFolder directly to Authflow, which accepts CacheFactory.
  bot = createBot(options as unknown as Parameters<typeof createBot>[0])
  bot.loadPlugin(pathfinder)
  let lastError = ''
  bot.on('login', () => {
    tell({ type: 'log', text: '协议 ' + bot.protocolVersion + ' · ' + bot.version })
  })
  bot.on('error', (e) => {
    if (microsoft && !authenticated) return fail(e)
    lastError = message(e)
    tell({ type: 'log', text: lastError })
    if (!joined) end(lastError, !/unsupported|version|protocol|auth|profile|verify|banned/i.test(lastError))
  })
  bot.on('kicked', (r) => end('服务器拒绝或踢出：' + readable(r), false))
  bot.on('end', (r) => end(lastError || readable(r)))
  bot.once('spawn', () => {
    control = new Controller(bot, (entry) => tell({ type: 'event', ...entry }))
    const update = () => {
      if (done || !control || !Number.isFinite(bot.entity.position.y) || !Number.isFinite(bot.health))
        return
      if (!joined) {
        joined = true
        tell({ type: 'ready', name: bot.username })
      }
      tell({ type: 'state', value: control.snapshot() })
    }
    setInterval(update, 200)
    setImmediate(update)
  })
  setTimeout(
    () => {
      if (!joined) end('进服超时', !microsoft)
    },
    microsoft ? 1000000 : 30000,
  ).unref()
}
process.on('message', async (m: any) => {
  if (m.type === 'start') {
    if (!bot) start(m.profile, m.server)
    return
  }
  if (m.type === 'stop') {
    end('手动停止', false)
    return
  }
  try {
    if (!control || !joined || done) throw Error('尚未进服')
    let value
    if (m.type === 'action') value = await control.manual(action.parse(m.data))
    else if (m.type === 'run')
      value = await control.run(planSchema.parse(m.data), (n) => tell({ type: 'progress', n }))
    else if (m.type === 'view') value = control.view()
    else throw Error('未知请求')
    tell({ type: 'reply', id: m.id, value })
  } catch (e) {
    tell({ type: 'reply', id: m.id, error: message(e) })
  }
})
