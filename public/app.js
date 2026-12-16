import { renderer, illustration } from './preview.js'
const $ = (id) => document.getElementById(id)
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icons = {
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  code: 'M7 6l-6 6 6 6m10-12l6 6-6 6M14 3l-4 18',
  log: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
  sliders: 'M4 7h7m4 0h5M4 17h3m4 0h9M11 5h4v4h-4zM7 15h4v4H7z',
  plus: 'M5 12h14M12 5v14',
  play: 'M6 4l13 8-13 8Z',
  stop: 'M5 5h14v14H5z',
  refresh: 'M20 10A8 8 0 1 0 19 16M20 4v6h-6',
  terminal: 'M4 5l7 7-7 7M13 19h7',
  edit: 'M15 5l4 4M4 16 17 3l4 4-13 13-5 1z',
  power: 'M12 2v10M6 5a9 9 0 1 0 12 0',
  bot: 'M4 7h16v13H4zM12 7V3M10 3h4M9 12v2m6-2v2M1 12v4m22-4v4',
  server: 'M3 3h18v7H3zM3 14h18v7H3zM7 6v1M7 17v1',
}
const icon = (k) =>
  '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.75"><path d="' +
  icons[k] +
  '"/></svg>'
document.querySelectorAll('[data-icon]').forEach((i) => (i.innerHTML = icon(i.dataset.icon)))
$('island').innerHTML = illustration()
const scene = renderer($('canvas'))
const secret = document.querySelector('meta[name=deck]').content
async function api(op, args = {}) {
  const res = await fetch('/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Deck-Key': secret },
    body: JSON.stringify({ op, ...args }),
  })
  const data = await res.json()
  if (!res.ok) throw Error(data.error || res.statusText)
  return data
}
let timer
function toast(text) {
  $('toast').textContent = text
  $('toast').hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => ($('toast').hidden = true), 3500)
}
function warn(e) {
  toast(e.message || String(e))
}
function bind(id, fn) {
  $(id).onclick = (e) =>
    Promise.resolve()
      .then(() => fn(e))
      .catch(warn)
}
const phases = {
  online: '在线',
  queued: '排队中',
  checking: '检测中',
  offline: '离线',
  stopping: '下线中',
  connecting: '连接中',
  auth: '等待授权',
  retry: '等待重连',
  error: '连接失败',
}
const modes = { survival: '生存', creative: '创造', adventure: '冒险', spectator: '旁观' }
const inactive = (b) => ['offline', 'error'].includes(b.phase)
const phase = (b) =>
  phases[b.phase] +
  (b.phase === 'retry' ? ' ' + Math.max(0, Math.ceil((b.next - Date.now()) / 1000)) + 's' : '')
const pill = (b) => '<span class="badge ' + b.phase + '"><b class="dot"></b>' + phase(b) + '</span>'
const time = (ms) => new Date(ms).toLocaleTimeString('zh-CN', { hour12: false })
const pretty = (obj) => JSON.stringify(obj, null, 2)
const checked = new Set()
let current = '',
  page = 'desk',
  tab = 'screen',
  state,
  seq = 0,
  logs = [],
  previousList = '',
  viewId = '',
  receiving = false,
  testing = false,
  runIds = []
