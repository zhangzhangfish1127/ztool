# ztool

浏览器里的格式转换工具箱：**图片 / 音频 / 视频 / 文档 / 压缩包 / 编码** 六个页签，每个页签左侧有二级导航（该分类下的各个工具）。**本地优先**——绝大多数处理都在浏览器里完成，文件不离开设备；只有 3 件事会用到云端 AI：图片 OCR、语音转文字、文本/文档翻译，且都需要口令。

- 仓库计划地址：`https://github.com/zhangzhangfish1127/ztool`
- 前端：单个 `index.html`，无构建、无 npm、无依赖目录；重型引擎（FFmpeg.wasm 约 32 MB、7z-wasm 约 1.7 MB、qpdf 约 1.7 MB）按需从 CDN 拉取并缓存
- 后端：`worker.js` + `wrangler.toml`，一个 Cloudflare Worker 同时托管静态页面和 `/api/*`
- AI 提供方二选一：**Cloudflare Workers AI**（默认）或 **OpenRouter 指定免费模型**；API Key 只存在 Cloudflare 密钥里，前端接触不到
- 界面支持 **跟随系统 / 浅色 / 深色** 三种主题

## 目录

| 文件 | 说明 |
| --- | --- |
| `index.html` | 全部前端（CSS/JS 内联），静态托管只需这个文件 |
| `worker.js` | 后端：`/api/health`、`/api/auth`（口令校验）、`/api/models`、`/api/ocr`、`/api/asr`、`/api/translate`、可选 `/api/blob`（R2 中转）；除 health 外都要口令 |
| `wrangler.toml` | Worker 配置：assets 绑定、`[ai]` 绑定、`run_worker_first = ["/api/*"]` |
| 密钥 | `AI_PASSWORD`（必填）、`OPENROUTER_API_KEY`、`ZHIPU_API_KEY`（后两个选填，填了才启用对应提供方） |
| `_assetsignore` | 不让 worker.js / wrangler.toml / README 被当成静态文件发布。临时用不带点的名字（GitHub 网页看不到点开头文件），上传后在 GitHub 上改名为 `.assetsignore` |

## 页面结构

顶部页签：**图片 · 音频 · 视频 · 文档 · 压缩包 · 编码**，最右边是 **AI 设置**（弹窗，不占页签）。

每个板块统一是：**输入格式 → 输出格式**，下面是勾选式的**功能**，勾上才展开对应参数。

| 板块 | 本地功能（不联网） | AI 功能（需口令） |
| --- | --- | --- |
| 图片 | 压缩（质量/目标体积）、调整尺寸、水印、填充底色、**拼图**、**ICO**、**主色提取**、**EXIF 查看/清除**、**二维码生成/识别** | **OCR 识字** |
| 音频 | 压缩（码率/采样率/声道）、多段剪辑、调音量、淡入淡出、变速变调、响度标准化、降噪、静音切分、M4R 铃声 | **语音转文字 + SRT 字幕** |
| 视频 | 压缩、裁剪、合并、静音、GIF、压到目标体积、竖屏裁切、封面帧、图片水印 | — |
| 文档 | 合并/拆分/压缩/加密/解密/水印页码、**PDF 页面编辑**、转 Word/图片/文字、图片转 PDF、EPUB 提取、JSON⇄YAML/XML、**JSON 格式化校验**、**文本对比**、**AES 加解密**、**UUID/密码/时间戳**、Office/RTF/iWork 互转 | **文本翻译**、**整篇文档翻译** |
| 压缩包 | 解压 ZIP/TAR/GZ/TGZ/RAR/7Z（含加密包）、打包 ZIP/TAR.GZ、**7Z 加密 / 分卷**、**ZIP 包内增删** | — |
| 编码 | Base64 / Base64URL / Hex / URL / HTML 实体 / SHA-256 / JWT / Data URL、文件转 Data URL | — |

> 说明：OCR / ASR / 翻译 是唯一会把你内容发到云端的功能，其余全部在浏览器内完成。

## 能力清单

