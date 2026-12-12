// POST /api/login  { plate, pin }
const L = require('./_lib');

module.exports = L.handler(async (req, body) => {
  if (req.method !== 'POST') throw L.httpError(405, 'POST만 지원합니다.');
  const key = L.plateKey(body.plate);
  const doc = key && await L.getDoc(key);
  if (!doc) throw L.httpError(404, '등록되지 않은 차량번호입니다. 먼저 차량을 등록하세요.');
  await L.verifyPinWithLock(key, String(body.pin || ''), doc);
  return { token: L.makeToken(key, doc), ...L.publicDoc(doc) };
});
