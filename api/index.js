import { Redis } from "@upstash/redis";

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

const LIST_KEY = "prize_feeds";

export default async function handler(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  if (req.method === "POST" && (pathname === "/api/push" || pathname === "/api/wecom")) {
    try {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      let title = body.title || "通知提醒";
      let content = body.content || "";
      const delivery_id = body.delivery_id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      if (body.msgtype === "text" && body.text?.content) {
        content = body.text.content;
        title = "企业微信通知";
      } else if (body.msgtype === "markdown" && body.markdown?.content) {
        content = body.markdown.content;
        title = "企业微信通知";
      }

      if (!content && !body.title) {
        return res.status(400).json({ ok: false, error: "empty content" });
      }

      const record = {
        id: delivery_id,
        title,
        content,
        received_at: body.received_at || new Date(Date.now() + 8 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19),
      };

      await redis.lpush(LIST_KEY, JSON.stringify(record));
      await redis.ltrim(LIST_KEY, 0, 999);

      return res.status(200).json({ ok: true, record });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  if (pathname === "/api/feeds") {
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    if (!q) {
      return res.status(200).json({ ok: true, items: [] });
    }
    const rawList = await redis.lrange(LIST_KEY, 0, 499);
    let items = rawList.map((item) => (typeof item === "string" ? JSON.parse(item) : item));
    items = items.filter(
      (i) =>
        (i.title && i.title.toLowerCase().includes(q)) ||
        (i.content && i.content.toLowerCase().includes(q))
    );
    return res.status(200).json({ ok: true, items });
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(200).send(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>通知与奖品查询</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; max-width: 680px; margin: 24px auto; padding: 0 16px; background: #f6f7f9; color: #222; }
    .search { display: flex; gap: 8px; margin-bottom: 16px; }
    input { flex: 1; padding: 10px 12px; border: 1px solid #d0d7de; border-radius: 8px; font-size: 15px; }
    button { padding: 10px 16px; background: #1677ff; color: #fff; border: none; border-radius: 8px; font-size: 15px; cursor: pointer; }
    .hint { color: #888; font-size: 14px; }
    .card { background: #fff; padding: 14px 16px; border-radius: 10px; margin-bottom: 12px; box-shadow: 0 1px 3px rgba(0,0,0,.06); }
    .title { font-weight: 600; font-size: 16px; margin-bottom: 6px; }
    .time { font-size: 12px; color: #888; margin-bottom: 8px; }
    .content { white-space: pre-wrap; line-height: 1.5; font-size: 14px; }
  </style>
</head>
<body>
  <h2>通知与奖品查询</h2>
  <div class="search">
    <input id="q" placeholder="输入手机号或关键词，例如 4926 或 136****4926" onkeydown="if(event.key==='Enter')load()" />
    <button onclick="load()">查询</button>
  </div>
  <div id="list" class="hint">输入手机号或关键词后点击“查询”</div>
  <script>
    function esc(s) {
      return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }
    async function load() {
      const q = document.getElementById('q').value.trim();
      const box = document.getElementById('list');
      if (!q) {
        box.className = 'hint';
        box.innerHTML = '输入手机号或关键词后点击“查询”';
        return;
      }
      box.className = 'hint';
      box.innerHTML = '查询中...';
      const res = await fetch('/api/feeds?q=' + encodeURIComponent(q));
      const data = await res.json();
      if (!data.items || !data.items.length) {
        box.className = 'hint';
        box.innerHTML = '<p>暂无匹配记录</p>';
        return;
      }
      box.className = '';
      box.innerHTML = data.items.map(i => \`
        <div class="card">
          <div class="title">\${esc(i.title)}</div>
          <div class="time">\${esc(i.received_at)}</div>
          <div class="content">\${esc(i.content)}</div>
        </div>\`).join('');
    }
  </script>
</body>
</html>`);
}