| 板块 | 输入 | 输出 |
| --- | --- | --- |
| 图片 | PNG · JPG · WebP · GIF · BMP · AVIF · SVG · HEIC（Safari） | JPG / PNG / WebP / AVIF、拼图 PNG、ICO、二维码 PNG、去 EXIF 的 JPG |
| 音频 | MP3 · M4A/AAC · WAV · FLAC · AIFF · OGG | MP3 / WAV（轻量引擎）、M4A / FLAC / OGG（FFmpeg）、M4R；静音切分输出多段 |
| 视频 | MP4 · MOV · MKV · WebM · AVI | MP4(H.264) / WebM / GIF / MP3 / M4A / WAV / 封面 JPG；多文件合并 |
| 文档 | PDF · 图片 · DOCX · WPS · ET · DPS/PPTX · ODT/ODS/ODP · RTF · Pages/Numbers/Keynote · EPUB · MD · CSV · JSON · XLSX | PDF / PNG / JPG / TXT / HTML / CSV / JSON / DOCX / YAML / XML |
| 压缩包 | ZIP · TAR · GZ · TGZ · RAR · 7Z（含加密包） | 解压原文件、ZIP、TAR.GZ、7Z（AES 加密、-v 分卷）、改过的 ZIP |
| 编码 | 文本 / 文件 | Base64 · Base64URL · Hex · URL · HTML 实体 · SHA-256 · JWT · Data URL、格式化 JSON、AES 密文 |

### 若干实现说明

- **PDF → Word**：按文字层重排段落（手写 OOXML 极简样式）；**PDF 压缩**会栅格化
- **PDF 加密/解密**：`@pdfsmaller/pdf-encrypt`（AES-256）+ qpdf wasm；**PDF 页面编辑**保持原始画质，支持删页/旋转/重排
- **Word / WPS / Markdown → PDF**：调起浏览器打印面板，「存储为 PDF」
- **EPUB**：按 spine 提取正文，样式与图片不保留
- **ZIP 包内增删**：读入 zip → 删条目/补文件 → 导出新 zip
- **AES 文本加解密**：口令 → PBKDF2(150k) → AES-GCM，密文带 `ztool1:` 前缀
- **二维码**：生成用 qrcode-generator，识别用 jsQR（支持反色）

## 部署

### 方式 A：带后端（推荐，Worker + 静态资源一体）

```bash
npx wrangler login
npx wrangler deploy                      # 在含 index.html / worker.js / wrangler.toml 的目录执行
npx wrangler secret put AI_PASSWORD      # 必填：AI 功能口令，不设则 AI 接口一律 503
npx wrangler secret put OPENROUTER_API_KEY   # 选填：想用 OpenRouter 时才需要
npx wrangler secret put ZHIPU_API_KEY        # 选填：想用智谱 BigModel 时才需要
```

部署后得到 `https://ztool.<你的子域>.workers.dev`，打开即完整站点。

- 也可以 Dashboard → Workers & Pages → Create → **Workers Builds** 连 GitHub，构建命令留空、部署命令 `npx wrangler deploy`；`wrangler.toml` 里的 `[ai]` 绑定会自动带上
- `wrangler secret put` 设的密钥只对 Worker 生效，`index.html` 里没有任何密钥
- 可选变量（`wrangler.toml` 的 `[vars]` 或 Dashboard）：`AI_PROVIDER`（`cf` / `openrouter`，默认 `cf`）、`MODEL_VISION`、`MODEL_ASR`、`MODEL_TRANSLATE`、`OPENROUTER_VISION_MODEL`、`OPENROUTER_TEXT_MODEL`
- Workers AI 免费 10,000 neurons/天（UTC 0 点重置）；Workers Free 用完即停，不会扣费

### 方式 B：只要静态版（无后端）

1. GitHub 新建仓库 → **Add file → Upload files** → 上传 `index.html` → Commit
2. Cloudflare Pages → **Connect to Git** → 框架 None、构建命令留空、输出目录 `/` → Deploy
3. 打开 `https://<项目名>.pages.dev`，iPad Safari → 分享 → **添加到主屏幕**

静态部署时 AI 功能会提示连不上后端，其余功能全部可用。

### 可选：R2 大文件中转

`worker.js` 有 `/api/blob`（POST 存、GET 取）。启用需在 `wrangler.toml` 加：

```toml
[[r2_buckets]]
binding = "R2"
bucket_name = "ztool-blob"
```

没绑定时该接口返回 501，其余不受影响。R2 免费额度 10 GB。

## AI 设置怎么用

点顶部最右的 **AI 设置**：

