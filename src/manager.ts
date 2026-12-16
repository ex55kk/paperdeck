import { fork, ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { choose, versions, upstream } from './compat'
import { status, Status } from './status'
import { dataDir, save, forget } from './vault'
import {
  limit,
  Profile,
  action,
  message,
  backoff,
  serverSchema,
  profileSchema,
  planSchema,
  initial,
  configSchema,
  RunResult,
} from './model'
import type { Controller } from './control'

const configPath = join(dataDir, 'config.json'),
  reports = join(dataDir, 'reports')
type Phase =
  'offline' | 'queued' | 'checking' | 'connecting' | 'auth' | 'online' | 'retry' | 'stopping' | 'error'
interface Pending {
  resolve: (v: any) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}
class Slot {
  phase: Phase = 'offline'
  child?: ChildProcess
  timer?: NodeJS.Timeout
  desired = false
  attempt = 0
  epoch = 0
  next = 0
  since = 0
  reason = ''
  code?: { code: string; expires: number }
  info?: ReturnType<Controller['snapshot']>
  pending = new Map<string, Pending>()
  progress = 0
  constructor(public profile: Profile) {}
  send(type: 'run' | 'action' | 'view', data?: unknown): Promise<any> {
    const child = this.child
    if (!child?.connected || this.phase !== 'online') throw Error(this.profile.name + ' 尚未在线')
    if (this.pending.size > 10) throw Error('等待中的请求过多')
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.pending.delete(id)
          reject(Error('假人响应超时'))
        },
        type === 'run' ? 310000 : type === 'view' ? 4500 : 65000,
      )
      this.pending.set(id, { resolve, reject, timer })
      child.send({ id, type, data }, (err) => {
        if (err) {
          clearTimeout(timer)
          this.pending.delete(id)
          reject(err)
        }
      })
    })
  }
  present() {
    return {
      ...this.profile,
      phase: this.phase,
      reason: this.reason,
      next: this.next,
      info: this.info,
      progress: this.progress,
      code: this.code && this.code.expires > Date.now() ? this.code : undefined,
    }
  }
}
export class Manager {
  config: z.infer<typeof configSchema>
  slots = new Map<string, Slot>()
  logs: { id: number; at: number; name: string; kind: string; text: string }[] = []
  seq = 0
  private nextStart = 0
  private probeJob?: Promise<Status>
  private probeKey = ''
  private lastProbe = 0
  private result?: Status
  private failure = ''
  private runs = new Set<string>()
  constructor() {
    mkdirSync(reports, { recursive: true })
    this.config = configSchema.parse(
      existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : initial,
    )
    for (const p of this.config.bots) this.slots.set(p.id, new Slot(p))
    this.persist()
    this.log('本机', 'log', '管理服务已启动 · 上限 ' + limit + ' 个假人')
  }
  persist() {
    save(configPath, JSON.stringify(this.config, null, 2))
  }
  log(name: string, kind: string, text: string) {
    this.logs.push({ id: ++this.seq, at: Date.now(), name, kind, text: text.slice(0, 1000) })
    if (this.logs.length > 450) this.logs.shift()
  }
  snapshot(after = 0) {
    return {
      bots: [...this.slots.values()].map((s) => s.present()),
      server: this.config.server,
      limit,
      probe: { at: this.lastProbe, info: this.result, error: this.failure },
      logs: this.logs.filter((l) => l.id > after),
      seq: this.seq,
      running: [...this.runs],
      versions,
      upstream,
    }
  }
  probe() {
    const { host, port, version } = this.config.server
    const key = JSON.stringify(this.config.server)
    if (this.probeJob && this.probeKey === key) return this.probeJob
    if (this.probeKey === key && this.lastProbe > Date.now() - 3500) {
      return this.result ? Promise.resolve(this.result) : Promise.reject(Error(this.failure))
    }
    this.probeKey = key
    const job = status(host, port, version === 'auto' ? -1 : choose(version).protocol)
    this.probeJob = job
    job
      .then(
        (s) => {
          if (key === this.probeKey) {
            this.result = s
            this.failure = ''
          }
        },
        (e) => {
          if (key === this.probeKey) {
            this.failure = message(e)
            this.result = undefined
          }
        },
      )
      .finally(() => {
        if (this.probeJob === job) {
          this.lastProbe = Date.now()
          this.probeJob = undefined
        }
      })
    return job
  }
  setServer(input: unknown) {
    if ([...this.slots.values()].some((s) => s.desired || s.child)) throw Error('切换服务器前请先全部下线')
    const server = serverSchema.parse(input)
    if (server.version !== 'auto') choose(server.version)
    this.config.server = server
    this.persist()
    this.lastProbe = 0
    this.probeKey = ''
    this.result = undefined
    this.failure = ''
    this.log('本机', 'log', '目标已切换至 ' + server.host + ':' + server.port)
  }
  get(id: string) {
    const s = this.slots.get(id)
    if (!s) throw Error('找不到假人')
    return s
  }
  upsert(input: unknown, id?: string) {
    const p = profileSchema.parse(input),
      old = id ? this.get(id) : undefined
    if (old?.desired || old?.child) throw Error('请先停止此假人')
    if (!old && this.slots.size >= limit) throw Error('最多 ' + limit + ' 个假人')
    if (this.config.bots.some((x) => x.id !== id && x.name.toLowerCase() === p.name.toLowerCase()))
      throw Error('名称重复')
    const profile = { id: old?.profile.id ?? randomUUID(), ...p }
    if (old && old.profile.auth !== p.auth) forget(profile.id)
    this.slots.set(profile.id, new Slot(profile))
    this.config.bots = [...this.slots.values()].map((s) => s.profile)
    this.persist()
    return profile
  }
  remove(id: string, onlyCache = false) {
    const s = this.get(id)
    if (s.desired || s.child) throw Error('请先停止此假人')
    forget(id)
    if (!onlyCache) {
      this.slots.delete(id)
      this.config.bots = this.config.bots.filter((p) => p.id !== id)
      this.persist()
    }
  }
  start(s: Slot, delay = 0) {
    if (s.child || s.desired) return
    s.desired = true
    const epoch = ++s.epoch
    const now = Date.now()
    s.next = Math.max(now + delay, this.nextStart)
    if (!delay) this.nextStart = s.next + 1800
    s.phase = delay ? 'retry' : 'queued'
    if (!delay) {
      s.reason = ''
      s.attempt = 0
    }
    s.timer = setTimeout(() => {
      if (epoch !== s.epoch) return
      if (delay && this.nextStart > Date.now()) {
        s.desired = false
        this.start(s, this.nextStart - Date.now() + 100)
        return
      }
      if (delay) this.nextStart = Date.now() + 1800
      this.launch(s, epoch).catch((e) => {
        if (epoch === s.epoch) this.ended(s, message(e), !/协议|版本/.test(message(e)))
      })
    }, s.next - now)
  }
  private async launch(s: Slot, epoch: number) {
    s.phase = 'checking'
    const server = this.config.server
    const probe = await this.probe().catch((e) => {
      if (server.version === 'auto') throw e
    })
    if (s.epoch !== epoch) return
    const match = choose(server.version, probe?.protocol)
    s.phase = 'connecting'
    s.reason = ''
    s.next = 0
    this.log(s.profile.name, 'log', '正在连接 ' + match.version + (match.experimental ? ' · 实验适配' : ''))
    const child = (s.child = fork(join(__dirname, 'worker.js'), [], {
      silent: true,
      env: { ...process.env, DEBUG: '', NODE_DEBUG: '' },
    }))
    child.stdout?.resume()
    child.stderr?.resume()
    let reason = '',
      retry = true
    child.on('error', (e) => {
      reason = message(e)
      retry = false
    })
    child.on('message', (m: any) => {
      if (s.epoch !== epoch) return
      switch (m.type) {
        case 'log':
          this.log(s.profile.name, 'log', m.text)
          break
        case 'code':
          s.phase = 'auth'
          s.code = { code: m.code, expires: m.expires }
          break
        case 'ready':
          s.phase = 'online'
          s.code = undefined
          s.since = Date.now()
          this.log(s.profile.name, 'log', '已进服 · ' + m.name)
          break
        case 'end':
          reason = m.reason
          retry = m.retry
          break
        case 'event':
          this.log(s.profile.name, m.kind, m.text)
          break
        case 'state':
          s.info = m.value
          break
        case 'progress':
          s.progress = m.n
          break
        case 'reply': {
          const p = s.pending.get(m.id)
          if (p) {
            clearTimeout(p.timer)
            s.pending.delete(m.id)
            if (m.error) p.reject(Error(m.error))
            else p.resolve(m.value)
          }
          break
        }
      }
    })
    child.once('close', (code) => {
      if (s.child !== child) return
      s.child = undefined
      this.ended(s, s.desired ? reason || '工作进程退出 ' + code : '手动停止', retry && !!reason)
    })
    child.send({ type: 'start', profile: s.profile, server: { ...server, version: match.version } })
  }
  private ended(s: Slot, reason: string, retry: boolean) {
    if (s.since && Date.now() - s.since > 60000) s.attempt = 0
    s.info = undefined
    s.since = 0
    s.code = undefined
    s.progress = 0
    s.next = 0
    for (const p of s.pending.values()) {
      clearTimeout(p.timer)
      p.reject(Error(reason))
    }
    s.pending.clear()
    const wanted = s.desired
    s.desired = false
    s.phase = wanted ? 'error' : 'offline'
    s.reason = wanted ? reason : ''
    this.log(s.profile.name, 'log', reason)
    if (wanted && retry && s.profile.reconnect && s.attempt < 8) this.start(s, backoff(s.attempt++))
  }
  stop(s: Slot) {
    s.desired = false
    s.epoch++
    clearTimeout(s.timer)
    s.next = 0
    s.code = undefined
    const child = s.child
    if (child) {
      s.phase = 'stopping'
      if (child.connected) child.send({ type: 'stop' }, () => {})
      setTimeout(() => {
        if (s.child === child) child.kill()
      }, 1800).unref()
    } else {
      s.phase = 'offline'
      s.reason = ''
    }
  }
  select(input: unknown) {
    const ids = z.array(z.uuid()).min(1).max(limit).parse(input)
    return [...new Set(ids)].map((id) => this.get(id))
  }
  async batch(input: unknown, request: unknown) {
    const targets = this.select(input),
      cmd = action.parse(request)
    const results = await Promise.all(
      targets.map(async (s) => {
        try {
          return { name: s.profile.name, ok: true, detail: await s.send('action', cmd) }
        } catch (e) {
          return { name: s.profile.name, ok: false, detail: message(e) }
        }
      }),
    )
    if (cmd.op !== 'control') for (const r of results) this.log(r.name, 'log', cmd.op + ' · ' + r.detail)
    return results
  }
  setPlan(input: unknown) {
    this.config.plan = planSchema.parse(input)
    this.persist()
  }
  run(input: unknown, script: unknown) {
    const targets = this.select(input),
      plan = planSchema.parse(script)
    if (this.runs.size) throw Error('已有测试正在执行')
    if (targets.some((s) => s.phase !== 'online' || s.info?.busy)) throw Error('所选假人须全部在线且空闲')
    this.setPlan(plan)
    const id = randomUUID(),
      start = new Date().toISOString(),
      server = { ...this.config.server }
    this.runs.add(id)
    this.log('测试', 'log', '开始 ' + plan.name + ' · ' + targets.length + ' 个假人')
    Promise.all(
      targets.map(async (s) => {
        const name = s.profile.name,
          version = s.info?.version
        try {
          const result: RunResult = await s.send('run', plan)
          return { name, version, ...result }
        } catch (e) {
          return { name, version, ok: false, error: message(e), steps: [] }
        } finally {
          s.progress = 0
        }
      }),
    )
      .then((results) => {
        const ok = results.every((r) => r.ok)
        const report = { id, start, end: new Date().toISOString(), server, plan, ok, results }
        save(join(reports, id + '.json'), JSON.stringify(report, null, 2))
        this.log('测试', 'log', plan.name + (ok ? ' · 全部通过' : ' · 有失败，请查看报告'))
      })
      .catch((e) => this.log('测试', 'log', '报告写入失败 ' + message(e)))
      .finally(() => this.runs.delete(id))
    return id
  }
  report(id: string) {
    return JSON.parse(readFileSync(join(reports, z.uuid().parse(id) + '.json'), 'utf8'))
  }
  history() {
    return readdirSync(reports)
      .filter((f) => /^[0-9a-f-]{36}\.json$/.test(f))
      .map((f) => {
        const { id, start, plan, ok, results } = this.report(f.slice(0, -5))
        return { id, start, name: plan.name, ok, count: results.length }
      })
      .sort((a, b) => b.start.localeCompare(a.start))
      .slice(0, 60)
  }
}
