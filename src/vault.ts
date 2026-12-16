import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  readdirSync,
  unlinkSync,
} from 'node:fs'
import type { CacheFactory } from 'prismarine-auth'

export const dataDir = process.env.PAPERDECK_DATA || join(__dirname, '../data')
export function save(path: string, text: string) {
  writeFileSync(path + '.tmp', text, { mode: 0o600 })
  renameSync(path + '.tmp', path)
}
function dpapi(input: Buffer, mode: 'Protect' | 'Unprotect') {
  if (process.platform !== 'win32') throw Error('正版令牌缓存需要 Windows DPAPI')
  const program = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    '$inBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())',
    '$outBytes=[Security.Cryptography.ProtectedData]::' +
      mode +
      '($inBytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::Write([Convert]::ToBase64String($outBytes))',
  ].join('\n')
  const exe = join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32/WindowsPowerShell/v1.0/powershell.exe',
  )
  const result = spawnSync(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', program], {
    windowsHide: true,
    timeout: 15000,
    encoding: 'utf8',
    input: input.toString('base64'),
  })
  if (result.status !== 0 || !result.stdout) throw Error('Windows DPAPI 加解密失败，拒绝使用明文缓存')
  return Buffer.from(result.stdout, 'base64')
}
const dir = join(dataDir, 'vault')
export function cacheFor(id: string): CacheFactory {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('配置 ID 错误')
  mkdirSync(dir, { recursive: true })
  return ({ cacheName }) => {
    if (!/^[a-z0-9]+$/i.test(cacheName)) throw Error('缓存名错误')
    const file = join(dir, id + '-' + cacheName + '.dpapi')
    let data: Record<string, unknown> | undefined
    return {
      async getCached() {
        if (!data)
          data = existsSync(file)
            ? JSON.parse(dpapi(Buffer.from(readFileSync(file, 'utf8'), 'base64'), 'Unprotect').toString())
            : {}
        return data
      },
      async setCached(next) {
        save(file, dpapi(Buffer.from(JSON.stringify(next)), 'Protect').toString('base64'))
        data = next
      },
      async setCachedPartial(next) {
        await this.setCached({ ...(await this.getCached()), ...next })
      },
      async reset() {
        await this.setCached({})
      },
    }
  }
}
export function forget(id: string) {
  if (existsSync(dir))
    for (const f of readdirSync(dir))
      if (f.startsWith(id + '-') && /\.dpapi(\.tmp)?$/.test(f)) unlinkSync(join(dir, f))
}
