# ztool

浏览器里的格式转换工具箱：图片、音频、视频、文档、压缩包、编码，加一个可选的云端后端（OCR / 语音转文字 / 翻译）。**本地优先**——默认所有处理都在浏览器里完成，文件不离开设备；只有主动使用「云端」页时才会上传到自己的 Worker。

- 仓库计划地址：`https://github.com/zhangzhangfish1127/ztool`
- 前端：单个 `index.html`，无构建、无 npm、无依赖目录；重型引擎（FFmpeg.wasm 约 32 MB、7z-wasm 约 1.7 MB）按需从 CDN 拉取并缓存
- 后端：`worker.js` + `wrangler.toml`，一个 Cloudflare Worker 同时托管静态页面和 `/api/*`，AI 能力走 Workers AI，不需要自己的服务器
- 界面支持 **跟随系统 / 浅色 / 深色** 三种主题

## 目录

| 文件 | 说明 |
| --- | --- |
| `index.html` | 全部前端（CSS/JS 内联），静态托管只需这个文件 |
| `worker.js` | 后端：`/api/health`、`/api/ocr`、`/api/asr`、`/api/translate`，其余请求转给静态资源 |
| `wrangler.toml` | Worker 配置：assets 绑定、`[ai]` 绑定、`run_worker_first = ["/api/*"]` |
| `_assetsignore` | 不让 worker.js / wrangler.toml / README 被当成静态文件发布。临时用不带点的名字（GitHub 网页看不到点开头文件），上传后在 GitHub 上把文件名改成 `.assetsignore` 即可 |

## 交互结构

每个板块统一是：**输入格式 → 输出格式**，下面是勾选式的**功能**，勾上才展开对应参数。

| 板块 | 功能勾选项 |
| --- | --- |
| 图片 | 压缩图片（质量 / 目标体积 KB）、调整尺寸（最长边 / 宽度 / 百分比）、添加水印、填充背景色 |
| 音频 | 压缩音频（码率 / 采样率 / 声道）、**多段剪辑**（波形拖动选段，多段按顺序拼接）、调整音量、淡入淡出 |
| 视频 | 压缩视频（CRF / 分辨率）、裁剪时长、**合并成一个视频**、静音、GIF 参数 |
| 文档 | 按输入输出组合切换：合并成 PDF、按页拆分、PDF 压缩（清晰度 / JPEG 质量）、合并成单个 txt / docx、A4 排版、每张表一个文件 |
| 压缩包 | 保留目录结构、**输入密码**（加密 ZIP / RAR / 7Z）、压缩级别、自定义包名 |
| 编码 | 强制解码、每 76 字符换行、Hex 大写 |
| 云端 | OCR、语音转文字、翻译（需连接 Worker） |

## 能力清单

| 板块 | 输入 | 输出 |
| --- | --- | --- |
| 图片 | PNG · JPG · WebP · GIF · BMP · AVIF · SVG · HEIC（Safari） | JPG / PNG / WebP / AVIF |
| 音频 | MP3 · M4A/AAC · WAV · FLAC · AIFF · OGG | MP3 / WAV（轻量引擎秒开）、M4A / FLAC / OGG（FFmpeg） |
| 视频 | MP4 · MOV · MKV · WebM · AVI | MP4(H.264) / WebM / GIF / MP3 / M4A / WAV；多文件合并 |
| 文档 | PDF · 图片 · DOCX · **WPS（.wps/.wpt）** · **WPS 表格（.et）** · **WPS 演示（.dps/.pptx）** · **ODT/ODS/ODP** · **RTF** · **Pages / Numbers / Keynote** · MD · CSV · JSON · XLSX | PDF / PNG / JPG / TXT / HTML / CSV / JSON / **DOCX** |
| 压缩包 | ZIP · TAR · GZ · TGZ · **RAR** · **7Z**（含加密包） | 解压原文件、ZIP、TAR.GZ |
| 编码 | 文本 / 文件 | Base64 · Base64URL · Hex · URL · HTML 实体 · SHA-256 · JWT · Data URL |
| 云端 | 图片 / 音频 / 视频 / 文本 | OCR 文字、转写文本、译文 |

### 文档板块的几个说明

- **PDF → Word**：按文字层重排成段落（手写 OOXML，极简样式），复杂版式会简化，扫描件没有文字
- **PDF 压缩**：把每页重绘成 JPEG 再拼回，文字会栅格化，适合扫描件/图片型 PDF
- **Word / WPS → PDF**：调起浏览器打印面板，打印机选「存储为 PDF」（iPad Safari 同样可用）
- **WPS / iWork**：新版 WPS 存的是 OOXML，直接按 docx/xlsx/pptx 读；老版二进制格式做尽力提取，提取不到会提示另存为 .docx；iWork 为私有格式，只能取文档内嵌的预览 PDF / 预览图（旧版可用 index.xml 提文本）
- **老 .et**：二进制表格格式不支持，请另存为 .xlsx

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

### 云端页怎么用

1. 顶部填后端地址（同源部署留空），点**保存地址** → **测试连接**，状态变成 `已连接 · AI 就绪`
2. OCR：多选图片 → 识别文字（单张 ≤ 8 MB）
3. 语音转文字：Whisper，单文件建议 ≤ 12 MB（受 Worker 内存与 30 秒 CPU 限制）
4. 翻译：M2M100，选源语言/目标语言，长文本自动按 1200 字符分段

## 文件大小与性能

- 单文件上限约 **2 GB**（浏览器内存极限），超过会直接拦下
- 超过 300 MB 会给一条提示但继续处理；iPad 上建议单个视频控制在 200 MB、10 分钟以内
- 视频转码耗时约为时长的 1–3 倍，期间请保持页面在前台
- 解压 RAR / 7Z 会把包读进内存，建议 < 500 MB
- 批量结果用结果区右上角**打包下载**，比逐个点下载更适合 iOS

## 换 CDN

页面里有一张 `CDN` 表，默认 jsdelivr。访问不畅时把域名换成 `unpkg.com` / `fastly.jsdelivr.net/npm` / `gcore.jsdelivr.net/npm`，路径部分不变。7z-wasm 的两个地址在 v3 脚本顶部（`SZ_JS` / `SZ_WASM`）。

## 已知边界

- **RAR / 7Z 打包**不支持，只能解压（7-Zip 的 rar 编码器不开放）
- **AVIF 导出**取决于浏览器内核，Safari 目前会失败，请改用 WebP
- 老 `.doc` / `.wps` 二进制格式只能粗提取文字，不保留格式
- PDF 提取文字只对**有文字层**的 PDF 有效，扫描件请用「云端 → OCR」
- 云端 OCR 用的是通用视觉模型，手写体/密集表格准确率有限；转写结果不带时间戳
- 哈希（SHA-256）需要 https 环境
- 云端功能受 Worker 限制：CPU 单次约 30 秒、请求体 100 MB、AI 单文件更大时会直接返回 413

## 本地预览

```bash
cd ztool
python3 -m http.server 8000          # 前端：http://localhost:8000
npx wrangler dev                     # 后端 + 前端：http://localhost:8787
```
