import { createConnection } from 'node:net'

function varint(v: number) {
  const bytes: number[] = []
  do {
    const part = v & 127
    v >>>= 7
    bytes.push(part | (v ? 128 : 0))
  } while (v)
  return Buffer.from(bytes)
}

function read(buf: Buffer, i: number) {
  let n = 0
  for (let shift = 0; shift < 35; shift += 7) {
    if (i >= buf.length) return
    const byte = buf[i++]
    n |= (byte & 127) << shift
    if (byte < 128) return { n, i }
  }
  throw Error('无效的 VarInt')
}

export interface Status {
  version: string
  protocol: number
  ms: number
  online?: number
  max?: number
}
export function status(host: string, port: number, advertised = -1): Promise<Status> {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const socket = createConnection({ host, port })
    const timer = setTimeout(() => socket.destroy(Error('状态查询超时')), 7000)
    socket.once('error', reject)
    socket.once('close', () => {
      clearTimeout(timer)
      reject(Error('状态连接已关闭'))
    })
    socket.once('connect', () => {
      const name = Buffer.from(host)
      const packet = Buffer.concat([
        varint(0),
        varint(advertised),
        varint(name.length),
        name,
        Buffer.from([port >> 8, port & 255, 1]),
      ])
      socket.write(Buffer.concat([varint(packet.length), packet, Buffer.from([1, 0])]))
    })
    let buf = Buffer.alloc(0)
    socket.on('data', (chunk) => {
      try {
        buf = Buffer.concat([buf, chunk])
        const len = read(buf, 0)
        if (!len) return
        if (len.n < 2 || len.n > 524288) throw Error('状态包长度异常')
        if (buf.length < len.n + len.i) return
        const size = read(buf, len.i + 1)
        if (buf[len.i] !== 0 || !size || size.i + size.n !== len.i + len.n) throw Error('状态包格式异常')
        const s = JSON.parse(buf.toString('utf8', size.i, size.i + size.n))
        if (!Number.isInteger(s.version?.protocol)) throw Error('缺少 Java 协议号')
        resolve({
          version: String(s.version.name).slice(0, 96),
          protocol: s.version.protocol,
          ms: Date.now() - start,
          online: s.players?.online,
          max: s.players?.max,
        })
        socket.destroy()
      } catch (e) {
        reject(e)
        socket.destroy()
      }
    })
  })
}
