# 雪夜来信 · Snowletter

> 一封会下雪、可以改写的圣诞来信。

为这次需求专门设计与编写的圣诞互动网站：**手机浏览器直接打开，所有页面文案都能在独立后台里修改，点一下「发布更新」，已打开的手机页面会自动同步。**

不是模板拼装：水晶球里的雪国邮局、星愿树、信封、火漆印、星愿彩球和图标全部是为「雪夜来信」原创绘制的内嵌 SVG / CSS；页面不请求任何外部字体、图片、CDN 或第三方脚本。背景铃音由 Web Audio 在浏览器里现场合成，是一段原创的八小节雪夜摇篮曲。

> **本次工作区的交付状态：** 服务已经在本机启动（`http://localhost:3000`，同一 Wi-Fi 手机可访问 `http://192.168.0.104:3000`）。后台已预置一个初始密码（写在本次交付回复里，不存进项目文件）；登录后请先点左下角「修改密码」，换成只有你知道的密码。如果你复制一份**全新**项目（没有 `data/auth.json`）启动，第一次打开 `/admin` 时就会引导你设置自己的密码。

![手机首屏](screenshots/01-mobile-first-screen.png)

## 这里有什么

- **一个完整可运行的网站**：Node.js 服务 + 手机优先的互动页面 + 密码保护的中文内容后台。
- **一个专属圣诞故事**：「把整个冬天，寄给你」——摇晃水晶球、拆开手写信、点亮三件小事、拆开六颗星愿彩球、看圣诞倒计时。
- **一个真正的中文后台**：6 个栏目、74 处可编辑文字，带字数提示、实时手机预览、未保存状态、撤销、本地草稿恢复、恢复初始文案、修改密码。无需改代码。
- **手机上的完整体验**：响应式布局、触控与键盘操作、本地保存打卡状态、可开合的信件、可选的雪夜铃音、`prefers-reduced-motion` 适配。
- **可以装进手机主屏幕**：PWA 清单、原创图标、Service Worker 缓存；通过 HTTPS 打开后，断网也能重新打开页面和最近发布的内容。
- **可以直接用 Visual Studio Code 打开**：标准工程结构，附 `.vscode/launch.json` 与 `.vscode/tasks.json`，按 F5 即可启动。

## 三步开始使用

### 1. 启动网站

