// Original isometric illustration for the disconnected state.
export function illustration() {
  let svg =
    '<svg viewBox="0 0 510 325" aria-hidden="true"><defs><pattern id="lines" patternUnits="userSpaceOnUse" width="64" height="32"><path d="M0 16 32 0 64 16 32 32Z" stroke="#5abb9b" fill="none" opacity=".14"/></pattern></defs><rect width="510" height="325" fill="url(#lines)"/><ellipse cx="267" cy="260" rx="142" ry="30" fill="#87cbbf" opacity=".26"/>'
  const cuboid = (x, y, w, h, c) => {
    const r = w / 2
    svg += '<g transform="translate(' + x + ' ' + y + ')" stroke-linejoin="round">'
    function face(path, color) {
      svg += '<path d="' + path + 'Z" fill="' + color + '" stroke="' + color + '" stroke-width=".55"/>'
    }
    face('M0 0l-' + w + ' -' + r + 'v' + h + 'l' + w + ' ' + r, c[1])
    face('M0 0l' + w + ' -' + r + 'v' + h + 'l-' + w + ' ' + r, c[2])
    face('M0 0l-' + w + ' -' + r + ' ' + w + ' -' + r + ' ' + w + ' ' + r, c[0])
    svg += '</g>'
  }
  const rock = ['#b5d0cd', '#739697', '#4b7077'],
    green = ['#7cdb96', '#37b483', '#22846f'],
    grass = ['#a3e794', '#51bf7c', '#269575'],
    water = ['#81e0ed', '#44b9ce', '#2395af'],
    pine = ['#35bd8c', '#10846a', '#0a6658'],
    cloud = ['#fff', '#f4fffd', '#e8faf9']
  for (const [x, y, s] of [
    [100, 75, 16],
    [396, 54, 20],
    [445, 154, 10],
    [63, 205, 8],
  ]) {
    cuboid(x, y, s, s * 0.55, cloud)
    cuboid(x + s, y + s * 0.5, s, s * 0.55, cloud)
    cuboid(x + s, y - s * 0.12, s * 0.64, s * 0.7, cloud)
  }
  for (let k = 0; k < 15; k++)
    for (let i = 0; i < 8; i++) {
      const j = k - i
      if (
        j < 0 ||
        j >= 8 ||
        (i === 0 && j < 2) ||
        (j === 0 && i > 5) ||
        (j === 7 && i > 5) ||
        (i === 7 && j > 5) ||
        (i < 1 && j > 5)
      )
        continue
      const x = 266 + (i - j) * 23,
        stream = i === 3 + (j > 3 ? 1 : 0),
        h = stream ? 0 : 1 + Number(j < 4 && i < 3) + Number(i > 4 && j < 5) + Number(i === 1 && j === 2)
      const y = 107 + k * 11.5 - h * 15
      cuboid(x, y + 10, 23, 14 + 15 * h + ((i * 17 + j * 3) % 18), rock)
      cuboid(x, y, 23, 12, stream ? water : (i + j) % 3 ? grass : green)
      if (stream && j === 7) cuboid(x - 12, y + 8, 11.7, 56, water)
      if (
        [
          [1, 3],
          [5, 2],
          [6, 3],
          [2, 6],
          [0, 4],
        ].some(([a, b]) => a === i && b === j)
      ) {
        const s = j === 6 ? 0.65 : i === 6 ? 0.75 : 1
        cuboid(x, y - 23 * s, 5 * s, 17 * s, ['#cb9568', '#af7956', '#82523c'])
        for (let n = 0; n < 3; n++)
          cuboid(x, y - (13 + n * 14) * s, (18 - 4 * n) * s, 12 * s, n === 2 ? green : pine)
      } else if (i === 1 && j === 2) {
        cuboid(x, y - 62, 2.3, 54, ['#fcffff', '#48616a', '#304652'])
        svg += '<path fill="#ff8359" d="M' + (x + 2) + ' ' + (y - 64) + 'l32 7-8 6 8 11-32-7Z"/>'
      } else if ((k + i) % 4 === 0 && !stream) {
        cuboid(x, y - 11, 3.5, 6, ['#ffdb80', '#ffb758', '#ed904c'])
      }
    }
  for (const [x, y, w] of [
    [83, 154, 9],
    [425, 232, 12],
    [169, 260, 6],
    [344, 74, 6],
    [160, 56, 4],
  ])
    cuboid(x, y, w, w, green)
  return svg + '</svg>'
}
const colors = [
  [/water|ice/, 0x3487bb],
  [/lava|magma|fire/, 0xed6d20],
  [/sand|end_stone|birch/, 0xead5a4],
  [/grass_block|moss|slime/, 0x75ae52],
  [/leaves|grass|fern|vine|cactus|sapling|bamboo/, 0x397d44],
  [/planks|barrel|chest|bookshelf|wood|fence|crafting/, 0xb3824c],
  [/dirt|podzol|farmland|path|log|mud/, 0x85593e],
  [/snow|quartz|white|calcite/, 0xe3e7e9],
  [/obsidian|black|coal/, 0x30293d],
  [/deepslate|basalt|bedrock/, 0x46464f],
  [/glass|diamond|cyan/, 0x88dbe3],
  [/netherrack|red|brick|nether/, 0xa5483c],
  [/gold|yellow|torch|lantern/, 0xffcf52],
  [/blue/, 0x3654b1],
  [/pink|cherry/, 0xebadbe],
  [/purple|amethyst/, 0x8957af],
  [/orange|copper/, 0xbe7646],
  [/green|lime/, 0x62a147],
]
function color(name) {
  return colors.find(([re]) => re.test(name))?.[1] ?? 0x93979c
}
export function renderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false }),
    w = canvas.width,
    h = canvas.height
  const image = ctx.createImageData(w, h),
    pixels = image.data,
    depth = new Float32Array(w * h)
  const f = w * 0.59
  let scene,
    previous = ''
  function load(frame) {
    if (!frame) {
      scene = null
      ctx.clearRect(0, 0, w, h)
      return
    }
    const bytes = Uint8Array.from(atob(frame.grid), (c) => c.charCodeAt(0))
    scene = { ...frame, cells: new Uint16Array(bytes.buffer), colors: frame.palette.map(color) }
    previous = ''
  }
  function draw(b) {
    if (!scene || !b) return
    const key = [b.x, b.y, b.z, b.yaw, b.pitch, b.eye, JSON.stringify(b.entities)].join(':')
    if (key === previous) return
    previous = key
    const { origin, dims, cells, colors } = scene
    const [nx, ny, nz] = dims
    const a = (b.yaw * Math.PI) / 180,
      p = (b.pitch * Math.PI) / 180,
      s = Math.sin(a),
      c = Math.cos(a),
      sp = Math.sin(p),
      cp = Math.cos(p)
    const ox = b.x - origin[0],
      oy = b.y + b.eye - origin[1],
      oz = b.z - origin[2]
    for (let v = 0, k = 0; v < h; v++) {
      const up = (h * 0.5 - v) / f
      for (let u = 0; u < w; u++, k++) {
        const across = (u - w * 0.5) / f,
          forward = cp - sp * up
        const dx = -s * forward + c * across,
          dy = sp + cp * up,
          dz = -c * forward - s * across
        let x = Math.floor(ox),
          y = Math.floor(oy),
          z = Math.floor(oz)
        const sx = dx >= 0 ? 1 : -1,
          sy = dy >= 0 ? 1 : -1,
          sz = dz >= 0 ? 1 : -1
        const ix = 1 / (Math.abs(dx) || 1e-10),
          iy = 1 / (Math.abs(dy) || 1e-10),
          iz = 1 / (Math.abs(dz) || 1e-10)
        let tx = (sx > 0 ? x + 1 - ox : ox - x) * ix,
          ty = (sy > 0 ? y + 1 - oy : oy - y) * iy,
          tz = (sz > 0 ? z + 1 - oz : oz - z) * iz
        let t = 0,
          id = 0,
          shade = 1,
          axis = 0
        for (let n = 0; n < 75; n++) {
          if (tx < ty && tx < tz) {
            x += sx
            t = tx
            tx += ix
            shade = 0.8
            axis = 0
          } else if (ty < tz) {
            y += sy
            t = ty
            ty += iy
            shade = sy > 0 ? 0.59 : 1
            axis = 1
          } else {
            z += sz
            t = tz
            tz += iz
            shade = 0.7
            axis = 2
          }
          if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) break
          id = cells[(y * nz + z) * nx + x]
          if (id) break
        }
        depth[k] = id ? t : 1e3
        let r = 179 - Math.max(0, dy) * 75,
          g = 213 - Math.max(0, dy) * 45,
          blue = 236
        if (id === 1 || (!id && dy < 0)) {
          r = 135
          g = 163
          blue = 174
        }
        if (id > 1) {
          const base = colors[id],
            fog = Math.min(0.65, t * t * 0.0011)
          const A = axis === 0 ? oz + dz * t : ox + dx * t,
            B = axis === 1 ? oz + dz * t : oy + dy * t
          const noise = (Math.imul(Math.floor(A * 8), 1640503) ^ Math.imul(Math.floor(B * 8), 3254569)) & 31
          shade *= 0.934 + noise * 0.0045
          if (A - Math.floor(A) < 0.013 || B - Math.floor(B) < 0.013) shade *= 0.87
          r = (base >> 16) * shade * (1 - fog) + r * fog
          g = ((base >> 8) & 255) * shade * (1 - fog) + g * fog
          blue = (base & 255) * shade * (1 - fog) + blue * fog
        }
        const n = k * 4
        pixels[n] = r
        pixels[n + 1] = g
        pixels[n + 2] = blue
        pixels[n + 3] = 255
      }
    }
    ctx.putImageData(image, 0, 0)
    for (const ent of b.entities.slice().reverse()) {
      const x = ent.x - b.x,
        y = ent.y - b.y - b.eye + (ent.height || 1) * 0.5,
        z = ent.z - b.z
      const along = -x * s - z * c,
        dist = along * cp + y * sp
      if (dist < 0.25 || dist > 21) continue
      const u = Math.round(w * 0.5 + (f * (x * c - z * s)) / dist),
        v = Math.round(h * 0.5 - (f * (y * cp - along * sp)) / dist)
      if (u < 0 || u >= w || v < 0 || v >= h || depth[v * w + u] < dist - 0.3) continue
      const width = Math.max(3, (f * (ent.width || 0.6)) / dist),
        height = Math.max(4, (f * (ent.height || 1)) / dist)
      ctx.fillStyle = ent.kind === 'player' ? '#154c5dcc' : '#553320a8'
      ctx.fillRect(u - width / 2, v - height / 2, width, height)
      ctx.strokeStyle = '#ffffffca'
      ctx.strokeRect(u - width / 2, v - height / 2, width, height)
      ctx.font = '9px Segoe UI'
      ctx.textAlign = 'center'
      const label = ent.name + ' #' + ent.id
      const lw = ctx.measureText(label).width + 5,
        ty = Math.max(10, v - height / 2 - 3)
      ctx.fillStyle = '#132b35cc'
      ctx.fillRect(u - lw / 2, ty - 9, lw, 11)
      ctx.fillStyle = '#fff'
      ctx.fillText(label, u, ty)
    }
  }
  return { load, draw }
}
