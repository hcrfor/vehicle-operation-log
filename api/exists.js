// POST /api/exists  { plates: [...] }  → { exists: { "<차량번호>": true|false } }
// 기기에 저장된 '최근 차량' 목록 중 다른 기기에서 삭제된 차량을 지우는 데 사용
const L = require('./_lib');

module.exports = L.handler(async (req, body) => {
  if (req.method !== 'POST') throw L.httpError(405, 'POST만 지원합니다.');
  const plates = Array.isArray(body.plates) ? body.plates.slice(0, 20).map((p) => L.str(p, 20)) : [];
  const results = await Promise.all(plates.map((p) => (L.plateKey(p) ? L.redis('EXISTS', L.vKey(L.plateKey(p))) : 0)));
  const exists = {};
  plates.forEach((p, i) => { exists[p] = Number(results[i]) === 1; });
  return { exists };
});
