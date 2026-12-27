/**
 * ztool 后端（Cloudflare Worker + Workers AI + OpenRouter + 静态资源）
 *
 * 环境变量 / 密钥（wrangler secret put 或 dashboard 配置）：
 *   AI_PASSWORD           必填。AI 接口口令，前端请求头 X-Ztool-Pass 携带
 *   OPENROUTER_API_KEY    选填。填了才启用 OpenRouter 提供方
 *   ZHIPU_API_KEY         选填。填了才启用智谱（BigModel）提供方
 *   AI_PROVIDER           选填，默认提供方：cf | openrouter | zhipu
 *   MODEL_VISION / MODEL_ASR / MODEL_TRANSLATE   选填，覆盖 Workers AI 默认模型（翻译留空=走 glm-4.7-flash，失败回退 m2m100）
 *   OPENROUTER_VISION_MODEL / OPENROUTER_TEXT_MODEL  选填，OpenRouter 默认模型
 *
 * 路由：
 *   GET  /api/health     → { ok, ai, hasOpenRouter, needPass, models }   不用口令
 *   GET  /api/auth       → { ok, pass }   需口令，用于校验口令是否有效
 *   GET  /api/models     → { cf:{ocr,translate}, openrouter:[...], zhipu:[...] }   需口令
 *   POST /api/ocr        → JSON { image: dataURL } → { text }                      需口令
 *   POST /api/asr?name=  → 二进制音频/视频 → { text, segments, vtt }                需口令
 *   POST /api/translate  → JSON { text, source_lang, target_lang } → { text }      需口令
 *   POST /api/blob       → JSON { key, data(dataURL) } 需绑定 R2，可选
 *   GET  /api/blob?key=  → 取回
 */

const CF = {
  vision: '@cf/meta/llama-3.2-11b-vision-instruct',
  asr: '@cf/openai/whisper',
  chat: '@cf/zai-org/glm-4.7-flash',
  translateOld: '@cf/meta/m2m100-1.2b'
};

const OR = {
  vision: 'meta-llama/llama-4-scout:free',
  text: 'qwen/qwen3.6-plus:free'
};

const ZP = {
  base: 'https://open.bigmodel.cn/api/paas/v4',
  vision: 'glm-4.6v-flash',
  text: 'glm-4.7-flash',
  /* 智谱常见的免费 / 轻量模型（OpenAI 兼容，全部可用同一个 Key 调） */
  free: [
    { id: 'glm-4.6v-flash', name: 'GLM-4.6V-Flash', vision: true },
    { id: 'glm-4v-flash', name: 'GLM-4V-Flash', vision: true },
    { id: 'glm-4.1v-thinking-flash', name: 'GLM-4.1V-Thinking-Flash', vision: true },
    { id: 'glm-4.7-flash', name: 'GLM-4.7-Flash', vision: false },
    { id: 'glm-4-flash-250414', name: 'GLM-4-Flash', vision: false }
  ]
};

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-headers': 'content-type, x-ztool-pass, x-ztool-provider'
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...CORS }
});

const LANG = {
  chinese: '中文', english: 'English', japanese: '日本語', korean: '한국어',
  french: 'Français', german: 'Deutsch', spanish: 'Español', russian: 'Русский'
};
const langName = c => LANG[String(c || '').toLowerCase()] || c || '';

const toBytes = buf => new Uint8Array(buf);

function pickText(out) {
  if (!out) return '';
  if (typeof out === 'string') return out;
  if (typeof out.response === 'string') return out.response;
  if (typeof out.text === 'string') return out.text;
  if (typeof out.translated_text === 'string') return out.translated_text;
  if (typeof out.result === 'string') return out.result;
  if (Array.isArray(out.response)) return out.response.map(r => r.response || r.text || '').join('\n');
  return '';
}
const stripThink = s => String(s || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

/* 常量时间比较，避免按字符逐位试探 */
function safeEq(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}

/* 解析 dataURL → { mime, bytes } */
function decodeDataUrl(s) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(String(s || ''));
  if (!m) return null;
  const mime = m[1] || 'application/octet-stream';
  const body = m[3] || '';
  let bytes;
  if (m[2]) {
    const bin = atob(body);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(body));
  }
  return { mime, bytes };
}

