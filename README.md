# ztool

浏览器里的格式转换工具箱：图片、音频、视频、文档、压缩包、编码，加一个**工坊**（PDF 页面编辑、拼图、二维码、AES 等小工具）和一个可选的云端后端（OCR / 语音转文字 / 翻译）。**本地优先**——默认所有处理都在浏览器里完成，文件不离开设备；只有主动使用「云端」页时才会上传到自己的 Worker。

- 仓库计划地址：`https://github.com/zhangzhangfish1127/ztool`
- 前端：单个 `index.html`，无构建、无 npm、无依赖目录；重型引擎（FFmpeg.wasm 约 32 MB、7z-wasm 约 1.7 MB、qpdf 约 1.7 MB）按需从 CDN 拉取并缓存
- 后端：`worker.js` + `wrangler.toml`，一个 Cloudflare Worker 同时托管静态页面和 `/api/*`，AI 能力走 Workers AI，不需要自己的服务器
- 界面支持 **跟随系统 / 浅色 / 深色** 三种主题

## 目录

| 文件 | 说明 |
| --- | --- |
| `index.html` | 全部前端（CSS/JS 内联），静态托管只需这个文件 |
| `worker.js` | 后端：`/api/health`、`/api/ocr`、`/api/asr`（含分段）、`/api/translate`、可选 `/api/blob`（R2 中转） |
| `wrangler.toml` | Worker 配置：assets 绑定、`[ai]` 绑定、`run_worker_first = ["/api/*"]` |
| `_assetsignore` | 不让 worker.js / wrangler.toml / README 被当成静态文件发布。临时用不带点的名字（GitHub 网页看不到点开头文件），上传后在 GitHub 上把文件名改成 `.assetsignore` 即可 |

## 交互结构

每个板块统一是：**输入格式 → 输出格式**，下面是勾选式的**功能**，勾上才展开对应参数。

| 板块 | 功能勾选项 |
| --- | --- |
| 图片 | 压缩图片（质量 / 目标体积 KB）、调整尺寸（最长边 / 宽度 / 百分比）、添加水印、填充背景色 |
| 音频 | 压缩音频（码率 / 采样率 / 声道）、多段剪辑（波形拖动）、调整音量、淡入淡出、**变速变调**、**响度标准化**、**降噪**、**静音切分**、**铃声 M4R** |
| 视频 | 压缩视频（CRF / 分辨率）、裁剪时长、合并成一个视频、静音、GIF 参数、**压到目标体积**、**竖屏 / 方形裁切**、**截取封面帧**、**图片水印** |
| 文档 | 合并成 PDF、按页拆分、PDF 压缩、PDF 加密 / 解密、PDF 加水印与页码、转 DOCX / 图片 / 文本、Word·WPS→PDF（打印）、JSON→YAML / XML、EPUB→TXT·HTML |
| 压缩包 | 保留目录结构、输入密码（解压加密 ZIP / RAR / 7Z）、压缩级别、自定义包名、**输出 7Z（可加密）**、**7Z 分卷** |
| 编码 | 强制解码、每 76 字符换行、Hex 大写 |
| 工坊 | PDF 页面编辑、ZIP 包内增删、拼图、ICO、主色提取、EXIF 查看 / 清除、二维码生成与识别、JSON 工具、文本对比、AES 加解密、UUID / 密码 / 时间戳 |
| 云端 | OCR、语音转文字（可输出 SRT 字幕）、文本翻译、整篇文档翻译 |

## 能力清单

