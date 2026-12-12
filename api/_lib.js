// 공통: Upstash Redis(REST) 접근, PIN 해시, 토큰, 기록 검증/재계산
const crypto = require('crypto');

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const SECRET = process.env.AUTH_SECRET || REDIS_TOKEN || 'dev-secret';

const TOKEN_DAYS = 30;
const MAX_FAILS = 5;          // PIN 5회 틀리면
const LOCK_SECONDS = 10 * 60; // 10분 잠금
const MAX_RECORDS = 5000;

// ---------- Redis ----------
async function redis(...cmd) {
  if (!REDIS_URL || !REDIS_TOKEN) throw httpError(500, '서버 데이터베이스가 설정되지 않았습니다.');
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw httpError(502, '데이터베이스 오류: ' + (data.error || res.status));
  return data.result;
}

const vKey = (key) => `vol:v:${key}`;
const failKey = (key) => `vol:fail:${key}`;

async function getDoc(key) {
  const raw = await redis('GET', vKey(key));
  return raw ? JSON.parse(raw) : null;
}

// rev가 같을 때만 저장 (다른 기기에서 먼저 저장했으면 충돌)
const CAS = `
local cur = redis.call('GET', KEYS[1])
if not cur then return -1 end
local d = cjson.decode(cur)
if tonumber(d.rev) ~= tonumber(ARGV[1]) then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
return 1`;
async function saveDoc(key, doc, baseRev) {
  return Number(await redis('EVAL', CAS, '1', vKey(key), String(baseRev), JSON.stringify(doc)));
}

// ---------- 유틸 ----------
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
const plateKey = (p) => String(p || '').replace(/\s+/g, '').toUpperCase();
const round1 = (n) => Math.round(n * 10) / 10;
const str = (v, max = 100) => String(v ?? '').trim().slice(0, max);
const buildNote = (project, from, via, to) =>
  [project, from, via, to].map((s) => String(s || '').trim()).filter(Boolean).join('_');

// ---------- PIN ----------
const validPin = (pin) => /^\d{4,6}$/.test(String(pin || ''));
function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return { salt, hash };
}
function checkPin(pin, doc) {
  const { hash } = hashPin(pin, doc.pinSalt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(doc.pinHash, 'hex'));
}

async function verifyPinWithLock(key, pin, doc) {
  const fails = Number(await redis('GET', failKey(key))) || 0;
  if (fails >= MAX_FAILS) throw httpError(429, 'PIN을 여러 번 틀려 10분간 잠겼습니다. 잠시 후 다시 시도하세요.');
  if (!checkPin(pin, doc)) {
    const n = await redis('INCR', failKey(key));
    await redis('EXPIRE', failKey(key), String(LOCK_SECONDS));
    const left = MAX_FAILS - Number(n);
    throw httpError(403, left > 0 ? `PIN이 맞지 않습니다. (남은 시도 ${left}회)` : 'PIN을 여러 번 틀려 10분간 잠겼습니다.');
  }
  await redis('DEL', failKey(key));
}

// ---------- 토큰 (HMAC 서명) ----------
const b64u = (s) => Buffer.from(s).toString('base64url');
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function makeToken(key, doc) {
  const body = b64u(JSON.stringify({ k: key, pv: doc.pinHash.slice(0, 12), exp: Date.now() + TOKEN_DAYS * 864e5 }));
  return `${body}.${sign(body)}`;
}
async function auth(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [body, sig] = token.split('.');
  if (!body || !sig) throw httpError(401, '로그인이 필요합니다.');
  const a = Buffer.from(sign(body)), b = Buffer.from(sig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw httpError(401, '로그인이 필요합니다.');
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { throw httpError(401, '로그인이 필요합니다.'); }
  if (!p.exp || p.exp < Date.now()) throw httpError(401, '로그인이 만료되었습니다. 다시 로그인하세요.');
  const doc = await getDoc(p.k);
  if (!doc) throw httpError(401, '차량 정보가 없습니다. 다시 로그인하세요.');
  if (doc.pinHash.slice(0, 12) !== p.pv) throw httpError(401, 'PIN이 변경되었습니다. 다시 로그인하세요.');
  return { key: p.k, doc };
}

// ---------- 기록 검증 + 재계산 ----------
function cleanVehicle(v, prev = {}) {
  const initialKm = Number(v.initialKm);
  const out = {
    plate: prev.plate || str(v.plate, 20),
    driver: str(v.driver, 40),
    project: str(v.project, 60),
    initialKm: Number.isFinite(initialKm) && initialKm >= 0 ? round1(initialKm) : NaN,
    createdAt: prev.createdAt || new Date().toISOString(),
  };
  if (!out.plate || !out.driver || !out.project) throw httpError(400, '차량번호, 운전자, 사업명을 입력하세요.');
  if (Number.isNaN(out.initialKm)) throw httpError(400, '최초 운행거리가 올바르지 않습니다.');
  return out;
}

function cleanRecords(list, vehicle) {
  if (!Array.isArray(list)) throw httpError(400, '기록 형식이 올바르지 않습니다.');
  if (list.length > MAX_RECORDS) throw httpError(400, '기록이 너무 많습니다.');
  const seen = new Set();
  const out = list.map((r) => {
    const date = String(r.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, `운행일자 형식 오류: ${date}`);
    if (seen.has(date)) throw httpError(400, `같은 날짜가 중복되었습니다: ${date}`);
    seen.add(date);
    const distKm = Number(r.distKm);
    if (!Number.isFinite(distKm) || distKm < 0 || distKm > 100000) throw httpError(400, `${date} 주행거리 오류`);
    return {
      id: str(r.id, 40) || crypto.randomBytes(6).toString('hex'),
      date, distKm: round1(distKm),
      from: str(r.from), via: str(r.via), to: str(r.to),
    };
  }).sort((a, b) => a.date.localeCompare(b.date));
  let prev = vehicle.initialKm;
  for (const r of out) {
    r.prevKm = round1(prev);
    r.totalKm = round1(prev + r.distKm);
    r.note = buildNote(vehicle.project, r.from, r.via, r.to);
    prev = r.totalKm;
  }
  return out;
}

const publicDoc = (doc) => ({ vehicle: doc.vehicle, records: doc.records, rev: doc.rev, updatedAt: doc.updatedAt });

// ---------- HTTP ----------
function handler(fn) {
  return async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*'); // 데스크탑 앱(file://)에서 호출
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(204).end();
    try {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
      const out = await fn(req, body || {});
      res.status(200).json(out);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      res.status(status).json({ error: e.message || '서버 오류' });
    }
  };
}

module.exports = {
  redis, getDoc, saveDoc, vKey, failKey, httpError, plateKey, round1, str,
  validPin, hashPin, verifyPinWithLock, makeToken, auth, cleanVehicle, cleanRecords, publicDoc, handler,
};