1. **后端地址**：同源部署留空；点「测试连接」。状态只有在**口令校验通过**后才会变成 `已连接 · AI 就绪`；没输口令显示 `已连接 · 未输入口令`，输错显示 `已连接 · 口令错误`（此时 AI 功能也不可用）
2. **AI 提供方**：三选一 —— `Cloudflare Workers AI`、`OpenRouter 指定模型`、`智谱 BigModel 指定模型`
   - 三个提供方共用同一个口令（Key 都在 CF 密钥里）（都在 CF 密钥里）：`Cloudflare Workers AI` / `OpenRouter 指定模型` / `智谱 BigModel 指定模型`
   - 选 OpenRouter：填口令 → 点「拉取免费模型列表」→ Worker 用服务端 Key 拉 `/api/v1/models`，只保留 `pricing=0` 的免费模型，能看图的带 👁 标记；OCR 和翻译各选一个模型（也可留空用默认）
   - 选智谱：点「拉取免费模型列表」会列出内置的免费档模型（`glm-4.6v-flash` `glm-4v-flash` `glm-4.1v-thinking-flash` 能看图，`glm-4.7-flash` `glm-4-flash-250414` 走文本）；留空则默认看图 `glm-4.6v-flash`、文本/翻译 `glm-4.7-flash`
3. **AI 口令**：就是 `AI_PASSWORD`，输入一次存在 `sessionStorage`，关掉标签页需重输
4. 保存后回各页签直接用 OCR / 转写 / 翻译

细节：

- **语音转文字只走 Cloudflare whisper**（OpenRouter 和智谱都没有转写端点），即使提供方选了 OpenRouter / 智谱，ASR 仍打 CF
- 智谱走 OpenAI 兼容接口 `https://open.bigmodel.cn/api/paas/v4/chat/completions`，Key 放 `Authorization: Bearer`，图片按 `image_url.url = data:image/...;base64,...` 传；错误按 429 限流 / 401 Key 无效 / 402 余额不足 / 内容审核分开提示
- 智谱 Key 申请：open.bigmodel.cn → 注册 → 控制台 API Keys 新建，不用绑卡；`glm-4.7-flash`、`glm-4.6v-flash` 属免费档（并发较低，偶发 429）
- OpenRouter 免费池：20 次/分钟、50 次/天（充值过 $10 才是 1000/天），失败请求也计次；上游经常 429，属正常拥塞
- 免费模型报 `No endpoints found`：去 OpenRouter → Settings → Privacy 打开允许训练的开关
- 前端不保存任何 API Key；Key 只存在于 Cloudflare 密钥

## 文件大小与性能

- 上传**不预检大小**：超限时由服务端拒绝并提示原因（413 / 429 / 500 等）
- 浏览器内存是真实上限：单个 2 GB 以上的文件可能直接 OOM，视频转码建议 iPad 上控制在 200 MB / 10 分钟
- Workers 免费版请求体上限约 100 MB；Workers AI 单次推理也有内存与时长限制
- 视频转码耗时约为时长 1–3 倍，请保持页面在前台
- 「压到目标体积」按目标反推码率（单遍），实际体积有 ±20% 偏差
- 解压 RAR / 7Z 会把包读进内存，建议 < 500 MB
- 批量结果用结果区右上角**打包下载**，比逐个点更适合 iOS

## 换 CDN

页面里有一张 `CDN` 表（v4 补充地址在 v4 脚本顶部 `Object.assign(CDN, {...})`），默认 jsdelivr。访问不畅时换 `unpkg.com` / `fastly.jsdelivr.net/npm` / `gcore.jsdelivr.net/npm`。7z-wasm 的两个地址在 v3 脚本顶部（`SZ_JS` / `SZ_WASM`）。

## 已知边界

- **RAR 打包**不支持，只能解压
- **AVIF 导出**取决于浏览器内核，Safari 目前会失败，请用 WebP
- 老 `.doc` / `.wps` 二进制格式只能粗提取文字
- PDF 提取文字默认只读文字层，不联网；扫描件请在「文档 → 格式转换 → 输出 Word/纯文本」下勾选 **使用 AI 识别（OCR）**，或去「图片 → 图片转文字 · AI」
- OCR 用通用视觉模型，手写体/密集表格准确率有限；ASR 是否返回分段取决于模型，拿不到分段时 SRT 退化成整段一条
- 视频封面帧用 `<video>` + canvas，需浏览器能解码该视频
- 「合并成一个视频」与目标体积/裁切/水印/封面帧互斥
- 哈希（SHA-256）需要 https 环境

## 本地预览

```bash
cd ztool
python3 -m http.server 8000     # 前端
npx wrangler dev                # 前后端一起：http://localhost:8787
```
