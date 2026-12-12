// POST /api/admin  { password, action: 'list' | 'reset-pin', plate?, newPin? }
// 관리자 비밀번호는 Vercel 환경변수 ADMIN_PASSWORD 에만 저장 (코드·GitHub에 없음)
const crypto = require('crypto');
const L = require('./_lib');

const ADMIN_FAIL_KEY = 'vol:adminfail';
const MAX_FAILS = 5;
const LOCK_SECONDS = 10 * 60;

const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();

async function checkAdmin(password) {
  const real = process.env.ADMIN_PASSWORD;
  if (!real) throw L.httpError(503, '관리자 비밀번호가 아직 설정되지 않았습니다.');
  const fails = Number(await L.redis('GET', ADMIN_FAIL_KEY)) || 0;
  if (fails >= MAX_FAILS) throw L.httpError(429, '관리자 비밀번호를 여러 번 틀려 10분간 잠겼습니다.');
  if (!crypto.timingSafeEqual(digest(password || ''), digest(real))) {
    const n = Number(await L.redis('INCR', ADMIN_FAIL_KEY));
    await L.redis('EXPIRE', ADMIN_FAIL_KEY, String(LOCK_SECONDS));
    const left = MAX_FAILS - n;
    throw L.httpError(403, left > 0 ? `관리자 비밀번호가 맞지 않습니다. (남은 시도 ${left}회)` : '관리자 비밀번호를 여러 번 틀려 10분간 잠겼습니다.');
  }
  await L.redis('DEL', ADMIN_FAIL_KEY);
}

async function listVehicles() {
  const keys = [];
  let cursor = '0';
  do {
    const [next, batch] = await L.redis('SCAN', cursor, 'MATCH', 'vol:v:*', 'COUNT', '500');
    cursor = String(next);
    keys.push(...batch);
  } while (cursor !== '0' && keys.length < 5000);
  if (!keys.length) return [];
  const docs = await L.redis('MGET', ...keys);
  return docs.filter(Boolean).map((raw) => {
    const d = JSON.parse(raw);
    const recs = d.records || [];
    const last = recs[recs.length - 1];
    return {
      plate: d.vehicle.plate, driver: d.vehicle.driver, project: d.vehicle.project,
      records: recs.length, lastDate: last ? last.date : null,
      totalKm: last ? last.totalKm : d.vehicle.initialKm, createdAt: d.vehicle.createdAt,
    };
  }).sort((a, b) => (b.lastDate || '').localeCompare(a.lastDate || '') || a.plate.localeCompare(b.plate));
}

async function resetPin(plate, newPin) {
  const key = L.plateKey(plate);
  if (!L.validPin(newPin)) throw L.httpError(400, '새 PIN은 숫자 4~6자리로 입력하세요.');
  for (let i = 0; i < 3; i++) { // 그 사이 차량 주인이 저장하면 다시 시도
    const doc = await L.getDoc(key);
    if (!doc) throw L.httpError(404, '등록되지 않은 차량번호입니다.');
    const { salt, hash } = L.hashPin(newPin);
    const next = { ...doc, pinSalt: salt, pinHash: hash, rev: doc.rev + 1, updatedAt: new Date().toISOString() };
    const r = await L.saveDoc(key, next, doc.rev);
    if (r === 1) {
      await L.redis('DEL', L.failKey(key)); // PIN 오류 잠금도 해제
      return { plate: doc.vehicle.plate };
    }
  }
  throw L.httpError(409, '잠시 후 다시 시도하세요.');
}

module.exports = L.handler(async (req, body) => {
  if (req.method !== 'POST') throw L.httpError(405, 'POST만 지원합니다.');
  await checkAdmin(body.password);
  if (body.action === 'list') return { vehicles: await listVehicles() };
  if (body.action === 'reset-pin') return { ok: true, ...(await resetPin(body.plate, String(body.newPin || ''))) };
  if (body.action === 'login') return { ok: true };
  throw L.httpError(400, '알 수 없는 요청입니다.');
});