function passGate(request, env) {
  if (!env.AI_PASSWORD) return { ok: false, res: json({ error: '服务端未设置 AI 口令：请执行 wrangler secret put AI_PASSWORD，否则 AI 接口保持关闭', code: 'no_server_pass' }, 503) };
  const given = request.headers.get('x-ztool-pass') || '';
  if (!safeEq(given, env.AI_PASSWORD)) return { ok: false, res: json({ error: '口令错误', code: 'bad_pass' }, 401) };
  return { ok: true };
}

function providerOf(request, env) {
  const ok = v => (v === 'openrouter' || v === 'cf' || v === 'zhipu') ? v : '';
  const h = ok((request.headers.get('x-ztool-provider') || '').toLowerCase());
  if (h) return h;
  return ok(String(env.AI_PROVIDER || 'cf').toLowerCase()) || 'cf';
}

/* ---------------- OpenRouter ---------------- */
class HttpError extends Error {
  constructor(msg, status, code) { super(msg); this.status = status; this.code = code; }
}

async function orChat(env, model, messages, maxTokens) {
  if (!env.OPENROUTER_API_KEY) throw new HttpError('服务端未配置 OPENROUTER_API_KEY：请执行 wrangler secret put OPENROUTER_API_KEY', 503, 'no_or_key');
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'authorization': 'Bearer ' + env.OPENROUTER_API_KEY,
      'http-referer': 'https://ztool.workers.dev',
      'x-title': 'ztool'
    },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens || 2048, temperature: 0.2 })
  });
  let j = null;
  try { j = await r.json(); } catch (e) { }
  if (!r.ok) {
    const raw = (j && j.error && (j.error.message || j.error.code)) || ('HTTP ' + r.status);
    const msg = String(raw);
    if (r.status === 429) throw new HttpError('OpenRouter 免费模型当前拥塞（上游限流）或今日次数已用完，请稍后重试 / 换个模型 / 明天再来', 429, 'rate');
    if (r.status === 401) throw new HttpError('OpenRouter Key 无效或已撤销，请更新 OPENROUTER_API_KEY', 401, 'bad_key');
    if (r.status === 402) throw new HttpError('OpenRouter 账户余额为负，请充值或换模型（余额为负时免费模型也会被锁）', 402, 'no_balance');
    if (/no endpoints/i.test(msg)) throw new HttpError('该模型当前没有可用端点：多为数据政策未放行（Settings → Privacy 允许训练相关开关），或模型已下线', 400, 'no_endpoints');
    throw new HttpError('OpenRouter 调用失败：' + msg.slice(0, 200), r.status === 403 ? 403 : 502, 'or_fail');
  }
  const c = j && j.choices && j.choices[0];
  return stripThink((c && c.message && c.message.content) || '');
}

/* ---------------- 智谱 BigModel（OpenAI 兼容） ---------------- */
async function zpChat(env, model, messages, maxTokens) {
  if (!env || !env.ZHIPU_API_KEY) throw new HttpError('服务端未配置 ZHIPU_API_KEY：请执行 wrangler secret put ZHIPU_API_KEY', 503, 'no_zp_key');
  const base = (env && env.ZHIPU_BASE) || ZP.base;
  const r = await fetch(base.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'authorization': 'Bearer ' + env.ZHIPU_API_KEY
    },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens || 2048, temperature: 0.2 })
  });
  let j = null;
  try { j = await r.json(); } catch (e) { }
  if (!r.ok) {
    const e = (j && j.error) || {};
    const msg = String(e.message || e.code || ('HTTP ' + r.status));
    if (r.status === 429) throw new HttpError('智谱接口限流（免费模型并发/频率受限），请稍后重试或换模型', 429, 'rate');
    if (r.status === 401) throw new HttpError('智谱 API Key 无效或已过期，请更新 ZHIPU_API_KEY', 401, 'bad_key');
    if (r.status === 402 || /余额|欠费|insufficient|balance/i.test(msg)) throw new HttpError('智谱账户余额不足（选了付费模型或免费额度用尽），请换 Flash 免费模型或充值', 402, 'no_balance');
    if (/content|敏感|审核|安全|risk/i.test(msg)) throw new HttpError('智谱内容审核未通过：' + msg.slice(0, 120), 400, 'filtered');
    if (/model/i.test(msg) && /not|exist|不存在|未找到|invalid/i.test(msg)) throw new HttpError('智谱没有这个模型：' + msg.slice(0, 120), 400, 'no_model');
    throw new HttpError('智谱调用失败：' + msg.slice(0, 200), r.status === 403 ? 403 : 502, 'zp_fail');
  }
  const c = j && j.choices && j.choices[0];
  const m = (c && c.message) || {};
  /* 有的模型把推理放在 reasoning_content，正文在 content */
  return stripThink(m.content || '');
}

