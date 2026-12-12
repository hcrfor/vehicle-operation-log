// 로컬 개발 서버: public/ 정적 파일 + api/*.js 함수 실행
// 실행: node scripts/dev-server.js  (기본: 메모리 DB / USE_CLOUD_DB=1 이면 .env.local 의 실제 DB)
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 5173;

// .env.local 읽기
const envFile = path.join(root, '.env.local');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

// 메모리 Redis (REST 흉내) — 기본값. 실제 클라우드 DB는 USE_CLOUD_DB=1 일 때만 사용 (운영 데이터 보호)
const mem = new Map();
const useMem = process.env.USE_CLOUD_DB !== '1' || !(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL);
if (useMem) {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.KV_REST_API_URL = `http://localhost:${PORT}/__redis`;
  process.env.KV_REST_API_TOKEN = 'local-dev-token';
  process.env.ADMIN_PASSWORD = 'local-admin-test'; // 로컬 메모리 DB 테스트 전용
}
function memRedis([cmd, ...a]) {
  switch (cmd.toUpperCase()) {
    case 'GET': return mem.has(a[0]) ? mem.get(a[0]) : null;
    case 'SET': if (a[2] === 'NX' && mem.has(a[0])) return null; mem.set(a[0], a[1]); return 'OK';
    case 'DEL': return mem.delete(a[0]) ? 1 : 0;
    case 'EXISTS': return mem.has(a[0]) ? 1 : 0;
    case 'MGET': return a.map((k) => (mem.has(k) ? mem.get(k) : null));
    case 'SCAN': { // MATCH 접두사만 지원, 한 번에 전부 반환
      const pat = a[a.indexOf('MATCH') + 1] || '*';
      const pre = pat.replace(/\*$/, '');
      return ['0', [...mem.keys()].filter((k) => k.startsWith(pre))];
    }
    case 'INCR': { const n = (Number(mem.get(a[0])) || 0) + 1; mem.set(a[0], String(n)); return n; }
    case 'EXPIRE': return 1;
    case 'EVAL': { // CAS 스크립트만 지원
      const key = a[2], base = Number(a[3]), next = a[4];
      if (!mem.has(key)) return -1;
      if (Number(JSON.parse(mem.get(key)).rev) !== base) return 0;
      mem.set(key, next); return 1;
    }
    default: throw new Error('unsupported ' + cmd);
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString();

  if (url.pathname === '/__redis') {
    try { const result = memRedis(JSON.parse(raw)); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ result })); }
    catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: e.message })); }
    return;
  }

  const m = url.pathname.match(/^\/api\/([a-z-]+)$/);
  if (m) {
    const file = path.join(root, 'api', m[1] + '.js');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('{}'); }
    delete require.cache[require.resolve(file)];
    delete require.cache[require.resolve(path.join(root, 'api', '_lib.js'))];
    let body = raw;
    try { body = raw ? JSON.parse(raw) : {}; } catch { /* keep string */ }
    req.body = body;
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
    return require(file)(req, res);
  }

  let p = path.join(root, 'public', decodeURIComponent(url.pathname));
  if (p.endsWith(path.sep) || url.pathname === '/') p = path.join(root, 'public', 'index.html');
  if (!p.startsWith(path.join(root, 'public')) || !fs.existsSync(p)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(p).pipe(res);
}).listen(PORT, () => console.log(`dev server http://localhost:${PORT}  (DB: ${useMem ? 'memory' : 'Upstash'})`));
