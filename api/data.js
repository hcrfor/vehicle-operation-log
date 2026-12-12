// GET    /api/data                      로그인된 차량의 정보 + 기록
// PUT    /api/data { rev, records, vehicle?, newPin? }   전체 저장 (rev 충돌 검사)
// DELETE /api/data { pin }              차량과 기록 삭제
const L = require('./_lib');

module.exports = L.handler(async (req, body) => {
  const { key, doc } = await L.auth(req);

  if (req.method === 'GET') return L.publicDoc(doc);

  if (req.method === 'PUT') {
    const baseRev = Number(body.rev);
    if (baseRev !== doc.rev) throw L.httpError(409, '다른 기기에서 먼저 변경되었습니다. 최신 내용을 불러옵니다.');
    const vehicle = body.vehicle ? L.cleanVehicle(body.vehicle, doc.vehicle) : doc.vehicle;
    const records = L.cleanRecords(body.records ?? doc.records, vehicle);
    const next = { ...doc, vehicle, records, rev: doc.rev + 1, updatedAt: new Date().toISOString() };
    let token;
    if (body.newPin) {
      if (!L.validPin(body.newPin)) throw L.httpError(400, 'PIN은 숫자 4~6자리로 입력하세요.');
      const { salt, hash } = L.hashPin(body.newPin);
      next.pinSalt = salt; next.pinHash = hash;
      token = L.makeToken(key, next);
    }
    const r = await L.saveDoc(key, next, baseRev);
    if (r === 0) throw L.httpError(409, '다른 기기에서 먼저 변경되었습니다. 최신 내용을 불러옵니다.');
    if (r !== 1) throw L.httpError(404, '차량 정보가 없습니다.');
    return { ...L.publicDoc(next), ...(token ? { token } : {}) };
  }

  if (req.method === 'DELETE') {
    await L.verifyPinWithLock(key, String(body.pin || ''), doc);
    await L.redis('DEL', L.vKey(key));
    return { ok: true };
  }

  throw L.httpError(405, '지원하지 않는 요청입니다.');
});