/* ---------------- Workers AI ---------------- */
function cfModel(env, key) {
  const v = { vision: 'MODEL_VISION', asr: 'MODEL_ASR', translate: 'MODEL_TRANSLATE' }[key];
  return (env && v && env[v]) || CF[key === 'translate' ? 'chat' : key];
}

async function cfTranslate(env, text, src, dst) {
  const prompt = `请把下面的文本翻译成${langName(dst)}${src && src !== 'auto' ? `（源语言：${langName(src)}）` : ''}。只输出译文，不要解释、不要加引号、不要用代码块。\n\n${text}`;
  const override = env && env.MODEL_TRANSLATE;
  if (!override) {
    try {
      const out = await env.AI.run(CF.chat, {
        messages: [
          { role: 'system', content: '你是专业翻译，只输出译文本身。' },
          { role: 'user', content: prompt }
        ],
        max_tokens: 2048
      });
      const t = stripThink(pickText(out));
      if (t) return t;
    } catch (e) { /* 回退旧模型 */ }
  }
  const out = await env.AI.run(override || CF.translateOld, {
    text,
    source_lang: src && src !== 'auto' ? src : 'english',
    target_lang: dst || 'chinese'
  });
  return stripThink(pickText(out));
}

function zpModel(env, kind) {
  return (kind === 'vision' ? (env && env.ZHIPU_VISION_MODEL) : (env && env.ZHIPU_TEXT_MODEL)) || ZP[kind];
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (path.startsWith('/api/')) {
      try {
        /* --- 健康检查：不用口令 --- */
        if (path === '/api/health' && request.method === 'GET') {
          return json({
            ok: true,
            ai: !!(env && env.AI),
            hasOpenRouter: !!(env && env.OPENROUTER_API_KEY),
            hasZhipu: !!(env && env.ZHIPU_API_KEY),
            needPass: !!(env && env.AI_PASSWORD),
            provider: (env.AI_PROVIDER || 'cf'),
            models: {
              cfVision: cfModel(env, 'vision'), cfAsr: cfModel(env, 'asr'), cfTranslate: cfModel(env, 'translate'),
              orVision: env.OPENROUTER_VISION_MODEL || OR.vision, orText: env.OPENROUTER_TEXT_MODEL || OR.text,
              zpVision: zpModel(env, 'vision'), zpText: zpModel(env, 'text')
            },
            time: new Date().toISOString()
          });
        }

        /* --- 以下全部需要口令 --- */
        const gate = passGate(request, env);
        if (!gate.ok) return gate.res;

        /* 口令校验（前端用来判断能否显示「AI 就绪」） */
        if (path === '/api/auth' && request.method === 'GET') {
          return json({ ok: true, pass: true });
        }

        const provider = providerOf(request, env);

        if (path === '/api/models' && request.method === 'GET') {
          const out = {
            provider,
            cf: {
              ocr: [CF.vision],
              translate: [CF.chat, CF.translateOld]
            },
            openrouter: [],
            zhipu: ZP.free.map(m => Object.assign({ ctx: 0 }, m))
          };
          if (env.ZHIPU_API_KEY) out.zhipuDefault = { vision: zpModel(env, 'vision'), text: zpModel(env, 'text') };
          if (env.OPENROUTER_API_KEY) {
            try {
              const r = await fetch('https://openrouter.ai/api/v1/models', { headers: { authorization: 'Bearer ' + env.OPENROUTER_API_KEY } });
              if (r.ok) {
                const j = await r.json();
                out.openrouter = (j.data || [])
                  .filter(m => m.pricing && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0)
                  .map(m => ({
                    id: m.id,
                    name: m.name || m.id,
                    vision: !!(m.architecture && Array.isArray(m.architecture.input_modalities) && m.architecture.input_modalities.includes('image')),
                    ctx: m.context_length || 0
                  }))
                  .sort((a, b) => (Number(b.vision) - Number(a.vision)) || a.id.localeCompare(b.id));
              } else if (r.status === 401) {
                out.openrouterError = 'OPENROUTER_API_KEY 无效';
              }
            } catch (e) {
              out.openrouterError = '拉取模型列表失败：' + String(e.message || e).slice(0, 120);
            }
          }
          return json(out);
        }

        /* --- OCR --- */
        if (path === '/api/ocr' && request.method === 'POST') {
          let body;
          try { body = await request.json(); } catch (e) { return json({ error: '请求体需要是 JSON：{image:"data:image/...;base64,..."}' }, 400); }
          const d = decodeDataUrl(body && (body.image || body.dataUrl));
          if (!d || !d.bytes.length) return json({ error: '没有收到图片数据' }, 400);
          if (!/^image\//i.test(d.mime)) return json({ error: '只接受图片（data:image/...）' }, 415);

          const prompt = '请把图片中的全部文字按原来的阅读顺序逐行抄写出来。只输出文字本身，不要加解释、不要加 Markdown 代码块；看不清的字用 □ 代替；表格按行用 | 分隔。';

          if (provider === 'openrouter') {
            const model = body.model || env.OPENROUTER_VISION_MODEL || OR.vision;
            const text = await orChat(env, model, [{
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                { type: 'image_url', image_url: { url: String(body.image || body.dataUrl) } }
              ]
            }], 2048);
            return json({ text, model, provider });
          }

          if (provider === 'zhipu') {
            const model = body.model || zpModel(env, 'vision');
            const text = await zpChat(env, model, [{
              role: 'user',
              content: [
                { type: 'image_url', image_url: { url: String(body.image || body.dataUrl) } },
                { type: 'text', text: prompt }
              ]
            }], 2048);
            return json({ text, model, provider });
          }

          if (!env.AI) return json({ error: '没有绑定 Workers AI：请在 wrangler.toml 保留 [ai] binding = "AI"' }, 503);
          const visionModel = body.model || cfModel(env, 'vision');
          const runVision = () => env.AI.run(visionModel, { image: Array.from(d.bytes), prompt, max_tokens: 2048 });
          let out;
          try {
            out = await runVision();
          } catch (e) {
            const msg = String((e && (e.message || e.error)) || e);
            /* 5016：账号首次使用 Llama 3.2 视觉模型必须先提交 agree 同意 Meta 许可 */
            if (/5016|agree/i.test(msg)) {
              try { await env.AI.run(visionModel, { prompt: 'agree' }); } catch (e2) { /* 忽略，下面重试会给出真实原因 */ }
              try {
                out = await runVision();
              } catch (e3) {
                const m3 = String((e3 && (e3.message || e3.error)) || e3);
                if (/5016|agree/i.test(m3)) {
                  return json({ error: 'Cloudflare 要求先同意 Llama 3.2 模型许可，自动确认失败：请在 Cloudflare 控制台 Workers AI → 该模型页面点一次同意，或改选智谱 / OpenRouter 提供方', code: 'need_agree' }, 403);
                }
                throw e3;
              }
            } else {
              throw e;
            }
          }
          return json({ text: stripThink(pickText(out)), model: visionModel, provider: 'cf' });
        }

        /* --- ASR（只有 Workers AI whisper） --- */
        if (path === '/api/asr' && request.method === 'POST') {
          const buf = await request.arrayBuffer();
          if (!buf.byteLength) return json({ error: '请求体为空' }, 400);
          if (!env.AI) return json({ error: '语音转文字只用 Workers AI whisper：请在 wrangler.toml 保留 [ai] binding = "AI"（OpenRouter / 智谱都没有语音转写端点）' }, 503);
          const out = await env.AI.run(cfModel(env, 'asr'), {
            audio: Array.from(toBytes(buf)),
            language: url.searchParams.get('lang') || 'zh'
          });
          const segs = (out && Array.isArray(out.segments)) ? out.segments.map(g => ({
            start: Number(g.start ?? g.start_time ?? 0),
            end: Number(g.end ?? g.end_time ?? 0),
            text: String(g.text || '').trim()
          })).filter(g => g.text) : null;
          const vtt = (out && typeof out.vtt === 'string' && out.vtt.trim()) ? out.vtt : null;
          return json({ text: stripThink(pickText(out)), segments: segs, vtt, provider: 'cf' });
        }

        /* --- 翻译 --- */
        if (path === '/api/translate' && request.method === 'POST') {
          let body;
          try { body = await request.json(); } catch (e) { return json({ error: '请求体需要是 JSON' }, 400); }
          const text = String((body && body.text) || '').trim();
          if (!text) return json({ error: 'text 不能为空' }, 400);
          const src = body.source_lang || 'auto', dst = body.target_lang || 'chinese';
          if (src !== 'auto' && src === dst) return json({ error: '源语言与目标语言相同' }, 400);

          if (provider === 'openrouter') {
            const model = body.model || env.OPENROUTER_TEXT_MODEL || OR.text;
            const t = await orChat(env, model, [{
              role: 'user',
              content: `请把下面的文本翻译成${langName(dst)}${src !== 'auto' ? `（源语言：${langName(src)}）` : ''}。只输出译文，不要解释、不要加引号、不要用代码块。\n\n${text}`
            }], 2048);
            return json({ text: t, model, provider });
          }

          if (provider === 'zhipu') {
            const model = body.model || zpModel(env, 'text');
            const t = await zpChat(env, model, [{
              role: 'user',
              content: `请把下面的文本翻译成${langName(dst)}${src !== 'auto' ? `（源语言：${langName(src)}）` : ''}。只输出译文，不要解释、不要加引号、不要用代码块。\n\n${text}`
            }], 2048);
            return json({ text: t, model, provider });
          }

          if (!env.AI) return json({ error: '没有绑定 Workers AI' }, 503);
          return json({ text: await cfTranslate(env, text, src, dst), provider: 'cf' });
        }

        /* --- 可选 R2 中转 --- */
        if (path.startsWith('/api/blob')) {
          if (!env.R2) return json({ error: '没有绑定 R2 存储；需要大文件中转请加 [[r2_buckets]] binding = "R2"' }, 501);
          if (request.method === 'POST') {
            let body;
            try { body = await request.json(); } catch (e) { return json({ error: '需要 JSON {key,data}' }, 400); }
            const d = decodeDataUrl(body && body.data);
            if (!d || !d.bytes.length) return json({ error: 'data 需要 dataURL' }, 400);
            const key = body.key || ('b-' + Date.now());
            await env.R2.put(key, d.bytes);
            return json({ ok: true, key, size: d.bytes.length });
          }
          if (request.method === 'GET') {
            const key = url.searchParams.get('key');
            if (!key) return json({ error: '缺少 key' }, 400);
            const obj = await env.R2.get(key);
            if (!obj) return json({ error: '对象不存在' }, 404);
            return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType || 'application/octet-stream', ...CORS } });
          }
          return json({ error: '只支持 GET / POST' }, 405);
        }

        return json({ error: '未知接口 ' + path }, 404);
      } catch (e) {
        const msg = String((e && e.message) || e);
        let status = (e && e.status) || 502;
        let code = (e && e.code) || 'ai_fail';
        if (/memory|out of bounds/i.test(msg)) { status = 413; code = 'oom'; }
        else if (/timeout|timed out|exceed/i.test(msg)) { status = 504; code = 'timeout'; }
        else if (/daily|limit|quota/i.test(msg) && status === 502) { status = 429; code = 'rate'; }
        return json({ error: msg.slice(0, 240), code }, status);
      }
    }

    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('未配置静态资源绑定（wrangler.toml 的 [assets]）', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
};
