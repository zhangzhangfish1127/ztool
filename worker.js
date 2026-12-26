/**
 * ztool 后端（Cloudflare Worker + Workers AI + 静态资源）
 *
 * 路由：
 *   GET  /api/health      → { ok, ai, models }
 *   POST /api/ocr         → 请求体为图片二进制，返回 { text }
 *   POST /api/asr?name=x  → 请求体为音频/视频二进制，返回 { text }
 *   POST /api/translate   → { text, source_lang, target_lang }，返回 { text }
 *   其他路径              → 交给 ASSETS 返回 index.html 等静态文件
 *
 * 绑定（wrangler.toml 里声明）：
 *   AI      Workers AI
 *   ASSETS  静态资源（[assets] directory = "."）
 * 可选变量：
 *   MODEL_VISION / MODEL_ASR / MODEL_TRANSLATE 覆盖默认模型名
 */

const MODEL = {
  vision: '@cf/meta/llama-3.2-11b-vision-instruct',
  asr: '@cf/openai/whisper',
  translate: '@cf/meta/m2m100-1.2b'
};

const MAX_OCR = 8 * 1024 * 1024;      // 8 MB
const MAX_ASR = 12 * 1024 * 1024;     // 12 MB（再大容易超时/超内存）

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-headers': 'content-type'
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...CORS }
});

const toBytes = buf => new Uint8Array(buf);

function modelOf(env, key) {
  const varName = { vision: 'MODEL_VISION', asr: 'MODEL_ASR', translate: 'MODEL_TRANSLATE' }[key];
  return (env && env[varName]) || MODEL[key];
}

function pickText(out) {
  if (!out) return '';
  if (typeof out === 'string') return out;
  if (typeof out.response === 'string') return out.response;
  if (typeof out.text === 'string') return out.text;
  if (typeof out.translated_text === 'string') return out.translated_text;
  if (Array.isArray(out.response)) return out.response.map(r => r.response || r.text || '').join('\n');
  return '';
}

function stripThink(s) {
  return String(s || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (path.startsWith('/api/')) {
      try {
        if (path === '/api/health' && request.method === 'GET') {
          return json({
            ok: true,
            ai: !!(env && env.AI),
            models: {
              vision: modelOf(env, 'vision'),
              asr: modelOf(env, 'asr'),
              translate: modelOf(env, 'translate')
            },
            time: new Date().toISOString()
          });
        }

        if (!path.startsWith('/api/blob') && (!env || !env.AI)) return json({ error: '没有绑定 Workers AI：请在 wrangler.toml 保留 [ai] binding = "AI"' }, 503);

        if (path === '/api/ocr' && request.method === 'POST') {
          const buf = await request.arrayBuffer();
          if (!buf.byteLength) return json({ error: '请求体为空' }, 400);
          if (buf.byteLength > MAX_OCR) return json({ error: '图片超过 8 MB，请先压缩' }, 413);
          const ct = request.headers.get('content-type') || '';
          if (!/^image\//.test(ct)) return json({ error: '只接受图片（content-type: image/*）' }, 415);
          const out = await env.AI.run(modelOf(env, 'vision'), {
            image: Array.from(toBytes(buf)),
            prompt: '请把图片中的全部文字按原来的阅读顺序逐行抄写出来。只输出文字本身，不要加解释、不要加 Markdown 代码块；看不清的字用 □ 代替；表格按行用 | 分隔。',
            max_tokens: 2048
          });
          return json({ text: stripThink(pickText(out)) });
        }

        if (path === '/api/asr' && request.method === 'POST') {
          const buf = await request.arrayBuffer();
          if (!buf.byteLength) return json({ error: '请求体为空' }, 400);
          if (buf.byteLength > MAX_ASR) return json({ error: '音频超过 12 MB，请先裁剪或压缩，或用更短的片段' }, 413);
          const out = await env.AI.run(modelOf(env, 'asr'), {
            audio: Array.from(toBytes(buf)),
            language: url.searchParams.get('lang') || 'zh'
          });
          const segs = (out && Array.isArray(out.segments)) ? out.segments.map(g => ({
            start: Number(g.start ?? g.start_time ?? 0),
            end: Number(g.end ?? g.end_time ?? 0),
            text: String(g.text || '').trim()
          })).filter(g => g.text) : null;
          const vtt = (out && typeof out.vtt === 'string' && out.vtt.trim()) ? out.vtt : null;
          return json({ text: stripThink(pickText(out)), segments: segs, vtt });
        }

        if (path === '/api/translate' && request.method === 'POST') {
          let body;
          try { body = await request.json(); } catch (e) { return json({ error: '请求体需要是 JSON' }, 400); }
          const text = String(body && body.text || '').trim();
          if (!text) return json({ error: 'text 不能为空' }, 400);
          if (text.length > 4000) return json({ error: '单次最多 4000 字符，长文请分段（前端会自动分段）' }, 413);
          const out = await env.AI.run(modelOf(env, 'translate'), {
            text,
            source_lang: body.source_lang || 'english',
            target_lang: body.target_lang || 'chinese'
          });
          return json({ text: stripThink(pickText(out)) });
        }

        // 可选：绑定了 R2（wrangler.toml 里 [[r2_buckets]] binding = "R2"）时，提供一个临时中转桶
        if (path.startsWith('/api/blob')) {
          if (!env.R2) return json({ error: '没有绑定 R2 存储；需要大文件中转请在 wrangler.toml 增加 [[r2_buckets]] binding = "R2"' }, 501);
          if (request.method === 'PUT') {
            const key = url.searchParams.get('key') || ('b-' + Date.now());
            const body = await request.arrayBuffer();
            if (!body.byteLength) return json({ error: '请求体为空' }, 400);
            await env.R2.put(key, body);
            return json({ ok: true, key, size: body.byteLength });
          }
          if (request.method === 'GET') {
            const key = url.searchParams.get('key');
            if (!key) return json({ error: '缺少 key' }, 400);
            const obj = await env.R2.get(key);
            if (!obj) return json({ error: '对象不存在或已过期' }, 404);
            return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType || 'application/octet-stream', ...CORS } });
          }
          return json({ error: '只支持 PUT / GET' }, 405);
        }

        return json({ error: '未知接口 ' + path }, 404);
      } catch (e) {
        const msg = String((e && e.message) || e);
        const status = /memory|timeout|exceed|too large/i.test(msg) ? 413 : 502;
        return json({ error: 'AI 调用失败：' + msg.slice(0, 200) }, status);
      }
    }

    // 静态资源（index.html / README 等）
    if (env && env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('未配置静态资源绑定（wrangler.toml 的 [assets]）', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
};