const focused = () => state?.bots.find((b) => b.id === current)
const targets = () => {
  if (!checked.size) throw Error('请勾选左侧的假人')
  return [...checked]
}
function html(id, markup) {
  const el = $(id)
  if (el._markup !== markup) {
    el.innerHTML = markup
    el._markup = markup
  }
}
function selectBot(id) {
  if (id === current) return
  release()
  current = id
  viewId = ''
  scene.load(null)
  for (const name of ['target', 'x', 'y', 'z', 'line']) $(name).value = ''
  $('hud').textContent = '正在读取区块…'
}
function list() {
  const bots = state.bots
  for (const id of checked) if (!bots.some((b) => b.id === id)) checked.delete(id)
  $('all').checked = checked.size === bots.length && !!bots.length
  $('all').indeterminate = checked.size > 0 && checked.size !== bots.length
  $('all').disabled = !bots.length
  $('count').textContent = bots.length + ' / ' + state.limit
  $('selection').textContent = '已选 ' + checked.size + ' 个'
  for (const id of ['up', 'down', 'command']) $(id).disabled = !checked.size
  $('add').disabled = bots.length >= state.limit
  const next =
    bots
      .map(
        (b) =>
          '<div class="profile ' +
          (b.id === current ? 'selected' : '') +
          '" data-id="' +
          b.id +
          '"><input aria-label="选中 ' +
          esc(b.name) +
          '" type="checkbox" ' +
          (checked.has(b.id) ? 'checked' : '') +
          '><button class="profileMain"><span class="avatar">' +
          esc(b.name.slice(0, 2).toUpperCase()) +
          '</span><span class="profileName">' +
          esc(b.name) +
          '<small class="' +
          b.phase +
          '"><b class="dot"></b>' +
          phase(b) +
          ' · ' +
          (b.auth === 'offline' ? '离线账户' : '微软账户') +
          (b.progress ? ' · 第 ' + b.progress + ' 步' : '') +
          '</small></span></button><button class="power ' +
          b.phase +
          '" title="' +
          (inactive(b) ? '上线' : '下线') +
          '">' +
          icon('power') +
          '</button></div>',
      )
      .join('') ||
    '<div class="empty"><i>' +
      icon('bot') +
      '</i><strong>暂无假人</strong>最多可创建 ' +
      state.limit +
      ' 个假人</div>'
  if (next !== previousList) {
    $('list').innerHTML = next
    previousList = next
  }
}
function serverLine() {
  const { probe: p, server: s } = state
  const i = p.info,
    bad = p.error
  const v = state.versions.find((v) => v.protocol === i?.protocol)
  html(
    'serverLine',
    '<span class="status ' +
      (i ? 'ok' : bad ? 'bad' : '') +
      '"><b class="dot"></b>' +
      (i ? '服务器在线' : bad ? '状态不可用' : '查询中') +
      '</span><span class="address">' +
      esc(s.host) +
      ':' +
      s.port +
      '</span>' +
      (i
        ? '<span>' +
          esc(i.version) +
          ' · ' +
          i.protocol +
          '</span>' +
          (v?.experimental
            ? '<span class="exp">实验适配</span>'
            : !v
              ? '<span class="bad">不支持该协议</span>'
              : '') +
          '<span>' +
          i.ms +
          ' ms</span>' +
          (i.online != null ? '<span>' + esc(i.online) + ' / ' + esc(i.max) + ' 人</span>' : '')
        : bad
          ? '<span>' + esc(bad) + '</span>'
          : ''),
  )
  $('serverLine').title = p.at ? '上次状态查询 ' + time(p.at) : ''
}
function showInfo(b) {
  const s = b.info
  const stats = {
    生命值: s.health,
    饥饿值: s.food + ' / 20',
    延迟: s.ping == null ? '—' : s.ping + ' ms',
    模式: modes[s.mode] || s.mode,
    '坐标 XYZ': [s.x, s.y, s.z].join('  '),
  }
  html(
    'stats',
    Object.entries(stats)
      .map(
        ([k, v]) =>
          '<div class="stat"><span class="label">' + k + '</span><strong>' + esc(v) + '</strong></div>',
      )
      .join(''),
  )
  if (tab === 'screen') {
    if (viewId === b.id) {
      scene.draw(s)
      $('hud').textContent =
        '第一视角 · 简化渲染  /  ' +
        s.dimension +
        ' · ' +
        (s.held || '空手') +
        (s.navigating ? ' · 寻路中' : '')
    }
  } else if (tab === 'interact') {
    html(
      'near',
      s.entities
        .map(
          (e) =>
            '<option value="' +
            (e.kind === 'player' ? esc(e.name) : '#' + e.id) +
            '">' +
            esc(e.name) +
            ' · ' +
            e.d +
            ' m</option>',
        )
        .join(''),
    )
    $('nearby').textContent =
      s.entities
        .slice(0, 10)
        .map((e) => e.name + ' #' + e.id + ' (' + e.d + ' m)')
        .join('　') || '附近暂无实体'
  } else {
    $('windowName').textContent =
      s.windowId != null ? s.window + ' · 背包起始槽 ' + s.start : '背包 · 快捷栏 ' + s.hotbar
    $('closeWindow').disabled = s.windowId == null
    $('cursor').textContent =
      '光标物品 · ' +
      (s.cursor ? s.cursor.name + ' × ' + s.cursor.count : '无') +
      '　 主手 · ' +
      (s.held || '空')
    html(
      'slots',
      s.slots
        .map(
          (it, i) =>
            '<button data-slot="' +
            i +
            '" class="slot ' +
            (it ? 'filled' : '') +
            '" title="' +
            esc(it?.name || '空') +
            '"><small>' +
            i +
            '</small><span>' +
            esc(it?.name || '—') +
            '</span>' +
            (it ? '× ' + it.count : '') +
            '</button>',
        )
        .join(''),
    )
    html(
      'bar',
      '<span class="label">快捷栏</span>' +
        Array.from(
          { length: 9 },
          (_, i) =>
            '<button data-index="' +
            (i + 1) +
            '" class="' +
            (s.hotbar === i + 1 ? 'active' : '') +
            '">' +
            (i + 1) +
            '</button>',
        ).join(''),
    )
  }
}
function renderFocus() {
  const b = focused(),
    online = b?.phase === 'online' && !!b.info
  $('profileActions').hidden = !b
  $('botTitle').textContent = b
    ? b.info?.username && b.name !== b.info.username
      ? b.name + ' / ' + b.info.username
      : b.name
    : '第一视角'
  html('phase', b ? pill(b) : '')
  $('intro').hidden = !!online
  $('live').hidden = !online
  $('reason').hidden = !b?.reason
  $('reason').textContent = b?.reason || ''
  $('login').hidden = !b?.code
  $('device').textContent = b?.code?.code || ''
  $('line').disabled = $('send').querySelector('button').disabled = !online
  if (!online) {
    $('introTitle').textContent = b ? (inactive(b) ? '假人尚未上线' : phase(b)) : '创建第一个假人'
    $('introCopy').textContent = b
      ? inactive(b)
        ? '上线后可查看实时状态、控制移动并操作背包。'
        : '等待连接完成，进服后将自动切换至第一视角。'
      : '创建后即可连接服务器、查看第一视角，或用多个假人测试插件。'
    $('begin').textContent = b ? (inactive(b) ? '上线' : '停止连接') : '开始创建'
    if (viewId) {
      release()
      viewId = ''
      scene.load(null)
    }
  }
  if (b) {
    $('edit').disabled = !inactive(b)
    $('toggle').textContent = inactive(b) ? '上线' : '下线'
    $('toggle').className = inactive(b) ? 'primary' : 'danger'
    if (online) showInfo(b)
  }
}
function feeds() {
  const filter = $('feedFilter').value,
    filter2 = $('logFilter').value
  function fill(id, entries) {
    const el = $(id),
      atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 40
    html(
      id,
      entries
        .map(
          (l) =>
            '<div class="entry"><time>' +
            time(l.at) +
            '</time><b>' +
            esc(l.name) +
            '</b>' +
            (l.kind === 'log' ? '' : '<em>' + esc(l.kind) + '</em>') +
            '<span>' +
            esc(l.text) +
            '</span></div>',
        )
        .join('') || '<div class="empty">还没有符合条件的消息</div>',
    )
    if (atEnd) el.scrollTop = el.scrollHeight
  }
  if (page === 'desk')
    fill(
      'feed',
      logs
        .filter(
          (l) =>
            filter === 'all' ||
            (filter === 'chat'
              ? l.kind !== 'log'
              : !focused() || l.name === focused().name || l.name === '本机'),
        )
        .slice(-100),
    )
  if (page === 'logs')
    fill(
      'records',
      logs.filter((l) => filter2 === 'all' || l.kind === filter2),
    )
}
function render() {
  if (!state) return
  if (!focused()) selectBot(state.bots[0]?.id || '')
  list()
  serverLine()
  renderFocus()
  feeds()
  if (testing && !state.running.length) {
    toast('测试已结束，结果已写入报告')
    history().catch(warn)
  }
  testing = state.running.length > 0
  $('testStatus').textContent = testing ? '测试执行中 · 进度见左侧列表' : '已选 ' + checked.size + ' 个假人'
  $('run').disabled = testing || !checked.size
  $('cancel').disabled = !testing
}
let polling = false
async function update() {
  if (polling) return
  polling = true
  try {
    state = await api('snapshot', { after: seq })
    if (state.seq < seq) logs = []
    logs = logs.concat(state.logs).slice(-450)
    seq = state.seq
    html('local', '<b class="dot"></b>本机服务')
    $('local').classList.remove('bad')
    render()
  } catch (e) {
    release()
    viewId = ''
    scene.load(null)
    $('hud').textContent = '本机服务中断，等待重新连接'
    html('local', '<b class="dot"></b>服务中断')
    $('local').classList.add('bad')
    if (state) {
      state.probe = { error: '请检查本机服务' }
      serverLine()
    }
    if (!state || e.message.includes('刷新')) warn(e)
  } finally {
    polling = false
  }
}
async function probe() {
  $('probe').disabled = true
  try {
    await api('probe')
  } catch (e) {
    warn(e)
  } finally {
    $('probe').disabled = false
    await update()
  }
}
async function view() {
  if (receiving || page !== 'desk' || tab !== 'screen' || document.hidden || focused()?.phase !== 'online')
    return
  receiving = true
  const id = current
  try {
    const frame = await api('view', { id })
    if (id === current && focused()?.info) {
      scene.load(frame)
      viewId = id
      scene.draw(focused().info)
    }
  } catch (e) {
    $('hud').textContent = e.message
  } finally {
    receiving = false
  }
}
function navigate(next) {
  page = next
  document.querySelectorAll('.page').forEach((el) => (el.hidden = el.id !== page))
  document
    .querySelectorAll('[data-page]')
    .forEach((el) => el.classList.toggle('active', el.dataset.page === page))
  $('heading').textContent = { desk: '假人控制台', test: '自动化测试', logs: '运行记录' }[page]
  if (page === 'test') history().catch(warn)
  render()
  view()
}
$('nav').onclick = (e) => {
  const b = e.target.closest('button')
  if (b) navigate(b.dataset.page)
}
$('tabs').onclick = (e) => {
  const b = e.target.closest('button')
  if (!b) return
  tab = b.dataset.tab
  document.querySelectorAll('.panel').forEach((el) => (el.hidden = el.id !== tab))
  document.querySelectorAll('[data-tab]').forEach((el) => el.classList.toggle('active', el === b))
  renderFocus()
  view()
}
function modal(title, body, submit, handler, extra = '') {
  $('modalTitle').textContent = title
  $('fields').innerHTML = body + '<p class="bad" id="formError"></p>'
  $('actions').innerHTML =
    extra + (submit ? '<button class="primary" type="submit" id="submit">' + submit + '</button>' : '')
  $('modal').classList.toggle('wide', !submit)
  $('modalForm').onsubmit = async (e) => {
    e.preventDefault()
    if (!handler) return
    $('submit').disabled = true
    try {
      await handler()
      $('modal').close()
      await update()
    } catch (err) {
      $('formError').textContent = err.message
    } finally {
      if ($('submit')) $('submit').disabled = false
    }
  }
  $('modal').showModal()
}
bind('dismiss', () => $('modal').close())
bind('settings', () => {
  const s = state.server
  modal(
    '服务器配置',
    '<label>域名或 IP<input required id="host" value="' +
      esc(s.host) +
      '"></label><label>端口<input id="port" type="number" min="1" max="65535" required value="' +
      s.port +
      '"></label><label>Java 版本<select id="version"><option value="auto">自动检测协议号</option>' +
      state.versions
        .slice()
        .reverse()
        .map(
          (v) =>
            '<option value="' +
            v.version +
            '" ' +
            (s.version === v.version ? 'selected' : '') +
            '>' +
            v.version +
            ' · ' +
            v.protocol +
            (v.experimental ? '（实验适配）' : '') +
            '</option>',
        )
        .join('') +
      '</select></label><p>Mineflayer ' +
      esc(state.upstream.mineflayer) +
      ' 的上游支持列表至 ' +
      esc(state.upstream.maxBot) +
      '。26.2 使用项目内的实验适配层。切换服务器前请先停止所有假人。</p>',
    '保存配置',
    async () => {
      await api('server', {
        data: { host: $('host').value, port: $('port').valueAsNumber, version: $('version').value },
      })
      probe()
    },
  )
})
function profile(b) {
  const extra = b
    ? '<button type="button" id="remove" class="danger">删除假人</button>' +
      (b.auth === 'microsoft' ? '<button type="button" id="forget">清除授权</button>' : '') +
      '<span class="spacer"></span>'
    : ''
  modal(
    b ? '编辑假人' : '新建假人',
    '<label>假人名称<input id="name" required minlength="3" maxlength="16" pattern="[a-zA-Z0-9_]{3,16}" placeholder="例如 TestBot_01" value="' +
      esc(b?.name) +
      '"></label><label>登录方式<select id="auth"><option value="offline">离线模式</option><option value="microsoft">微软正版账户</option></select></label><p>离线模式仅适用于允许离线登录的服务器。微软模式下名称仅作本地别名，实际玩家名由正版账户决定。</p><label class="row"><input type="checkbox" id="reconnect" ' +
      (b?.reconnect !== false ? 'checked' : '') +
      '>断线自动重连</label>',
    b ? '保存修改' : '创建假人',
    async () => {
      const saved = await api('save', {
        id: b?.id,
        data: { name: $('name').value, auth: $('auth').value, reconnect: $('reconnect').checked },
      })
      selectBot(saved.id)
      checked.add(saved.id)
      await update()
      navigate('desk')
    },
    extra,
  )
  if (b) {
    $('auth').value = b.auth
    for (const id of ['remove', 'forget'])
      if ($(id))
        $(id).onclick = async () => {
          if (!confirm(id === 'remove' ? '删除此假人及本机令牌缓存？' : '清除此假人的本机令牌缓存？'))
            return
          try {
            await api(id === 'remove' ? 'delete' : 'forget', { id: b.id })
            $('modal').close()
            await update()
          } catch (e) {
            $('formError').textContent = e.message
          }
        }
  }
}
async function toggle(b) {
  if (!b) return profile()
  await api(inactive(b) ? 'start' : 'stop', { ids: [b.id] })
  await update()
}
bind('begin', () => toggle(focused()))
bind('toggle', () => toggle(focused()))
bind('add', () => profile())
bind('edit', () => profile(focused()))
bind('probe', probe)
bind('up', async () => {
  await api('start', { ids: targets() })
  await update()
})
bind('down', async () => {
  await api('stop', { ids: targets() })
  await update()
})
$('all').onchange = (e) => {
  checked.clear()
  if (e.target.checked) state.bots.forEach((b) => checked.add(b.id))
  render()
}
$('list').onclick = (e) => {
  const row = e.target.closest('.profile')
  if (!row) return
  const id = row.dataset.id
  if (e.target.type === 'checkbox') {
    e.target.checked ? checked.add(id) : checked.delete(id)
    render()
  } else if (e.target.closest('.power')) toggle(state.bots.find((b) => b.id === id)).catch(warn)
  else {
    selectBot(id)
    navigate('desk')
  }
}
$('feedFilter').onchange = $('logFilter').onchange = feeds
async function act(data, ids = [current]) {
  const result = await api('action', { ids, data })
  const errors = result.filter((r) => !r.ok)
  if (errors.length) throw Error(errors.map((r) => r.name + ' · ' + r.detail).join(' / '))
  return result
}
bind('command', () => {
  const ids = targets()
  modal(
    '批量指令',
    '<p>将发送至 ' +
      ids.length +
      ' 个假人，仅在线假人能执行。</p><label>服务器指令<input id="cmd" required maxlength="240" placeholder="/help"></label>',
    '发送指令',
    async () => {
      await act({ op: 'command', text: $('cmd').value }, ids)
      toast('已提交 ' + ids.length + ' 条指令')
    },
  )
})
$('send').onsubmit = async (e) => {
  e.preventDefault()
  const text = $('line').value.trim()
  if (!text) return
  try {
    await act({ op: text.startsWith('/') ? 'command' : 'chat', text })
    $('line').value = ''
  } catch (err) {
    warn(err)
  }
}

