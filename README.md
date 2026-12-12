# ztool

浏览器里的格式转换工具箱。**一个 `index.html` 就是全部**，纯前端运行，文件不离开设备。部署到 GitHub + Cloudflare Pages 后，iPad 用 Safari 打开即用，也能「添加到主屏幕」当 App。

- 仓库计划地址：`https://github.com/zhangzhangfish1127/ztool`（页脚已挂这个链接，仓库建好后即可用）
- 无构建、无 npm、无依赖目录；重型引擎（FFmpeg.wasm 约 32 MB）按需从 CDN 拉取并缓存
- 界面支持 **跟随系统 / 浅色 / 深色** 三种主题，右上角一键切换

## 交互结构

每个板块统一是：**输入格式 → 输出格式**，下面是勾选式的**功能**，勾上才展开对应参数。  
例如图片页勾「压缩图片」会出现质量和目标体积，勾「添加水印」出现文字、位置、不透明度。

| 板块  | 功能勾选项                                                              |
| --- | ------------------------------------------------------------------ |
| 图片  | 压缩图片（质量 / 目标体积 KB）、调整尺寸（最长边 / 宽度 / 百分比）、添加水印（文字 / 位置 / 不透明度）、填充背景色 |
| 音频  | 压缩音频（码率 / 采样率 / 声道）、裁剪片段、调整音量（dB）、淡入淡出                             |
| 视频  | 压缩视频（CRF / 分辨率）、裁剪时长、静音、GIF 参数（帧率 / 宽度）                            |
| 文档  | 按输入输出组合自动切换：合并成 PDF、按页数拆分、输出清晰度、合并成单个 txt、A4 排版、每张表一个文件、首行作为字段名    |
| 压缩包 | 保留目录结构、调整压缩级别、自定义包名                                                |
| 编码  | 强制解码、每 76 字符换行、Hex 大写                                              |

## 能力清单

| 板块  | 输入                                                       | 输出                                                                  |
| --- | -------------------------------------------------------- | ------------------------------------------------------------------- |
| 图片  | PNG · JPG · WebP · GIF · BMP · AVIF · SVG · HEIC（Safari） | JPG / PNG / WebP / AVIF                                             |
| 音频  | MP3 · M4A/AAC · WAV · FLAC · AIFF · OGG                  | MP3 / WAV（轻量引擎秒开）、M4A / FLAC / OGG（FFmpeg）                          |
| 视频  | MP4 · MOV · MKV · WebM · AVI                             | MP4(H.264) / WebM / GIF / MP3 / M4A / WAV                           |
| 文档  | PDF · 图片 · DOCX · MD · CSV · JSON · XLSX                 | PDF / PNG / JPG / TXT / HTML / CSV / JSON                           |
| 压缩包 | ZIP · TAR · GZ · TGZ                                     | 解压原文件、ZIP、TAR.GZ（不支持 RAR / 7z）                                      |
| 编码  | 文本 / 文件                                                  | Base64 · Base64URL · Hex · URL · HTML 实体 · SHA-256 · JWT · Data URL |

## 部署（约 5 分钟，iPad 上即可完成）

### 1. 传到 GitHub

1. Safari 打开 [github.com](https://github.com) → **+ → New repository**，仓库名建议 `ztool`，选 Public
2. 进入仓库 → **Add file → Upload files**，从「文件」App 选中 `index.html` 上传
3. **Commit changes**

### 2. 接到 Cloudflare Pages

1. [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages → Create → Pages → Connect to Git**
2. 选仓库 → **Begin setup**
3. 构建设置：Framework preset **None**，Build command **留空**，Build output directory **`/`**
4. **Save and Deploy**，拿到 `https://<项目名>.pages.dev`

以后改了 `index.html`，重新上传覆盖，Cloudflare 会自动重新发布。

### 3. iPad 使用

- Safari 打开 `*.pages.dev` → 分享 → **添加到主屏幕**
- 转换结果点「下载」后，去「文件」App 的下载目录取

> 也可以只走 GitHub Pages：仓库 **Settings → Pages → Deploy from a branch → main / (root)**。

## 文件大小

- 单文件上限约 **2 GB**（浏览器内存极限），超过会直接拦下
- 超过 300 MB 会给一条提示但继续处理；iPad 上建议单个视频控制在 200 MB、10 分钟以内
- 视频转码耗时约为时长的 1–3 倍，期间请保持页面在前台
- 批量结果用结果区右上角**打包下载**，比逐个点下载更适合 iOS

## 换 CDN

页面里有一张 `CDN` 表，默认 jsdelivr。访问不畅时把域名换成 `unpkg.com` / `fastly.jsdelivr.net/npm` / `gcore.jsdelivr.net/npm`，路径部分不变。

## 已知边界

- **RAR / 7z 解压**做不了：需要原生解压库，纯网页没有可靠实现，请先转成 ZIP
- **加密压缩包**无法解开（fflate 不支持加密条目）
- **AVIF 导出**取决于浏览器内核，Safari 目前会失败，请改用 WebP
- **老 `.doc` / `.ppt`** 不支持，只支持 `.docx`
- PDF 提取文字只对**有文字层**的 PDF 有效，扫描件需要 OCR
- 哈希（SHA-256）需要 https 环境

## 本地预览

```bash
cd ztool
python3 -m http.server 8000   # 打开 http://localhost:8000
```
