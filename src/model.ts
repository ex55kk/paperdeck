import { z } from 'zod'
import { isIP } from 'node:net'
export const limit = 6
export const serverSchema = z.strictObject({
  host: z
    .string()
    .trim()
    .min(1)
    .max(253)
    .refine(
      (h) => !!isIP(h) || h.split('.').every((s) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(s)),
      '请输入域名或 IP，不含端口',
    ),
  port: z.int().min(1).max(65535),
  version: z.string().max(16),
})
export const profileSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_]{3,16}$/, '名称限 3–16 位英文字母、数字或下划线'),
  auth: z.enum(['offline', 'microsoft']),
  reconnect: z.boolean(),
})
export const savedProfile = profileSchema.extend({ id: z.uuid() })
export type Profile = z.infer<typeof savedProfile>
export type Server = z.infer<typeof serverSchema>
export const keys = ['forward', 'back', 'left', 'right', 'jump', 'sprint', 'sneak'] as const
const key = z.enum(keys)
const number = z.number().finite()
const point = {
  x: number.min(-29999984).max(29999984),
  y: number.min(-2048).max(2048),
  z: number.min(-29999984).max(29999984),
}
const face = z.enum(['up', 'down', 'north', 'south', 'west', 'east']).default('up')
const label = z.string().trim().min(1).max(100)
const slot = z.int().min(0).max(511)
const line = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[^\r\n\0]+$/)
const timeout = z.int().min(100).max(60000)
const item = z.string().regex(/^[a-z0-9_]{1,80}$/)
const simple = z.strictObject({ op: z.enum(['halt', 'left', 'right', 'release', 'close']) })
export const action = z.discriminatedUnion('op', [
  simple,
  z.strictObject({
    op: z.literal('control'),
    keys: z.array(key).max(7),
    dx: number.min(-180).max(180).default(0),
    dy: number.min(-180).max(180).default(0),
  }),
  z.strictObject({
    op: z.literal('move'),
    keys: z.array(key).min(1).max(7),
    ms: z.int().min(50).max(15000),
  }),
  z.strictObject({ op: z.literal('look'), yaw: number.min(-360).max(360), pitch: number.min(-90).max(90) }),
  z.strictObject({
    op: z.literal('goto'),
    ...point,
    range: z.int().min(0).max(10).default(1),
    timeout: timeout.default(30000),
  }),
  z.strictObject({ op: z.literal('follow'), target: label, range: z.int().min(1).max(12).default(2) }),
  z.strictObject({ op: z.enum(['attack', 'entity']), target: label }),
  z.strictObject({ op: z.enum(['dig', 'place', 'block', 'open']), ...point, face }),
  z.strictObject({ op: z.literal('use'), ms: z.int().min(0).max(10000).default(0) }),
  z.strictObject({ op: z.literal('hotbar'), index: z.int().min(1).max(9) }),
  z.strictObject({
    op: z.literal('equip'),
    item,
    destination: z.enum(['hand', 'off-hand', 'head', 'torso', 'legs', 'feet']).default('hand'),
  }),
  z.strictObject({
    op: z.literal('click'),
    slot,
    button: z.enum(['left', 'right', 'shift']).default('left'),
  }),
  z.strictObject({ op: z.enum(['deposit', 'withdraw']), item, count: z.int().min(1).max(64) }),
  z.strictObject({
    op: z.literal('chat'),
    text: line.refine((s) => !s.startsWith('/'), '使用 command 发送指令'),
  }),
  z.strictObject({
    op: z.literal('command'),
    text: line.refine((s) => /^\/[^/\s]/.test(s), '指令必须以 / 开头'),
  }),
])
export const step = z.union([
  action,
  z.discriminatedUnion('op', [
    z.strictObject({ op: z.literal('wait'), ms: z.int().min(50).max(60000) }),
    z.strictObject({
      op: z.literal('expect'),
      event: z.enum(['chat', 'title', 'subtitle', 'actionBar', 'window']),
      contains: label,
      timeout: timeout.default(5000),
    }),
    z.strictObject({
      op: z.literal('state'),
      field: z.enum([
        'health',
        'food',
        'mode',
        'x',
        'y',
        'z',
        'level',
        'held',
        'dimension',
        'window',
        'onGround',
        'effect',
      ]),
      compare: z.enum(['eq', 'gte', 'lte', 'changed']).default('eq'),
      value: z.union([number, label, z.boolean()]).optional(),
      timeout: timeout.default(5000),
    }),
    z.strictObject({
      op: z.literal('item'),
      item,
      compare: z.enum(['eq', 'gte', 'lte', 'changed']).default('gte'),
      count: z.int().min(0).max(100000).default(1),
      timeout: timeout.default(5000),
    }),
  ]),
])
export const planSchema = z
  .strictObject({ name: label, steps: z.array(step).min(1).max(80) })
  .superRefine(({ steps }, ctx) =>
    steps.forEach((s, i) => {
      const fail = (message: string) => ctx.addIssue({ code: 'custom', message, path: ['steps', i] })
      if (s.op === 'control') fail('脚本中请使用 move')
      if (s.op === 'state' && s.compare !== 'changed' && s.value === undefined) fail('缺少 value')
      if (s.op === 'state' && ['gte', 'lte'].includes(s.compare) && typeof s.value !== 'number')
        fail('数值比较需要数字')
    }),
  )
export type Action = z.infer<typeof action>
export type Plan = z.infer<typeof planSchema>
export const sample: Plan = {
  name: '进服状态检查',
  steps: [
    { op: 'state', field: 'health', compare: 'gte', value: 1, timeout: 5000 },
    { op: 'wait', ms: 500 },
    { op: 'state', field: 'food', compare: 'gte', value: 0, timeout: 3000 },
  ],
}
export const configSchema = z.strictObject({
  server: serverSchema,
  bots: z.array(savedProfile).max(limit),
  plan: planSchema,
})
export const initial = {
  server: { host: '127.0.0.1', port: 25565, version: 'auto' },
  bots: [] as Profile[],
  plan: sample,
}
export function message(e: unknown) {
  if (e instanceof z.ZodError)
    return e.issues
      .slice(0, 2)
      .map((i) => i.path.join('.') + ' ' + i.message)
      .join(' / ')
  return String(e instanceof Error ? e.message : e)
    .replace(/[\r\n]/g, ' ')
    .slice(0, 350)
}
export function backoff(attempt: number) {
  return Math.min(120000, 4000 * 2 ** Math.min(5, attempt)) + Math.floor(1000 * Math.random())
}
export type Notice = { seq: number; kind: string; text: string }
export type StepResult = { n: number; op: string; ms: number; ok: boolean; detail: string }
export type RunResult = { ok: boolean; steps: StepResult[]; error?: string }