需要 [Node.js](https://nodejs.org/) 20 或更高版本（当前电脑已具备）。网站运行本身**零第三方依赖**，不需要先安装任何 npm 包。

**Windows 最简单：** 双击项目里的 [`start.cmd`](start.cmd)。会自动打开浏览器并显示手机访问地址；关闭黑色窗口即停止网站。

**用 Visual Studio Code（推荐改代码时使用）：**

1. 打开 VS Code，选择「文件 → 打开文件夹」，选中整个 `snowletter` 文件夹。
2. 按 `F5`，在调试配置里选「雪夜来信：启动服务」。
3. 如果没有弹出浏览器，按下文地址手动打开即可。

> 不要用 VS Code 的 Live Server 插件打开：本项目的后台、实时同步和保存都需要 Node 服务，不是纯静态网页。

**如果要重新启动：** 先双击项目里的 [`stop.cmd`](stop.cmd)（或在终端执行 `npm run stop`）停止已经在后台运行的旧服务，再按 F5 / 双击 `start.cmd`；否则 3000 端口可能被旧进程占用。`stop.cmd` 只会结束 `data/server.pid` 记录的雪夜来信进程，不会影响其他 Node 程序。

**用终端：**

```powershell
cd snowletter
npm start          # 等价于 node server.js
```

启动后终端会打印：

```text
本机打开   http://localhost:3000
手机打开   http://192.168.x.x:3000   （手机和电脑连同一个 Wi-Fi）
内容后台   http://localhost:3000/admin
```

### 2. 在手机上打开

让手机和电脑连接**同一个 Wi-Fi**，然后任选一种方式：

- 用手机相机 / 微信扫一扫项目根目录的 [`手机扫码打开.png`](手机扫码打开.png)；
- 或者在手机浏览器里输入终端打印的 `http://192.168.x.x:3000`。

后台左侧「手机访问」卡片也会显示当前可用的地址，点一下即可复制（换 Wi-Fi 或 IP 变了，以那里为准）。

如果手机连不上：

1. 确认手机和电脑在同一个局域网，且路由器没有开启「访客网络隔离 / AP 隔离」；
2. Windows 首次启动 Node.js 时若弹出防火墙提示，请允许「专用网络」；或手动放行 TCP 3000 端口；
3. 地址要用电脑的局域网 IP（如 `192.168.0.104`），**不是** `localhost`；
4. 仍然不行时，把网站部署到公网（见下文「放到公网」）或临时使用 Cloudflare 隧道。

想更换局域网 IP 二维码时重新生成即可：

```powershell
npm install   # 仅首次：安装生成二维码 / 跑测试用的开发工具
npm run qr
```

### 3. 进入后台改文字

1. 电脑或手机打开 `http://localhost:3000/admin`（手机也可以用 `http://电脑IP:3000/admin`）。
2. **第一次进入**：页面会请你设置一个只属于自己的后台密码（8–128 个字符）。以后每次用这个密码登录。
3. 左侧选择栏目，直接改输入框里的字。右侧手机预览会跟着输入即时变化；**此时访客还看不到**。
4. 点右上角「发布更新」（或按 `Ctrl + S`）。提示「发布成功」后，手机端刷新或保持打开都会看到新文字。

第一次设置为后台设密时，请只在你信任的局域网内操作，或者在一开始就通过环境变量 `ADMIN_PASSWORD` 预置密码（见下文）。

![后台编辑器](screenshots/07-admin-editor.png)

## 后台能改什么

| 栏目 | 可以修改的内容 |
| --- | --- |
| 01 首页与品牌 | 品牌中英文名、年份、展示日期、浏览器 / 分享标题与描述、首屏眉题、收件人称呼、大标题两行、开场白、两个按钮文字、水晶球铭牌与提示、倒计时标题、圣诞节当天祝福 |
| 02 手写信 | 栏目标题与引导语、信封收件人与拆信提示、信纸标题、称呼、整封正文、结尾祝福、落款签名、写信日期、P.S. 附言、收信按钮文字 |
| 03 三件小事 | 栏目标题、引导语、进度标题，以及三张卡片的标题、描述、点亮后的提示 |
| 04 六颗星愿 | 栏目标题、引导语、未拆彩球时的引导句与提示、拆开后的提示，以及六颗彩球各自的标签和悄悄话 |
| 05 结尾与页脚 | 循环横幅、收尾英文眉题、收尾两行大字、寄语、页脚署名、英文小字、后台入口文字、回顶部按钮文字 |
| 06 页面设置 | 显示 / 隐藏圣诞倒计时、开启 / 关闭飘雪、一键恢复初始文案 |

小细节：

- 每个输入框右上角都有**字数 / 上限**，服务端也会二次校验，超长或留空不会被保存。
- **换行**：开场白、信纸正文、结尾祝福等支持换行；信纸正文用**空行分段**。
- 标题写得很长也没关系：页面会自动缩小字号，缩到约 62% 仍放不下时自动换行；320px 宽的小屏也不会横向溢出。
- 输入时草稿自动保存在这个浏览器里。若刷新或关掉页面，下次登录后台会询问是否恢复未发布草稿。
-「撤销更改」回到上次发布版本；「恢复初始文案」先进入草稿，**仍要点击「发布更新」才会对外生效**。
- 实时预览里，切换栏目时手机预览会自动跳到对应区域（「手写信」栏目会直接在预览里展开信纸）。
- 后台里可以「修改密码」（其他设备会被登出）和「退出登录」。

## 放到公网（让手机用流量也能打开）

局域网使用已经足够；若想发链接给远方的朋友、或者在手机流量下打开，需要把 Node 服务部署到有 HTTPS 的地方。**启用 HTTPS 后，手机浏览器还能把网站「添加到主屏幕」，PWA 离线功能才会生效。**

### 方式 A：Docker + 反向代理（VPS、NAS、云服务器都适用）

仓库已带 `Dockerfile` 与 `docker-compose.yml`。在项目目录里：

```powershell
$env:ADMIN_PASSWORD = "换成一个你自己的强密码"
$env:PUBLIC_URL = "https://你的域名"
docker compose up -d --build
```

数据保存在 Docker 卷 `snowletter-data` 中（映射到容器内 `/app/var`，即 `DATA_DIR=/app/var`）。更新镜像不会丢文案和密码。

再用 Caddy / Nginx 把 HTTPS 反代到 `127.0.0.1:3000`。用 Caddy 只需一个 `Caddyfile`：

```caddyfile
snowletter.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

然后设置环境变量 `TRUST_PROXY=1`、`PUBLIC_URL=https://snowletter.example.com`，让服务正确识别 HTTPS 和真实访问 IP；如果不用 Docker，直接 `HOST=127.0.0.1 PORT=3000 TRUST_PROXY=1 ... node server.js`。

> 给公网部署时，**务必**设置 `ADMIN_PASSWORD`（8 个字符以上），并设置 `TRUST_PROXY=1` 使登录限流按真实客户端 IP 生效。不要把未设置后台密码的实例直接暴露在公网上。

### 方式 B：Render / Railway 等支持持久磁盘的平台

1. 新建 Web Service，连接你的代码仓库，运行环境 Node.js ≥ 20，启动命令 `node server.js`。
2. 环境变量设置：
   - `ADMIN_PASSWORD`：你的强密码（首次启动时生效）
   - `HOST=0.0.0.0`
   - `TRUST_PROXY=1`
   - `PUBLIC_URL=https://你的站点域名`
   - `DATA_DIR=/var/data`（按平台允许挂载磁盘的路径调整）
3. 挂载一个持久磁盘 / Volume 到 `DATA_DIR`（例如 `/var/data`），否则重新部署后 `content.json` 和 `auth.json` 会丢。

部署完成后，打开一次 `https://你的域名/admin`，用 `ADMIN_PASSWORD` 登录即可。生成公网扫码卡片：

```powershell
node scripts/make-qr.mjs https://你的域名
```

会得到 `手机扫码打开-公网.png`（文件名在第二个参数里指定）。

### 方式 C：临时公网链接（Cloudflare Quick Tunnel）

不想买服务器时，可以临时用 Cloudflare 的免费快速隧道：

```powershell
# 另开一个终端，先让网站跑在 3000 端口
cloudflared tunnel --url http://localhost:3000
```

命令会打印一个 `https://xxx.trycloudflare.com` 地址。把地址生成二维码：

```powershell
node scripts/make-qr.mjs https://xxx.trycloudflare.com 手机扫码打开-公网.png
```

这种方式适合临时分享，**隧道窗口关闭后链接就会失效**；不建议作为长期入口。公开前请确认后台已设好强密码。

### 数据与备份

运行时数据都在 `DATA_DIR`（本机默认是项目里的 `data/`）：

- `content.json`：当前已发布文案 + 版本号 + 更新时间。**备份它就等于备份了所有线上文字。**
- `auth.json`：后台密码的 scrypt 加盐摘要与创建时间，**不保存明文密码**。
- `default-content.json`：初始模板，供「恢复初始文案」使用；升级覆盖代码时请保留你的 `content.json` 与 `auth.json`。

**忘记后台密码：** 停掉服务，删除 `data/auth.json`（或你的 `DATA_DIR/auth.json`），重新启动，打开 `/admin` 即可重设；已发布文案不受影响。如果环境变量 `ADMIN_PASSWORD` 仍然存在，它会重新生效，请同时更新或删除它。

## 目录结构

```text
snowletter/
├─ server.js                 零运行时依赖的 Node HTTP 服务（API、认证、SSE、静态资源）
├─ lib/content.js            文案结构、字数上限与服务端校验
├─ data/
│  └─ default-content.json   初始文案模板
├─ public/
│  ├─ index.html             互动页面结构 + 原创 SVG 插画
│  ├─ styles.css             响应式样式与动效
│  ├─ app.js                 水晶球、飘雪、音乐盒、拆信、打卡、星愿、倒计时、SSE
│  ├─ admin.html / admin.css / admin.js   中文内容后台 + 实时手机预览
│  ├─ sw.js / manifest.webmanifest        PWA 离线与安装
│  └─ icons/                 原创 SVG 与自动渲染的 PNG 图标
├─ scripts/
│  ├─ generate-icons.mjs     `npm run icons`
│  ├─ make-qr.mjs            `npm run qr`
│  ├─ capture-showcase.mjs   用全新数据重拍展示截图
│  └─ stop.mjs               `npm run stop` / stop.cmd 停止服务
├─ tests/
│  ├─ api.test.mjs           25 项接口、权限、校验、持久化测试
│  └─ e2e.mjs                27 项真实浏览器端到端验收
├─ .vscode/                  F5 调试配置与后台任务
├─ screenshots/              真实运行截图
├─ start.cmd / start.sh      Windows / macOS-Linux 一键启动
├─ stop.cmd                  停止后台服务（避免端口冲突）
├─ Dockerfile / docker-compose.yml
├─ .env.example
└─ README.md
```

## 环境变量

复制 `.env.example` 为 `.env` 后修改；服务启动时会自动读取项目根目录的 `.env`（已存在再改系统环境变量也可以）。`.env` 已列入 `.gitignore`，不要发给别人。

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `PORT` | `3000` | 网站端口 |
| `HOST` | `0.0.0.0` | 监听地址；只允许本机访问可改 `127.0.0.1` |
| `ADMIN_PASSWORD` | 无 | 首次启动时预置后台密码（8–128 字符）；不设则由首次访问 `/admin` 设置 |
| `PUBLIC_URL` | 无 | 公网完整地址，后台侧栏会把手机访问地址显示为它 |
| `TRUST_PROXY` | `0` | 在 HTTPS 反代后设为 `1`，以识别 HTTPS 与 `X-Forwarded-*` |
| `DATA_DIR` | `./data` | `content.json` 与 `auth.json` 的保存目录 |
| `SESSION_DAYS` | `7` | 后台登录保持天数 |
| `AUTH_MAX_ATTEMPTS` | `10` | 10 分钟内同一 IP 允许的登录/密码错误次数 |
| `AUTO_OPEN` | `0` | 启动后是否自动打开本机浏览器（`start.cmd` 会设置 `1`） |
| `NO_OPEN` | `0` | 设为 `1` 时即使 `AUTO_OPEN=1` 也不打开浏览器 |

## 给技术同学：实现要点与二次开发

### 架构

- 纯 Node.js 内置模块（`http`、`fs`、`crypto` 等）实现服务端，Node 20+ 可跑，无运行时 `npm install` 需求。
- 内容与模板由 [`lib/content.js`](lib/content.js) 的 `CONTENT_SPEC` 定义结构与上限；服务端只接受清洗后的合法结构。
- 页面保存后，服务端通过 `GET /api/events`（SSE）广播更新；[`public/app.js`](public/app.js) 收到后拉取 `/api/content` 并重新渲染，保留拆信、彩球、打卡等状态。
- 后台发布前所有预览通过 `postMessage` 把草稿传给同源 iframe，**不写服务器**；点击发布才调用 `PUT /api/admin/content`。
- 后台草稿另外保存在浏览器 `localStorage` 里用于误刷新恢复，不包含任何密码。

### 安全管理

- 密码使用 `crypto.scrypt` + 16 字节随机盐，`timingSafeEqual` 验证；不存明文，不在日志打印。
- 会话 Cookie：`HttpOnly`、`SameSite=Strict`、7 天（HTTPS 下自动加 `Secure`）；修改密码清空所有会话。
- 所有修改类后台接口要求 `X-Requested-With` 请求头 + 同源 `Origin` 校验；并限制 96KB 请求体、JSON 类型、逐字段长度/类型/条数。
- 页面启用 CSP、`nosniff`、`Referrer-Policy`、`X-Frame-Options`；后台加 `noindex`；静态文件路径防穿越。
- 登录失败按 IP 限流 10 次 / 10 分钟；`TRUST_PROXY=1` 时取 `X-Forwarded-For`。
- 所有后台文字用 `textContent` 写入页面，不存在文案中的 HTML 注入。

### 换个颜色或加字段

- 主题颜色集中在 [`public/styles.css`](public/styles.css) 顶部的 CSS 变量里（`--forest`、`--gold`、`--paper` 等）。
- 新增可编辑文案：在 `lib/content.js` 的 `CONTENT_SPEC` 中加字段和 `max`，在 `data/default-content.json` 里加默认文字；在 `public/index.html` 对应元素加 `data-bind="区块.字段"`；再在 `public/admin.js` 的 `buildPanels()` 中加一个 `field(...)` 描述即可自动生成表单和校验。
- 注意：`data/content.json` 存在时用已发布内容；想套用新的默认模板，请在后台「页面设置 → 恢复初始文案 → 发布更新」。

### 原创设计说明

- 所有插画均为手写内嵌 SVG：雪国邮局、教堂、松林、邮筒、雪人、路灯、月亮与雪橇；星愿树、礼物、彩球和图标。
- 页面不加载任何外部资源，断网除首次访问外仍可用（在 HTTPS / localhost 已安装 PWA 的情况）。
- 雪夜铃音在 `public/app.js` 的 `MusicBox` 类里合成，和弦进行为 F – C/E – Dm7 – B♭ – F/A – B♭ – C – F。

## 测试与验收

网站运行不需要安装依赖；跑测试 / 重新生成图标 / 生成扫码卡片需要开发工具：

```powershell
npm install            # 只安装 devDependencies：playwright-core、qrcode
npm test               # 25 项接口、安全、校验、SSE、重启持久化测试
npm run test:e2e       # 27 项真实 Chrome 端到端验收（约 40 秒）
npm run icons          # 从原创 SVG 重新生成 PWA PNG 图标
npm run qr             # 用当前局域网地址重新生成手机扫码卡片
```

测试会自动在系统临时目录启动独立服务器，**不会修改正式 `data/` 中的内容**。端到端测试需要本机有 Chrome 或 Edge；如果不在默认路径，请设置环境变量 `CHROME_PATH`。

已通过的真实测试包括：

- 320 / 360 / 390 / 430 / 768 / 1024 / 1440 像素宽度无横向溢出；
- 水晶球摇晃动画、铃音开关、拆信 / 收信 / 再拆开、键盘拆星愿、打卡刷新后保留；
- 后台首次设密、错误提示、同源与未登录拦截、422 字段错误、发布、SSE 自动更新、刷新后持久化；
- 手机预览跳转并展开手写信、草稿刷新恢复、撤销、改密码、退出、旧密码失效、恢复默认；
- 长文案自动缩放 / 换行、后台手机尺寸适配、输入框可访问标签、减少动态效果模式；
- Service Worker 注册、断网刷新仍可显示三件小事与已缓存内容。

## 截图

| 手机首屏 | 拆开手写信 |
| --- | --- |
| ![手机首屏](screenshots/01-mobile-first-screen.png) | ![手写信](screenshots/03-mobile-letter.png) |

| 六颗星愿 | 后台实时预览 |
| --- | --- |
| ![六颗星愿](screenshots/04-mobile-wishes.png) | ![后台编辑器](screenshots/07-admin-editor.png) |

| 三件小事 | 后台「手写信」与实时预览 |
| --- | --- |
| ![三件小事](screenshots/10-mobile-rituals.png) | ![后台手写信栏目](screenshots/12-admin-letter.png) |

| 后台手机版 | 长标题自动适配（20 字标题） |
| --- | --- |
| ![后台手机版](screenshots/08-admin-mobile.png) | ![长标题适配](screenshots/11-mobile-long-title.png) |

![桌面首屏](screenshots/06-desktop-first-screen.png)

![桌面整页](screenshots/05-desktop-full.png)

其他原图：[手机整页长图](screenshots/02-mobile-full.png) · [首次设置密码界面](screenshots/09-admin-setup.png)

## 常见问题

**为什么手机打不开 `localhost:3000`？**  
`localhost` 指的是打开网页的设备自己。手机要使用电脑的局域网 IP（后台侧栏和终端会给出），或者使用部署后的公网 HTTPS 地址。

**扫码后微信里打不开 / 样式不一样？**  
推荐点右上角「在浏览器打开」，用手机自带浏览器（Safari / Chrome / Edge 等）。「添加到主屏幕」在 HTTPS 下可用；局域网 HTTP 页面也能正常浏览和互动，但浏览器不会安装 Service Worker。

**发布后手机没变化？**  
正常情况 1 秒内会通过 SSE 自动刷新文案；若网络断开，刷新页面即可。确认后台状态是「已发布」而不是「有未保存修改」，并检查手机连接的是同一台服务地址。

**可以给不同朋友发不同内容吗？**  
当前是单份站点文案，发布一次所有访客看到同一份；想送给不同的人，可以复制一份项目文件夹并用不同端口 / 不同部署。也可以直接改文案重新发布。

**3000 端口被占用？**  
设置 `PORT=3001`（或任意空闲端口）后重新启动，手机地址里的端口也随之改变；重新运行 `npm run qr` 更新二维码。

**后台密码忘了？**  
见上文「数据与备份」：停服务 → 删除 `DATA_DIR/auth.json` → 重启 → 首次进入重设。或在首次启动前通过 `ADMIN_PASSWORD` 设置。

---

雪夜来信 · 把整个冬天，寄给你。  
愿你十二月有雪，有光，有盼头。
