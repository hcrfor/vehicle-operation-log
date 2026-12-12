/* 차량 운행기록부 — 데이터는 브라우저(localStorage)에 저장 */
(() => {
  'use strict';

  const STORE_KEY = 'vol-data-v1';
  const SESSION_KEY = 'vol-session';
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

  const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => toISO(new Date());
  const addDays = (iso, n) => { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); };
  const isWeekend = (iso) => { const w = fromISO(iso).getDay(); return w === 0 || w === 6; };
  const weekday = (iso) => WEEK[fromISO(iso).getDay()];

  /** 비고 = 사업명_출발지_경유지_도착지 (경유지 없으면 생략) */
  const buildNote = (project, from, via, to) =>
    [project, from, via, to].map((s) => String(s || '').trim()).filter(Boolean).join('_');

  // ---------- 저장소 ----------
  let db = load();
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE_KEY));
      if (d && d.vehicles && d.records) return d;
    } catch (_) { /* ignore */ }
    return { vehicles: {}, records: {} };
  }
  function save() { localStorage.setItem(STORE_KEY, JSON.stringify(db)); }

  /** 날짜순 정렬 후 직전/누적거리·비고를 처음부터 다시 계산 (주행거리가 기준값) */
  function recompute(key) {
    const v = db.vehicles[key];
    const list = (db.records[key] || []).sort((a, b) => a.date.localeCompare(b.date));
    let prev = v.initialKm;
    for (const r of list) {
      r.prevKm = round1(prev);
      r.totalKm = round1(prev + r.distKm);
      r.note = buildNote(v.project, r.from, r.via, r.to);
      prev = r.totalKm;
    }
    db.records[key] = list;
  }

  // ---------- 상태 ----------
  let current = null;           // 로그인된 차량 key
  let drafts = [];              // 작성 중인 행

  const vehicle = () => db.vehicles[current];
  const records = () => db.records[current] || [];
  const lastTotal = () => { const r = records(); return r.length ? r[r.length - 1].totalKm : vehicle().initialKm; };

  // ---------- 토스트 ----------
  let toastTimer;
  function toast(msg, err = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('err', err);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // =========================================================
  // 로그인 / 등록
  // =========================================================
  function renderAuth() {
    const list = Object.values(db.vehicles);
    $('#plate-list').innerHTML = list.map((v) => `<option value="${esc(v.plate)}">${esc(v.driver)} · ${esc(v.project)}</option>`).join('');
    $('#plate-chips').innerHTML = list.map((v) =>
      `<button type="button" class="plate-chip" data-plate="${esc(v.plate)}">${esc(v.plate)}<small>${esc(v.driver)}</small></button>`).join('');
    if (!list.length) switchAuthTab('register');
  }

  function switchAuthTab(name) {
    $$('.tab').forEach((t) => { const on = t.dataset.tab === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', on); });
    $$('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== name));
  }

  $$('.tab').forEach((t) => t.addEventListener('click', () => switchAuthTab(t.dataset.tab)));
  $('#plate-chips').addEventListener('click', (e) => {
    const b = e.target.closest('.plate-chip');
    if (b) login(b.dataset.plate);
  });

  $('#form-login').addEventListener('submit', (e) => {
    e.preventDefault();
    login($('#login-plate').value);
  });

  $('#form-register').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const plate = f.plate.value.trim();
    const key = plateKey(plate);
    const initialKm = num(f.initialKm.value);
    if (!key) return toast('차량번호를 입력하세요.', true);
    if (db.vehicles[key]) return toast('이미 등록된 차량번호입니다. 로그인하세요.', true);
    if (initialKm === null || initialKm < 0) return toast('최초 운행거리를 올바르게 입력하세요.', true);
    db.vehicles[key] = {
      plate, driver: f.driver.value.trim(), project: f.project.value.trim(),
      initialKm: round1(initialKm), createdAt: new Date().toISOString(),
    };
    db.records[key] = [];
    save();
    f.reset();
    toast(`${plate} 차량이 등록되었습니다.`);
    login(plate);
  });

  function login(plate) {
    const key = plateKey(plate);
    if (!db.vehicles[key]) {
      toast('등록되지 않은 차량번호입니다. 먼저 차량을 등록하세요.', true);
      return;
    }
    current = key;
    localStorage.setItem(SESSION_KEY, key);
    drafts = [];
    showMain();
  }

  function logout() {
    current = null;
    localStorage.removeItem(SESSION_KEY);
    closeSheets();
    $('#view-main').classList.add('hidden');
    $('#view-auth').classList.remove('hidden');
    $('#login-plate').value = '';
    renderAuth();
    switchAuthTab(Object.keys(db.vehicles).length ? 'login' : 'register');
  }

  // =========================================================
  // 메인
  // =========================================================
  function showMain() {
    $('#view-auth').classList.add('hidden');
    $('#view-main').classList.remove('hidden');
    renderHeader();
    if (!drafts.length) addRows(1);
    renderDrafts();
    setRange('month');
    switchView('write');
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

  function lastRoute() {
    const src = drafts[drafts.length - 1] || records()[records().length - 1];
    return src ? { from: src.from, via: src.via, to: src.to } : { from: '', via: '', to: '' };
  }

  function addRows(n, start, skipWeekend = false) {
    const used = new Set([...records().map((r) => r.date), ...drafts.map((d) => d.date)]);
    let d = start || nextDate(skipWeekend);
    for (let i = 0; i < n; i++) {
      while (used.has(d) || (skipWeekend && isWeekend(d))) d = addDays(d, 1);
      used.add(d);
      drafts.push({ id: uid(), date: d, total: '', dist: '', mode: 'dist', ...lastRoute() });
      d = addDays(d, 1);
    }
  }

  function renderDrafts() {
    const box = $('#draft-rows');
    box.innerHTML = drafts.map((r, i) => `
      <div class="draft-row" data-id="${r.id}">
        <span class="no">${i + 1}</span>
        <label class="f-date">운행일자<input type="date" data-k="date" value="${r.date}" required /></label>
        <label class="f-prev">직전거리(Km)<input data-k="prev" readonly tabindex="-1" /></label>
        <label class="f-total">누적거리(Km)<input type="number" inputmode="decimal" step="0.1" data-k="total" value="${esc(r.total)}" placeholder="계기판" /></label>
        <label class="f-dist">주행거리(Km)<input type="number" inputmode="decimal" step="0.1" min="0" data-k="dist" value="${esc(r.dist)}" placeholder="0" /></label>
        <label class="f-from">출발지<input data-k="from" value="${esc(r.from)}" placeholder="출발지" list="place-list" /></label>
        <label class="f-via">경유지<input data-k="via" value="${esc(r.via)}" placeholder="(선택)" list="place-list" /></label>
        <label class="f-to">도착지<input data-k="to" value="${esc(r.to)}" placeholder="도착지" list="place-list" /></label>
        <button type="button" class="del" title="행 삭제" aria-label="행 삭제"><svg class="i"><use href="#ico-x"/></svg></button>
        <div class="note-preview"><svg class="i"><use href="#ico-pin"/></svg>비고 <b data-note></b></div>
        <div class="msg" data-msg></div>
      </div>`).join('') + placeDatalist();
    if (!drafts.length) box.innerHTML = `<div class="empty"><svg class="i big"><use href="#ico-road"/></svg><p>작성할 행이 없습니다. “1일 추가” 또는 “여러 날 추가”를 누르세요.</p></div>`;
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

      d._prev = round1(prev);
      d._dist = dist;
      if (row) {
        $('[data-k="prev"]', row).value = fmt(prev);
        if (d.mode === 'total') $('[data-k="dist"]', row).value = dist === null ? '' : dist;
        else $('[data-k="total"]', row).value = total === null ? '' : total;
        $('[data-note]', row).textContent = buildNote(v.project, d.from, d.via, d.to) || '—';

        let msg = '';
        if (!d.date) msg = '운행일자를 입력하세요.';
        else if (existDates.has(d.date)) msg = '이미 기록된 날짜입니다. (조회 · 관리에서 수정하세요)';
        else if (draftCount[d.date] > 1) msg = '같은 날짜가 중복되었습니다.';
        else if (dist !== null && dist < 0) msg = '누적거리가 직전거리보다 작습니다.';
        $('[data-msg]', row).textContent = msg;
        row.classList.toggle('error', !!msg);
        d._err = msg;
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
    if (e.target.dataset.k === 'date') { // 날짜 바뀌면 정렬 순서 반영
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
    // 비어있는 기본 행 하나만 있으면 교체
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

  $('#btn-save-draft').addEventListener('click', () => {
    computeDrafts();
    if (!drafts.length) return toast('등록할 행이 없습니다.', true);
    for (const [i, d] of drafts.entries()) {
      if (d._err) return toast(`${i + 1}번 행: ${d._err}`, true);
      if (d._dist === null) return toast(`${i + 1}번 행: 누적거리 또는 주행거리를 입력하세요.`, true);
      if (!d.from.trim() || !d.to.trim()) return toast(`${i + 1}번 행: 출발지와 도착지를 입력하세요.`, true);
    }
    const list = db.records[current] || (db.records[current] = []);
    for (const d of drafts) {
      list.push({ id: uid(), date: d.date, distKm: round1(d._dist), from: d.from.trim(), via: d.via.trim(), to: d.to.trim() });
    }
    const n = drafts.length;
    recompute(current);
    save();
    drafts = [];
    addRows(1);
    renderDrafts();
    renderCluster();
    toast(`운행기록 ${n}건이 등록되었습니다.`);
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
    const list = filtered();
    const sum = round1(list.reduce((s, r) => s + r.distKm, 0));
    const from = $('#f-from').value, to = $('#f-to').value;
    $('#list-summary').innerHTML =
      `<span>기간 <b>${from || '처음'} ~ ${to || '끝'}</b></span><span>운행 <b>${list.length}</b>일</span><span>주행 합계 <b>${fmt(sum)}</b> km</span>`;
    $('#list-empty').classList.toggle('hidden', list.length > 0);
    $('#log-body').innerHTML = list.map((r) => `
      <tr data-id="${r.id}">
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

  $('#log-body').addEventListener('click', (e) => {
    const b = e.target.closest('.row-btn');
    if (!b) return;
    const id = b.closest('tr').dataset.id;
    const r = records().find((x) => x.id === id);
    if (!r) return;
    if (b.dataset.act === 'del') {
      if (!confirm(`${r.date} 운행기록(${fmt(r.distKm)}km)을 삭제할까요?\n이후 기록의 직전·누적거리가 다시 계산됩니다.`)) return;
      db.records[current] = records().filter((x) => x.id !== id);
      recompute(current);
      save();
      renderList();
      renderCluster();
      computeDrafts();
      toast('삭제되었습니다.');
    } else {
      openEdit(r);
    }
  });

  // ----- 수정 다이얼로그 -----
  let editing = null;
  const fe = $('#form-edit');
  function openEdit(r) {
    editing = r;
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
  fe.addEventListener('submit', (e) => {
    e.preventDefault();
    const dist = num(fe.distKm.value);
    if (dist === null || dist < 0) return toast('주행거리를 올바르게 입력하세요.', true);
    if (!fe.from.value.trim() || !fe.to.value.trim()) return toast('출발지와 도착지를 입력하세요.', true);
    if (records().some((x) => x.id !== editing.id && x.date === fe.date.value)) return toast('같은 날짜의 기록이 이미 있습니다.', true);
    Object.assign(editing, {
      date: fe.date.value, distKm: round1(dist),
      from: fe.from.value.trim(), via: fe.via.value.trim(), to: fe.to.value.trim(),
    });
    recompute(current);
    save();
    closeSheets();
    renderList();
    renderCluster();
    computeDrafts();
    toast('수정되었습니다.');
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
  function closeSheets() { $$('.sheet').forEach((s) => s.classList.add('hidden')); editing = null; }
  $$('.sheet').forEach((s) => s.addEventListener('click', (e) => {
    if (e.target === s || e.target.closest('[data-close]')) closeSheets();
  }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheets(); });

  $('#btn-menu').addEventListener('click', () => openSheet('#sheet-menu'));
  $('#m-logout').addEventListener('click', logout);

  const fv = $('#form-vehicle');
  $('#m-vehicle').addEventListener('click', () => {
    const v = vehicle();
    fv.plate.value = v.plate; fv.driver.value = v.driver; fv.project.value = v.project; fv.initialKm.value = v.initialKm;
    closeSheets();
    openSheet('#dlg-vehicle');
  });
  fv.addEventListener('submit', (e) => {
    e.preventDefault();
    const km = num(fv.initialKm.value);
    if (km === null || km < 0) return toast('최초 운행거리를 올바르게 입력하세요.', true);
    Object.assign(vehicle(), { driver: fv.driver.value.trim(), project: fv.project.value.trim(), initialKm: round1(km) });
    recompute(current);
    save();
    closeSheets();
    renderHeader();
    renderDrafts();
    renderList();
    toast('차량 정보가 수정되었습니다.');
  });

  $('#m-backup').addEventListener('click', () => {
    download(`운행기록부_백업_${today()}.json`, JSON.stringify({ app: 'vehicle-operation-log', version: 1, exportedAt: new Date().toISOString(), ...db }, null, 2), 'application/json');
    closeSheets();
  });

  $('#m-restore').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data.vehicles || !data.records) throw new Error('형식 오류');
      const n = Object.keys(data.vehicles).length;
      if (!confirm(`백업 파일의 차량 ${n}대 기록으로 덮어씁니다.\n(백업에 없는 차량은 그대로 유지)\n계속할까요?`)) return;
      for (const k of Object.keys(data.vehicles)) {
        db.vehicles[k] = data.vehicles[k];
        db.records[k] = data.records[k] || [];
        recompute(k);
      }
      save();
      closeSheets();
      if (current && db.vehicles[current]) { renderHeader(); renderDrafts(); renderList(); }
      toast(`복원 완료 (차량 ${n}대)`);
    } catch (err) {
      toast('백업 파일을 읽을 수 없습니다.', true);
    }
  });

  $('#m-delete-vehicle').addEventListener('click', () => {
    const v = vehicle();
    const n = records().length;
    if (!confirm(`${v.plate} 차량과 운행기록 ${n}건을 모두 삭제합니다.\n되돌릴 수 없습니다. 계속할까요?`)) return;
    delete db.vehicles[current];
    delete db.records[current];
    save();
    toast('차량이 삭제되었습니다.');
    logout();
  });

  // =========================================================
  // 시작
  // =========================================================
  $('#bulk-start').value = '';
  renderAuth();
  const saved = localStorage.getItem(SESSION_KEY);
  if (saved && db.vehicles[saved]) login(db.vehicles[saved].plate);

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
