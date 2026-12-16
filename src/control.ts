import type { Bot } from 'mineflayer'
import { Vec3 } from 'vec3'
import { goals, Movements } from 'mineflayer-pathfinder'
import { setTimeout as sleep } from 'node:timers/promises'
import { keys, Action, Plan, Notice, RunResult, message } from './model'

const faces = {
  up: [0, 1, 0],
  down: [0, -1, 0],
  north: [0, 0, -1],
  south: [0, 0, 1],
  west: [-1, 0, 0],
  east: [1, 0, 0],
} as const
function direction(face: keyof typeof faces) {
  const [x, y, z] = faces[face]
  return new Vec3(x, y, z)
}
const faceList = ['down', 'up', 'north', 'south', 'west', 'east'] as const
const radians = Math.PI / 180
const round = (n: number) => Math.round(n * 100) / 100
export function readable(v: any): string {
  if (v == null) return ''
  if (typeof v === 'string') {
    if (/^[[{"]/.test(v)) {
      try {
        return readable(JSON.parse(v))
      } catch {}
    }
    return v
  }
  if (Array.isArray(v)) return v.map(readable).join('')
  if (typeof v === 'object') {
    if (v.type && v.value !== undefined) return readable(v.value)
    if (v.text !== undefined || v.extra || v.translate)
      return readable(v.text ?? v.translate) + readable(v.with) + readable(v.extra)
    return v.toString?.() !== '[object Object]' ? String(v) : JSON.stringify(v)
  }
  return String(v)
}
function slotValue(it: any) {
  return it ? { name: it.name, count: it.count, label: it.displayName, slot: it.slot } : null
}
async function bounded<T>(job: Promise<T>, ms: number, signal: AbortSignal) {
  let timer: NodeJS.Timeout
  let cancel: () => void
  const stop = new Promise<never>((_, reject) => {
    cancel = () => reject(Error('操作已取消'))
    timer = setTimeout(() => reject(Error('操作超时 ' + ms + ' ms')), ms)
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
  })
  try {
    return await Promise.race([job, stop])
  } finally {
    clearTimeout(timer!)
    signal.removeEventListener('abort', cancel!)
  }
}
export class Controller {
  events: Notice[] = []
  seq = 0
  busy = false
  private abort?: AbortController
  private releaseTimer?: NodeJS.Timeout
  private nextText = 0
  private nextOp = 0
  private nextControl = 0
  private nextView = 0
  private lastFrame?: ReturnType<Controller['frame']>
  constructor(
    readonly bot: Bot,
    readonly notify: (entry: Notice) => void,
  ) {
    const b = bot
    const emit = (kind: string, v: unknown) => {
      const text = readable(v).replace(/§./g, '').slice(0, 1000)
      const entry = { kind, text, seq: ++this.seq }
      this.events.push(entry)
      if (this.events.length > 300) this.events.shift()
      this.notify(entry)
    }
    b.on('messagestr', (s, pos) => {
      if (pos !== 'game_info') emit('chat', s)
    })
    b.on('actionBar', (m) => emit('actionBar', m.toString()))
    b.on('windowOpen', (w) => emit('window', w.title))
    b._client.on('action_bar', (p) => emit('actionBar', p.text))
    if (b.supportFeature('titleUsesNewPackets')) {
      b._client.on('set_title_text', (p) => emit('title', p.text))
      b._client.on('set_title_subtitle', (p) => emit('subtitle', p.text))
    } else b.on('title', (str, kind) => emit(kind, str))
    const movement = new Movements(b)
    movement.canDig = false
    movement.allow1by1towers = false
    movement.canOpenDoors = false
    movement.scafoldingBlocks = []
    b.pathfinder.setMovements(movement)
    b.pathfinder.thinkTimeout = 3500
  }
  state() {
    const b = this.bot,
      e = b.entity,
      p = e.position
    return {
      health: b.health,
      food: b.food,
      mode: b.game.gameMode,
      dimension: b.game.dimension,
      x: round(p.x),
      y: round(p.y),
      z: round(p.z),
      onGround: e.onGround,
      level: b.experience.level,
      held: b.heldItem?.name ?? '',
      window: b.currentWindow ? readable(b.currentWindow.title) : '',
      effect: Object.keys(e.effects || {})
        .map((i) => b.registry.effects[Number(i)]?.name || i)
        .sort()
        .join(','),
    }
  }
  snapshot() {
    const b = this.bot,
      e = b.entity,
      w = b.currentWindow ?? b.inventory
    return {
      ...this.state(),
      username: b.username,
      version: b.version,
      ping: b.players[b.username]?.ping ?? null,
      yaw: round(e.yaw / radians),
      pitch: round(e.pitch / radians),
      eye: (e as typeof e & { eyeHeight?: number }).eyeHeight || 1.62,
      hotbar: b.quickBarSlot + 1,
      slots: w.slots.map(slotValue),
      start: w.inventoryStart,
      cursor: slotValue(w.selectedItem),
      windowId: b.currentWindow?.id ?? null,
      entities: Object.values(b.entities)
        .filter((x) => x !== e && x.isValid && x.position.distanceTo(e.position) < 28)
        .sort((a, c) => a.position.distanceTo(e.position) - c.position.distanceTo(e.position))
        .slice(0, 60)
        .map((x) => ({
          id: x.id,
          name: x.username || x.name || x.type,
          kind: x.type,
          x: round(x.position.x),
          y: round(x.position.y),
          z: round(x.position.z),
          height: x.height,
          width: x.width,
          d: round(x.position.distanceTo(e.position)),
        })),
      navigating: !!b.pathfinder.goal,
      busy: this.busy,
    }
  }
  // A compact local block volume. Each cell is an unsigned LE palette index.
  private frame() {
    const b = this.bot,
      origin = b.entity.position.floored().offset(-20, -10, -20)
    const dims = [41, 25, 41],
      buf = Buffer.alloc(2 * dims[0] * dims[1] * dims[2])
    const palette = ['air', 'unknown'],
      types = new Map<number, number>()
    const p = origin.clone()
    let i = 0
    for (let y = 0; y < dims[1]; y++)
      for (let z = 0; z < dims[2]; z++)
        for (let x = 0; x < dims[0]; x++) {
          p.set(origin.x + x, origin.y + y, origin.z + z)
          const id = b.world.getColumnAt(p) ? b.world.getBlockType(p) : -1
          let value = types.get(id)
          if (value === undefined) {
            const name = b.registry.blocks[id]?.name
            value = !name
              ? 1
              : /^(air|cave_air|void_air|barrier|light|structure_void)$/.test(name)
                ? 0
                : palette.push(name) - 1
            types.set(id, value)
          }
          buf.writeUInt16LE(value, i)
          i += 2
        }
    return { origin: origin.toArray(), dims, palette, grid: buf.toString('base64') }
  }
  view() {
    if (this.lastFrame && Date.now() < this.nextView) return this.lastFrame
    this.nextView = Date.now() + 650
    return (this.lastFrame = this.frame())
  }
  halt(cancel = true) {
    if (cancel) this.abort?.abort()
    clearTimeout(this.releaseTimer)
    const b = this.bot
    b.pathfinder.setGoal(null)
    b.clearControlStates()
    if (b.targetDigBlock) b.stopDigging()
    if (b.usingHeldItem) b.deactivateItem()
  }
  private entity(target: string, player = false) {
    const b = this.bot
    const e = b.nearestEntity(
      (e) =>
        e !== b.entity &&
        e.isValid &&
        (player
          ? e.username === target
          : target === '#' + e.id ||
            e.username === target ||
            e.name === target ||
            readable(e.displayName) === target ||
            (e as any).customName?.toString() === target),
    )
    if (!e) throw Error('附近找不到目标 ' + target)
    if (!player && b.entity.position.distanceTo(e.position) > 3.5) throw Error('实体超出交互距离')
    return e
  }
  private setKeys(list: readonly string[]) {
    for (const k of keys) this.bot.setControlState(k, list.includes(k))
  }
  private async execute(a: Action, signal: AbortSignal): Promise<string> {
    const b = this.bot,
      e = b.entity
    switch (a.op) {
      case 'halt':
        this.halt(false)
        return '已停止动作'
      case 'control':
        if (b.pathfinder.goal) b.pathfinder.setGoal(null)
        this.setKeys(a.keys)
        clearTimeout(this.releaseTimer)
        this.releaseTimer = setTimeout(() => b.clearControlStates(), 900)
        if (a.dx || a.dy)
          await b.look(
            e.yaw - a.dx * radians,
            Math.max(-1.57, Math.min(1.57, e.pitch - a.dy * radians)),
            true,
          )
        return '已更新'
      case 'move':
        this.halt(false)
        this.setKeys(a.keys)
        try {
          await sleep(a.ms, undefined, { signal })
        } finally {
          b.clearControlStates()
        }
        return '按键 ' + a.keys.join('+') + ' ' + a.ms + ' ms'
      case 'look':
        await b.look(a.yaw * radians, a.pitch * radians, true)
        return '已转向'
      case 'goto': {
        this.halt(false)
        const dest = new Vec3(a.x, a.y, a.z).floored()
        const goal = new goals.GoalNear(dest.x, dest.y, dest.z, a.range)
        await b.pathfinder.goto(goal)
        if (!goal.isEnd(e.position.floored() as any)) throw Error('寻路结束但未到达目标')
        return '到达 ' + e.position.floored().toString()
      }
      case 'follow':
        this.halt(false)
        b.pathfinder.setGoal(new goals.GoalFollow(this.entity(a.target, true), a.range), true)
        return '已设置跟随 ' + a.target
      case 'entity':
      case 'attack': {
        const x = this.entity(a.target)
        if (a.op === 'attack') {
          await b.lookAt(x.position.offset(0, x.height * 0.6, 0), true)
          signal.throwIfAborted()
          b.attack(x)
        } else await b.activateEntityAt(x, x.position.offset(0, x.height * 0.5, 0))
        return '已发送实体交互 #' + x.id
      }
      case 'left':
      case 'right': {
        const left = a.op === 'left'
        const target = b.entityAtCursor(3.2)
        if (target) {
          if (left) b.attack(target)
          else await b.activateEntity(target)
          return '实体 #' + target.id
        }
        const cos = Math.cos(e.pitch)
        const block = b.world.raycast(
          e.position.offset(0, (e as typeof e & { eyeHeight?: number }).eyeHeight || 1.62, 0),
          new Vec3(-Math.sin(e.yaw) * cos, Math.sin(e.pitch), -Math.cos(e.yaw) * cos),
          4.5,
        ) as unknown as (NonNullable<ReturnType<Bot['blockAt']>> & { face: number }) | null
        if (block) {
          if (left) {
            if (!b.canDigBlock(block)) throw Error('无法挖掘')
            await b.dig(block, true)
          } else await b.activateBlock(block, direction(faceList[block.face] ?? 'up'))
          return block.name
        }
        if (left) b.swingArm('right')
        else {
          if (!b.heldItem) throw Error('准星无目标且主手为空')
          b.activateItem()
        }
        return '已发送空手挥动或使用物品'
      }
      case 'dig':
      case 'place':
      case 'block':
      case 'open': {
        const p = new Vec3(a.x, a.y, a.z).floored(),
          block = b.blockAt(p)
        if (
          !block ||
          block.name === 'air' ||
          p
            .offset(0.5, 0.5, 0.5)
            .distanceTo(
              e.position.offset(0, (e as typeof e & { eyeHeight?: number }).eyeHeight || 1.62, 0),
            ) > 5
        )
          throw Error('方块为空、未加载或超出交互距离')
        const f = direction(a.face)
        if (a.op === 'dig') {
          if (!b.canDigBlock(block)) throw Error('无法挖掘')
          await b.dig(block, true)
        } else if (a.op === 'place') {
          if (!b.heldItem) throw Error('需要先手持方块')
          await b.placeBlock(block, f)
        } else {
          if (a.op === 'open' && b.currentWindow) throw Error('请先关闭当前容器')
          await b.activateBlock(block, f)
          if (a.op === 'open') while (!b.currentWindow) await sleep(50, undefined, { signal })
        }
        return '方块 ' + block.name + ' ' + p.toString()
      }
      case 'use':
        if (!b.heldItem) throw Error('主手为空')
        b.activateItem()
        if (a.ms) {
          await sleep(a.ms, undefined, { signal })
          if (b.usingHeldItem) b.deactivateItem()
        }
        return '已使用'
      case 'release':
        if (b.usingHeldItem) b.deactivateItem()
        return '已松开'
      case 'hotbar':
        b.setQuickBarSlot(a.index - 1)
        return '快捷栏 ' + a.index
      case 'equip': {
        const it = b.inventory.items().find((x) => x.name === a.item)
        if (!it) throw Error('背包中没有 ' + a.item)
        await b.equip(it, a.destination)
        return '已装备 ' + a.item
      }
      case 'click': {
        const w = b.currentWindow ?? b.inventory
        if (a.slot >= w.slots.length) throw Error('槽位越界')
        await b.clickWindow(a.slot, a.button === 'right' ? 1 : 0, a.button === 'shift' ? 1 : 0)
        return '点击槽位 ' + a.slot
      }
      case 'deposit':
      case 'withdraw': {
        const w = b.currentWindow
        if (!w) throw Error('请先打开容器')
        const deposit = a.op === 'deposit'
        const [from, end, to, stop] = deposit
          ? [w.inventoryStart, w.inventoryEnd, 0, w.inventoryStart]
          : [0, w.inventoryStart, w.inventoryStart, w.inventoryEnd]
        const items = w.slots.slice(from, end).filter((i) => i?.name === a.item)
        if (!items[0] || items.reduce((s, i) => s + (i?.count ?? 0), 0) < a.count)
          throw Error('来源物品不足')
        await b.transfer({
          window: w,
          itemType: items[0].type,
          metadata: null,
          count: a.count,
          sourceStart: from,
          sourceEnd: end,
          destStart: to,
          destEnd: stop,
        })
        return '已请求转移 ' + a.item + ' × ' + a.count
      }
      case 'close':
        if (!b.currentWindow) throw Error('未打开容器')
        await b.closeWindow(b.currentWindow)
        return '已关闭容器'
      case 'chat':
      case 'command':
        if (a.text.length > (b.supportFeature('lessCharsInChat') ? 100 : 240)) throw Error('消息超长')
        b.chat(a.text)
        return '已提交消息，需用断言检查服务器结果'
    }
  }
  private async dispatch(a: Action, ac: AbortController, script = false) {
    const text = a.op === 'chat' || a.op === 'command'
    const due = a.op === 'control' ? this.nextControl : Math.max(this.nextOp, text ? this.nextText : 0)
    if (due > Date.now() && a.op !== 'halt') {
      if (!script) throw Error('操作太快，请稍后再试')
      await sleep(due - Date.now(), undefined, { signal: ac.signal })
    }
    if (text) this.nextText = Date.now() + 1200
    if (a.op === 'control') this.nextControl = Date.now() + 40
    else this.nextOp = Date.now() + 200
    const timeout = a.op === 'goto' ? a.timeout : a.op === 'open' ? 6000 : 30000
    ac.signal.throwIfAborted()
    return bounded(this.execute(a, ac.signal), timeout, ac.signal)
  }
  async manual(a: Action) {
    if (a.op === 'halt') {
      this.halt()
      return '已停止'
    }
    if (this.busy) throw Error('正在执行动作或测试，可先停止')
    this.busy = true
    const ac = (this.abort = new AbortController())
    try {
      return await this.dispatch(a, ac)
    } catch (e) {
      if (!message(e).startsWith('操作太快')) this.halt()
      throw e
    } finally {
      this.busy = false
      this.abort = undefined
    }
  }
  private items() {
    const w = this.bot.currentWindow ?? this.bot.inventory
    const counts: Record<string, number> = Object.create(null)
    for (const it of w.slots.slice(w.inventoryStart, w.inventoryEnd))
      if (it) counts[it.name] = (counts[it.name] ?? 0) + it.count
    return counts
  }
  async run(plan: Plan, progress: (step: number) => void): Promise<RunResult> {
    if (this.busy) throw Error('假人忙碌')
    this.halt()
    this.busy = true
    const result: RunResult = { ok: false, steps: [] }
    const ac = (this.abort = new AbortController()),
      signal = ac.signal
    const timer = setTimeout(() => ac.abort(), 300000)
    let baseline = this.state(),
      stock = this.items(),
      cursor = this.seq
    const consumed = new Set<number>()
    try {
      for (const [i, s] of plan.steps.entries()) {
        const start = Date.now(),
          row = { n: i + 1, op: s.op, ms: 0, ok: false, detail: '' }
        progress(i + 1)
        try {
          signal.throwIfAborted()
          if (s.op === 'wait') await sleep(s.ms, undefined, { signal })
          else if (s.op === 'expect') {
            while (true) {
              const hit = this.events.find(
                (e) =>
                  e.seq > cursor &&
                  !consumed.has(e.seq) &&
                  e.kind === s.event &&
                  e.text.includes(s.contains),
              )
              if (hit) {
                row.detail = hit.kind + ' · ' + hit.text
                consumed.add(hit.seq)
                break
              }
              if (Date.now() - start >= s.timeout)
                throw Error('等待 ' + s.event + ' 超时，未收到「' + s.contains + '」')
              await sleep(50, undefined, { signal })
            }
          } else if (s.op === 'state' || s.op === 'item') {
            const prev = s.op === 'item' ? (stock[s.item] ?? 0) : baseline[s.field]
            const target = s.op === 'item' ? s.count : s.value
            while (true) {
              const current = s.op === 'item' ? (this.items()[s.item] ?? 0) : this.state()[s.field]
              const ok =
                s.compare === 'changed'
                  ? current !== prev
                  : s.compare === 'eq'
                    ? current === target
                    : typeof current === 'number' &&
                      typeof target === 'number' &&
                      (s.compare === 'gte' ? current >= target : current <= target)
              row.detail =
                (s.op === 'item' ? s.item : s.field) +
                ' = ' +
                String(current) +
                ' · ' +
                s.compare +
                ' ' +
                String(s.compare === 'changed' ? prev : target)
              if (ok) break
              if (Date.now() - start >= s.timeout) throw Error('断言超时 ' + row.detail)
              await sleep(80, undefined, { signal })
            }
          } else {
            baseline = this.state()
            stock = this.items()
            cursor = this.seq
            row.detail = await this.dispatch(s, ac, true)
          }
          row.ok = true
        } catch (e) {
          row.detail = signal.aborted ? '测试已取消或超时' : message(e)
          result.error = row.detail
          return result
        } finally {
          row.ms = Date.now() - start
          result.steps.push(row)
        }
      }
      result.ok = true
      return result
    } finally {
      clearTimeout(timer)
      this.halt()
      this.busy = false
      this.abort = undefined
    }
  }
}
