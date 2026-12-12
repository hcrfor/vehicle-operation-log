// POST /api/register  { plate, driver, project, initialKm, pin }
const L = require('./_lib');

module.exports = L.handler(async (req, body) => {
  if (req.method !== 'POST') throw L.httpError(405, 'POST만 지원합니다.');
  const key = L.plateKey(body.plate);
  if (!key || key.length > 20) throw L.httpError(400, '차량번호를 올바르게 입력하세요.');
  if (!L.validPin(body.pin)) throw L.httpError(400, 'PIN은 숫자 4~6자리로 입력하세요.');
  const vehicle = L.cleanVehicle(body);
  const { salt, hash } = L.hashPin(body.pin);
  const doc = { vehicle, records: [], rev: 1, updatedAt: new Date().toISOString(), pinSalt: salt, pinHash: hash };
  const ok = await L.redis('SET', L.vKey(key), JSON.stringify(doc), 'NX');
  if (ok !== 'OK') throw L.httpError(409, '이미 등록된 차량번호입니다. 로그인하세요.');
  return { token: L.makeToken(key, doc), ...L.publicDoc(doc) };
});
