import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { Manager } from './manager'
import { message } from './model'

export function serve(port = 43126) {
  const manager = new Manager()
  const key = randomBytes(32).toString('hex')
  const assets: Record<string, string> = {
    '/': 'index.html',
    '/app.js': 'app.js',
    '/style.css': 'style.css',
    '/preview.js': 'preview.js',
    '/logo.svg': 'logo.svg',
  }
  const types: Record<string, string> = {
    html: 'text/html',
    css: 'text/css',
    js: 'application/javascript',
    svg: 'image/svg+xml',
  }
  let calls = 0
  const reset = setInterval(() => {
    calls = 0
  }, 1000)
  const http = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
    )
    const addr = http.address()
    const host = '127.0.0.1:' + (addr && typeof addr !== 'string' ? addr.port : port)
    function json(payload: unknown, code = 200) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.statusCode = code
      res.end(JSON.stringify(payload))
    }
    try {
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
        return json({ error: '仅允许本机同源访问' }, 403)
      if (++calls > 70) return json({ error: '管理请求过多' }, 429)
      const path = req.url ?? ''
      if (req.method === 'GET' && Object.hasOwn(assets, path)) {
        const file = assets[path]
        res.setHeader('Content-Type', types[file.split('.').pop()!] + '; charset=utf-8')
        return res.end(
          readFileSync(join(__dirname, '../public', file), 'utf8').replace('__DECK_KEY__', key),
        )
      }
      if (req.method !== 'POST' || path !== '/api') return json({ error: '没有此接口' }, 404)
      if (req.headers['x-deck-key'] !== key || !req.headers['content-type']?.startsWith('application/json'))
        return json({ error: '会话失效，请刷新页面' }, 403)
      let body = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        body += part
        if (body.length > 65536) return json({ error: '请求过大' }, 413)
      }
      const q = JSON.parse(body)
      const { op, id, ids, data } = q
      switch (op) {
        case 'snapshot':
          return json(manager.snapshot(Number(q.after) || 0))
        case 'plan':
          return json(manager.config.plan)
        case 'savePlan':
          manager.setPlan(data)
          break
        case 'probe':
          return json(await manager.probe())
        case 'server':
          manager.setServer(data)
          break
        case 'save':
          return json(manager.upsert(data, id))
        case 'delete':
          manager.remove(id)
          break
        case 'forget':
          manager.remove(id, true)
          break
        case 'start':
        case 'stop':
          for (const s of manager.select(ids)) op === 'stop' ? manager.stop(s) : manager.start(s)
          break
        case 'action':
          return json(await manager.batch(ids, data))
        case 'view':
          return json(await manager.get(id).send('view'))
        case 'run':
          return json({ id: manager.run(ids, data) })
        case 'history':
          return json(manager.history())
        case 'report':
          return json(manager.report(id))
        default:
          throw Error('不支持此操作')
      }
      json({ ok: true })
    } catch (e) {
      json({ error: message(e) }, 400)
    }
  })
  http.requestTimeout = 15000
  http.headersTimeout = 10000
  http.once('close', () => {
    clearInterval(reset)
    for (const s of manager.slots.values()) manager.stop(s)
  })
  http.listen(port, '127.0.0.1')
  return { http, manager }
}
if (require.main === module) {
  const port = Number(process.env.PAPERDECK_PORT || 43126)
  const { http, manager } = serve(port)
  http.once('listening', () => {
    const url = 'http://127.0.0.1:' + port
    console.log('PaperDeck  ' + url + '  |  Ctrl+C 退出')
    if (process.argv.includes('--open') && process.platform === 'win32') {
      const child = spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore', detached: true })
      child.on('error', () => console.log('请在浏览器打开 ' + url))
      child.unref()
    }
  })
  http.once('error', (e) => {
    console.error(message(e))
    process.exit(1)
  })
  const close = () => {
    for (const s of manager.slots.values()) manager.stop(s)
    http.close()
    setTimeout(() => process.exit(0), 2000).unref()
  }
  process.once('SIGINT', close)
  process.once('SIGTERM', close)
}
