/**
 * Studyr Groq Proxy — Cloudflare Worker
 *
 * Holds the Groq API key server-side so it's never exposed in the public site.
 *
 * DEPLOY (3 min):
 *   1. Go to https://dash.cloudflare.com → Workers & Pages → Create → Worker
 *   2. Name it (e.g. "studyr-proxy") → Deploy
 *   3. Click "Edit code" → paste this entire file → Save & Deploy
 *   4. Settings → Variables → Add variable:
 *        Name:  GROQ_API_KEY
 *        Value: gsk_...your key...
 *        (Important: click "Encrypt" to make it a secret)
 *      → Save and deploy
 *   5. Settings → Variables → add another:
 *        Name:  ALLOWED_ORIGIN
 *        Value: https://<your-username>.github.io
 *      → Save and deploy
 *   6. Copy the Worker URL (e.g. https://studyr-proxy.<you>.workers.dev)
 *      and paste it into study/app.js at `BUILTIN_PROXY_URL`.
 *
 * This Worker:
 *   - Accepts POST /chat with an OpenAI-chat-completions-style body
 *   - Forwards it to Groq using the server-side key
 *   - Enforces CORS so only your GitHub Pages origin can call it
 *   - Does light rate-limiting per IP (20 req / min) to prevent abuse
 */

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

// Very small in-memory rate limiter (per Worker isolate).
// Not perfect, but enough to stop casual abuse of a public endpoint.
const RATE_LIMIT = 20;          // requests
const RATE_WINDOW_MS = 60_000;  // per minute
const buckets = new Map();

function rateLimit(ip) {
  const now = Date.now();
  const b = buckets.get(ip) || { count: 0, reset: now + RATE_WINDOW_MS };
  if (now > b.reset) { b.count = 0; b.reset = now + RATE_WINDOW_MS; }
  b.count++;
  buckets.set(ip, b);
  return b.count <= RATE_LIMIT;
}

function corsHeaders(origin, allowed) {
  const ok = allowed === '*' || origin === allowed;
  return {
    'Access-Control-Allow-Origin': ok ? (origin || '*') : 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = env.ALLOWED_ORIGIN || '*';
    const cors = corsHeaders(origin, allowed);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/') {
      return new Response('Studyr proxy OK', { headers: { ...cors, 'Content-Type': 'text/plain' } });
    }

    if (request.method !== 'POST' || url.pathname !== '/chat') {
      return new Response('Not found', { status: 404, headers: cors });
    }

    // CORS origin check
    if (allowed !== '*' && origin !== allowed) {
      return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
        status: 403, headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    // Rate limit
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (!rateLimit(ip)) {
      return new Response(JSON.stringify({ error: 'Rate limit exceeded. Try again in a minute.' }), {
        status: 429, headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    if (!env.GROQ_API_KEY) {
      return new Response(JSON.stringify({ error: 'Worker missing GROQ_API_KEY secret.' }), {
        status: 500, headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
        status: 400, headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    // Cap payload size to protect your Groq quota
    const bodyStr = JSON.stringify(body);
    if (bodyStr.length > 200_000) {
      return new Response(JSON.stringify({ error: 'Request too large' }), {
        status: 413, headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    // Forward to Groq
    const upstream = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + env.GROQ_API_KEY,
      },
      body: bodyStr,
    });

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: { ...cors, 'Content-Type': upstream.headers.get('Content-Type') || 'application/json' },
    });
  },
};
