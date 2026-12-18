<h1 align="center"><img src="docs/header.svg" alt="PaperDeck · Minecraft Java 假人控制台" width="100%"></h1>

**[下载源码](https://github.com/ex55kk/paperdeck/archive/refs/heads/main.zip)**　·　[Windows 启动](#windows-快速开始)　·　[键鼠和背包](#操作手册)　·　[测试脚本](#编写插件测试)　·　[排错](#验证文件和排错)

你写了个签到插件。一个人点箱子能领到奖励，两个人一起点呢？开两个假人，分别看它们收到的消息、弹出的菜单和背包里多出来的物品。下次改完插件，同一套步骤还能再跑一遍。

PaperDeck 在本机浏览器里管理 Minecraft Java 版假人。后端用 Node.js、TypeScript 和 Mineflayer。请只连接自己管理或获准测试的 Paper、Spigot 服务器。

| 控制台 | 游戏服务器 | 假人配置 | 脚本上限 |
| --- | --- | --- | --- |
| `127.0.0.1:43126` | 默认 `127.0.0.1:25565` | 最多 6 个 | 每次 80 步、5 分钟 |

> [!NOTE]
> **26.2（协议 776）使用实验适配层。** 已在一台 Paper 26.2 服务器完成离线登录、出生、区块读取、状态读取和退出。微软正版登录和目标服务器上的插件业务流程仍需用实际账户与插件验证。不同插件、代理、签名聊天、资源包或自定义物品可能影响结果。

## Windows 快速开始

1. 安装 [Node.js](https://nodejs.org/) 22 或更新版本，推荐 24。新电脑需能访问 npm。解压项目并保留目录结构。
2. 双击 **Start-PaperDeck.cmd**。脚本检查 Node.js 和依赖，缺包时按锁文件安装，随后编译并启动。首次启动可能需要几分钟。
3. 在 [http://127.0.0.1:43126](http://127.0.0.1:43126) 打开后台。仓库默认目标为本机 25565 端口。点击「服务器配置」分别填写域名或 IP、TCP 端口，保留「自动检测协议号」并保存。无需填写协议前缀。公网端口映射请填对外地址及映射后的端口。
4. 点击「新建假人」，输入 3 至 16 位英文、数字或下划线组成的名称，选择登录方式，创建后点击「上线」。左侧名称切换当前假人，复选框选择批量操作对象。
5. 等状态显示在线后，可以操作假人或执行内置的「进服状态检查」。重启服务后，假人不会自动登录。

> [!IMPORTANT]
> 关掉浏览器，假人依然在线。离开前先点「批量下线」，再到启动窗口按 <kbd>Ctrl</kbd> + <kbd>C</kbd>。管理端口只供本机使用，不要转发到公网。

<details>
<summary><strong>手动安装依赖、启动或更换管理端口</strong></summary>

使用命令行时，在项目根目录运行以下命令。

~~~powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run build
npm.cmd start
~~~

端口冲突时，可在 PowerShell 先设置 `$env:PAPERDECK_PORT = '43127'`。访问时请使用终端显示的精确地址。后台仅绑定 IPv4 回环地址，校验 Host、请求来源和每次启动生成的请求密钥。不要对外转发管理端口。能访问同一电脑的本机进程仍可能操作该服务。

</details>

## 登录与安全

- **微软正版账户**。点击上线，按后台提示在 [微软页面](https://www.microsoft.com/link) 输入本次设备码。需要拥有 Java 版的账户，每个同时在线的正版玩家应使用不同账户。本地名称用于区分配置，进服使用账户的实际玩家名。只授权自己发起的请求，无需在管理后台填写微软密码。
- **离线模式**。仅适用于允许该方式且你有权使用的测试服务器。收到 `unverified_username` 时改用微软账户。请勿为长期运行假人而关闭公网服务器身份验证。[PaperMC 安全说明](https://docs.papermc.io/velocity/security/) 解释了离线身份冒用风险。
- 微软缓存通过 prismarine-auth 的缓存工厂保存，使用 [Windows DPAPI CurrentUser](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.dataprotectionscope) 加密。明文通过标准输入传给系统加密进程，不进入命令行。加密失败时不回退到明文。相同 Windows 账户下的程序仍可能解密。停止假人后在「编辑」中清除本机授权，或删除配置。清除本地缓存不会撤销微软侧授权。
- 网络需要允许 Node.js 出站访问目标游戏端口，微软登录还需能访问微软、Xbox 和 Minecraft 的 HTTPS 服务。系统不会修改服务器配置、白名单或防火墙。

## 协议与检测

- 自动模式读取服务器状态，按协议号选择已登记版本。手动模式使用指定版本，收到明确不匹配的协议号会拒绝连接。服务器关闭状态查询时，手动模式可直接尝试登录。相同协议号的补丁版共用一个版本选项。
- 页面可见时约每 20 秒查询一次服务器，顶部时间为状态查询总耗时。假人卡片中的延迟取自服务器玩家列表，未上报时显示横线。连接状态、聊天和日志约每 350 毫秒刷新。
- 编译后使用 `npm.cmd run check` 只读查询保存的目标。显式执行 `npm.cmd run check -- --join` 会额外创建一个随机名称的离线测试客户端，短时检查出生、区块和状态后退出。仅在授权的测试服执行。实际登录可能产生玩家存档和进退服提示。

<details>
<summary><strong>26.2 兼容层与锁定的依赖版本</strong></summary>

| 锁定依赖 | 核验情况 |
| --- | --- |
| mineflayer 4.39.1 | 原生 testedVersions 列表最高 26.1 |
| minecraft-protocol 1.68.0 | 原生 supportedVersions 列表最高 26.1 |
| minecraft-data 3.120.0 | 有 776 版本索引，原包无法直接加载 26.2 全套数据 |
| prismarine-chunk 1.41.0 | 已有 fluidCount 逻辑，项目扩展 26.2 分派 |
| mineflayer-pathfinder 2.4.5 | 寻路禁用自动挖掘、搭桥和开门 |

[Mineflayer 版本表](https://github.com/PrismarineJS/mineflayer/blob/master/lib/version.js) 和 [协议版本表](https://github.com/PrismarineJS/node-minecraft-protocol/blob/master/src/version.js) 会随上游演进。上表以本项目锁文件为准。[适配代码](src/compat.ts) 在工作进程开始时注册固定的 [26.2 数据](https://github.com/PrismarineJS/minecraft-data/tree/282f19b06c7cc98f055c39787acf93904b9587fa/data/pc/26.2)，补充区块分派、物理特性并调整加载器版本上限，保留原始 testedVersions。无需改动 node_modules。详见 [上游 PR 1219](https://github.com/PrismarineJS/minecraft-data/pull/1219) 和 [数据来源说明](vendor/NOTICE.md)。升级依赖前请重新核对协议并运行测试。

</details>

## 操作手册

| 区域 | 操作 |
| --- | --- |
| 假人列表 | 上线、下线、全选和批量发送以 / 开头的指令。修改目标前先全部下线。编辑或删除假人前先停止该假人。 |
| 第一视角 | 通过实际区块和实体数据绘制 41 × 25 × 41 范围的简化体素预览。方块采用近似色，实体用标记框，未知区域为灰色。无原版材质、光影或插件自定义模型。 |
| 键鼠 | 点击「启用键鼠」后用 WASD 移动、空格跳跃、Shift 潜行、Ctrl 疾跑、1–9 切换物品。移动鼠标转向，左键攻击或挖掘，右键与实体、方块或物品交互。Esc 退出。 |
| 移动与交互 | 按住移动按钮，疾跑需配合前进。角度单位为度，Mineflayer 偏航 0 指向北，俯仰正值向上。填写脚下 XYZ 寻路。指定玩家名跟随，指定实体名或 #编号进行交互。目标应在已加载范围和正常交互距离内。 |
| 方块 | 输入目标方块坐标和点击面。放置时先手持方块，坐标指向已有的支撑方块。打开容器会等待窗口出现。 |
| 背包与容器 | 槽位从 0 编号。选择左键、右键或 Shift 后点击槽位。物品 ID 使用如 stone 的英文名称。存取前先打开容器，设置物品与数量。快捷栏按钮从 1 编号。 |
| 消息与日志 | 输入普通聊天或 /指令。运行记录支持按消息类型筛选，内存最多保留 450 条。服务器权限和插件规则照常生效。 |

默认上限为 6 个配置，批量启动间隔约 1.8 秒。网络中断重连以 4 秒起步，指数退避至 120 秒并附加随机抖动，连续最多重试 8 次。主动停止、被踢和明确认证失败会停止重试。普通操作每个假人间隔至少 200 毫秒，聊天与指令至少 1.2 秒，连续键鼠输入间隔至少 40 毫秒。失去输入约 900 毫秒后自动松开移动键。按「停止动作」可中断寻路、跟随和当前脚本。已送达服务器的操作无法撤销。

## 编写插件测试

让目标假人上线并勾选，在「自动化测试」编辑 JSON。保存或运行会记录当前脚本。所有选中假人并行运行同一份脚本，每个假人依次执行步骤，遇到失败停止自己的后续步骤。单次测试限 80 步、5 分钟。终止测试后可查看失败或取消原因。

### 先确认假人活着

新配置自带「进服状态检查」。它检查生命值，等半秒，再读饥饿值。刚连上服务器时，先跑这三步，确认能拿到玩家状态。

```json
{
  "name": "进服状态检查",
  "steps": [
    { "op": "state", "field": "health", "compare": "gte", "value": 1, "timeout": 5000 },
    { "op": "wait", "ms": 500 },
    { "op": "state", "field": "food", "compare": "gte", "value": 0, "timeout": 3000 }
  ]
}
```

### 再检查插件有没有发奖

把坐标、目标、指令和提示文字换成测试服上的实际值。这里用一个大厅奖励插件举例。`command` 只负责发指令，后面的 `expect` 和 `item` 才检查玩家收到了什么。

~~~json
{
  "name": "大厅奖励流程",
  "steps": [
    { "op": "goto", "x": 10, "y": 64, "z": 8, "range": 1, "timeout": 30000 },
    { "op": "block", "x": 10, "y": 64, "z": 9, "face": "up" },
    { "op": "expect", "event": "chat", "contains": "已签到" },
    { "op": "entity", "target": "villager" },
    { "op": "expect", "event": "window", "contains": "奖励" },
    { "op": "close" },
    { "op": "command", "text": "/myplugin reward" },
    { "op": "expect", "event": "title", "contains": "领取成功" },
    { "op": "expect", "event": "actionBar", "contains": "钻石" },
    { "op": "item", "item": "diamond", "compare": "changed" },
    { "op": "state", "field": "health", "compare": "gte", "value": 1 }
  ]
}
~~~

### 怎么判断成功

动作成功表示调用完成或请求已发出。验证插件行为需要在动作后加入断言。事件从最近一个动作开始前计数，等待和断言不重置起点，同一条事件不会重复匹配。按文本包含关系匹配，可能收到其他玩家的相同内容，建议插件回显唯一测试标识。每个假人保留最近 300 条事件。状态和物品比较使用当前采样，短暂变化可能被错过。changed 与最近动作前的快照比较，首个动作前使用测试开始快照。默认断言等待 5000 毫秒，可用 timeout 设置 100 至 60000 毫秒。

<details>
<summary><strong>脚本动作和参数速查</strong></summary>

| `op` | 字段及含义 |
| --- | --- |
| `wait` | ms，等待 50 至 60000 毫秒 |
| `move` | keys 数组可选 forward、back、left、right、jump、sprint、sneak，ms 为 50 至 15000 |
| `look / goto` | look 需要 yaw 和 pitch。goto 需要 x、y、z，range 默认 1，精确到格可设为 0 |
| `follow / halt` | follow 需要 target 玩家名，可指定 range。跟随后加 wait 控制持续时间，halt 停止动作 |
| `entity / attack` | target 为玩家名、实体类型或带 # 的实体编号。同名时选最近目标 |
| `block / dig / place / open` | x、y、z 和可选 face，面名为 up、down、north、south、east、west |
| `left / right / use / release` | 准星交互或使用主手物品，use 可带 ms 指定持续时间，release 松开 |
| `hotbar / equip` | index 为 1 至 9。equip 需要 item，可填 destination 为 hand、off-hand、head、torso、legs、feet |
| `click / close` | click 需要 slot，button 为 left、right 或 shift。close 关闭当前容器 |
| `deposit / withdraw` | item 和 count，单次 1 至 64 个 |
| `chat / command` | text，单行最多 240 字符，指令须以 / 开头 |
| `expect` | event 为 chat、title、subtitle、actionBar、window，contains 为预期子串 |
| `item` | item 物品 ID、count 数量，默认比较 gte，统计主背包与快捷栏 |
| `state` | field 可用 health、food、mode、x、y、z、level、held、dimension、window、onGround、effect。value 为期望值。模式用 survival 等英文名，effect 是按名称排序的逗号分隔字符串 |

item 与 state 支持 eq、gte、lte、changed。测试完成后在「结果报告」查看每个假人的步骤、耗时、观测值和失败原因，可下载 JSON。列表显示最近 60 份，历史文件保留在本机。

</details>

## 验证、文件和排错

- `npm.cmd test` 会编译并运行 Node 测试。测试在本机回环地址启动专用协议端，执行双客户端收发、移动、寻路、交互、容器点击、成功与失败断言、重连及访问控制检查。Windows 额外检查 DPAPI 加密和解密。该测试端按预设事件响应，用于验证客户端行为，不能替代真实 Paper 和插件测试。
- `src/` 包含管理、工作进程、控制、测试执行器、版本适配和加密缓存。页面在 `public/`，集成测试在 `tests/`。脚本由 Zod 校验，仅执行定义的动作，不接受任意 JavaScript。
- `data/config.json` 保存服务器、假人和当前脚本，`data/vault/` 保存加密缓存，`data/reports/` 保存结果。可用 PAPERDECK_DATA 指定其他本机数据目录。请勿把密码或令牌写进聊天和脚本。报告可能含目标地址、指令、名称和消息，请在分享前检查。Git 已忽略默认数据目录。
- 状态超时请检查域名、外网端口、TCP 转发和服务端状态查询设置。若登录后被踢，在「运行记录」查看原始原因。出现协议错误请保留依赖锁文件和脱敏日志。仅在服务器允许的范围内运行自动化。
- 如依赖不完整，关闭服务后执行 `npm.cmd ci --ignore-scripts`，再运行 `npm.cmd test`。服务重启后请刷新浏览器获取新会话。

[启动脚本](Start-PaperDeck.cmd)　·　[脚本定义](src/model.ts)　·　[协议数据来源](vendor/NOTICE.md)　·　[上游文档](vendor/UPSTREAM.md)
