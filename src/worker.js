// 静态文件由 Workers Static Assets 提供。仅在用户主动加载远程文件时使用代理。
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const API_HEADERS = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

function error(status, message) {
  return Response.json({ error: message }, { status, headers: API_HEADERS });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return error(405, '仅支持 GET 请求');
    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, time: new Date().toISOString() }, { headers: API_HEADERS });
    }
    if (url.pathname === '/api/fetch') return handleProxy(url, env);
    return error(404, '接口不存在');
  },
};

async function handleProxy(url, env) {
  const allowed = new Set(String(env.ALLOWED_HOSTS || '').toLowerCase().split(',')
    .map((name) => name.trim()).filter(Boolean));
  if (!allowed.size) return error(403, '本站已关闭 URL 代理');
  const raw = url.searchParams.get('url');
  if (!raw) return error(400, '缺少 url 参数');

  let target;
  try {
    target = new URL(raw);
  } catch {
    return error(400, '请输入完整的 HTTPS 地址');
  }

  const limit = Number(env.MAX_FETCH_BYTES);
  const maxBytes = Number.isSafeInteger(limit) && limit > 0 ? limit : DEFAULT_MAX_BYTES;
  const signal = AbortSignal.timeout(12_000);

  try {
    // 每一跳均检查完整主机名，不向上游转发客户端的 Cookie、授权头等信息。
    for (let hop = 0; ; hop++) {
      if (target.protocol !== 'https:' || target.port || target.username || target.password) {
        return error(400, '仅支持无登录信息、使用默认端口的 HTTPS 地址');
      }
      if (target.hostname === url.hostname || !allowed.has(target.hostname)) {
        return error(403, '目标域名未获本站代理授权，请下载文件后在本地打开');
      }
      target.hash = '';
      const upstream = await fetch(target.href, {
        redirect: 'manual',
        cache: 'no-store',
        headers: { 'User-Agent': 'DataLens-Viewer/1.0' },
        signal,
      });
      if ([301, 302, 303, 307, 308].includes(upstream.status)) {
        await upstream.body?.cancel();
        const location = upstream.headers.get('Location');
        if (!location) return error(502, '重定向缺少目标地址');
        if (hop >= MAX_REDIRECTS) return error(502, '重定向次数过多');
        target = new URL(location, target);
        continue;
      }
      if (!upstream.ok) {
        await upstream.body?.cancel();
        return error(502, `远程服务器返回 HTTP ${upstream.status}`);
      }
      return await readTextResponse(upstream, maxBytes);
    }
  } catch {
    if (signal.aborted) return error(504, '读取远程文件超时');
    return error(502, '无法读取远程文件，请检查地址或稍后再试');
  }
}

async function readTextResponse(upstream, maxBytes) {
  const tooLarge = () => error(413, `远程文件超过 ${maxBytes} 字节限制`);
  if (Number(upstream.headers.get('Content-Length')) > maxBytes) {
    await upstream.body?.cancel();
    return tooLarge();
  }

  // Content-Length 可能缺失或指压缩后的长度，需要同时限制实际读取的字节数。
  let size = 0;
  const chunks = [];
  if (upstream.body) {
    for await (const chunk of upstream.body) {
      size += chunk.byteLength;
      if (size > maxBytes) return tooLarge();
      chunks.push(chunk);
    }
  }

  // 不继承上游的 MIME、响应头或 Cookie，即使直接访问接口也仅显示文本。
  return new Response(new Blob(chunks), {
    headers: { ...API_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