| 板块 | 输入 | 输出 |
| --- | --- | --- |
| 图片 | PNG · JPG · WebP · GIF · BMP · AVIF · SVG · HEIC（Safari） | JPG / PNG / WebP / AVIF |
| 音频 | MP3 · M4A/AAC · WAV · FLAC · AIFF · OGG | MP3 / WAV（轻量引擎秒开）、M4A / FLAC / OGG（FFmpeg）、M4R 铃声；静音切分会输出多段 |
| 视频 | MP4 · MOV · MKV · WebM · AVI | MP4(H.264) / WebM / GIF / MP3 / M4A / WAV / 封面 JPG；多文件合并 |
| 文档 | PDF · 图片 · DOCX · WPS（.wps/.wpt）· WPS 表格（.et）· WPS 演示（.dps/.pptx）· ODT/ODS/ODP · RTF · Pages / Numbers / Keynote · **EPUB** · MD · CSV · JSON · XLSX | PDF / PNG / JPG / TXT / HTML / CSV / JSON / DOCX / YAML / XML |
| 压缩包 | ZIP · TAR · GZ · TGZ · RAR · 7Z（含加密包） | 解压原文件、ZIP、TAR.GZ、**7Z（可 AES 加密、可 -v 分卷）** |
| 编码 | 文本 / 文件 | Base64 · Base64URL · Hex · URL · HTML 实体 · SHA-256 · JWT · Data URL |
| 工坊 | PDF / ZIP / 图片 / 文本 | 新 PDF、新 ZIP、拼图 PNG、ICO、色板、去 EXIF 的 JPG、二维码 PNG、格式化 JSON、AES 密文 |
| 云端 | 图片 / 音频 / 视频 / 文本 / TXT·MD·DOCX | OCR 文字、转写文本 + SRT、译文、整篇译文 |

### 文档板块的几个说明

- **PDF → Word**：按文字层重排成段落（手写 OOXML，极简样式），复杂版式会简化，扫描件没有文字
- **PDF 压缩**：把每页重绘成 JPEG 再拼回，文字会栅格化，适合扫描件/图片型 PDF
- **PDF 加密 / 解密**：加密走 `@pdfsmaller/pdf-encrypt`（AES-256，退回 RC4），解密走 qpdf wasm；密码只在本机使用
- **PDF 水印**：中文字样先用画布渲染成图片再贴到每页，可同时加底部页码
- **Word / WPS / Markdown → PDF**：调起浏览器打印面板，打印机选「存储为 PDF」（iPad Safari 同样可用）
- **WPS / iWork**：新版 WPS 存的是 OOXML，直接按 docx/xlsx/pptx 读；iWork 为私有格式，取内嵌预览 PDF / 预览图
- **EPUB**：按 spine 顺序提取正文文字与段落，样式和图片不保留

## 工坊

| 卡片 | 能做什么 |
| --- | --- |
| PDF 页面编辑 | 逐页缩略图，支持删除（可恢复）、旋转 90°、左右调整顺序，导出时保持原始画质 |
| ZIP 包内增删 | 打开 zip → 删条目 / 补文件 → 导出新 zip |
| 拼图 | 竖向长图 / 两列网格 / 左右并排，可设留白、底色、长图输出宽度 |
| ICO / favicon | 一张方图生成含 16–256 多尺寸的 .ico |
| 主色提取 | 量化取色后做色差去重，点色块复制 HEX |
| EXIF 查看 / 清除 | 解析机型、时间、参数、GPS；「清除」用 canvas 重编码成无 EXIF 的 JPG |
| 二维码 | 生成（可下载 PNG）/ 识别图片中的二维码（jsQR，支持反色） |
| JSON 工具 | 格式化、压缩、校验（出错时报位置） |
| 文本对比 | 逐行 diff，新增标绿、删除标红并计数 |
| AES 加解密 | 口令 → PBKDF2(150k) → AES-GCM，密文以 `ztool1:` 前缀的 base64 呈现 |
| 杂项 | UUID v4、随机密码、时间戳与日期互转 |

## 部署

### 方式 A：带后端（推荐，Worker + 静态资源一体）

在电脑或 iPad 的终端里（需要 Node.js 与 Cloudflare 账号）：

```bash
npx wrangler login          # 首次登录
npx wrangler deploy         # 在包含 index.html / worker.js / wrangler.toml 的目录执行
```

部署成功后拿到 `https://ztool.<你的子域>.workers.dev`，打开即是完整站点，`/api/*` 由 worker.js 处理，其余路径走 `index.html`。

