// Loopback-only Java protocol peer. Explicit responses for integration tests, not a Paper server.
require('../dist/compat')
const mc = require('minecraft-protocol')
const { randomUUID } = require('node:crypto')
const { once } = require('node:events')
const { Vec3 } = require('vec3')
const version = '26.2'
const registry = require('prismarine-registry')(version)
const Chunk = require('prismarine-chunk')(registry)
const Item = require('prismarine-item')(registry)
const nbt = require('prismarine-nbt')
const slot = (n) => Item.toNotch(n ? new Item(registry.itemsByName.stone.id, n) : null)
exports.fixture = async function () {
  const errors = [],
    packets = [],
    clients = new Map()
  const server = mc.createServer({
    host: '127.0.0.1',
    port: 0,
    version,
    'online-mode': false,
    beforeLogin(client) {
      const write = client.write.bind(client)
      client.write = (name, data) =>
        write(name, name === 'success' ? { ...data, sessionId: randomUUID() } : data)
    },
    errorHandler(c, e) {
      errors.push(e.message)
      c.end('test error')
    },
  })
  const chunk = new Chunk({ minY: -64, worldHeight: 384 })
  for (let x = 0; x < 16; x++)
    for (let z = 0; z < 16; z++)
      chunk.setBlockStateId(new Vec3(x, 63, z), registry.blocksByName.grass_block.defaultState)
  chunk.setBlockStateId(new Vec3(8, 64, 6), registry.blocksByName.stone.defaultState)
  const chunkData = chunk.dump()
  server.on('playerJoin', (c) => {
    clients.set(c.username, c)
    c.on('end', () => clients.delete(c.username))
    c.on('packet', (data, meta) => {
      packets.push({ client: c.username, name: meta.name, data })
    })
    c.write('login', {
      ...registry.loginPacket,
      entityId: c.id + 1,
      enforcesSecureChat: false,
      onlineMode: false,
    })
    c.write('position', {
      teleportId: 1,
      x: 8.5,
      y: 64,
      z: 8.5,
      dx: 0,
      dy: 0,
      dz: 0,
      yaw: 180,
      pitch: 10,
      flags: 0,
    })
    c.write('map_chunk', {
      x: 0,
      z: 0,
      heightmaps: [],
      chunkData,
      blockEntities: [],
      skyLightMask: [],
      blockLightMask: [],
      emptySkyLightMask: [],
      emptyBlockLightMask: [],
      skyLight: [],
      blockLight: [],
    })
    c.write('update_health', { health: 20, food: 20, foodSaturation: 5 })
    c.write('held_item_slot', { slot: 0 })
    c.write('set_slot', { windowId: 0, stateId: 1, slot: 36, item: slot(4) })
    c.write('spawn_entity', {
      entityId: 99,
      objectUUID: randomUUID(),
      type: registry.entitiesByName.cow.id,
      x: 10,
      y: 64,
      z: 8,
      velocity: new Vec3(0, 0, 0),
      pitch: 0,
      yaw: 0,
      headPitch: 0,
      objectData: 0,
    })
    c.on('chat_command', ({ command }) => {
      if (command !== 'deck-test') return
      c.write('system_chat', { content: nbt.string('fixture-chat'), isActionBar: false })
      c.write('set_title_text', { text: nbt.comp({ text: nbt.string('fixture-title') }) })
      c.write('set_title_subtitle', { text: nbt.string('fixture-subtitle') })
      c.write('action_bar', { text: nbt.string('fixture-bar') })
      c.write('update_health', { health: 18, food: 17, foodSaturation: 3 })
      c.write('set_slot', { windowId: 0, stateId: 2, slot: 36, item: slot(7) })
    })
    c.on('block_place', (p) => {
      if (p.location.x !== 8 || p.location.z !== 6) return
      if (p.direction === 1) {
        c.write('open_window', { windowId: 1, inventoryType: 2, windowTitle: nbt.string('Test chest') })
        const items = Array.from({ length: 63 }, (_, i) => slot(i === 0 ? 2 : i === 54 ? 7 : 0))
        c.write('window_items', { windowId: 1, stateId: 3, items, carriedItem: slot(0) })
      } else {
        c.write('block_change', { location: p.location, type: registry.blocksByName.stone.defaultState })
        c.write('block_change', {
          location: { x: 8, y: 64, z: 7 },
          type: registry.blocksByName.stone.defaultState,
        })
      }
    })
    c.on('block_dig', (p) => {
      if (p.status === 2) c.write('block_change', { location: p.location, type: 0 })
    })
  })
  await once(server, 'listening')
  return { server, port: server.socketServer.address().port, errors, clients, packets }
}