const controls = {
  KeyW: 'forward',
  KeyA: 'left',
  KeyS: 'back',
  KeyD: 'right',
  Space: 'jump',
  ShiftLeft: 'sneak',
  ShiftRight: 'sneak',
  ControlLeft: 'sprint',
  ControlRight: 'sprint',
}
const pressed = new Set()
let dx = 0,
  dy = 0,
  lastControl = 0,
  sending = false,
  dirty = false
function release() {
  if (document.pointerLockElement) document.exitPointerLock()
  if (pressed.size || dirty) {
    pressed.clear()
    dirty = false
    act({ op: 'control', keys: [] }).catch(() => {})
  }
  dx = dy = 0
}
async function controlsTick() {
  if (sending || !focused()?.info || (!dirty && (!pressed.size || Date.now() - lastControl < 250))) return
  const clamp = (v) => Math.max(-180, Math.min(180, v))
  const a = { op: 'control', keys: [...pressed], dx: clamp(dx * 0.16), dy: clamp(dy * 0.16) }
  dx = dy = 0
  dirty = false
  lastControl = Date.now()
  sending = true
  try {
    await act(a)
  } catch (e) {
    if (!e.message.includes('操作太快')) {
      release()
      warn(e)
    }
  } finally {
    sending = false
  }
}
$('lock').onclick = async () => {
  try {
    await $('canvas').requestPointerLock()
  } catch {
    toast('浏览器未允许锁定鼠标，可使用「移动与交互」操作')
  }
}
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === $('canvas')
  $('lock').textContent = locked ? 'Esc 退出控制' : '启用键鼠'
  if (!locked) release()
})
window.addEventListener('blur', release)
window.addEventListener('keydown', (e) => {
  if (document.pointerLockElement !== $('canvas')) return
  if (controls[e.code]) {
    e.preventDefault()
    pressed.add(controls[e.code])
    dirty = true
  }
  if (/^Digit[1-9]$/.test(e.code) && !e.repeat) act({ op: 'hotbar', index: Number(e.key) }).catch(warn)
})
window.addEventListener('keyup', (e) => {
  if (pressed.delete(controls[e.code])) dirty = true
})
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === $('canvas')) {
    dx += e.movementX
    dy += e.movementY
    dirty = true
  }
})
$('canvas').oncontextmenu = (e) => e.preventDefault()
$('canvas').onmousedown = (e) => {
  if (document.pointerLockElement === $('canvas') && [0, 2].includes(e.button))
    act({ op: e.button === 0 ? 'left' : 'right' }).catch(warn)
}
for (const btn of document.querySelectorAll('[data-key]')) {
  btn.onpointerdown = (e) => {
    btn.setPointerCapture(e.pointerId)
    pressed.add(btn.dataset.key)
    dirty = true
  }
  btn.onlostpointercapture = () => {
    pressed.delete(btn.dataset.key)
    dirty = true
  }
}
$('live').addEventListener('click', async (e) => {
  const btn = e.target.closest('button')
  if (!btn) return
  const d = btn.dataset
  try {
    let a
    if (d.do) {
      if (d.do === 'halt') release()
      a = { op: d.do }
    }
    if (d.block) {
      const xyz = ['x', 'y', 'z'].map((k) => $(k).valueAsNumber)
      if (!xyz.every(Number.isFinite)) throw Error('请填写完整 XYZ 坐标')
      a = { op: d.block, x: xyz[0], y: xyz[1], z: xyz[2] }
      if (d.block !== 'goto') a.face = $('face').value
    }
    if (d.entity) a = { op: d.entity, target: $('target').value }
    if (d.slot) a = { op: 'click', slot: +d.slot, button: $('button').value }
    if (d.index) a = { op: 'hotbar', index: +d.index }
    if (d.transfer) a = { op: d.transfer, item: $('item').value, count: $('amount').valueAsNumber }
    if (btn.id === 'look') a = { op: 'look', yaw: $('yaw').valueAsNumber, pitch: $('pitch').valueAsNumber }
    if (btn.id === 'here') for (const k of ['x', 'y', 'z']) $(k).value = Math.floor(focused().info[k])
    if (btn.id === 'equip') a = { op: 'equip', item: $('item').value, destination: $('dest').value }
    if (a) {
      await act(a)
      if (a.op === 'open') document.querySelector('[data-tab=inventory]').click()
    }
  } catch (err) {
    warn(err)
  }
})
function scriptValue() {
  try {
    return JSON.parse($('plan').value)
  } catch (e) {
    throw Error('JSON 格式有误 · ' + e.message)
  }
}
bind('savePlan', async () => {
  await api('savePlan', { data: scriptValue() })
  toast('已保存脚本')
})
bind('example', () => {
  if (confirm('将用插件测试示例替换编辑器内容。请按实际插件修改指令和预期值。'))
    $('plan').value = pretty({
      name: '插件奖励测试',
      steps: [
        { op: 'command', text: '/myplugin test' },
        { op: 'expect', event: 'chat', contains: '成功', timeout: 5000 },
        { op: 'expect', event: 'title', contains: '欢迎' },
        { op: 'expect', event: 'actionBar', contains: '奖励' },
        { op: 'item', item: 'diamond', compare: 'changed' },
        { op: 'state', field: 'health', compare: 'gte', value: 1 },
      ],
    })
})
bind('run', async () => {
  runIds = targets()
  await api('run', { ids: runIds, data: scriptValue() })
  testing = true
  toast('已启动测试')
  await update()
})
bind('cancel', async () => {
  const ids = state.bots.filter((b) => b.progress > 0 || runIds.includes(b.id)).map((b) => b.id)
  if (ids.length) await api('action', { ids, data: { op: 'halt' } })
})
async function history() {
  const items = await api('history')
  html(
    'history',
    items
      .map(
        (r) =>
          '<div class="row"><strong class="' +
          (r.ok ? 'ok' : 'bad') +
          '">' +
          (r.ok ? '通过' : '失败') +
          '</strong><span>' +
          esc(r.name) +
          '</span><span class="spacer"></span><span class="label">' +
          new Date(r.start).toLocaleString('zh-CN') +
          ' · ' +
          r.count +
          ' 个假人</span><button data-report="' +
          r.id +
          '">详情</button></div>',
      )
      .join('') || '<div class="empty">运行测试后，报告将保存在这里</div>',
  )
}
bind('historyRefresh', history)
bind('history', async (e) => {
  const id = e.target.dataset.report
  if (!id) return
  const r = await api('report', { id })
  const rows = r.results
    .map(
      (b) =>
        '<div><strong>' +
        esc(b.name) +
        ' · ' +
        (b.ok ? '通过' : '失败') +
        '</strong><p>' +
        esc(b.error) +
        '</p></div><table>' +
        b.steps
          .map(
            (s) =>
              '<tr><td class="' +
              (s.ok ? 'ok' : 'bad') +
              '">' +
              (s.ok ? '✓' : '×') +
              ' ' +
              s.n +
              ' ' +
              esc(s.op) +
              '</td><td>' +
              s.ms +
              ' ms</td><td>' +
              esc(s.detail) +
              '</td></tr>',
          )
          .join('') +
        '</table>',
    )
    .join('')
  modal(
    r.plan.name,
    '<p>' +
      esc(r.server.host) +
      ':' +
      r.server.port +
      ' · ' +
      new Date(r.start).toLocaleString('zh-CN') +
      '</p>' +
      rows,
    null,
    null,
    '<button id="download" type="button" class="primary">下载 JSON 报告</button>',
  )
  bind('download', () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([pretty(r)], { type: 'application/json' }))
    link.download = 'paperdeck-' + id + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 2000)
  })
})
await update()
api('plan')
  .then((p) => ($('plan').value = pretty(p)))
  .catch(warn)
probe()
setInterval(() => {
  if (!document.hidden) update()
}, 350)
setInterval(() => {
  if (!document.hidden) probe()
}, 20000)
setInterval(view, 850)
setInterval(controlsTick, 70)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) release()
  else {
    update()
    probe()
  }
})