- 也可以不碰命令行：Cloudflare Dashboard → Workers & Pages → Create → **Workers Builds** 连 GitHub 仓库，构建命令留空，部署命令 `npx wrangler deploy`
- Workers AI 在 Workers 免费额度内可用（每天有额度上限），无需单独申请
- 页面里的「云端」地址留空即可，同源会自动走 `/api`

### 方式 B：只要静态版（无后端）

1. GitHub 新建仓库 → **Add file → Upload files** → 上传 `index.html` → Commit
2. Cloudflare Pages → **Connect to Git** → 框架选 None、构建命令留空、输出目录 `/` → Deploy
3. 打开 `https://<项目名>.pages.dev`，iPad Safari → 分享 → **添加到主屏幕**

静态部署时「云端」页会显示「未连接」，其他功能全部可用。

### 可选：给云端加大文件中转（R2）

`worker.js` 里有 `/api/blob`（PUT 存、GET 取）。要启用需在 `wrangler.toml` 增加绑定：

```toml
[[r2_buckets]]
binding = "R2"
bucket_name = "ztool-blob"
```

没绑定时该接口返回 501 并说明，其余接口不受影响。R2 免费额度 10 GB。

### 云端页怎么用

1. 顶部填后端地址（同源部署留空），点**保存地址** → **测试连接**，状态变成 `已连接 · AI 就绪`
2. OCR：多选图片 → 识别文字（单张 ≤ 8 MB）
3. 语音转文字：Whisper，单文件建议 ≤ 12 MB；勾「输出 SRT 字幕」后按模型返回的分段生成时间轴
4. 翻译：M2M100，选源语言/目标语言，长文本自动按 1200 字符分段
5. 文档翻译：上传 TXT / MD / DOCX，逐段翻译后输出译文（DOCX 只取正文文字）

## 文件大小与性能

- 单文件上限约 **2 GB**（浏览器内存极限），超过会直接拦下
- 超过 300 MB 会给一条提示但继续处理；iPad 上建议单个视频控制在 200 MB、10 分钟以内
- 视频转码耗时约为时长的 1–3 倍，期间请保持页面在前台
- 「压到目标体积」按目标大小反推码率（单遍），实际体积可能有 ±20% 偏差
- 变速变调先重采样到 48 kHz 再改采样率，避免低采样率音频变调失真
- 解压 RAR / 7Z 会把包读进内存，建议 < 500 MB
- 批量结果用结果区右上角**打包下载**，比逐个点下载更适合 iOS

## 换 CDN

页面里有一张 `CDN` 表（v4 的补充地址在 v4 脚本顶部 `Object.assign(CDN, {...})`），默认 jsdelivr。访问不畅时把域名换成 `unpkg.com` / `fastly.jsdelivr.net/npm` / `gcore.jsdelivr.net/npm`，路径部分不变。7z-wasm 的两个地址在 v3 脚本顶部（`SZ_JS` / `SZ_WASM`）。

## 已知边界

- **RAR 打包**不支持，只能解压（7-Zip 的 rar 编码器不开放）
- **AVIF 导出**取决于浏览器内核，Safari 目前会失败，请改用 WebP
- 老 `.doc` / `.wps` 二进制格式只能粗提取文字，不保留格式
- PDF 提取文字只对**有文字层**的 PDF 有效，扫描件请用「云端 → OCR」
- 云端 OCR 用的是通用视觉模型，手写体/密集表格准确率有限；Whisper 该接口是否返回分段取决于模型，拿不到分段时 SRT 会退化成整段一条
- 视频封面帧用 `<video>` + canvas 抓取，需要浏览器能解码该视频（常见 MP4 / WebM 均可）
- 「合并成一个视频」与目标体积 / 裁切 / 水印 / 封面帧互斥，同时勾选会提示先取消合并
- 音频「多段剪辑」的片段来自波形选区，手动输入起止时间同样生效
- 哈希（SHA-256）需要 https 环境
- 云端功能受 Worker 限制：CPU 单次约 30 秒、请求体 100 MB、AI 单文件更大时会直接返回 413

## 本地预览

```bash
cd ztool
python3 -m http.server 8000          # 前端：http://localhost:8000
npx wrangler dev                     # 后端 + 前端：http://localhost:8787
```
