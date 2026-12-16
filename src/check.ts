import { upstream, choose } from './compat'
import { status } from './status'
import { createBot } from 'mineflayer'
import { pathfinder, Movements } from 'mineflayer-pathfinder'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir } from './vault'
import { initial, serverSchema } from './model'

async function check() {
  const path = join(dataDir, 'config.json')
  const { host, port, version } = serverSchema.parse(
    existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).server : initial.server,
  )
  console.log(new Date().toISOString(), { host, port }, upstream)
  const remote = await status(host, port)
  const mode = choose(version, remote.protocol)
  console.log(remote, mode)
  if (!process.argv.includes('--join')) return
  const username = 'DeckCheck' + Math.floor(1000 + Math.random() * 9000)
  const bot = createBot({
    host,
    port,
    version: mode.version,
    auth: 'offline',
    username,
    viewDistance: 'tiny',
    hideErrors: true,
    logErrors: false,
    respawn: false,
  })
  console.log('一次离线连接', username)
  let chunks = 0,
    clocks = 0,
    errors = 0,
    success = false
  const timeout = setTimeout(() => {
    console.error('验证超时')
    bot.end()
  }, 25000)
  bot.loadPlugin(pathfinder)
  bot.on('login', () => console.log('login', bot.version, bot.protocolVersion))
  bot.on('time', () => {
    clocks++
  })
  bot.on('chunkColumnLoad', () => {
    chunks++
  })
  bot.on('error', (e) => {
    if (++errors <= 3) console.error(e.message.slice(0, 300))
  })
  bot.on('kicked', (reason) => console.log('kicked', JSON.stringify(reason).slice(0, 300)))
  bot.once('spawn', () => {
    console.log('spawn', bot.username)
    bot.pathfinder.setMovements(new Movements(bot))
    setTimeout(() => {
      const p = bot.entity.position
      const ground = bot.blockAt(p.offset(0, -1, 0))?.name
      console.log({
        chunks,
        clocks,
        errors,
        ground,
        position: p.toArray(),
        health: bot.health,
        food: bot.food,
        mode: bot.game.gameMode,
        items: bot.inventory.items().length,
      })
      success = chunks > 0 && !!ground && errors === 0 && Number.isFinite(p.y)
      bot.quit('check finished')
    }, 4500).unref()
  })
  bot.once('end', (r) => {
    clearTimeout(timeout)
    console.log('end', r)
    process.exitCode = success ? 0 : 1
  })
}
check().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
