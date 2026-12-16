// Must run before Mineflayer loads its protocol ceiling or any plugin imports chunk.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const mfVersion = require('mineflayer/lib/version')
const protocolVersions: string[] = require('minecraft-protocol/src/version').supportedVersions
const data = require('minecraft-data')
export const upstream = {
  mineflayer: require('mineflayer/package.json').version,
  protocol: require('minecraft-protocol/package.json').version,
  data: require('minecraft-data/package.json').version,
  maxBot: mfVersion.latestSupportedVersion,
  maxProtocol: protocolVersions.at(-1),
  nativeData262: !!data('26.2'),
}
const target = '26.2'
if (upstream.mineflayer !== '4.39.1' || upstream.protocol !== '1.68.0' || upstream.data !== '3.120.0') {
  throw Error('协议依赖版本已变化，请使用 npm ci 还原锁定版本并复查适配层')
}
// PrismarineJS/minecraft-data #1219 @ 282f19b. Use its dataPaths inheritance.
const tables = require('minecraft-data/data').pc
const dir = join(__dirname, '../vendor', target)
const overlay: Record<string, unknown> = {}
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')))
  overlay[file.slice(0, -5)] = require(join(dir, file))
tables[target] = { ...tables['26.1'], ...overlay }
const reg = data(target)
if (
  reg.version.version !== 776 ||
  reg.version.dataVersion !== 4903 ||
  !reg.protocol ||
  !reg.blocksByName.stone ||
  !reg.itemsByName.diamond ||
  !reg.entitiesByName.player
)
  throw Error('26.2 数据不完整')

// The installed modern section codec already supports fluidCount since 26.1.
// Extend dispatch for 26.2 in this process only, keeping the full 26.2 registry.
const chunk = require('prismarine-chunk')
const modern = require('prismarine-chunk/src/pc/1.18/chunk')
require.cache[require.resolve('prismarine-chunk')]!.exports = Object.assign((arg: any) => {
  const registry = typeof arg === 'string' ? require('prismarine-registry')(arg) : arg
  return registry.version.type === 'pc' && registry.version.minecraftVersion === target
    ? modern(registry)
    : chunk(arg)
}, chunk)
for (const f of require('prismarine-physics/lib/features.json')) {
  if (f.versions.includes('26.1')) f.versions.push(target)
}
// Only the loader ceiling is raised. Do not add to upstream testedVersions.
mfVersion.latestSupportedVersion = target
export const versions: { version: string; protocol: number; experimental: boolean }[] = [
  ...mfVersion.testedVersions.filter((v: string) => protocolVersions.includes(v)),
  target,
].map((version) => ({ version, protocol: data(version).version.version, experimental: version === target }))

export function choose(manual: string, advertised?: number) {
  const selected = versions.find((v) =>
    manual === 'auto' ? v.protocol === advertised : v.version === manual,
  )
  if (!selected) throw Error('没有可用的协议实现：' + (manual === 'auto' ? advertised : manual))
  if (advertised !== undefined && selected.protocol !== advertised)
    throw Error('手动版本与服务器协议不符：' + selected.protocol + ' / ' + advertised)
  return selected
}
