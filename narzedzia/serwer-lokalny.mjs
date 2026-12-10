// Worker na lokalnym http z KV w pamięci, do testu donna.sh bez Cloudflare.
// Uruchom: TOKEN=cos node narzedzia/serwer-lokalny.mjs [port]   (domyślnie 8787)
import http from 'node:http';
import worker from '../worker/src/index.js';

const m = new Map();
const kv = { get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => void m.set(k, v) };

const port = Number(process.argv[2] || 8787);
const env = { TOKEN: process.env.TOKEN, ALLOWED_ORIGIN: 'https://oliver-dolski.github.io', DANE: kv, MARGINES_MS: 0 };
if (!env.TOKEN) throw new Error('ustaw TOKEN');

http.createServer(async (req, res) => {
  const czesci = [];
  for await (const c of req) czesci.push(c);
  const body = ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : Buffer.concat(czesci);
  const r = await worker.fetch(new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers: req.headers, body }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(`worker lokalnie: http://127.0.0.1:${port}`));
