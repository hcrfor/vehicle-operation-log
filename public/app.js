/* 차량 운행기록부 — 클라우드(Vercel API) 저장, PC·휴대폰 동기화 */
(() => {
  'use strict';

  const API = location.protocol === 'file:' ? 'https://vehicle-operation-log.vercel.app/api' : '/api';
  const SESSION_KEY = 'vol-session';      // { token, plate }
  const RECENT_KEY = 'vol-recent';        // 최근 로그인 차량 [{ plate, driver }]
  const CACHE_PREFIX = 'vol-cache:';      // 오프라인 표시용 마지막 데이터
  const LEGACY_KEY = 'vol-data-v1';       // v1.0 (기기 저장) 데이터
  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // ---------- 유틸 ----------
  const plateKey = (p) => String(p || '').replace(/\s+/g, '').toUpperCase();
  const round1 = (n) => Math.round(n * 10) / 10;
  const num = (v) => {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(String(v).replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  };
  const fmt = (n) => (n === null || n === undefined || Number.isNaN(n)) ? '' :
    Number(n).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const readJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

  const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => toISO(new Date());
  const addDays = (iso, n) => { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); };
  const isWeekend = (iso) => { const w = fromISO(iso).getDay(); return w === 0 || w === 6; };
  const weekday = (iso) => WEEK[fromISO(iso).getDay()];

  /** 비고 = 사업명_출발지_경유지_도착지 (경유지 없으면 생략) */
  const buildNote = (project, from, via, to) =>
    [project, from, via, to].map((s) => String(s || '').trim()).filter(Boolean).join('_');

  // ---------- 한/영 자동 변환 (두벌식) ----------
  // 한글 자판인데 영문 상태로 친 지명(예: wjswn → 전주)을 한글로 바꿔 줌
  const KEY2JAMO = {
    q: 'ㅂ', w: 'ㅈ', e: 'ㄷ', r: 'ㄱ', t: 'ㅅ', y: 'ㅛ', u: 'ㅕ', i: 'ㅑ', o: 'ㅐ', p: 'ㅔ',
    a: 'ㅁ', s: 'ㄴ', d: 'ㅇ', f: 'ㄹ', g: 'ㅎ', h: 'ㅗ', j: 'ㅓ', k: 'ㅏ', l: 'ㅣ',
    z: 'ㅋ', x: 'ㅌ', c: 'ㅊ', v: 'ㅍ', b: 'ㅠ', n: 'ㅜ', m: 'ㅡ',
    Q: 'ㅃ', W: 'ㅉ', E: 'ㄸ', R: 'ㄲ', T: 'ㅆ', O: 'ㅒ', P: 'ㅖ',
  };
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const V2 = { 'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ', 'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ', 'ㅡㅣ': 'ㅢ' };
  const C2 = { 'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ', 'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ', 'ㅂㅅ': 'ㅄ' };
  const isV = (j) => JUNG.includes(j);

  /** 영문 자판 문자열을 한글 음절로 조합. 완전한 음절로만 이루어지지 않으면 null */
  function engToKor(text) {
    const words = String(text).split(/(\s+)/);
    const out = [];
    for (const word of words) {
      if (!word || /^\s+$/.test(word)) { out.push(word); continue; }
      const jamo = [...word].map((ch) => KEY2JAMO[ch] || KEY2JAMO[ch.toLowerCase()]);
      if (jamo.some((j) => !j)) return null;
      let res = '', i = 0;
      while (i < jamo.length) {
        const c = jamo[i];
        if (isV(c) || !CHO.includes(c) || !isV(jamo[i + 1])) return null; // 초성+중성 필수
        let v = jamo[i + 1]; i += 2;
        if (V2[v + jamo[i]] && isV(jamo[i])) { v = V2[v + jamo[i]]; i++; }
        let f = '';
        // 받침: 다음 글자가 모음이면 다음 음절의 초성으로 넘김
        if (jamo[i] && !isV(jamo[i]) && !isV(jamo[i + 1]) && JONG.includes(jamo[i])) {
          f = jamo[i]; i++;
          const two = f + jamo[i];
          if (C2[two] && jamo[i] && !isV(jamo[i + 1])) { f = C2[two]; i++; }
        }
        res += String.fromCharCode(0xac00 + (CHO.indexOf(c) * 21 + JUNG.indexOf(v)) * 28 + JONG.indexOf(f));
      }
      out.push(res);
    }
    return out.join('');
  }
  /** 지명 칸을 벗어날 때: 영문 자판으로 친 것이면 한글로 */
  function fixRouteInput(el) {
    const v = el.value.trim();
    if (!v || !/^[A-Za-z\s]+$/.test(v)) return false;
    if (el.dataset.keepEng === v) return false; // 바꾼 뒤 같은 영문을 다시 치면 영문 그대로 둠
    const k = engToKor(v);
    if (!k) return false;
    el.dataset.keepEng = v;
    el.value = k;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    toast(`"${v}" → "${k}" 한글로 바꿨습니다. (영문이 맞으면 다시 입력하세요)`);
    return true;
  }
  document.addEventListener('focusout', (e) => {
    const el = e.target;
    if (el.matches && el.matches('[data-k="from"],[data-k="via"],[data-k="to"],#form-edit [name="from"],#form-edit [name="via"],#form-edit [name="to"]')) fixRouteInput(el);
  });
  // 숫자 칸: 숫자와 소수점만
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.matches && el.matches('input[inputmode="decimal"]')) {
      const clean = el.value.replace(/[^\d.,]/g, '');
      if (clean !== el.value) el.value = clean;
    }
  }, true);

  /** 날짜순 정렬 + 직전/누적거리·비고 계산 (서버와 같은 규칙) */
  function recompute(vehicle, list) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    let prev = vehicle.initialKm;
    for (const r of list) {
      r.prevKm = round1(prev);
      r.totalKm = round1(prev + r.distKm);
      r.note = buildNote(vehicle.project, r.from, r.via, r.to);
      prev = r.totalKm;
    }
    return list;
  }
  const slim = (r) => ({ id: r.id, date: r.date, distKm: r.distKm, from: r.from, via: r.via, to: r.to });

  // ---------- 상태 ----------
  let session = readJSON(SESSION_KEY, null);   // { token, plate }
  let doc = null;                               // { vehicle, records, rev, updatedAt }
  let drafts = [];
  let busy = 0;
  let adminPw = null;      // 관리자 비밀번호 (메뉴가 열려 있는 동안만 메모리에)
  let adminTarget = null;

  const vehicle = () => doc.vehicle;
  const records = () => doc.records;
  const lastTotal = () => { const r = records(); return r.length ? r[r.length - 1].totalKm : vehicle().initialKm; };

  // ---------- API ----------
  async function api(method, path, body, token = session && session.token) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch (_) {
      const e = new Error('인터넷에 연결할 수 없습니다. 연결을 확인하세요.');
      e.offline = true;
      throw e;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(data.error || `서버 오류 (${res.status})`);
      e.status = res.status;
      throw e;
    }
    return data;
  }

  function setBusy(on) {
    busy += on ? 1 : -1;
    document.body.classList.toggle('busy', busy > 0);
    if (busy > 0) setSync('busy', '저장 중…');
  }
  function setSync(kind, text) {
    const el = $('#sync-state');
    if (!el) return;
    el.className = `sync ${kind}`;
    el.textContent = text;
  }
  const syncedNow = () => setSync('ok', `동기화 ${new Date().toTimeString().slice(0, 5)}`);

  function setDoc(d) {
    doc = { vehicle: d.vehicle, records: d.records || [], rev: d.rev, updatedAt: d.updatedAt };
    localStorage.setItem(CACHE_PREFIX + plateKey(doc.vehicle.plate), JSON.stringify(doc));
  }

  /** 기록 전체를 서버에 저장. 다른 기기가 먼저 바꿨으면(409) 최신 내용을 불러옴 */
  async function commit(list, extra = {}) {
    setBusy(true);
    try {
      const out = await api('PUT', '/data', { rev: doc.rev, records: list.map(slim), ...extra });
      if (out.token) saveSession({ token: out.token, plate: out.vehicle.plate });
      setDoc(out);
      syncedNow();
      return true;
    } catch (e) {
      handleError(e);
      if (e.status === 409) await refresh(true);
      return false;
    } finally {
      setBusy(false);
      renderAll();
    }
  }

  function handleError(e) {
    if (e.offline) setSync('off', '오프라인');
    toast(e.message, true);
    if (e.status === 401) logout();
  }

  async function refresh(silent = false) {
    if (!session) return;
    const btn = $('#btn-refresh');
    btn && btn.classList.add('spin');
    try {
      const d = await api('GET', '/data');
      const changed = !doc || d.rev !== doc.rev;
      setDoc(d);
      syncedNow();
      if (changed) renderAll();
      if (!silent && changed) toast('최신 기록을 불러왔습니다.');
    } catch (e) {
      if (!silent || e.status === 401) handleError(e);
      else if (e.offline) setSync('off', '오프라인');
    } finally {
      btn && btn.classList.remove('spin');
    }
  }

  // ---------- 토스트 ----------
  let toastTimer;
  function toast(msg, err = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('err', err);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
  }

  // =========================================================
  // 로그인 / 등록
  // =========================================================
  function renderAuth() {
    const list = readJSON(RECENT_KEY, []);
    $('#plate-list').innerHTML = list.map((v) => `<option value="${esc(v.plate)}">${esc(v.driver)}</option>`).join('');
    $('#plate-chips').innerHTML = list.map((v) =>
      `<span class="chip-wrap"><button type="button" class="plate-chip" data-plate="${esc(v.plate)}">${esc(v.plate)}<small>${esc(v.driver)}</small></button>` +
      `<button type="button" class="chip-x" data-forget="${esc(v.plate)}" title="목록에서 지우기" aria-label="${esc(v.plate)} 목록에서 지우기">×</button></span>`).join('');
  }
  /** 이 기기의 '최근 차량' 중 다른 기기에서 삭제된 차량번호를 목록에서 뺌 */
  async function pruneRecent() {
    const list = readJSON(RECENT_KEY, []);
    if (!list.length) return;
    try {
      const { exists } = await api('POST', '/exists', { plates: list.map((v) => v.plate) }, null);
      const gone = list.filter((v) => exists[v.plate] === false);
      if (!gone.length) return;
      gone.forEach((v) => forget(v.plate));
      renderAuth();
    } catch (_) { /* 오프라인이면 그대로 둠 */ }
  }
  function remember(v) {
    const list = readJSON(RECENT_KEY, []).filter((x) => plateKey(x.plate) !== plateKey(v.plate));
    list.unshift({ plate: v.plate, driver: v.driver });
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8)));
  }
  function forget(plate) {
    const list = readJSON(RECENT_KEY, []).filter((x) => plateKey(x.plate) !== plateKey(plate));
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    localStorage.removeItem(CACHE_PREFIX + plateKey(plate));
  }
  function saveSession(s) { session = s; localStorage.setItem(SESSION_KEY, JSON.stringify(s)); }

  function switchAuthTab(name) {
    $$('.tab').forEach((t) => { const on = t.dataset.tab === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', on); });
    $$('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== name));
  }
  $$('.tab').forEach((t) => t.addEventListener('click', () => switchAuthTab(t.dataset.tab)));
  $('#plate-chips').addEventListener('click', (e) => {
    const x = e.target.closest('.chip-x');
    if (x) { forget(x.dataset.forget); renderAuth(); return; }
    const b = e.target.closest('.plate-chip');
    if (!b) return;
    $('#login-plate').value = b.dataset.plate;
    $('#login-pin').focus();
  });

  $('#form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const plate = $('#login-plate').value.trim();
    const pin = $('#login-pin').value.trim();
    if (!plateKey(plate)) return toast('차량번호를 입력하세요.', true);
    if (!/^\d{4,6}$/.test(pin)) return toast('PIN은 숫자 4~6자리입니다.', true);
    setBusy(true);
    try {
      const out = await api('POST', '/login', { plate, pin }, null);
      $('#login-pin').value = '';
      enter(out);
    } catch (err) {
      if (err.status === 404) { forget(plate); renderAuth(); $('#login-plate').value = ''; }
      toast(err.message, true);
    } finally { setBusy(false); }
  });

  $('#form-register').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const plate = f.plate.value.trim();
    const initialKm = num(f.initialKm.value);
    if (!plateKey(plate)) return toast('차량번호를 입력하세요.', true);
    if (initialKm === null || initialKm < 0) return toast('최초 운행거리를 올바르게 입력하세요.', true);
    if (!/^\d{4,6}$/.test(f.pin.value)) return toast('PIN은 숫자 4~6자리로 입력하세요.', true);
    if (f.pin.value !== f.pin2.value) return toast('PIN 확인이 일치하지 않습니다.', true);
    setBusy(true);
    try {
      const out = await api('POST', '/register', {
        plate, driver: f.driver.value.trim(), project: f.project.value.trim(), initialKm, pin: f.pin.value,
      }, null);
      f.reset();
      toast(`${plate} 차량이 등록되었습니다.`);
      enter(out);
    } catch (err) {
      toast(err.message, true);
    } finally { setBusy(false); }
  });

  function enter(out) {
    saveSession({ token: out.token, plate: out.vehicle.plate });
    setDoc(out);
    remember(out.vehicle);
    drafts = [];
    showMain();
    syncedNow();
    offerLegacyUpload();
  }

  function logout() {
    session = null;
    doc = null;
    localStorage.removeItem(SESSION_KEY);
    closeSheets();
    $('#view-main').classList.add('hidden');
    $('#view-auth').classList.remove('hidden');
    renderAuth();
    pruneRecent();
    switchAuthTab(readJSON(RECENT_KEY, []).length ? 'login' : 'register');
  }

  /** v1.0(기기 저장)에서 쓰던 기록이 이 기기에 남아 있으면 클라우드로 올리기 제안 */
  async function offerLegacyUpload() {
    const legacy = readJSON(LEGACY_KEY, null);
    const key = plateKey(vehicle().plate);
    const old = legacy && legacy.records && legacy.records[key];
    if (!old || !old.length) return;
    const have = new Set(records().map((r) => r.date));
    const add = old.filter((r) => !have.has(r.date));
    const cleanup = () => {
      delete legacy.records[key];
      if (legacy.vehicles) delete legacy.vehicles[key];
      localStorage.setItem(LEGACY_KEY, JSON.stringify(legacy));
    };
    if (!add.length) return cleanup();
    if (!confirm(`이 기기에 저장된 이전 버전 기록 ${add.length}건이 있습니다.\n클라우드로 올려서 PC·휴대폰에서 함께 볼까요?`)) return;
    const list = [...records(), ...add.map((r) => ({ ...r, id: r.id || uid() }))];
    if (await commit(recompute(vehicle(), list))) {
      cleanup();
      toast(`이전 기록 ${add.length}건을 클라우드에 올렸습니다.`);
    }
  }

  // =========================================================
  // 메인
  // =========================================================
  function showMain() {
    $('#view-auth').classList.add('hidden');
    $('#view-main').classList.remove('hidden');
    if (!drafts.length) addRows(1);
    setRange('month');
    switchView('write');
    renderAll();
  }

  function renderAll() {
    if (!doc || $('#view-main').classList.contains('hidden')) return;
    renderHeader();
    renderDrafts();
    if (!$('#panel-list').classList.contains('hidden')) renderList();
  }

  function renderHeader() {
    const v = vehicle();
    $('#hdr-plate').textContent = v.plate;
    $('#hdr-driver').textContent = v.driver;
    $('#hdr-project').textContent = v.project;
    renderCluster();
  }

  function renderCluster() {
    const total = lastTotal();
    const [ip, fp = '0'] = round1(total).toFixed(1).split('.');
    const digits = ip.padStart(6, '0').split('');
    $('#odo-total').innerHTML = digits.map((d) => `<span class="d">${d}</span>`).join('') +
      `<span class="sep">.</span><span class="d frac">${fp}</span>`;
    const ym = today().slice(0, 7);
    const list = records();
    const month = list.filter((r) => r.date.startsWith(ym)).reduce((s, r) => s + r.distKm, 0);
    $('#stat-month').textContent = fmt(round1(month));
    $('#stat-days').textContent = list.length;
    const last = list[list.length - 1];
    $('#stat-last').textContent = last ? `${last.date.slice(5).replace('-', '.')}(${weekday(last.date)})` : '—';
  }

  function switchView(name) {
    $$('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
    $('#panel-write').classList.toggle('hidden', name !== 'write');
    $('#panel-list').classList.toggle('hidden', name !== 'list');
    if (name === 'list') renderList();
  }
  $$('.seg-btn').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
  $('#btn-refresh').addEventListener('click', () => refresh());

  // =========================================================
  // 기록 작성 (여러 날 일괄)
  // =========================================================
  function nextDate(skipWeekend) {
    const used = new Set([...records().map((r) => r.date), ...drafts.map((d) => d.date)]);
    const all = [...used].sort();
    let d = all.length ? addDays(all[all.length - 1], 1) : today();
    while (used.has(d) || (skipWeekend && isWeekend(d))) d = addDays(d, 1);
    return d;
  }
  function addRows(n, start, skipWeekend = false) {
    const used = new Set([...records().map((r) => r.date), ...drafts.map((d) => d.date)]);
    let d = start || nextDate(skipWeekend);
    for (let i = 0; i < n; i++) {
      while (used.has(d) || (skipWeekend && isWeekend(d))) d = addDays(d, 1);
      used.add(d);
      drafts.push({ id: uid(), date: d, total: '', dist: '', mode: 'dist', from: '', via: '', to: '' });
      d = addDays(d, 1);
    }
  }

  function renderDrafts() {
    const box = $('#draft-rows');
    if (!drafts.length) {
      box.innerHTML = `<div class="empty"><svg class="i big"><use href="#ico-road"/></svg><p>작성할 행이 없습니다. “1일 추가” 또는 “여러 날 추가”를 누르세요.</p></div>`;
      computeDrafts();
      return;
    }
    box.innerHTML = drafts.map((r, i) => `
      <div class="draft-row" data-id="${r.id}">
        <span class="no">${i + 1}</span>
        <label class="f-date">운행일자<input type="date" data-k="date" value="${r.date}" required /></label>
        <label class="f-prev">직전거리(Km)<input data-k="prev" readonly tabindex="-1" /></label>
        <label class="f-total">누적거리(Km)<input type="text" inputmode="decimal" autocomplete="off" step="0.1" data-k="total" value="${esc(r.total)}" placeholder="계기판" /></label>
        <label class="f-dist">주행거리(Km)<input type="text" inputmode="decimal" autocomplete="off" step="0.1" min="0" data-k="dist" value="${esc(r.dist)}" placeholder="0" /></label>
        <label class="f-from">출발지<input data-k="from" lang="ko" value="${esc(r.from)}" placeholder="출발지" list="place-list" /></label>
        <label class="f-via">경유지<input data-k="via" lang="ko" value="${esc(r.via)}" placeholder="(선택)" list="place-list" /></label>
        <label class="f-to">도착지<input data-k="to" lang="ko" value="${esc(r.to)}" placeholder="도착지" list="place-list" /></label>
        <button type="button" class="del" title="행 삭제" aria-label="행 삭제"><svg class="i"><use href="#ico-x"/></svg></button>
        <div class="note-preview"><svg class="i"><use href="#ico-pin"/></svg>비고 <b data-note></b></div>
        <div class="msg" data-msg></div>
      </div>`).join('') + placeDatalist();
    computeDrafts();
  }

  function placeDatalist() {
    const set = new Set();
    for (const r of records()) [r.from, r.via, r.to].forEach((p) => p && set.add(p));
    return `<datalist id="place-list">${[...set].map((p) => `<option value="${esc(p)}">`).join('')}</datalist>`;
  }

  /** 기존 기록 + 작성 행을 날짜순으로 이어서 직전/누적/주행거리 미리 계산 */
  function computeDrafts() {
    const v = vehicle();
    const merged = [
      ...records().map((r) => ({ kind: 'rec', date: r.date, distKm: r.distKm })),
      ...drafts.map((d) => ({ kind: 'draft', date: d.date, d })),
    ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'rec' ? -1 : 1));

    const existDates = new Set(records().map((r) => r.date));
    const draftCount = {};
    drafts.forEach((d) => { draftCount[d.date] = (draftCount[d.date] || 0) + 1; });

    let prev = v.initialKm;
    let sum = 0;
    for (const m of merged) {
      if (m.kind === 'rec') { prev = round1(prev + m.distKm); continue; }
      const d = m.d;
      const row = $(`.draft-row[data-id="${d.id}"]`);
      const t = num(d.total), k = num(d.dist);
      let dist = null, total = null;
      if (d.mode === 'total' && t !== null) { total = t; dist = round1(t - prev); }
      else if (k !== null) { dist = k; total = round1(prev + k); }
      d._dist = dist;
      let msg = '';
      if (!d.date) msg = '운행일자를 입력하세요.';
      else if (existDates.has(d.date)) msg = '이미 기록된 날짜입니다. (조회 · 관리에서 수정하세요)';
      else if (draftCount[d.date] > 1) msg = '같은 날짜가 중복되었습니다.';
      else if (dist !== null && dist < 0) msg = '누적거리가 직전거리보다 작습니다.';
      d._err = msg;
      if (row) {
        $('[data-k="prev"]', row).value = fmt(prev);
        if (d.mode === 'total') $('[data-k="dist"]', row).value = dist === null ? '' : dist;
        else $('[data-k="total"]', row).value = total === null ? '' : total;
        $('[data-note]', row).textContent = buildNote(v.project, d.from, d.via, d.to) || '—';
        $('[data-msg]', row).textContent = msg;
        row.classList.toggle('error', !!msg);
      }
      if (dist !== null && dist > 0) sum += dist;
      prev = total === null ? prev : total;
    }
    $('#draft-sum').textContent = fmt(round1(sum));
    $('#draft-count').textContent = drafts.length;
  }

  $('#draft-rows').addEventListener('input', (e) => {
    const row = e.target.closest('.draft-row');
    if (!row) return;
    const d = drafts.find((x) => x.id === row.dataset.id);
    const k = e.target.dataset.k;
    if (!d || !k || k === 'prev') return;
    d[k] = e.target.value;
    if (k === 'total') d.mode = 'total';
    if (k === 'dist') d.mode = 'dist';
    computeDrafts();
  });
  $('#draft-rows').addEventListener('change', (e) => {
    if (e.target.dataset.k === 'date') {
      drafts.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      renderDrafts();
    }
  });
  $('#draft-rows').addEventListener('click', (e) => {
    const b = e.target.closest('.del');
    if (!b) return;
    const id = b.closest('.draft-row').dataset.id;
    drafts = drafts.filter((d) => d.id !== id);
    renderDrafts();
  });

  $('#btn-add-row').addEventListener('click', () => {
    addRows(1, null, $('#bulk-skip-weekend').checked);
    renderDrafts();
  });
  $('#btn-bulk').addEventListener('click', () => {
    const n = Number($('#bulk-days').value);
    const start = $('#bulk-start').value || null;
    if (drafts.length === 1 && !drafts[0].dist && !drafts[0].total) drafts = [];
    addRows(n, start, $('#bulk-skip-weekend').checked);
    drafts.sort((a, b) => a.date.localeCompare(b.date));
    renderDrafts();
    toast(`${n}일치 행을 추가했습니다.`);
  });
  $('#btn-clear-draft').addEventListener('click', () => {
    drafts = [];
    addRows(1);
    renderDrafts();
  });

  $('#btn-save-draft').addEventListener('click', async () => {
    computeDrafts();
    if (!drafts.length) return toast('등록할 행이 없습니다.', true);
    for (const [i, d] of drafts.entries()) {
      if (d._err) return toast(`${i + 1}번 행: ${d._err}`, true);
      if (d._dist === null) return toast(`${i + 1}번 행: 누적거리 또는 주행거리를 입력하세요.`, true);
      if (!d.from.trim() || !d.to.trim()) return toast(`${i + 1}번 행: 출발지와 도착지를 입력하세요.`, true);
    }
    const added = drafts.map((d) => ({ id: uid(), date: d.date, distKm: round1(d._dist), from: d.from.trim(), via: d.via.trim(), to: d.to.trim() }));
    const n = added.length;
    const saving = drafts;
    if (await commit([...records(), ...added])) {
      if (drafts === saving) { drafts = []; addRows(1); }
      renderDrafts();
      toast(`운행기록 ${n}건이 등록되었습니다.`);
    }
  });

  // =========================================================
  // 조회 / 수정 / 삭제
  // =========================================================
  function setRange(kind) {
    const t = today();
    const d = fromISO(t);
    let from = '', to = '';
    if (kind === 'today') { from = to = t; }
    else if (kind === 'week') { const w = (d.getDay() + 6) % 7; from = addDays(t, -w); to = addDays(from, 6); }
    else if (kind === 'month') { from = t.slice(0, 8) + '01'; to = toISO(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }
    else if (kind === 'prev-month') { from = toISO(new Date(d.getFullYear(), d.getMonth() - 1, 1)); to = toISO(new Date(d.getFullYear(), d.getMonth(), 0)); }
    $('#f-from').value = from;
    $('#f-to').value = to;
    $$('.chip').forEach((c) => c.classList.toggle('active', c.dataset.range === kind));
  }
  $$('.chip').forEach((c) => c.addEventListener('click', () => { setRange(c.dataset.range); renderList(); }));
  $('#btn-search').addEventListener('click', () => { $$('.chip').forEach((c) => c.classList.remove('active')); renderList(); });
  ['#f-from', '#f-to'].forEach((s) => $(s).addEventListener('change', () => $$('.chip').forEach((c) => c.classList.remove('active'))));

  function filtered() {
    const from = $('#f-from').value, to = $('#f-to').value;
    return records().filter((r) => (!from || r.date >= from) && (!to || r.date <= to));
  }

  function renderList() {
    if (!doc) return;
    const list = filtered();
    const sum = round1(list.reduce((s, r) => s + r.distKm, 0));
    const from = $('#f-from').value, to = $('#f-to').value;
    $('#list-summary').innerHTML =
      `<span>기간 <b>${from || '처음'} ~ ${to || '끝'}</b></span><span>운행 <b>${list.length}</b>일</span><span>주행 합계 <b>${fmt(sum)}</b> km</span>`;
    $('#list-empty').classList.toggle('hidden', list.length > 0);
    $('#log-body').innerHTML = list.map((r) => `
      <tr data-id="${esc(r.id)}">
        <td class="date" data-label="운행일자">${r.date}<small>(${weekday(r.date)})</small></td>
        <td class="num" data-label="직전거리">${fmt(r.prevKm)}</td>
        <td class="num" data-label="누적거리">${fmt(r.totalKm)}</td>
        <td class="num dist" data-label="주행거리">${fmt(r.distKm)}</td>
        <td class="route" data-label="출발지">${esc(r.from)}</td>
        <td class="route" data-label="경유지">${esc(r.via) || '-'}</td>
        <td class="route" data-label="도착지">${esc(r.to)}</td>
        <td class="note" data-label="비고">${esc(r.note)}</td>
        <td class="act">
          <button class="row-btn" data-act="edit" title="수정" aria-label="수정"><svg class="i"><use href="#ico-edit"/></svg></button>
          <button class="row-btn danger" data-act="del" title="삭제" aria-label="삭제"><svg class="i"><use href="#ico-trash"/></svg></button>
        </td>
      </tr>`).join('') +
      (list.length ? `<tr class="sum"><td class="date">합계</td><td></td><td></td><td class="num dist" data-label="주행 합계">${fmt(sum)}</td><td colspan="5"></td></tr>` : '');
  }

  $('#log-body').addEventListener('click', async (e) => {
    const b = e.target.closest('.row-btn');
    if (!b) return;
    const id = b.closest('tr').dataset.id;
    const r = records().find((x) => x.id === id);
    if (!r) return;
    if (b.dataset.act === 'del') {
      if (!confirm(`${r.date} 운행기록(${fmt(r.distKm)}km)을 삭제할까요?\n이후 기록의 직전·누적거리가 다시 계산됩니다.`)) return;
      if (await commit(records().filter((x) => x.id !== id))) toast('삭제되었습니다.');
    } else {
      openEdit(r);
    }
  });

  // ----- 수정 다이얼로그 -----
  let editing = null;
  const fe = $('#form-edit');
  function openEdit(r) {
    editing = { ...r };
    fe.date.value = r.date;
    fe.prevKm.value = fmt(r.prevKm);
    fe.totalKm.value = r.totalKm;
    fe.distKm.value = r.distKm;
    fe.from.value = r.from;
    fe.via.value = r.via;
    fe.to.value = r.to;
    fe.note.value = r.note;
    openSheet('#dlg-edit');
  }
  fe.addEventListener('input', (e) => {
    if (!editing) return;
    if (e.target.name === 'totalKm') { const t = num(fe.totalKm.value); fe.distKm.value = t === null ? '' : round1(t - editing.prevKm); }
    if (e.target.name === 'distKm') { const k = num(fe.distKm.value); fe.totalKm.value = k === null ? '' : round1(editing.prevKm + k); }
    fe.note.value = buildNote(vehicle().project, fe.from.value, fe.via.value, fe.to.value);
  });
  fe.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!editing) return;
    const dist = num(fe.distKm.value);
    if (dist === null || dist < 0) return toast('주행거리를 올바르게 입력하세요.', true);
    if (!fe.from.value.trim() || !fe.to.value.trim()) return toast('출발지와 도착지를 입력하세요.', true);
    if (records().some((x) => x.id !== editing.id && x.date === fe.date.value)) return toast('같은 날짜의 기록이 이미 있습니다.', true);
    const updated = {
      id: editing.id, date: fe.date.value, distKm: round1(dist),
      from: fe.from.value.trim(), via: fe.via.value.trim(), to: fe.to.value.trim(),
    };
    if (!records().some((x) => x.id === editing.id)) { closeSheets(); return toast('다른 기기에서 삭제된 기록입니다.', true); }
    closeSheets();
    if (await commit(records().map((x) => x.id === updated.id ? updated : x))) toast('수정되었습니다.');
  });

  // ----- CSV 내보내기 -----
  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const csvCell = (s) => { s = String(s ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

  $('#btn-export').addEventListener('click', () => {
    const v = vehicle();
    const list = filtered();
    if (!list.length) return toast('내보낼 기록이 없습니다.', true);
    const rows = [
      ['차량 운행기록부'],
      ['차량번호', v.plate, '운전자', v.driver, '사업명', v.project],
      ['조회기간', `${$('#f-from').value || '처음'} ~ ${$('#f-to').value || '끝'}`],
      [],
      ['운행일자', '직전거리(Km)', '누적거리(Km)', '주행거리(Km)', '출발지', '경유지', '도착지', '비고'],
      ...list.map((r) => [r.date, r.prevKm, r.totalKm, r.distKm, r.from, r.via, r.to, r.note]),
      ['합계', '', '', round1(list.reduce((s, r) => s + r.distKm, 0))],
    ];
    const csv = '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    download(`운행기록부_${plateKey(v.plate)}_${$('#f-from').value || 'all'}_${$('#f-to').value || ''}.csv`, csv, 'text/csv;charset=utf-8');
  });

  // =========================================================
  // 메뉴 / 시트
  // =========================================================
  function openSheet(sel) { $(sel).classList.remove('hidden'); }
  function closeSheets() { $$('.sheet').forEach((s) => s.classList.add('hidden')); editing = null; adminPw = null; adminTarget = null; }
  const sheetOpen = () => $$('.sheet').some((s) => !s.classList.contains('hidden'));
  $$('.sheet').forEach((s) => s.addEventListener('click', (e) => {
    if (e.target === s || e.target.closest('[data-close]')) closeSheets();
  }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheets(); });

  $('#btn-menu').addEventListener('click', () => openSheet('#sheet-menu'));
  $('#m-logout').addEventListener('click', logout);

  const fv = $('#form-vehicle');
  $('#m-vehicle').addEventListener('click', () => {
    const v = vehicle();
    fv.plate.value = v.plate; fv.driver.value = v.driver; fv.project.value = v.project; fv.initialKm.value = v.initialKm; fv.newPin.value = '';
    closeSheets();
    openSheet('#dlg-vehicle');
  });
  fv.addEventListener('submit', async (e) => {
    e.preventDefault();
    const km = num(fv.initialKm.value);
    if (km === null || km < 0) return toast('최초 운행거리를 올바르게 입력하세요.', true);
    const newPin = fv.newPin.value.trim();
    if (newPin && !/^\d{4,6}$/.test(newPin)) return toast('새 PIN은 숫자 4~6자리로 입력하세요.', true);
    closeSheets();
    const ok = await commit(records(), {
      vehicle: { driver: fv.driver.value.trim(), project: fv.project.value.trim(), initialKm: round1(km) },
      ...(newPin ? { newPin } : {}),
    });
    if (ok) { remember(vehicle()); toast(newPin ? '차량 정보와 PIN이 변경되었습니다.' : '차량 정보가 수정되었습니다.'); }
  });

  $('#m-backup').addEventListener('click', () => {
    const v = vehicle();
    download(`운행기록부_백업_${plateKey(v.plate)}_${today()}.json`,
      JSON.stringify({ app: 'vehicle-operation-log', version: 2, exportedAt: new Date().toISOString(), vehicle: v, records: records() }, null, 2),
      'application/json');
    closeSheets();
  });

  $('#m-restore').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let list;
    try {
      const data = JSON.parse(await file.text());
      const key = plateKey(vehicle().plate);
      if (Array.isArray(data.records)) list = data.records;                 // v2 (차량 1대)
      else if (data.records && data.records[key]) list = data.records[key];  // v1 (여러 대)
      else if (data.records && Object.keys(data.records).length === 1) list = Object.values(data.records)[0];
      if (!list) throw new Error();
    } catch (_) {
      return toast('이 차량의 기록이 담긴 백업 파일이 아닙니다.', true);
    }
    const have = new Set(records().map((r) => r.date));
    const add = list.filter((r) => r && r.date && !have.has(r.date));
    closeSheets();
    if (!add.length) return toast('새로 가져올 기록이 없습니다. (같은 날짜는 건너뜀)');
    if (!confirm(`백업 파일에서 ${add.length}건을 가져옵니다.\n(이미 있는 날짜는 건너뜁니다) 계속할까요?`)) return;
    if (await commit([...records(), ...add.map((r) => ({ ...r, id: r.id || uid() }))])) toast(`${add.length}건을 가져왔습니다.`);
  });

  const fd = $('#form-delete');
  $('#m-delete-vehicle').addEventListener('click', () => {
    const v = vehicle();
    $('#del-msg').innerHTML = `<b>${esc(v.plate)}</b> 차량과 운행기록 <b>${records().length}건</b>을 클라우드에서 모두 삭제합니다.<br>PC와 휴대폰 모두에서 사라지며 <b>되돌릴 수 없습니다.</b><br>필요하면 먼저 메뉴의 백업으로 저장해 두세요.`;
    fd.pin.value = '';
    closeSheets();
    openSheet('#dlg-delete');
    setTimeout(() => fd.pin.focus(), 50);
  });
  fd.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = fd.pin.value.trim();
    if (!/^\d{4,6}$/.test(pin)) return toast('PIN은 숫자 4~6자리입니다.', true);
    const v = vehicle();
    setBusy(true);
    try {
      await api('DELETE', '/data', { pin });
      forget(v.plate);
      closeSheets();
      toast(`${v.plate} 차량과 기록이 삭제되었습니다.`);
      logout();
    } catch (err) {
      fd.pin.value = '';
      fd.pin.focus();
      handleError(err);
    } finally { setBusy(false); }
  });

  // 다른 기기에서 바꾼 내용 반영: 화면으로 돌아올 때 + 1분마다
  document.addEventListener('visibilitychange', () => { if (!document.hidden && doc && !sheetOpen()) refresh(true); });
  window.addEventListener('online', () => doc && refresh(true));
  setInterval(() => { if (!document.hidden && doc && !sheetOpen() && !busy) refresh(true); }, 60000);

  // =========================================================
  // 관리자 (PC 프로그램 전용) — 비밀번호는 서버가 확인, 메뉴를 닫으면 잊음
  // =========================================================
  const IS_DESKTOP = /VehicleOperationLogDesktop/.test(navigator.userAgent) || location.protocol === 'file:';
  if (IS_DESKTOP) $('#btn-admin').classList.remove('hidden');

  const fal = $('#form-admin-login');
  $('#btn-admin').addEventListener('click', () => {
    fal.password.value = '';
    openSheet('#dlg-admin-login');
    setTimeout(() => fal.password.focus(), 50);
  });
  fal.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = fal.password.value;
    if (!pw) return;
    setBusy(true);
    try {
      const out = await api('POST', '/admin', { password: pw, action: 'list' }, null);
      fal.password.value = '';
      closeSheets();
      adminPw = pw;
      renderAdmin(out.vehicles);
      openSheet('#dlg-admin');
    } catch (err) {
      fal.password.value = '';
      fal.password.focus();
      toast(err.message, true);
    } finally { setBusy(false); }
  });

  function renderAdmin(list) {
    $('#admin-count').textContent = `${list.length}대`;
    $('#admin-empty').classList.toggle('hidden', list.length > 0);
    $('#admin-body').innerHTML = list.map((v) => `
      <tr>
        <td class="plate" data-label="차량번호">${esc(v.plate)}</td>
        <td data-label="운전자">${esc(v.driver)}</td>
        <td data-label="사업명">${esc(v.project)}</td>
        <td class="num" data-label="기록 건수">${v.records}건</td>
        <td data-label="마지막 운행일">${v.lastDate ? `${v.lastDate}(${weekday(v.lastDate)})` : '—'}</td>
        <td class="num" data-label="누적거리">${fmt(v.totalKm)} km</td>
        <td class="act"><button type="button" class="btn btn-ghost" data-reset="${esc(v.plate)}"><svg class="i"><use href="#ico-key"/></svg> 재설정</button></td>
      </tr>`).join('');
  }
  async function reloadAdmin() {
    if (!adminPw) return;
    try {
      const out = await api('POST', '/admin', { password: adminPw, action: 'list' }, null);
      renderAdmin(out.vehicles);
    } catch (err) {
      toast(err.message, true);
      if (err.status === 403 || err.status === 429) closeSheets();
    }
  }
  $('#btn-admin-reload').addEventListener('click', reloadAdmin);
  $('#btn-admin-close').addEventListener('click', () => { closeSheets(); toast('관리자 메뉴를 닫았습니다.'); });

  const fap = $('#form-admin-pin');
  $('#admin-body').addEventListener('click', (e) => {
    const b = e.target.closest('[data-reset]');
    if (!b) return;
    adminTarget = b.dataset.reset;
    $('#admin-pin-plate').textContent = adminTarget;
    fap.pin.value = ''; fap.pin2.value = '';
    openSheet('#dlg-admin-pin');
    setTimeout(() => fap.pin.focus(), 50);
  });
  $('#btn-admin-pin-cancel').addEventListener('click', () => $('#dlg-admin-pin').classList.add('hidden'));
  fap.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(fap.pin.value)) return toast('새 PIN은 숫자 4~6자리로 입력하세요.', true);
    if (fap.pin.value !== fap.pin2.value) return toast('새 PIN 확인이 일치하지 않습니다.', true);
    setBusy(true);
    try {
      await api('POST', '/admin', { password: adminPw, action: 'reset-pin', plate: adminTarget, newPin: fap.pin.value }, null);
      $('#dlg-admin-pin').classList.add('hidden');
      toast(`${adminTarget} 차량의 PIN을 재설정했습니다.`);
      fap.pin.value = ''; fap.pin2.value = '';
      reloadAdmin();
    } catch (err) {
      toast(err.message, true);
      if (err.status === 403 || err.status === 429) closeSheets();
    } finally { setBusy(false); }
  });

  // =========================================================
  // 시작
  // =========================================================
  renderAuth();
  switchAuthTab(readJSON(RECENT_KEY, []).length ? 'login' : 'register');
  if (!session || !session.token) pruneRecent();
  if (session && session.token) {
    const cached = readJSON(CACHE_PREFIX + plateKey(session.plate), null);
    if (cached) { setDoc(cached); showMain(); setSync('busy', '불러오는 중…'); }
    (async () => {
      try {
        const d = await api('GET', '/data');
        setDoc(d);
        if ($('#view-main').classList.contains('hidden')) showMain(); else renderAll();
        syncedNow();
      } catch (e) {
        if (e.status === 401 || !cached) { if (!e.offline) toast(e.message, true); logout(); }
        else { setSync('off', '오프라인'); toast('오프라인: 마지막으로 불러온 기록을 보여줍니다.', true); }
      }
    })();
  }

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
