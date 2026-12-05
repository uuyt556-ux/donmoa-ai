/* ============================================================
   돈모아 AI DonMoa AI — AI 영수증·고정비 절약 가계부
   app.js : 화면·저장·AI 영수증·이용권
   ============================================================ */
(function () {
  'use strict';

  var ENG = window.CBEngine;
  var APP = { name: '돈모아 AI', en: 'DonMoa AI', version: '1.1.0', contact: 'uuyt556@gmail.com', repo: 'donmoa-ai' };

  var FREE_SCAN_PER_DAY = 3;
  var KEYS = {
    expenses: 'donmoa.expenses',
    fixed: 'donmoa.fixed',
    savings: 'donmoa.savings',
    cards: 'donmoa.cards',
    pass: 'donmoa.pass',
    quota: 'donmoa.quota',
    used: 'donmoa.usedCodes',
    apiKey: 'donmoa.apiKey',
    rates: 'donmoa.rates',
    seen: 'donmoa.seen'
  };
  var PLANS = {
    monthly: { id: 'monthly', name: '월간 패스', price: 4900, unit: '/ 월', cycle: '1개월 · 자동갱신 없음', months: 1, badge: '' },
    annual: { id: 'annual', name: '1년 패스', price: 39000, unit: '/ 년', cycle: '12개월 · 월 3,250원꼴', months: 12, badge: '가장 인기' },
    lifetime: { id: 'lifetime', name: '평생 소장', price: 59000, unit: '/ 1회', cycle: '평생 이용 · 추가 결제 없음', months: 0, badge: '한 번이면 끝' }
  };
  var BANK = { bank: '카카오뱅크', account: '3333-06-3329778', holder: '이원철' };

  /* 이용권 코드: DM-<등급>-<페이로드 3자><체크섬 2자>  예) DM-L-K7M2Q */
  var VOUCHER = {
    alpha: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    salt: 'DONMOA-2026',
    prefix: {
      P: { plan: 'monthly', label: '월간 패스' },
      Y: { plan: 'annual', label: '1년 패스' },
      L: { plan: 'lifetime', label: '평생 소장' },
      F: { plan: 'monthly', label: '무료 체험 패스(1개월)' }
    }
  };

  /* ───────── 저장소 ───────── */
  function get(k, d) {
    try { var raw = localStorage.getItem(k); return raw == null ? d : JSON.parse(raw); }
    catch (e) { return d; }
  }
  function set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { return false; }
  }
  function del(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function $(s, root) { return (root || document).querySelector(s); }
  function $$(s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function won(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function wonUnit(n) {
    n = Number(n || 0);
    if (n >= 100000000) return (n / 100000000).toFixed(n % 100000000 ? 1 : 0) + '억';
    if (n >= 10000) return Math.round(n / 10000) + '만';
    return won(n);
  }
  function todayKey(d) {
    var x = d ? new Date(d) : new Date();
    return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
  }
  function monthTitle(mk) {
    var m = String(mk || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return '';
    return m[1] + '년 ' + Number(m[2]) + '월';
  }
  function dayLabel(dateStr) {
    var d = ENG.parseDate(dateStr);
    var t = new Date();
    var y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1);
    var same = function (a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); };
    if (same(d, t)) return '오늘';
    if (same(d, y)) return '어제';
    var wd = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
    return (d.getMonth() + 1) + '/' + d.getDate() + ' (' + wd + ')';
  }
  function daysLeft(iso) {
    if (!iso) return null;
    var ms = new Date(iso).getTime() - Date.now();
    return Math.max(0, Math.ceil(ms / 86400000));
  }
  function toast(msg, bad, ms) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.toggle('bad', !!bad);
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, ms || (bad ? 4600 : 2600));
  }
  function confirmDialog(msg) { return window.confirm(msg); }
  function download(filename, text, mime) {
    var blob = new Blob(['\ufeff' + text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* ───────── 상태 ───────── */
  var state = {
    tab: 'home',
    expenses: get(KEYS.expenses, []) || [],
    fixed: get(KEYS.fixed, null),
    savings: get(KEYS.savings, []) || [],
    cards: get(KEYS.cards, []) || [],
    pass: null,
    apiKey: get(KEYS.apiKey, '') || '',
    quota: { date: todayKey(), count: 0 },
    reportMonth: ENG.monthKey(new Date()),
    detailGroup: 'all',
    listGroup: 'all',
    reportGroup: 'all',
    fixedGroup: 'all',
    listLimit: 6,
    qType: 'expense',
    qCategory: 'food',
    qCatAuto: true,
    qSticker: '',
    qPhoto: '',
    photoTarget: 'quick',
    editId: null,
    editKind: 'expense',
    editSticker: '',
    editPhoto: '',
    editCategory: 'food',
    editDraft: null,
    scanDraft: null,
    rates: get(KEYS.rates, null) || {},
    model: ''
  };
  if (state.fixed === null) state.fixed = [];

  /* ───────── 이용권 ───────── */
  function loadPass() {
    var p = get(KEYS.pass, null);
    if (!p || !p.plan || !PLANS[p.plan]) return null;
    if (p.expiresAt && new Date(p.expiresAt).getTime() < Date.now()) { del(KEYS.pass); return null; }
    return p;
  }
  state.pass = loadPass();
  function isPremium() { return !!state.pass; }

  function vHash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function vCheck(prefix, payload) {
    var h = vHash('DM|' + prefix + '|' + payload + '|' + VOUCHER.salt);
    return VOUCHER.alpha[h % 32] + VOUCHER.alpha[(h >>> 5) % 32];
  }
  function parseVoucher(raw) {
    var code = String(raw || '').toUpperCase().replace(/\s+/g, '');
    var m = code.match(/^DM-([PYLF])-([A-Z0-9]{3})([A-Z0-9]{2})$/);
    if (!m) return { ok: false, msg: '이용권 코드 형식이 아니에요. (예: DM-L-XXXXX)' };
    if (vCheck(m[1], m[2]) !== m[3]) return { ok: false, msg: '코드를 다시 확인해 주세요. 한 글자만 달라도 열리지 않아요.' };
    var meta = VOUCHER.prefix[m[1]];
    return { ok: true, code: code, plan: meta.plan, label: meta.label };
  }
  function addMonths(date, n) {
    var d = new Date(date.getTime());
    var day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return d;
  }
  function activatePass(planId, code) {
    var plan = PLANS[planId] || PLANS.monthly;
    var now = new Date();
    var pass = {
      plan: plan.id, code: code || '', activatedAt: now.toISOString(),
      expiresAt: plan.months ? addMonths(now, plan.months).toISOString() : null
    };
    state.pass = pass;
    set(KEYS.pass, pass);
    if (code) {
      var used = get(KEYS.used, []) || [];
      if (used.indexOf(code) === -1) used.push(code);
      set(KEYS.used, used.slice(-80));
    }
    syncPassUI();
    renderAll();
    return pass;
  }
  function quotaState() {
    var q = get(KEYS.quota, null);
    var count = q && typeof q.count === 'number' && !isNaN(q.count) ? q.count : 0;
    if (!q || q.date !== todayKey()) count = 0;
    q = { date: todayKey(), count: count };
    state.quota = q;
    return { used: count, left: Math.max(0, FREE_SCAN_PER_DAY - count) };
  }
  function useQuota() {
    var q = get(KEYS.quota, null);
    if (!q || q.date !== todayKey()) q = { date: todayKey(), count: 0 };
    q.count = (Number(q.count) || 0) + 1;
    state.quota = q;
    set(KEYS.quota, q);
    syncPassUI();
  }
  function hasScanQuota() { return isPremium() || quotaState().left > 0; }

  function syncPassUI() {
    var pill = $('#passPill');
    var q = quotaState();
    if (isPremium()) {
      var p = PLANS[state.pass.plan];
      var left = daysLeft(state.pass.expiresAt);
      pill.classList.add('on');
      pill.textContent = p.name + (left == null ? ' · 평생' : ' · D-' + left);
      $('#memberState').textContent = p.name + (left == null ? ' · 평생 이용' : ' · ' + left + '일 남음');
      $('#memberTitle').textContent = p.name + ' 이용 중이에요';
      $('#memberDesc').textContent = 'AI 영수증 스캔 무제한 · PDF 리포트 · 데이터 백업까지 모두 열려 있어요.';
    } else {
      pill.classList.remove('on');
      pill.textContent = '무료 · 오늘 ' + q.left + '회';
      $('#memberState').textContent = '무료 회원';
      $('#memberTitle').textContent = 'AI 영수증 스캔을 더 쓰고 싶다면';
      $('#memberDesc').textContent = '무료는 하루 ' + FREE_SCAN_PER_DAY + '회까지 사진으로 읽을 수 있어요. 패스는 무제한 스캔 + PDF 리포트.';
    }
    $$('.pass-only').forEach(function (el) { el.classList.toggle('hidden', isPremium()); });
    renderSettingsData();
  }

  /* ───────── 탭 ───────── */
  function setTab(tab) {
    state.tab = tab;
    $$('.tab').forEach(function (b) {
      var on = b.getAttribute('data-tab') === tab;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $$('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + tab; });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (tab === 'home') renderHome();
    if (tab === 'report') renderReport();
    if (tab === 'fixed') renderFixed();
    if (tab === 'settings') { renderSettingsData(); syncPassUI(); }
    if (tab === 'scan') { renderSamples(); renderSmsExampleState(); }
  }

  /* ───────── 사진 압축 ───────── */
  function readFileDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result || '')); };
      fr.onerror = fr.onabort = function () { reject(new Error('이미지를 읽을 수 없어요')); };
      fr.readAsDataURL(file);
    });
  }
  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('이미지를 읽을 수 없어요')); };
      img.src = src;
    });
  }
  async function compressPhoto(file, max, quality) {
    var url = '';
    var dataUrl = '';
    try {
      max = max || 720; quality = quality || 0.72;
      try { url = URL.createObjectURL(file); } catch (e) { url = ''; }
      var img = null;
      if (url) { try { img = await loadImage(url); } catch (e) { img = null; } }
      if (!img) { dataUrl = await readFileDataUrl(file); img = await loadImage(dataUrl); }
      var ratio = Math.min(1, max / Math.max(img.width, img.height));
      var w = Math.max(1, Math.round(img.width * ratio));
      var h = Math.max(1, Math.round(img.height * ratio));
      var c = document.createElement('canvas');
      c.width = w; c.height = h;
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return c.toDataURL('image/jpeg', quality);
    } finally {
      if (url) { try { URL.revokeObjectURL(url); } catch (e) {} }
    }
  }
  function storageKB() {
    var n = 0;
    try {
      for (var k in localStorage) {
        if (Object.prototype.hasOwnProperty.call(localStorage, k) && k.indexOf('donmoa.') === 0) {
          n += (localStorage.getItem(k) || '').length * 2;
        }
      }
    } catch (e) {}
    return Math.round(n / 1024);
  }
  function saveData(key, value, label) {
    var ok = set(key, value);
    if (!ok) {
      toast('저장 공간이 부족해요. 사진이 많은 기록을 정리하거나 백업 후 삭제해 주세요.', true, 6000);
    }
    return ok;
  }

  /* ───────── 카테고리 칩 ───────── */
  function catChips(active) {
    return ENG.CATS.map(function (c) {
      return '<button class="chip' + (active === c.id ? ' on' : '') + '" type="button" data-cat="' + c.id + '"><span class="dot" style="background:' + c.color + '"></span>' + c.emoji + ' ' + c.name + '</button>';
    }).join('');
  }
  function renderQuickCats() {
    var box = $('#qCats');
    box.innerHTML = catChips(state.qCategory);
    $$('[data-cat]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        state.qCategory = b.getAttribute('data-cat');
        state.qCatAuto = false;
        renderQuickCats();
      });
    });
  }

  /* ───────── 필터 칩 ───────── */
  function filterChips(active) {
    var out = '<button class="chip' + (active === 'all' ? ' on' : '') + '" type="button" data-g="all">전체</button>';
    ENG.GROUPS.forEach(function (g) {
      out += '<button class="chip' + (active === g.id ? ' on' : '') + '" type="button" data-g="' + g.id + '"><span class="dot" style="background:' + g.color + '"></span>' + g.emoji + ' ' + g.short + '</button>';
    });
    return out;
  }
  function bindFilters(box, onChange) {
    $$('[data-g]', box).forEach(function (b) {
      b.addEventListener('click', function () { onChange(b.getAttribute('data-g')); });
    });
  }

  /* ───────── 스티커 ───────── */
  function stickerHTML(s, cls) {
    if (!s) return '';
    return '<span class="sticker t-' + s.tone + ' ' + (cls || '') + '"><span class="em">' + s.emoji + '</span><span class="lb">' + esc(s.label) + '</span></span>';
  }
  function miniSticker(s) {
    if (!s) return '';
    return '<span class="exp-sticker" style="background:' + stickerBg(s.tone) + '" title="' + esc(s.label) + '">' + s.emoji + '</span>';
  }
  function stickerBg(tone) {
    return { mint: '#d9fbe9', amber: '#fff0c9', violet: '#ece2ff', gold: '#ffe9a8', coral: '#ffdfe1', sky: '#d8f4fd' }[tone] || '#eef4f0';
  }
  function openStickerSheet(target) {
    state.photoTarget = target;
    var grid = $('#stickerGrid');
    grid.innerHTML = ENG.STICKERS.map(function (s, i) {
      var chosen = (target === 'edit' ? state.editSticker : state.qSticker) === s.id;
      return '<button type="button" data-sticker="' + s.id + '" class="' + (chosen ? 'on' : '') + '">' + stickerHTML(s, 'sticker-pop') + '</button>';
    }).map(function (h, i) { return h.replace('<button ', '<button style="--rot:' + ((i % 5) - 2) + 'deg" '); }).join('');
    $$('[data-sticker]', grid).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-sticker');
        if (target === 'edit') { state.editSticker = id; renderEditChosen(); }
        else { state.qSticker = id; renderQuickChosen(); }
        closeSheet($('#stickerSheet'));
      });
    });
    openSheet($('#stickerSheet'));
  }
  function renderQuickChosen() {
    var el = $('#qSticker');
    var s = ENG.stickerOf(state.qSticker);
    el.classList.toggle('hidden', !s);
    el.innerHTML = s ? stickerHTML(s) : '';
  }
  function renderEditChosen() {
    var el = $('#editStickerBox');
    if (!el) return;
    var s = ENG.stickerOf(state.editSticker);
    el.innerHTML = s ? stickerHTML(s) : '<span class="fine" style="margin:0">아직 없음</span>';
  }

  /* ───────── 시트 ───────── */
  function openSheet(el) { el.hidden = false; document.body.style.overflow = 'hidden'; }
  function closeSheet(el) { el.hidden = true; document.body.style.overflow = ''; }

  /* ───────── 기록 추가 ───────── */
  function addExpense(rec) {
    var list = state.expenses.slice();
    list.unshift(rec);
    if (saveData(KEYS.expenses, list)) {
      state.expenses = list;
      return true;
    }
    return false;
  }
  function addSaving(rec) {
    var list = state.savings.slice();
    list.unshift(rec);
    if (saveData(KEYS.savings, list)) {
      state.savings = list;
      return true;
    }
    return false;
  }
  function newId(p) { return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function submitQuick(e) {
    if (e) e.preventDefault();
    var title = ($('#qMerchant').value || '').trim();
    var amount = Number(String($('#qAmount').value || '').replace(/[^0-9]/g, ''));
    var date = $('#qDate').value || todayKey();
    if (!title) { toast(state.qType === 'saving' ? '무엇을 아꼈는지 적어 주세요' : '어디에 썼는지 적어 주세요'); $('#qMerchant').focus(); return; }
    if (!amount || amount <= 0) { toast('금액을 넣어 주세요'); $('#qAmount').focus(); return; }

    if (state.qType === 'saving') {
      var sv = {
        id: newId('s'), date: date, title: title, amount: amount,
        sticker: state.qSticker || 'no-spend', note: '', photo: state.qPhoto || '',
        createdAt: new Date().toISOString()
      };
      if (!addSaving(sv)) return;
      toast('절약 기록 완료! ' + won(amount) + '원 아꼈어요 🌱');
    } else {
      var rec = assign({
        id: newId('e'), date: date, merchant: title, amount: amount,
        category: state.qCategory || 'etc', items: [], source: 'manual',
        waste: 0, note: '', sticker: state.qSticker || '', photo: state.qPhoto || '',
        createdAt: new Date().toISOString()
      }, cardFields($('#qCard') ? $('#qCard').value : ''));
      if (!addExpense(rec)) return;
      toast('지출 기록 완료 · ' + won(amount) + '원' + (rec.cardId ? ' · ' + ENG.cardBadge(findCard(rec.cardId)) : ''));
    }
    resetQuickForm();
    renderHome();
    renderReportIfVisible();
    renderSettingsData();
  }

  function resetQuickForm() {
    $('#qMerchant').value = '';
    $('#qAmount').value = '';
    state.qSticker = '';
    state.qPhoto = '';
    state.qCatAuto = true;
    $('#qThumb').classList.add('hidden');
    $('#qThumb').querySelector('img').src = '';
    renderQuickChosen();
    $('#qDate').value = todayKey();
  }

  function setEntryType(t) {
    state.qType = t;
    $$('#entryType button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-type') === t); });
    $('#qCats').classList.toggle('hidden', t === 'saving');
    $('#qSubmit').textContent = t === 'saving' ? '절약 기록' : '지출 추가';
    if ($('#qCardWrap')) $('#qCardWrap').classList.toggle('hidden', t === 'saving' || !state.cards.length);
    $('#qMerchant').placeholder = t === 'saving'
      ? '무엇을 아꼈나요? (예: 커피 대신 집에서)'
      : '어디에 썼나요? (예: 스타벅스 강남점)';
  }

  /* ───────── 사진 선택 ───────── */
  async function handlePhoto(file, target) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('사진 파일만 넣을 수 있어요', true); return; }
    if (file.size > 12 * 1024 * 1024) { toast('12MB 이하 사진을 선택해 주세요', true); return; }
    try {
      var data = await compressPhoto(file, target === 'scan' ? 1280 : 720, target === 'scan' ? 0.82 : 0.72);
      if (target === 'scan') {
        var file2 = dataURLtoFile(data, file.name || 'receipt.jpg');
        setScanFile(file2, data);
      } else if (target === 'edit') {
        state.editPhoto = data;
        var eb = $('#editPhotoBox');
        if (eb) { eb.innerHTML = '<img src="' + data + '" alt="첨부 사진" />'; eb.classList.remove('hidden'); }
      } else {
        state.qPhoto = data;
        var th = $('#qThumb');
        th.classList.remove('hidden');
        th.querySelector('img').src = data;
      }
    } catch (e) {
      toast('사진을 읽지 못했어요. 다른 사진으로 시도해 주세요', true);
    }
  }
  function dataURLtoFile(dataUrl, name) {
    try {
      var arr = dataUrl.split(',');
      var mime = (arr[0].match(/:(.*?);/) || [])[1] || 'image/jpeg';
      var bin = atob(arr[1]);
      var len = bin.length;
      var u8 = new Uint8Array(len);
      for (var i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
      return new File([u8], name, { type: mime });
    } catch (e) {
      return new File([new Blob()], name, { type: 'image/jpeg' });
    }
  }

  /* ───────── 홈 렌더 ───────── */
  function currentSummary() {
    return ENG.summary(state.expenses, state.fixed, ENG.monthKey(new Date()), state.savings);
  }

  function renderHome() {
    var mk = ENG.monthKey(new Date());
    var delta = ENG.monthDelta(state.expenses, state.fixed, mk, state.savings);
    var s = delta.cur;

    $('#heroMonth').textContent = monthTitle(mk);
    $('#homeTotal').textContent = won(s.total);
    $('#homeVariable').textContent = won(s.variableTotal) + '원';
    $('#homeFixed').textContent = won(s.fixedTotal) + '원';
    $('#homeFixedPct').textContent = s.fixedPct + '%';

    var d = $('#homeDelta');
    if (s.count === 0 && s.savingsCount === 0) {
      d.textContent = '첫 기록을 남겨 보세요';
    } else if (delta.hasPrev && delta.prev.total > 0) {
      var diff = delta.cur.total - delta.prev.total;
      var rate = Math.round(Math.abs(diff) / delta.prev.total * 100);
      if (diff > 0) d.innerHTML = '지난달보다 <b class="up">' + won(diff) + '원 더</b> 썼어요 (' + rate + '%)';
      else if (diff < 0) d.innerHTML = '지난달보다 <b class="down">' + won(-diff) + '원 덜</b> 썼어요 (' + rate + '%)';
      else d.textContent = '지난달과 같은 금액이에요';
    } else {
      d.innerHTML = '이번 달 <b>' + s.count + '건</b> 기록 · 절약 <b>' + s.savingsCount + '건</b>';
    }

    var saveM = s.saveMonthly + s.waste;
    var saveY = saveM * 12;
    $('#saveMonth').textContent = won(saveM);
    $('#saveYear').textContent = won(saveY);
    var pct = s.total ? Math.min(100, Math.round(saveM / s.total * 100)) : 0;
    $('#saveMeter').style.width = Math.max(saveM > 0 ? 6 : 0, pct) + '%';
    var parts = [];
    if (s.diag.saveMonthly > 0) parts.push('고정비 정리 ' + won(s.diag.saveMonthly) + '원');
    if (s.waste > 0) parts.push('낭비 지출 ' + won(s.waste) + '원');
    $('#saveNote').textContent = saveM > 0
      ? (parts.join(' + ') + (s.total ? ' · 이번 달 지출의 ' + pct + '%' : ''))
      : (state.fixed.length ? '지금은 새는 돈이 거의 없어요. 이 상태를 유지해 보세요!' : '고정비를 등록하면 새는 돈을 찾아 드려요');

    var empty = s.count === 0 && s.savingsCount === 0;
    $('#homeEmpty').hidden = !empty;
    $('#saveCard').hidden = false;

    renderDonut(s);
    renderGroupTable(s);
    renderRecent(s);
    renderDiary(s);
    renderHomeCards();
    renderFilters();
    $('#qDate').value = $('#qDate').value || todayKey();
  }

  function renderFilters() {
    [$('#homeFilters'), $('#listFilters')].forEach(function (box) {
      if (!box) return;
      var isList = box.id === 'listFilters';
      var active = isList ? state.listGroup : state.detailGroup;
      box.innerHTML = filterChips(active);
      bindFilters(box, function (g) {
        if (isList) { state.listGroup = g; state.listLimit = 6; } else state.detailGroup = g;
        renderHome();
      });
    });
    var rf = $('#reportFilters');
    if (rf) {
      rf.innerHTML = filterChips(state.reportGroup);
      bindFilters(rf, function (g) { state.reportGroup = g; renderReport(); });
    }
  }

  function groupedRows(s, groupId) {
    if (groupId === 'all') return s.byGroup;
    return s.byCat.filter(function (r) { return ENG.catOf(r.id).group === groupId; }).map(function (r) {
      return { id: r.id, name: r.name, emoji: r.emoji, color: r.color, amount: r.amount, pct: r.pct };
    });
  }

  function renderDonut(s) {
    var rows = groupedRows(s, state.detailGroup);
    var sum = rows.reduce(function (a, r) { return a + r.amount; }, 0);
    var donut = $('#homeDonut');
    var total = state.detailGroup === 'all' ? s.total : sum;
    $('#donutTotal').textContent = won(sum || 0);
    $('#donutLabel').textContent = state.detailGroup === 'all' ? '총 지출' : (ENG.groupInfo(state.detailGroup).name);
    var stops = [], acc = 0;
    rows.forEach(function (r) {
      if (!r.amount || !sum) return;
      var a = acc;
      var b = acc + r.amount / sum * 100;
      var color = r.color || (ENG.catOf(r.id) && ENG.catOf(r.id).color) || '#cfdcd6';
      stops.push(color + ' ' + a.toFixed(2) + '% ' + (b - 0.15).toFixed(2) + '%');
      stops.push('#ffffff ' + (b - 0.15).toFixed(2) + '% ' + b.toFixed(2) + '%');
      acc = b;
    });
    donut.style.setProperty('--d', sum ? ('conic-gradient(from -90deg,' + stops.join(',') + ')') : 'conic-gradient(#e9f2ee 0 100%)');

    var legend = $('#catLegend');
    if (!rows.length || !sum) {
      legend.innerHTML = '<li><span class="dot" style="background:#dbe8e1"></span><b>아직 기록이 없어요</b></li>';
      return;
    }
    legend.innerHTML = rows.slice(0, 6).map(function (r) {
      return '<li><span class="dot" style="background:' + r.color + '"></span><b>' + r.emoji + ' ' + esc(r.name) + '</b><span class="amt">' + won(r.amount) + '</span><span class="pct">' + (sum ? Math.round(r.amount / sum * 100) : 0) + '%</span></li>';
    }).join('');
  }

  function renderGroupTable(s) {
    var box = $('#groupTable');
    var map = {};
    s.byGroup.forEach(function (g) { map[g.id] = g; });
    var total = s.total || 1;
    box.innerHTML = ENG.GROUPS.map(function (g) {
      var r = map[g.id] || { amount: 0 };
      var pct = Math.round(r.amount / total * 100);
      return '<button class="group-row" type="button" data-g="' + g.id + '" style="background:none;border:0;padding:0;width:100%;text-align:left">' +
        '<span><i style="width:6px;height:6px;border-radius:2px;background:' + g.color + '"></i>' + g.emoji + ' ' + g.short + '</span>' +
        '<span class="group-bar"><i style="width:' + Math.max(pct, r.amount ? 3 : 0) + '%;background:' + g.color + '"></i></span>' +
        '<b>' + won(r.amount) + '원</b></button>';
    }).join('');
    $$('[data-g]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var g = b.getAttribute('data-g');
        state.detailGroup = state.detailGroup === g ? 'all' : g;
        renderHome();
      });
    });
  }

  function expenseRow(e) {
    var cat = ENG.catOf(e.category);
    var st = ENG.stickerOf(e.sticker);
    var icon = e.photo ? '<img src="' + e.photo + '" alt="" />' : cat.emoji;
    var waste = e.waste > 0 ? '<span class="waste-mark">낭비 ' + won(e.waste) + '</span>' : '';
    return '<button class="exp" type="button" data-exp="' + e.id + '" data-kind="expense">' +
      '<span class="exp-ic" style="background:' + (cat.group ? ENG.groupInfo(cat.group).soft : '#eef4f0') + '">' + icon + '</span>' +
      '<span class="exp-meta"><b>' + esc(e.merchant) + '</b><span><i class="cat-dot" style="background:' + cat.color + '"></i>' + esc(cat.name) + ' · ' + dayLabel(e.date) + cardTagOf(e) + waste + '</span></span>' +
      (st ? miniSticker(st) : '') +
      '<span class="exp-amt">-' + won(e.amount) + '원</span></button>';
  }
  function savingRow(sv) {
    var st = ENG.stickerOf(sv.sticker);
    var icon = sv.photo ? '<img src="' + sv.photo + '" alt="" />' : (st ? st.emoji : '🌱');
    return '<button class="exp" type="button" data-exp="' + sv.id + '" data-kind="saving">' +
      '<span class="exp-ic" style="background:#e9fbf3">' + icon + '</span>' +
      '<span class="exp-meta"><b>' + esc(sv.title) + '</b><span><i class="cat-dot" style="background:#0fae7d"></i>절약 · ' + dayLabel(sv.date) + '</span></span>' +
      (st ? miniSticker(st) : '') +
      '<span class="exp-amt save">' + won(sv.amount) + '원</span></button>';
  }

  function renderRecent(s) {
    var mk = ENG.monthKey(new Date());
    var list = state.expenses.filter(function (e) { return ENG.inMonth(e.date, mk); });
    if (state.listGroup !== 'all') {
      list = list.filter(function (e) { return ENG.catOf(e.category).group === state.listGroup; });
    }
    list.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
    var total = list.length;
    var shown = list.slice(0, state.listLimit);
    $('#recentList').innerHTML = shown.map(expenseRow).join('');
    $('#recentEmpty').hidden = total > 0;
    $('#listCount').textContent = total + '건';
    $('#listMore').classList.toggle('hidden', total <= state.listLimit);
    if (total > state.listLimit) $('#listMore').textContent = '더 보기 (' + (total - state.listLimit) + ')';
    $$('#recentList [data-exp]').forEach(function (b) {
      b.addEventListener('click', function () { openEdit('expense', b.getAttribute('data-exp')); });
    });
  }

  function renderDiary(s) {
    var mk = ENG.monthKey(new Date());
    var list = state.savings.filter(function (x) { return ENG.inMonth(x.date, mk); })
      .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    $('#diaryTotal').textContent = '+' + won(s.savingsTotal) + '원';
    var wall = $('#stickerWall');
    var unique = [];
    list.forEach(function (x) { var st = ENG.stickerOf(x.sticker); if (st && unique.indexOf(st.id) === -1) unique.push(st.id); });
    wall.innerHTML = unique.slice(0, 8).map(function (id) { return stickerHTML(ENG.stickerOf(id), 'sticker-pop'); }).join('') +
      (unique.length > 8 ? '<span class="more">+' + (unique.length - 8) + '</span>' : '');
    wall.hidden = !unique.length;

    $('#diaryList').innerHTML = list.slice(0, 4).map(function (x) {
      var st = ENG.stickerOf(x.sticker);
      return '<button class="diary-item" type="button" data-exp="' + x.id + '" data-kind="saving">' +
        (st ? '<span class="sticker t-' + st.tone + '" style="width:38px;height:38px;border-radius:12px"><span class="em" style="font-size:16px">' + st.emoji + '</span></span>' : '<span class="sticker" style="width:38px;height:38px;border-radius:12px"><span class="em" style="font-size:16px">🌱</span></span>') +
        '<span class="d-meta"><b>' + esc(x.title) + '</b><span>' + dayLabel(x.date) + (x.note ? ' · ' + esc(x.note) : '') + '</span></span>' +
        '<span class="d-amt">+' + won(x.amount) + '원</span></button>';
    }).join('');
    $('#diaryEmpty').hidden = list.length > 0;
    $$('#diaryList [data-exp]').forEach(function (b) {
      b.addEventListener('click', function () { openEdit('saving', b.getAttribute('data-exp')); });
    });
    renderStickerCal();
  }

  function renderStickerCal() {
    var el = $('#stickerCal');
    if (!el) return;
    var now = new Date();
    var y = now.getFullYear(), m = now.getMonth();
    var first = new Date(y, m, 1).getDay();
    var days = new Date(y, m + 1, 0).getDate();
    var marks = {};
    state.expenses.forEach(function (e) {
      if (e.sticker && ENG.inMonth(e.date, ENG.monthKey(now))) {
        var d = ENG.parseDate(e.date).getDate();
        (marks[d] = marks[d] || []).push({ id: e.sticker, kind: 'e' });
      }
    });
    state.savings.forEach(function (x) {
      if (x.sticker && ENG.inMonth(x.date, ENG.monthKey(now))) {
        var d = ENG.parseDate(x.date).getDate();
        (marks[d] = marks[d] || []).push({ id: x.sticker, kind: 's' });
      }
    });
    var cells = '';
    for (var i = 0; i < first; i++) cells += '<span class="cal-cell empty"></span>';
    for (var d = 1; d <= days; d++) {
      var mk = marks[d] || [];
      var st = mk.length ? ENG.stickerOf(mk[mk.length - 1].id) : null;
      var isToday = d === now.getDate();
      cells += '<span class="cal-cell' + (isToday ? ' today' : '') + (st ? ' has' : '') + '">' +
        '<i>' + d + '</i>' + (st ? '<em title="' + esc(st.label) + '">' + st.emoji + '</em>' : '') +
        (mk.length > 1 ? '<small>+' + (mk.length - 1) + '</small>' : '') + '</span>';
    }
    el.innerHTML = '<div class="cal-head"><b>' + (m + 1) + '월 스티커 달력</b><span>기록에 붙인 스티커가 모여요</span></div>' +
      '<div class="cal-week">' + ['일', '월', '화', '수', '목', '금', '토'].map(function (w) { return '<span>' + w + '</span>'; }).join('') + '</div>' +
      '<div class="cal-grid">' + cells + '</div>';
  }

  /* ───────── 수정 시트 ───────── */
  function findRecord(kind, id) {
    var arr = kind === 'saving' ? state.savings : state.expenses;
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  function openEdit(kind, id) {
    var rec = findRecord(kind, id);
    if (!rec) return;
    state.editKind = kind;
    state.editId = id;
    state.editSticker = rec.sticker || '';
    state.editPhoto = rec.photo || '';
    state.editCategory = rec.category || 'food';
    $('#editTitle').textContent = kind === 'saving' ? '절약 기록 수정' : '지출 수정';
    var title = kind === 'saving' ? rec.title : rec.merchant;
    var cats = kind === 'saving' ? '' :
      '<div class="edit-cats chip-row">' + ENG.CATS.map(function (c) {
        return '<button class="chip' + (rec.category === c.id ? ' on' : '') + '" type="button" data-ecat="' + c.id + '"><span class="dot" style="background:' + c.color + '"></span>' + c.emoji + ' ' + c.name + '</button>';
      }).join('') + '</div>';
    var cardSel = kind === 'saving' ? '' :
      '<label><span>결제 카드</span><select id="editCard">' + cardOptionsHTML(rec.cardId || '', '카드 없음') + '</select></label>';
    $('#editBody').innerHTML =
      '<div class="edit-form">' +
      '<label><span>' + (kind === 'saving' ? '무엇을 아꼈나요' : '사용처') + '</span><input id="editTitleInput" type="text" maxlength="40" value="' + esc(title) + '" /></label>' +
      '<div class="row2"><label><span>금액</span><input id="editAmount" type="text" inputmode="numeric" value="' + won(rec.amount) + '" /></label>' +
      '<label><span>날짜</span><input id="editDate" type="date" value="' + esc(rec.date) + '" /></label></div>' +
      cats +
      cardSel +
      '<div><span style="display:block;font-size:10.5px;font-weight:800;color:#456257;margin-bottom:4px">사진</span>' +
      '<div class="edit-tools"><button class="attach-btn" type="button" id="editPhotoBtn">📷 사진 첨부</button>' +
      '<div class="thumb' + (rec.photo ? '' : ' hidden') + '" id="editPhotoBox" style="width:44px;height:44px">' + (rec.photo ? '<img src="' + rec.photo + '" alt="첨부 사진" />' : '') + '</div>' +
      '<input type="file" id="editPhotoInput" accept="image/*" class="sr-only" /></div></div>' +
      '<div><span style="display:block;font-size:10.5px;font-weight:800;color:#456257;margin-bottom:4px">스티커</span>' +
      '<div class="edit-tools"><button class="attach-btn sticker-pick" type="button" id="editStickerBtn">😊 스티커 고르기</button><div id="editStickerBox">' + (ENG.stickerOf(rec.sticker) ? stickerHTML(ENG.stickerOf(rec.sticker)) : '<span class="fine" style="margin:0">아직 없음</span>') + '</div></div></div>' +
      '<label><span>메모</span><input id="editNote" type="text" maxlength="60" value="' + esc(rec.note || '') + '" placeholder="선택" /></label>' +
      '<div class="edit-actions"><button class="btn soft del" type="button" id="editDelete">삭제</button><button class="btn" type="button" id="editSave">저장</button></div>' +
      '</div>';
    $$('[data-ecat]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.editCategory = b.getAttribute('data-ecat');
        $$('[data-ecat]').forEach(function (x) { x.classList.toggle('on', x === b); });
      });
    });
    $('#editPhotoBtn').addEventListener('click', function () { $('#editPhotoInput').click(); });
    $('#editPhotoInput').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) handlePhoto(f, 'edit');
      e.target.value = '';
    });
    $('#editStickerBtn').addEventListener('click', function () { openStickerSheet('edit'); });
    $('#editSave').addEventListener('click', saveEdit);
    $('#editDelete').addEventListener('click', deleteEdit);
    openSheet($('#editSheet'));
  }

  function saveEdit() {
    var kind = state.editKind, id = state.editId;
    var rec = findRecord(kind, id);
    if (!rec) return;
    var title = ($('#editTitleInput').value || '').trim();
    var amount = Number(String($('#editAmount').value || '').replace(/[^0-9]/g, ''));
    var date = $('#editDate').value || todayKey();
    var note = ($('#editNote').value || '').trim();
    if (!title) { toast('이름을 적어 주세요'); return; }
    if (!amount) { toast('금액을 넣어 주세요'); return; }
    var next = JSON.parse(JSON.stringify(rec));
    next.amount = amount; next.date = date; next.note = note;
    next.sticker = state.editSticker; next.photo = state.editPhoto;
    if (kind === 'saving') next.title = title;
    else {
      next.merchant = title;
      next.category = state.editCategory;
      var cf = cardFields($('#editCard') ? $('#editCard').value : '');
      next.cardId = cf.cardId || '';
      next.cardName = cf.cardName || '';
      next.cardType = cf.cardType || '';
      next.cardCompany = cf.cardCompany || '';
    }
    var arr = kind === 'saving' ? state.savings.slice() : state.expenses.slice();
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) arr[i] = next;
    var key = kind === 'saving' ? KEYS.savings : KEYS.expenses;
    if (!saveData(key, arr)) return;
    if (kind === 'saving') state.savings = arr; else state.expenses = arr;
    closeSheet($('#editSheet'));
    toast('수정했어요');
    renderAll();
  }

  function deleteEdit() {
    var kind = state.editKind, id = state.editId;
    if (!confirmDialog('이 기록을 삭제할까요? 되돌릴 수 없어요.')) return;
    var arr = (kind === 'saving' ? state.savings : state.expenses).filter(function (x) { return x.id !== id; });
    var key = kind === 'saving' ? KEYS.savings : KEYS.expenses;
    if (!saveData(key, arr)) return;
    if (kind === 'saving') state.savings = arr; else state.expenses = arr;
    closeSheet($('#editSheet'));
    toast('삭제했어요');
    renderAll();
  }

  /* ───────── 내 카드 (신용·체크) ───────── */
  function assign(a, b) {
    if (b) for (var k in b) if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k];
    return a;
  }
  function findCard(id) {
    if (!id) return null;
    for (var i = 0; i < state.cards.length; i++) if (state.cards[i].id === id) return state.cards[i];
    return null;
  }
  function primaryCard() {
    var p = state.cards.filter(function (c) { return c.primary && c.active !== false; })[0];
    if (p) return p;
    var act = state.cards.filter(function (c) { return c.active !== false; });
    return act[0] || state.cards[0] || null;
  }
  var PENCIL_SVG = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>';

  function cardFields(cardId) {
    var c = findCard(cardId);
    if (!c) return {};
    return { cardId: c.id, cardName: c.alias || '', cardType: c.type || 'credit', cardCompany: ENG.cardCompanyInfo(c.company).name };
  }
  function cardOptionsHTML(selectedId, noneLabel) {
    var out = '<option value="">' + esc(noneLabel || '카드 없음') + '</option>';
    state.cards.forEach(function (c) {
      out += '<option value="' + c.id + '"' + (c.id === selectedId ? ' selected' : '') + '>' + esc(ENG.cardBadge(c) + (c.last4 ? ' ' + c.last4 : '')) + '</option>';
    });
    return out;
  }
  function cardTagOf(rec) {
    if (!rec || !rec.cardId) return '';
    var card = findCard(rec.cardId);
    var label = card ? ENG.cardBadge(card) : (ENG.cardTypeLabel(rec.cardType) + '·' + (rec.cardCompany || '카드'));
    var cls = rec.cardType === 'check' ? ' check' : '';
    return '<span class="cd-tag' + cls + '">' + esc(label) + '</span>';
  }
  function syncQuickCardSelect() {
    var sel = $('#qCard');
    if (!sel) return;
    var cur = sel.value;
    sel.innerHTML = cardOptionsHTML(cur);
    var ids = state.cards.map(function (c) { return c.id; });
    if (ids.indexOf(cur) === -1) {
      var p = primaryCard();
      sel.value = p ? p.id : '';
    }
    var wrap = $('#qCardWrap');
    if (wrap) wrap.classList.toggle('hidden', !state.cards.length || state.qType === 'saving');
  }

  function renderHomeCards() {
    var box = $('#homeCardList');
    if (!box) return;
    var mk = ENG.monthKey(new Date());
    var sums = ENG.cardMonthTotals(state.cards, state.expenses, mk);
    if (!state.cards.length) {
      box.innerHTML = '<div class="hc-empty"><span class="hc-em">💳</span><div><b>카드를 등록하면 카드별 사용액이 보여요</b><small>정기결제 자동 기입 + 결제 문자 자동 매칭</small></div></div>' +
        '<div class="hc-btns"><button class="btn tiny" type="button" id="hcAdd">카드 등록</button><button class="btn soft tiny" type="button" id="hcDemo">예시 가계부·카드 채우기</button></div>';
      $('#hcAdd').addEventListener('click', function () { openCardSheet(null); });
      $('#hcDemo').addEventListener('click', fillDemo);
      return;
    }
    box.innerHTML = state.cards.map(function (c) {
      var amount = sums.total[c.id] || 0;
      var rules = (c.rules || []).length;
      var info = ENG.cardCompanyInfo(c.company);
      return '<button class="hc-item' + (c.active === false ? ' off' : '') + '" type="button" data-gocard="' + c.id + '">' +
        '<span class="hc-brand" style="--c:' + info.color + '">' + esc(info.short) + '</span>' +
        '<span class="hc-meta"><b>' + esc(c.alias || info.name) + (c.primary ? ' <i class="hc-primary">주력</i>' : '') + '</b>' +
        '<span>' + cardTagOf({ cardId: c.id, cardType: c.type, cardCompany: info.name }) + ' 자동 ' + rules + '건</span></span>' +
        '<span class="hc-amt">' + won(amount) + '<small>원</small></span></button>';
    }).join('');
    $$('[data-gocard]', box).forEach(function (b) {
      b.addEventListener('click', function () { setTab('fixed'); setTimeout(function () { scrollToManage(); }, 130); });
    });
  }

  function scrollToManage() {
    var el = $('#cardManage');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderCardsManage() {
    var box = $('#cardList');
    if (!box) return;
    var mk = ENG.monthKey(new Date());
    var sums = ENG.cardMonthTotals(state.cards, state.expenses, mk);
    var filled = {};
    state.expenses.forEach(function (e) { if (e.autoKey) filled[e.autoKey] = true; });
    $('#cardCount').textContent = state.cards.length + '개';
    var total = 0, count = 0, rules = 0;
    state.cards.forEach(function (c) { total += sums.total[c.id] || 0; count += sums.count[c.id] || 0; rules += (c.rules || []).length; });
    $('#cardSum').innerHTML = state.cards.length
      ? '<div><span>이번 달 카드 사용</span><b>' + won(total) + '원</b></div>' +
        '<div><span>결제 건수</span><b>' + count + '건</b></div>' +
        '<div><span>자동 기입 규칙</span><b>' + rules + '개</b></div>'
      : '<div class="card-sum-empty">카드를 등록하면 카드별 사용액·자동 기입 현황이 여기 모여요.</div>';

    box.innerHTML = state.cards.map(function (c) {
      var info = ENG.cardCompanyInfo(c.company);
      var amount = sums.total[c.id] || 0;
      var list = c.rules || [];
      var ruleHtml = list.length ? list.map(function (r) {
        var done = filled[ENG.ruleKey(c.id, r.id, mk)];
        return '<span class="rl-chip' + (done ? ' done' : '') + '">' + esc(r.name) + ' · ' + r.day + '일 · ' + won(r.amount) + '원' + (done ? ' <i>기입됨</i>' : '') + '</span>';
      }).join('') : '<span class="rl-chip empty">연결된 자동 기입 항목이 없어요</span>';
      return '<div class="cd-row' + (c.active === false ? ' off' : '') + '" data-card="' + c.id + '">' +
        '<div class="cd-top">' +
        '<span class="cd-brand" style="--c:' + info.color + '">' + esc(info.short) + '</span>' +
        '<span class="cd-meta"><b>' + esc(c.alias || info.name) + ' <span class="cd-tag' + (c.type === 'check' ? ' check' : '') + '">' + esc(ENG.cardBadge(c)) + '</span>' + (c.primary ? ' <i class="hc-primary">주력</i>' : '') + '</b>' +
        '<span>' + esc(info.name) + (c.last4 ? ' · 끝 ' + esc(c.last4) : '') + ' · 자동 ' + list.length + '건</span></span>' +
        '<span class="cd-sum">' + won(amount) + '<small>원</small></span>' +
        '<span class="cd-tools"><button class="fx-toggle' + (c.active !== false ? ' on' : '') + '" type="button" data-cdtoggle="' + c.id + '" aria-label="자동 기입 켜기·끄기"></button>' +
        '<button class="cd-edit" type="button" data-cdedit="' + c.id + '" aria-label="카드 수정">' + PENCIL_SVG + '</button>' +
        '<button class="fx-del" type="button" data-cddel="' + c.id + '" aria-label="카드 삭제">✕</button></span></div>' +
        '<div class="cd-rules">' + ruleHtml + '</div>' +
        (list.length ? '<button class="cd-fill" type="button" data-cdfill="' + c.id + '">지금 이번 달분 자동 기입 테스트</button>' : '') +
        '</div>';
    }).join('');
    $('#cardEmpty').hidden = state.cards.length > 0;

    $$('[data-cdtoggle]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-cdtoggle');
        var c = findCard(id);
        if (!c) return;
        state.cards = state.cards.map(function (x) {
          if (x.id !== id) return x;
          var n = JSON.parse(JSON.stringify(x));
          n.active = x.active === false;
          return n;
        });
        saveData(KEYS.cards, state.cards);
        toast((c.active === false ? '자동 기입을 다시 켰어요' : '자동 기입을 잠시 꺼 뒀어요'));
        renderCardsManage(); renderHomeCards();
      });
    });
    $$('[data-cdedit]', box).forEach(function (b) {
      b.addEventListener('click', function () { openCardSheet(b.getAttribute('data-cdedit')); });
    });
    $$('[data-cddel]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-cddel');
        var c = findCard(id);
        if (!c) return;
        if (!confirmDialog('"' + (c.alias || c.companyName) + '" 카드를 삭제할까요?\n이 카드로 기록한 지출은 그대로 남고, 자동 기입만 멈춰요.')) return;
        state.cards = state.cards.filter(function (x) { return x.id !== id; });
        saveData(KEYS.cards, state.cards);
        toast('카드를 삭제했어요');
        renderAll();
      });
    });
    $$('[data-cdfill]', box).forEach(function (b) {
      b.addEventListener('click', function () { autoFillCards({ cardId: b.getAttribute('data-cdfill'), force: true, verbose: true }); });
    });
  }

  /* 이번 달 자동 기입 — 중복 키(cardId+ruleId+YYYY-MM)로 한 달에 한 번만 */
  function autoFillCards(opts) {
    opts = opts || {};
    var now = new Date();
    var mk = ENG.monthKey(now);
    var cards = opts.cardId ? state.cards.filter(function (c) { return c.id === opts.cardId; }) : state.cards;
    var due = ENG.dueCardRules(cards, state.expenses, mk, now.getDate(), !!opts.force);
    if (!due.length) {
      if (opts.verbose) toast('이번 달 자동 기입할 항목이 없어요');
      return 0;
    }
    var added = due.map(function (d) { return ENG.cardFillExpense(d.card, d.rule, mk); });
    var list = added.concat(state.expenses);
    if (!saveData(KEYS.expenses, list)) return 0;
    state.expenses = list;
    renderHome();
    renderFixed();
    renderReportIfVisible();
    renderSettingsData();
    if (!opts.silent) toast('💳 등록 카드 자동 기입 ' + added.length + '건 완료');
    return added.length;
  }

  /* 카드 등록·수정 시트 */
  var cardDraft = null;
  function syncCardTypeSeg() {
    $$('#cardTypeSeg button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-ctype') === (cardDraft.type || 'credit')); });
  }
  function renderRuleList() {
    var box = $('#ruleList');
    if (!box) return;
    var rules = cardDraft.rules || [];
    $('#ruleCount').textContent = rules.length + '개';
    if (!rules.length) {
      box.innerHTML = '<div class="rl-empty">아직 없어요. 통신비·넷플릭스처럼 매달 나가는 항목을 추가해 보세요.</div>';
      return;
    }
    box.innerHTML = rules.map(function (r, i) {
      return '<div class="rl-row"><span class="rl-meta"><b>' + esc(r.name) + '</b><span>매월 ' + r.day + '일 · ' + won(r.amount) + '원</span></span>' +
        '<button class="rl-del" type="button" data-rldel="' + i + '" aria-label="항목 삭제">✕</button></div>';
    }).join('');
    $$('[data-rldel]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        cardDraft.rules.splice(Number(b.getAttribute('data-rldel')), 1);
        renderRuleList();
      });
    });
  }
  function openCardSheet(id) {
    var card = id ? findCard(id) : null;
    cardDraft = card ? JSON.parse(JSON.stringify(card))
      : { id: '', type: 'credit', company: '', companyName: '', alias: '', last4: '', primary: !state.cards.length, active: true, rules: [] };
    if (!cardDraft.rules) cardDraft.rules = [];
    $('#cardSheetTitle').textContent = card ? '카드 수정' : '카드 등록';
    $('#cardSave').textContent = card ? '수정 저장' : '카드 저장';
    $('#cardCompany').innerHTML = '<option value="">카드사 선택</option>' + ENG.CARD_COMPANIES.map(function (c) {
      return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
    }).join('');
    $('#cardCompany').value = cardDraft.company || '';
    $('#cardAlias').value = cardDraft.alias || '';
    $('#cardLast4').value = cardDraft.last4 || '';
    $('#cardPrimary').checked = !!cardDraft.primary;
    $('#cardCompanyEtc').value = cardDraft.company === 'etc' ? (cardDraft.companyName || '') : '';
    $('#cardCompanyEtcWrap').classList.toggle('hidden', cardDraft.company !== 'etc');
    $('#rulePreset').innerHTML = '<option value="">프리셋 선택</option>' + ENG.CARD_RULE_PRESETS.map(function (p) {
      return '<option value="' + p.key + '">' + p.emoji + ' ' + esc(p.name) + ' · ' + won(p.amount) + '원</option>';
    }).join('');
    var days = '';
    for (var d = 1; d <= 31; d++) days += '<option value="' + d + '">매월 ' + d + '일</option>';
    $('#ruleDay').innerHTML = days;
    $('#ruleDay').value = String(new Date().getDate());
    $('#ruleName').value = '';
    $('#ruleAmount').value = '';
    $('#rulePreset').value = '';
    syncCardTypeSeg();
    renderRuleList();
    openSheet($('#cardSheet'));
  }
  function addRuleFromPreset() {
    var key = $('#rulePreset').value;
    if (!key) { toast('프리셋을 먼저 선택해 주세요'); return; }
    var p = ENG.CARD_RULE_MAP[key];
    if (!p) return;
    if (cardDraft.rules.some(function (r) { return r.name === p.name; })) { toast('이미 추가한 항목이에요'); return; }
    cardDraft.rules.push({
      id: 'cr-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
      name: p.name, amount: p.amount, day: p.day, category: p.category, preset: p.key
    });
    $('#rulePreset').value = '';
    renderRuleList();
  }
  function addRuleCustom() {
    var name = ($('#ruleName').value || '').trim();
    var amount = Number(String($('#ruleAmount').value || '').replace(/[^0-9]/g, ''));
    var day = Number($('#ruleDay').value) || 1;
    if (!name) { toast('항목 이름을 적어 주세요'); $('#ruleName').focus(); return; }
    if (!amount) { toast('금액을 넣어 주세요'); $('#ruleAmount').focus(); return; }
    cardDraft.rules.push({
      id: 'cr-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
      name: name, amount: amount, day: day, category: ENG.guessCategory(name), preset: ''
    });
    $('#ruleName').value = '';
    $('#ruleAmount').value = '';
    renderRuleList();
  }
  function saveCardForm(e) {
    if (e) e.preventDefault();
    var company = $('#cardCompany').value;
    var etcName = ($('#cardCompanyEtc').value || '').trim();
    if (!company) { toast('카드사를 선택해 주세요'); $('#cardCompany').focus(); return; }
    if (company === 'etc' && !etcName) { toast('카드사 이름을 적어 주세요'); $('#cardCompanyEtc').focus(); return; }
    var last4 = ($('#cardLast4').value || '').replace(/[^0-9]/g, '');
    if (last4 && last4.length !== 4) { toast('카드 끝 4자리를 4자리로 넣어 주세요', true); return; }
    var info = ENG.cardCompanyInfo(company);
    var alias = ($('#cardAlias').value || '').trim() || (company === 'etc' ? etcName : info.name);
    var isNew = !cardDraft.id;
    var card = {
      id: cardDraft.id || newId('card'),
      type: cardDraft.type === 'check' ? 'check' : 'credit',
      company: company,
      companyName: company === 'etc' ? etcName : info.name,
      alias: alias, last4: last4,
      primary: $('#cardPrimary').checked,
      active: cardDraft.id ? (cardDraft.active !== false) : true,
      rules: (cardDraft.rules || []).slice(),
      createdAt: cardDraft.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    var list = state.cards.slice();
    var idx = -1;
    list.forEach(function (c, i) { if (c.id === card.id) idx = i; });
    if (idx === -1) list.push(card); else list[idx] = card;
    if (card.primary) {
      list = list.map(function (c) { return c.id === card.id ? c : assign(JSON.parse(JSON.stringify(c)), { primary: false }); });
    }
    state.cards = list;
    if (!saveData(KEYS.cards, state.cards)) return;
    closeSheet($('#cardSheet'));
    var added = autoFillCards({ cardId: card.id, silent: true });
    toast((isNew ? '카드를 등록했어요' : '카드를 수정했어요') + (added ? ' · 이번 달 ' + added + '건 자동 기입' : '') + ' 💳');
    syncQuickCardSelect();
    renderAll();
  }

  /* ───────── 고정비 ───────── */
  function renderFixed() {
    var diag = ENG.diagnose(state.fixed);
    var monthly = ENG.fixedMonthlyTotal(state.fixed);
    renderCardsManage();
    $('#fixedTotal').textContent = won(monthly) + '원';
    $('#fixedYear').textContent = '연 ' + won(monthly * 12) + '원';
    $('#subScore').textContent = state.fixed.length ? diag.score : '—';
    $('#fixedWaste').textContent = won(diag.saveMonthly) + '원';
    $('#fixedCount').textContent = state.fixed.length + '개';
    $('#diagBadge').textContent = diag.findings.length + '건';

    var grid = $('#presetGrid');
    grid.innerHTML = ENG.PRESETS.map(function (p) {
      var has = state.fixed.some(function (f) { return f.preset === p.key; });
      var g = ENG.fixedGroupInfo(p.group);
      return '<button class="preset' + (has ? ' added' : '') + '" type="button" data-preset="' + p.key + '"' + (has ? ' title="이미 추가됨"' : '') + '>' +
        '<span class="p-em">' + g.emoji + '</span><span class="p-meta"><b>' + esc(p.name) + '</b><span>' + esc(p.hint) + '</span></span>' +
        '<span class="p-amt">' + won(p.amount) + '</span></button>';
    }).join('');
    $$('[data-preset]').forEach(function (b) {
      b.addEventListener('click', function () { addPreset(b.getAttribute('data-preset')); });
    });

    var groupTotals = ENG.FIXED_GROUPS.map(function (g) {
      var amount = state.fixed.filter(function (f) { return (f.group || 'life') === g.id; })
        .reduce(function (a, f) { return a + ENG.monthlyOf(f); }, 0);
      return { id: g.id, name: g.name, emoji: g.emoji, amount: amount };
    });
    var withAmount = groupTotals.filter(function (g) { return g.amount > 0; });
    $('#fixedCats').innerHTML = withAmount.length ? withAmount.map(function (g) {
      return '<button class="fixed-cat' + (state.fixedGroup === g.id ? ' on' : '') + '" type="button" data-fg="' + g.id + '">' +
        '<span class="fc-em">' + g.emoji + '</span><span class="fc-meta"><b>' + g.name + '</b><span>' + won(g.amount) + '원</span></span></button>';
    }).join('') : '<div class="diag-empty" style="padding:6px 2px">고정비를 추가하면 분류별 합계가 보여요.</div>';
    $$('[data-fg]').forEach(function (b) {
      b.addEventListener('click', function () {
        var g = b.getAttribute('data-fg');
        state.fixedGroup = state.fixedGroup === g ? 'all' : g;
        renderFixed();
      });
    });
    var ff = $('#fixedFilters');
    ff.innerHTML = '<button class="chip' + (state.fixedGroup === 'all' ? ' on' : '') + '" type="button" data-fgf="all">전체</button>' +
      ENG.FIXED_GROUPS.map(function (g) {
        return '<button class="chip' + (state.fixedGroup === g.id ? ' on' : '') + '" type="button" data-fgf="' + g.id + '">' + g.emoji + ' ' + g.name + '</button>';
      }).join('');
    $$('[data-fgf]').forEach(function (b) {
      b.addEventListener('click', function () { state.fixedGroup = b.getAttribute('data-fgf'); renderFixed(); });
    });

    var shownFixed = state.fixed.filter(function (f) { return state.fixedGroup === 'all' || (f.group || 'life') === state.fixedGroup; });
    var list = $('#fixedList');
    list.innerHTML = shownFixed.map(function (f) {
      var g = ENG.fixedGroupInfo(f.group);
      var u = ENG.USAGE[f.usage] || ENG.USAGE.sometimes;
      var m = ENG.monthlyOf(f);
      return '<div class="fx-row' + (f.active === false ? ' off' : '') + '" data-fx="' + f.id + '">' +
        '<span class="fx-ic">' + g.emoji + '</span>' +
        '<span class="fx-meta"><b>' + esc(f.name) + '</b><span>' + u.emoji + ' ' + u.label + ' · 월 ' + won(m) + '원' + (f.cycle === 'yearly' ? ' (연 ' + won(f.amount) + ')' : '') + '</span></span>' +
        '<select class="fx-usage" data-usage="' + f.id + '" aria-label="사용 빈도">' +
        ENG.USAGE_ORDER.map(function (k) { return '<option value="' + k + '"' + (f.usage === k ? ' selected' : '') + '>' + ENG.USAGE[k].emoji + ' ' + ENG.USAGE[k].label + '</option>'; }).join('') +
        '</select>' +
        '<button class="fx-toggle' + (f.active !== false ? ' on' : '') + '" type="button" data-toggle="' + f.id + '" aria-label="사용 여부"></button>' +
        '<button class="fx-del" type="button" data-del="' + f.id + '" aria-label="삭제">✕</button></div>';
    }).join('');
    $('#fixedEmpty').hidden = shownFixed.length > 0;
    if (!shownFixed.length && state.fixed.length) $('#fixedEmpty').textContent = '이 분류에는 고정비가 없어요.';

    $$('[data-usage]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        updateFixed(sel.getAttribute('data-usage'), { usage: sel.value });
        renderFixed(); renderHome(); renderReportIfVisible();
      });
    });
    $$('[data-toggle]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-toggle');
        var f = state.fixed.filter(function (x) { return x.id === id; })[0];
        updateFixed(id, { active: !(f.active !== false) });
        renderFixed(); renderHome(); renderReportIfVisible();
      });
    });
    $$('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-del');
        if (!confirmDialog('이 고정비를 목록에서 삭제할까요?')) return;
        state.fixed = state.fixed.filter(function (x) { return x.id !== id; });
        saveData(KEYS.fixed, state.fixed);
        renderFixed(); renderHome(); renderReportIfVisible();
      });
    });
    renderDiag(diag);
  }

  function updateFixed(id, patch) {
    state.fixed = state.fixed.map(function (f) {
      if (f.id !== id) return f;
      var n = JSON.parse(JSON.stringify(f));
      for (var k in patch) n[k] = patch[k];
      return n;
    });
    saveData(KEYS.fixed, state.fixed);
  }

  function addPreset(key) {
    var p = ENG.PRESET_MAP[key];
    if (!p) return;
    if (state.fixed.some(function (f) { return f.preset === key; })) { toast('이미 추가된 고정비예요'); return; }
    var f = { id: newId('fx'), preset: p.key, name: p.name, amount: p.amount, group: p.group, usage: 'often', cycle: 'monthly', active: true, createdAt: new Date().toISOString() };
    state.fixed.push(f);
    saveData(KEYS.fixed, state.fixed);
    toast(p.name + ' ' + won(p.amount) + '원 추가');
    renderFixed(); renderHome(); renderReportIfVisible();
  }

  function bindFixedForm() {
    var sel = $('#fxGroup');
    sel.innerHTML = ENG.FIXED_GROUPS.map(function (g) { return '<option value="' + g.id + '">' + g.emoji + ' ' + g.name + '</option>'; }).join('');
    $('#fixedForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = ($('#fxName').value || '').trim();
      var amount = Number(String($('#fxAmount').value || '').replace(/[^0-9]/g, ''));
      if (!name) { toast('고정비 이름을 적어 주세요'); return; }
      if (!amount) { toast('금액을 넣어 주세요'); return; }
      state.fixed.push({
        id: newId('fx'), name: name, amount: amount, group: $('#fxGroup').value,
        usage: $('#fxUsage').value, cycle: $('#fxCycle').value, preset: '', active: true,
        createdAt: new Date().toISOString()
      });
      saveData(KEYS.fixed, state.fixed);
      $('#fxName').value = ''; $('#fxAmount').value = '';
      toast(name + ' 등록 완료');
      renderFixed(); renderHome(); renderReportIfVisible();
    });
  }

  function renderDiag(diag) {
    var box = $('#diagBody');
    if (!state.fixed.length) {
      box.innerHTML = '<div class="diag-empty">고정비를 등록하면 <b>안 쓰는 구독·중복 결제·비싼 요금제</b>를 찾아 1년 절약액까지 계산해 드려요.</div>';
      return;
    }
    if (!diag.findings.length) {
      box.innerHTML = '<div class="diag-top"><span class="d-ic">🎉</span><div><b>새는 돈을 찾지 못했어요</b><span>지금 쓰는 고정비가 알차게 쓰이고 있어요.</span></div></div>' +
        '<div class="diag-note">사용 빈도를 실제와 맞게 바꾸면 진단이 더 정확해져요.</div>';
      return;
    }
    var html = '<div class="diag-top"><span class="d-ic">💧</span><div><b>매달 ' + won(diag.saveMonthly) + '원이 새고 있어요</b><span>1년이면 ' + won(diag.saveYearly) + '원 · ' + diag.findings.length + '건 발견</span></div>' +
      '<div class="d-sum"><b>' + diag.score + '점</b><span style="display:block;font-size:9.5px">구독 건강 점수</span></div></div>';
    diag.findings.forEach(function (f) {
      var sev = { high: '새는 돈', mid: '줄일 수 있어요', low: '한번 확인' }[f.severity];
      html += '<details class="diag-find"><summary>' +
        '<span class="sev ' + f.severity + '">' + sev + '</span>' +
        '<span class="d-title">' + esc(f.title) + '</span>' +
        '<span class="d-save">월 ' + won(f.saveMonthly) + '원</span></summary>' +
        '<div class="diag-body"><p>' + esc(f.reason) + '</p>' +
        (f.suggestion ? '<div class="sugg">💡 ' + esc(f.suggestion) + '</div>' : '') +
        '<div class="d-actions">' +
        '<button class="btn soft" type="button" data-keep="' + f.fixedId + '">계속 쓸게요</button>' +
        '<button class="btn" type="button" data-cut="' + f.fixedId + '">' + esc(f.action) + ' · 절약 기록</button>' +
        '</div></div></details>';
    });
    html += '<p class="diag-note">진단은 등록한 금액·사용 빈도를 바탕으로 한 제안이에요. 실제 해지·변경은 해당 서비스에서 직접 해 주세요.</p>';
    box.innerHTML = html;

    $$('[data-keep]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        updateFixed(b.getAttribute('data-keep'), { usage: 'often' });
        toast('계속 쓰는 것으로 표시했어요');
        renderFixed(); renderHome(); renderReportIfVisible();
      });
    });
    $$('[data-cut]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-cut');
        var f = diag.findings.filter(function (x) { return x.fixedId === id; })[0];
        if (!f) return;
        if (!confirmDialog('"' + f.name + '"을(를) 해지한 것으로 표시하고, 월 ' + won(f.saveMonthly) + '원을 절약 기록에 남길까요?\n(목록에서 잠시 꺼두고, 언제든 다시 켤 수 있어요)')) return;
        updateFixed(id, { active: false });
        addSaving({
          id: newId('s'), date: todayKey(), title: f.name + ' ' + f.action, amount: f.saveMonthly,
          sticker: 'cut-sub', note: '고정비 누수 진단에서 정리', photo: '', createdAt: new Date().toISOString()
        });
        toast('절약 기록에 남겼어요 · 월 ' + won(f.saveMonthly) + '원');
        renderFixed(); renderHome(); renderReportIfVisible();
      });
    });
  }

  /* ───────── 리포트 ───────── */
  function renderReportIfVisible() {
    if (state.tab === 'report') renderReport();
  }
  function renderReport() {
    var mk = state.reportMonth;
    var s = ENG.summary(state.expenses, state.fixed, mk, state.savings);
    $('#reportMonth').textContent = monthTitle(mk);
    $('#reportMonthSub').textContent = monthTitle(mk) + ' 지출';
    var diag = ENG.diagnose(state.fixed);
    var score = state.fixed.length ? diag.score : 0;
    $('#scoreNum').textContent = score;
    var ring = $('#scoreRing');
    var circ = 314;
    ring.setAttribute('stroke-dashoffset', String(circ - circ * score / 100));
    ring.setAttribute('stroke', score >= 75 ? '#5ef0b4' : score >= 50 ? '#ffe29a' : '#ff9a8f');

    var saveM = s.saveMonthly + s.waste;
    $('#reportSaveMonth').textContent = won(saveM) + '원';
    $('#reportSaveYear').textContent = won(saveM * 12) + '원';

    renderLevers(s);
    renderCatBars(s);
    renderTrend(mk);
    renderWaste(s);
    renderFilters();
    $('#exportPass').classList.toggle('hidden', isPremium());
  }

  function renderLevers(s) {
    var box = $('#leverList');
    box.innerHTML = ENG.LEVERS.map(function (lv) {
      var rate = typeof state.rates[lv.id] === 'number' ? state.rates[lv.id] : lv.rate;
      var base = lv.id === 'waste' ? s.waste :
        state.expenses.filter(function (e) { return ENG.inMonth(e.date, state.reportMonth) && lv.cats.indexOf(e.category) !== -1; })
          .reduce(function (a, e) { return a + Number(e.amount || 0); }, 0);
      var save = Math.round(base * rate / 100);
      var maxRate = lv.id === 'waste' ? 100 : 50;
      return '<div class="lever" data-lever="' + lv.id + '">' +
        '<div class="lever-h"><span class="l-em">' + lv.emoji + '</span><b>' + lv.name + '</b><span>' + lv.desc + '</span>' +
        '<span class="l-out">' + won(save) + '원</span></div>' +
        '<input type="range" min="0" max="' + maxRate + '" step="5" value="' + rate + '" aria-label="' + lv.name + ' 절약 비율" />' +
        '<div class="l-rate"><span class="l-base">이번 달 ' + won(base) + '원</span> · <b>' + rate + '%</b> 줄이면</div>' +
        '</div>';
    }).join('');
    $$('[data-lever] input[type=range]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        var id = inp.closest('[data-lever]').getAttribute('data-lever');
        state.rates[id] = Number(inp.value);
        set(KEYS.rates, state.rates);
        var lv = ENG.LEVERS.filter(function (x) { return x.id === id; })[0];
        var base = id === 'waste' ? s.waste :
          state.expenses.filter(function (e) { return ENG.inMonth(e.date, state.reportMonth) && lv.cats.indexOf(e.category) !== -1; })
            .reduce(function (a, e) { return a + Number(e.amount || 0); }, 0);
        var save = Math.round(base * Number(inp.value) / 100);
        inp.closest('[data-lever]').querySelector('.l-out').textContent = won(save) + '원';
        inp.closest('[data-lever]').querySelector('.l-rate b').textContent = inp.value + '%';
        updateSimTotal(s);
      });
    });
    updateSimTotal(s);
  }

  function updateSimTotal(s) {
    var sim = ENG.simulate(state.expenses, state.fixed, state.reportMonth, state.rates, state.savings);
    $('#simTotal').textContent = '월 ' + won(sim.saveMonthly) + '원';
    $('#simMonth').textContent = won(sim.saveMonthly) + '원';
    $('#simYear').textContent = won(sim.saveYearly) + '원';
  }

  function renderCatBars(s) {
    var rows = state.reportGroup === 'all' ? s.byGroup :
      s.byCat.filter(function (r) { return ENG.catOf(r.id).group === state.reportGroup; });
    var max = Math.max.apply(null, rows.map(function (r) { return r.amount; }).concat([1]));
    if (!rows.length || rows.every(function (r) { return !r.amount; })) {
      $('#catBars').innerHTML = '<div class="list-empty">이 달의 지출 기록이 없어요.</div>';
      return;
    }
    $('#catBars').innerHTML = rows.map(function (r) {
      var pct = Math.round(r.amount / max * 100);
      var share = s.total ? Math.round(r.amount / s.total * 100) : 0;
      return '<div class="cat-bar"><div class="cb-h"><b>' + r.emoji + ' ' + esc(r.name) + '</b><span class="cb-amt">' + won(r.amount) + '원</span><span class="cb-pct">' + share + '%</span></div>' +
        '<div class="cb-track"><i style="width:' + pct + '%;background:' + r.color + '"></i></div></div>';
    }).join('');
  }

  function renderTrend(mk) {
    var rows = ENG.trend(state.expenses, state.fixed, mk, 6, state.savings);
    var nowMk = ENG.monthKey(new Date());
    $('#trendBars').innerHTML = rows.map(function (r) {
      return '<div class="t-col' + (r.month === nowMk ? ' now' : '') + '"><span class="t-val">' + (r.total ? wonUnit(r.total) : '-') + '</span>' +
        '<div class="t-bar" style="height:' + Math.max(r.height, r.total ? 4 : 1) + '%"></div><span class="t-label">' + r.label + '</span></div>';
    }).join('');
  }

  function renderWaste(s) {
    var mk = state.reportMonth;
    var rows = [];
    state.expenses.forEach(function (e) {
      if (!ENG.inMonth(e.date, mk)) return;
      if (state.reportGroup !== 'all' && ENG.catOf(e.category).group !== state.reportGroup) return;
      (e.items || []).forEach(function (it) {
        if (it.wasteful) rows.push({ merchant: e.merchant, date: e.date, name: it.name, amount: it.amount, why: it.why || '' });
      });
    });
    var total = rows.reduce(function (a, r) { return a + Number(r.amount || 0); }, 0);
    $('#wasteBadge').textContent = won(total) + '원';
    $('#wasteList').innerHTML = rows.map(function (r) {
      return '<div class="waste-item"><span class="w-em">🩹</span><span class="w-meta"><b>' + esc(r.name) + '</b><span>' + esc(r.merchant) + ' · ' + dayLabel(r.date) + (r.why ? ' · ' + esc(r.why) : '') + '</span></span><span class="w-amt">' + won(r.amount) + '원</span></div>';
    }).join('');
    $('#wasteEmpty').hidden = rows.length > 0;
  }

  /* ───────── CSV / 백업 ───────── */
  function csvOfMonth() {
    var mk = state.reportMonth;
    var rows = [['날짜', '종류', '내용', '카테고리', '금액', '메모']];
    state.expenses.filter(function (e) { return ENG.inMonth(e.date, mk); }).forEach(function (e) {
      rows.push([e.date, '지출', e.merchant, ENG.catOf(e.category).name, e.amount, e.note || '']);
    });
    state.savings.filter(function (s) { return ENG.inMonth(s.date, mk); }).forEach(function (s) {
      rows.push([s.date, '절약', s.title, '절약', s.amount, s.note || '']);
    });
    return rows.map(function (r) {
      return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
  }
  function exportCsv() {
    download('돈모아AI_' + state.reportMonth + '.csv', csvOfMonth(), 'text/csv;charset=utf-8');
    toast('CSV로 저장했어요');
  }
  function exportPdf() {
    if (!isPremium() && state.expenses.filter(function (e) { return ENG.inMonth(e.date, state.reportMonth); }).length > 3) {
      openPaywall('PDF 리포트는 패스 전용이에요. 무료는 기록 3건까지 인쇄할 수 있어요.');
      return;
    }
    window.print();
  }

  /* ───────── 설정 ───────── */
  function renderSettingsData() {
    $('#dataExpenses').textContent = state.expenses.length + '건';
    $('#dataFixed').textContent = state.fixed.length + '개';
    $('#dataSavings').textContent = state.savings.length + '건';
    if ($('#dataCards')) $('#dataCards').textContent = state.cards.length + '개';
    $('#dataSize').textContent = storageKB() + 'KB';
    $('#appVersion').textContent = 'v' + APP.version;
  }

  function planCard(p, cls) {
    return '<button class="plan ' + (p.id === 'lifetime' ? 'best ' : '') + (cls || '') + '" type="button" data-plan="' + p.id + '">' +
      (p.badge ? '<span class="pl-badge">' + p.badge + '</span>' : '') +
      '<span class="pl-name">' + p.name + '</span><span class="pl-price">' + won(p.price) + '원</span>' +
      '<span class="pl-sub">' + p.unit + ' · ' + (p.id === 'monthly' ? '1개월' : p.id === 'annual' ? '12개월' : '평생') + '</span></button>';
  }
  function renderPlans() {
    var html = ['monthly', 'annual', 'lifetime'].map(function (k) { return planCard(PLANS[k]); }).join('');
    $('#planGrid').innerHTML = html;
    $('#sheetPlans').innerHTML = html;
    $$('[data-plan]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = PLANS[b.getAttribute('data-plan')];
        openPaywall(p.name + ' ' + won(p.price) + '원 · 카카오뱅크로 입금하고 코드를 등록하세요.');
        scrollToCode();
      });
    });
  }
  function scrollToCode() {
    var el = $('#sheetCode');
    if (el) setTimeout(function () { el.focus(); }, 350);
  }

  /* ───────── AI 키 ───────── */
  function syncKeyUI() {
    ['#apiKeyInput', '#apiKeyInput2'].forEach(function (s) { var el = $(s); if (el) el.value = state.apiKey; });
    var has = !!state.apiKey;
    ['#delKey', '#delKey2'].forEach(function (s) { var el = $(s); if (el) el.classList.toggle('hidden', !has); });
    var msg = has ? '키가 저장돼 있어요. 사진을 넣으면 AI가 읽습니다.' : '아직 키가 없어요. 샘플 모드로 동작합니다.';
    ['#keyState', '#keyState2'].forEach(function (s) { var el = $(s); if (el) { el.textContent = msg; el.className = 'set-state ' + (has ? 'ok' : ''); } });
    $('#engineNote').textContent = has
      ? '키가 연결됐어요. 사진을 넣으면 AI가 품목·금액을 읽어요. 샘플도 그대로 쓸 수 있어요.'
      : 'Gemini API 키가 없어도 아래 샘플 3종으로 바로 체험할 수 있어요.';
  }
  function saveKey() {
    var v = ($('#apiKeyInput2').value || $('#apiKeyInput').value || '').trim();
    if (!v) { toast('API 키를 넣어 주세요'); return; }
    if (!/^AIza[0-9A-Za-z\-_]{20,}$/.test(v) && v.length < 20) { toast('API 키 형식을 확인해 주세요', true); return; }
    state.apiKey = v;
    set(KEYS.apiKey, v);
    syncKeyUI();
    toast('키를 저장했어요');
  }
  function deleteKey() {
    if (!confirmDialog('저장한 API 키를 삭제할까요?')) return;
    state.apiKey = '';
    del(KEYS.apiKey);
    syncKeyUI();
    toast('키를 삭제했어요');
  }
  async function testKey() {
    var v = ($('#apiKeyInput2').value || $('#apiKeyInput').value || state.apiKey || '').trim();
    if (!v) { toast('API 키를 먼저 넣어 주세요'); return; }
    toast('연결 확인 중…');
    try {
      var res = await fetchTimeout(GEMINI_BASE + '/models?pageSize=1&key=' + encodeURIComponent(v), { method: 'GET' }, 12000);
      if (res.ok) { toast('연결 OK! 사진을 읽을 준비가 됐어요'); state.apiKey = v; set(KEYS.apiKey, v); syncKeyUI(); }
      else if (res.status === 400 || res.status === 403) { toast('키가 올바르지 않거나 권한이 없어요', true); }
      else { toast('연결에 실패했어요 (' + res.status + ')', true); }
    } catch (e) {
      toast('인터넷 연결을 확인해 주세요', true);
    }
  }

  /* ───────── Gemini 엔진 ───────── */
  var GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
  var MODEL_CACHE_KEY = 'donmoa.modelCache';
  var MODEL_GOOD_KEY = 'donmoa.modelGood';
  var MODEL_CACHE_TTL = 6 * 60 * 60 * 1000;
  var MODEL_MAX_TRY = 4;
  var TIMEOUTS = { request: 15000, discover: 8000, shrink: 5000, total: 70000 };
  var MODEL_FALLBACK = [
    'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.5-flash',
    'gemini-3-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-flash-latest'
  ];
  var MODEL_SKIP = /(tts|image|imagen|embedding|embed|vision|learnlm|aqa|veo|native-audio|audio)/i;

  function timeoutError(msg) { var e = new Error(msg || '요청 시간이 초과됐어요'); e.timeout = true; return e; }
  function fetchTimeout(url, opts, ms) {
    var o = {}, k;
    for (k in (opts || {})) { if (Object.prototype.hasOwnProperty.call(opts, k)) o[k] = opts[k]; }
    if (typeof AbortController === 'undefined') return fetch(url, o);
    var ctrl = new AbortController();
    o.signal = ctrl.signal;
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        try { ctrl.abort(); } catch (e) {}
        reject(timeoutError('Gemini 응답이 ' + Math.round(ms / 1000) + '초 안에 오지 않았어요'));
      }, ms);
      fetch(url, o).then(function (res) {
        if (done) return;
        done = true; clearTimeout(timer); resolve(res);
      }, function (err) {
        if (done) return;
        done = true; clearTimeout(timer); reject(err);
      });
    });
  }
  function sessionGet(k) { try { var raw = sessionStorage.getItem(k); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }
  function sessionSet(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function modelFingerprint(key) { return String(key || '').slice(-6); }
  function modelId(x) { return String(x || '').replace(/^models\//, ''); }
  function isPreviewModel(id) { return /preview|experimental|exp-|thinking/i.test(String(id || '')); }
  function modelGen(id) { var m = String(id || '').match(/^gemini-(\d+)(?:\.(\d+))?/); return m ? Number(m[1]) * 100 + Number(m[2] || 0) : 0; }
  function modelKind(id) { var s = String(id || ''); if (/flash-lite/.test(s)) return 'lite'; if (/pro/.test(s)) return 'pro'; if (/flash/.test(s)) return 'flash'; return 'other'; }
  function isFreeGenerous(id) { var g = modelGen(id); return g > 0 && g < 300; }
  function newestFirst(a, b) {
    var ga = modelGen(a), gb = modelGen(b);
    if (ga !== gb) return gb - ga;
    return (isPreviewModel(a) ? 1 : 0) - (isPreviewModel(b) ? 1 : 0);
  }
  function pickModel(pool, match, preferFree) {
    var list = pool.filter(match);
    if (preferFree) { var free = list.filter(isFreeGenerous).sort(newestFirst); if (free.length) return free[0]; }
    return list.sort(newestFirst)[0] || '';
  }
  function pickModels(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (m) {
      var id = modelId(m && m.name);
      if (!id || seen[id] || MODEL_SKIP.test(id)) return;
      var methods = (m && m.supportedGenerationMethods) || [];
      if (methods.indexOf('generateContent') === -1) return;
      seen[id] = true; out.push({ id: id, score: 0 });
    });
    return out.map(function (x) { return x.id; });
  }
  async function discoverModels(apiKey, force) {
    var fp = modelFingerprint(apiKey);
    var cached = sessionGet(MODEL_CACHE_KEY);
    if (!force && cached && cached.fp === fp && cached.list && cached.list.length && (Date.now() - (cached.t || 0)) < MODEL_CACHE_TTL) return cached.list;
    var found = [], started = Date.now();
    try {
      var token = '';
      for (var page = 0; page < 3; page++) {
        var url = GEMINI_BASE + '/models?pageSize=1000&key=' + encodeURIComponent(apiKey) + (token ? '&pageToken=' + encodeURIComponent(token) : '');
        var res = await fetchTimeout(url, { method: 'GET' }, TIMEOUTS.discover);
        if (!res.ok) break;
        var json = await res.json();
        found = found.concat(pickModels(json.models));
        token = json.nextPageToken || '';
        if (!token || Date.now() - started > TIMEOUTS.discover) break;
      }
    } catch (e) {}
    if (found.length) sessionSet(MODEL_CACHE_KEY, { t: Date.now(), fp: fp, list: found });
    return found;
  }
  async function modelCandidates(apiKey, skipIds) {
    var fp = modelFingerprint(apiKey);
    var discovered = await discoverModels(apiKey, false);
    var good = sessionGet(MODEL_GOOD_KEY);
    var goodId = good && good.fp === fp ? good.id : '';
    var pool = [], seen = {};
    (discovered || []).concat(MODEL_FALLBACK).forEach(function (raw) {
      var id = modelId(raw);
      if (!id || seen[id] || MODEL_SKIP.test(id)) return;
      seen[id] = true; pool.push(id);
    });
    var skip = {};
    (skipIds || []).forEach(function (id) { skip[modelId(id)] = true; });
    var out = [], used = {};
    function add(id) {
      id = modelId(id);
      if (!id || used[id] || skip[id] || MODEL_SKIP.test(id)) return false;
      used[id] = true; out.push(id); return true;
    }
    add(goodId);
    add(pickModel(pool, function (id) { return modelKind(id) === 'flash'; }, false));
    add(pickModel(pool, function (id) { return modelKind(id) === 'lite'; }, true));
    add(pickModel(pool, function (id) { return id === 'gemini-2.0-flash'; }, false));
    add(pickModel(pool, function (id) { return id === 'gemini-flash-latest'; }, false));
    for (var i = 0; i < pool.length && out.length < MODEL_MAX_TRY; i++) if (modelKind(pool[i]) !== 'pro') add(pool[i]);
    return out.slice(0, MODEL_MAX_TRY);
  }
  function geminiErrorText(text) { try { var j = JSON.parse(text); return (j.error && j.error.message) || ''; } catch (e) { return ''; } }
  function isModelUnavailable(status, msg) {
    if (status === 404) return true;
    if (status !== 400) return false;
    return /no longer available|not found|not supported|does not exist|unsupported model|is not available|is not supported/i.test(msg || '');
  }
  function isModelBusy(status, msg) {
    if (status === 429 || status === 503) return true;
    return /RESOURCE_EXHAUSTED|rate.?limit|quota|too many requests|overloaded|temporarily unavailable|service unavailable/i.test(msg || '');
  }
  function apiError(res, body) {
    var msg = geminiErrorText(body);
    if (res.status === 400 && /API key not valid/i.test(msg)) return 'API 키가 올바르지 않아요. 키를 다시 확인해 주세요.';
    if (res.status === 403) return 'API 키 권한이 없어요. Google AI Studio에서 키를 다시 확인해 주세요.';
    if (res.status === 404 || isModelUnavailable(res.status, msg)) return '지금은 이 API 키로 쓸 수 없는 AI 모델이에요. 잠시 후 다시 시도해 주세요.';
    if (res.status === 429) return '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.';
    if (res.status >= 500) return 'Gemini 서버가 잠시 응답하지 않아요. 다시 시도해 주세요.';
    return 'AI 분석에 실패했어요' + (msg ? ' (' + msg.slice(0, 140) + ')' : '') + '. 잠시 후 다시 시도해 주세요.';
  }
  async function tryModels(apiKey, body, models, onStep) {
    var last = { kind: 'unavailable', status: 0, msg: '' };
    var started = Date.now();
    for (var i = 0; i < models.length; i++) {
      if (Date.now() - started > TIMEOUTS.total) { last = { kind: 'timeout', status: 0, msg: '', model: models[i] }; break; }
      var model = models[i];
      if (onStep) onStep(i, models.length, model);
      var res, text;
      try {
        res = await fetchTimeout(GEMINI_BASE + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(apiKey), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        }, TIMEOUTS.request);
      } catch (e) {
        if (e && e.timeout) { last = { kind: 'timeout', status: 0, msg: '', model: model }; continue; }
        throw new Error('인터넷 연결을 확인해 주세요. Gemini에 연결하지 못했어요.');
      }
      text = await res.text();
      if (res.ok) {
        state.model = model;
        sessionSet(MODEL_GOOD_KEY, { fp: modelFingerprint(apiKey), id: model, t: Date.now() });
        return { model: model, text: text };
      }
      var msg = geminiErrorText(text);
      if (isModelBusy(res.status, msg)) { last = { kind: 'busy', status: res.status, msg: msg, model: model }; continue; }
      if (isModelUnavailable(res.status, msg)) { last = { kind: 'unavailable', status: res.status, msg: msg, model: model }; continue; }
      throw new Error(apiError(res, text));
    }
    return { failed: true, kind: last.kind, status: last.status, msg: last.msg, tried: models };
  }
  async function callGemini(apiKey, body, onStep) {
    var first = await modelCandidates(apiKey);
    var r = await tryModels(apiKey, body, first, onStep);
    if (r.model) return r;
    if (r.kind !== 'busy' && r.kind !== 'timeout') {
      await discoverModels(apiKey, true);
      var fresh = (await modelCandidates(apiKey, first)).filter(function (id) { return first.indexOf(id) === -1; });
      if (fresh.length) {
        var r2 = await tryModels(apiKey, body, fresh, function (i, total, m) { if (onStep) onStep(i, total, m, 'retry'); });
        if (r2.model) return r2;
        if (r2.kind === 'busy' || r2.kind === 'timeout') r = r2;
      }
    }
    if (r.kind === 'busy') {
      throw new Error(r.status === 503
        ? 'Gemini 서버가 잠시 붐비고 있어요. 1분쯤 뒤에 다시 시도해 주세요.'
        : '지금 Gemini 무료 요청 한도(분당·하루)에 걸렸어요. 1~2분 뒤 다시 시도해 주세요. 계속 그렇다면 Google AI Studio에서 이 키의 무료 한도를 확인해 주세요.');
    }
    if (r.kind === 'timeout') throw new Error('Gemini가 응답하지 않아 분석을 멈췄어요. 인터넷 연결을 확인하고 1분 뒤 다시 시도해 주세요.');
    throw new Error('지금 이 API 키로 쓸 수 있는 Gemini 모델을 찾지 못했어요. Google AI Studio에서 새 키를 만들어 등록해 주세요.');
  }

  var SCAN_PROMPT = [
    '너는 한국 영수증·결제내역 사진을 읽는 가계부 도우미다.',
    '사진에서 가맹점명, 결제일, 합계 금액, 품목별 이름·수량·금액을 읽어 아래 규칙으로 JSON만 답한다.',
    '- 금액은 원 단위 정수. 사진의 합계(결제금액)를 total에 적고, 품목 합계와 다르면 note에 이유를 적는다.',
    '- date는 YYYY-MM-DD. 사진에 날짜가 없으면 오늘 날짜로 둔다.',
    '- items의 category는 다음 중 하나: food(식비), cafe(카페·간식), grocery(장보기), fixed(구독), telecom(통신), shopping(쇼핑), living(생활·공과금), transport(교통·주유), health(의료·건강), insurance(보험), leisure(여가), etc(기타).',
    '- wasteful은 "살 필요가 없었거나 충동적으로 산 항목"만 true. 이유를 wasteful_reason에 한 문장으로 적는다. 판단이 어려우면 false.',
    '- 영수증이 아니면 merchant를 "영수증 아님"으로 한다.',
    '- confidence는 high/medium/low. 사진이 흐리면 low와 note를 적는다.'
  ].join('\n');

  var SCAN_SCHEMA = {
    type: 'object',
    properties: {
      merchant: { type: 'string' }, date: { type: 'string' }, total: { type: 'number' },
      category: { type: 'string', enum: ['food', 'cafe', 'grocery', 'fixed', 'telecom', 'shopping', 'living', 'transport', 'health', 'insurance', 'leisure', 'etc'] },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' }, qty: { type: 'number' }, price: { type: 'number' }, amount: { type: 'number' },
            category: { type: 'string', enum: ['food', 'cafe', 'grocery', 'fixed', 'telecom', 'shopping', 'living', 'transport', 'health', 'insurance', 'leisure', 'etc'] },
            wasteful: { type: 'boolean' }, wasteful_reason: { type: 'string' }
          },
          required: ['name', 'amount']
        }
      },
      note: { type: 'string' }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] }
    },
    required: ['merchant', 'items', 'total']
  };

  var SHRINK_MAX = 1280;
  var SHRINK_QUALITY = 0.82;
  function readFileDataUrl2(file, ms) {
    return new Promise(function (resolve, reject) {
      if (typeof FileReader === 'undefined') { reject(new Error('이미지를 읽을 수 없어요')); return; }
      var fr = new FileReader();
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        try { fr.abort(); } catch (e) {}
        reject(timeoutError('이미지를 읽는 데 ' + Math.round(ms / 1000) + '초 넘게 걸렸어요'));
      }, ms);
      fr.onload = function () { if (done) return; done = true; clearTimeout(timer); resolve(String(fr.result || '')); };
      fr.onerror = fr.onabort = function () { if (done) return; done = true; clearTimeout(timer); reject(new Error('이미지를 읽을 수 없어요')); };
      fr.readAsDataURL(file);
    });
  }
  function loadImageBounded(src, ms) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        img.onload = img.onerror = null;
        try { img.src = ''; } catch (e) {}
        reject(timeoutError('이미지를 읽는 데 ' + Math.round(ms / 1000) + '초 넘게 걸렸어요'));
      }, ms);
      img.onload = function () { if (done) return; done = true; clearTimeout(timer); resolve(img); };
      img.onerror = function () { if (done) return; done = true; clearTimeout(timer); reject(new Error('이미지를 읽을 수 없어요')); };
      img.src = src;
    });
  }
  async function shrinkImage(file) {
    var url = '', dataUrl = '', img = null;
    try { url = URL.createObjectURL(file); } catch (e) { url = ''; }
    if (url) { try { img = await loadImageBounded(url, TIMEOUTS.shrink); } catch (e) { img = null; } }
    if (!img) {
      dataUrl = await readFileDataUrl2(file, TIMEOUTS.shrink);
      img = await loadImageBounded(dataUrl, TIMEOUTS.shrink);
    }
    try {
      if (!img.width || !img.height) throw new Error('이미지를 읽을 수 없어요');
      var ratio = Math.min(1, SHRINK_MAX / Math.max(img.width, img.height));
      var w = Math.max(1, Math.round(img.width * ratio));
      var h = Math.max(1, Math.round(img.height * ratio));
      var c = document.createElement('canvas');
      c.width = w; c.height = h;
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return c.toDataURL('image/jpeg', SHRINK_QUALITY);
    } catch (e) {
      if (dataUrl) return dataUrl;
      throw new Error('이미지를 줄이지 못했어요. 다른 사진으로 다시 시도해 주세요.');
    } finally {
      if (url) { try { URL.revokeObjectURL(url); } catch (e) {} }
    }
  }
  async function geminiScan(file, onStep) {
    var dataUrl = await shrinkImage(file);
    var mime = (dataUrl.match(/^data:(image\/[a-z]+);/) || [])[1] || 'image/jpeg';
    var base64 = dataUrl.split(',')[1];
    var body = {
      contents: [{ role: 'user', parts: [{ text: SCAN_PROMPT }, { inline_data: { mime_type: mime, data: base64 } }] }],
      generationConfig: { temperature: 0.15, responseMimeType: 'application/json', responseSchema: SCAN_SCHEMA }
    };
    var r = await callGemini(state.apiKey, body, onStep);
    var json;
    try { json = JSON.parse(r.text); } catch (e) { throw new Error('AI 응답을 읽지 못했어요. 다시 시도해 주세요.'); }
    var cand = json.candidates && json.candidates[0];
    var out = cand && cand.content && cand.content.parts ? cand.content.parts.map(function (p) { return p.text || ''; }).join('') : '';
    if (!out) throw new Error('사진에서 영수증을 찾지 못했어요. 밝은 곳에서 다시 찍어 주세요.');
    var data;
    try { data = JSON.parse(out); } catch (e) { throw new Error('AI 응답 형식이 올바르지 않아요. 다시 시도해 주세요.'); }
    if (data.merchant === '영수증 아님' || data.merchant === '인식 실패') throw new Error('사진에서 영수증을 찾지 못했어요. 금액과 가맹점이 보이게 다시 찍어 주세요.');
    return ENG.normalizeScan(data, todayKey());
  }

  /* ───────── 스캔 화면 ───────── */
  var scanFile = null, scanDataUrl = '';
  function renderSamples() {
    var box = $('#sampleList');
    box.innerHTML = ENG.SAMPLES.map(function (s) {
      return '<button class="sample tone-' + s.tone + '" type="button" data-sample="' + s.id + '">' +
        '<span class="sample-art">' + s.emoji + '<span class="sample-flag">샘플</span></span>' +
        '<span class="sample-body"><span class="sample-cat">' + ENG.catOf(s.category).name + ' · ' + s.items.length + '개 품목</span>' +
        '<b>' + esc(s.store) + '</b><span class="go">눌러서 스캔 체험</span></span>' +
        '<span class="price">' + won(ENG.sampleTotal(s)) + '원</span></button>';
    }).join('');
    $$('[data-sample]', box).forEach(function (b) {
      b.addEventListener('click', function () { startSample(b.getAttribute('data-sample')); });
    });
  }
  function setScanFile(file, dataUrl) {
    scanFile = file;
    scanDataUrl = dataUrl;
    $('#previewImg').src = dataUrl;
    $('#previewName').textContent = file.name || '카메라 사진';
    $('#previewSize').textContent = (file.size / 1024 / 1024).toFixed(1) + 'MB · ' + String(file.type || '').replace('image/', '').toUpperCase();
    $('#previewBox').classList.remove('hidden');
    $('#dropZone').classList.add('hidden');
    $('#analyzeBtn').disabled = false;
  }
  function clearScanFile() {
    scanFile = null; scanDataUrl = '';
    $('#previewBox').classList.add('hidden');
    $('#dropZone').classList.remove('hidden');
    $('#analyzeBtn').disabled = true;
    $('#fileGallery').value = '';
    $('#fileCamera').value = '';
  }
  function startSample(id) {
    var s = null;
    ENG.SAMPLES.forEach(function (x) { if (x.id === id) s = x; });
    if (!s) return;
    var rec = ENG.sampleExpense(s);
    showScanDraft(rec, 'sample');
  }
  function showScanDraft(rec, source) {
    state.scanDraft = rec;
    $('#scanResultCard').classList.remove('hidden');
    $('#scanSource').textContent = source === 'ai' ? 'AI 인식' : '샘플';
    var itemRows = (rec.items || []).map(function (it) {
      return '<div class="item-row"><span class="i-name"><b>' + esc(it.name) + '</b><span>' + ENG.catOf(it.cat).name + ' · ' + it.qty + '개</span></span>' +
        (it.wasteful ? '<span class="i-waste">낭비</span>' : '') +
        '<span class="i-amt">' + won(it.amount) + '원</span></div>';
    }).join('');
    $('#scanResultBody').innerHTML =
      '<div class="result-head"><span class="result-emoji">' + (rec.source === 'manual' ? '🧾' : (ENG.catOf(rec.category).emoji)) + '</span>' +
      '<span class="result-meta"><b>' + esc(rec.merchant) + '</b><span>' + dayLabel(rec.date) + ' · ' + ENG.catOf(rec.category).name + ' · ' + (rec.items || []).length + '개 품목</span></span>' +
      '<span class="result-total">' + won(rec.amount) + '원</span></div>' +
      '<div class="items-table">' + itemRows + '</div>' +
      (rec.waste ? '<div class="sim-banner">🩹 이 영수증에서 <b>' + won(rec.waste) + '원</b>이 낭비로 보여요. 리포트에 반영됩니다.</div>' : '') +
      '<div class="result-cat">분류 <b>' + ENG.catOf(rec.category).emoji + ' ' + ENG.catOf(rec.category).name + '</b>' +
      (rec.confidence ? '<span class="src-badge" style="margin-left:auto">신뢰도 ' + ({ high: '높음', medium: '보통', low: '낮음' }[rec.confidence] || '보통') + '</span>' : '') + '</div>' +
      (state.cards.length ? '<div class="result-card"><span>💳 결제 카드</span><select id="scanCard" aria-label="결제 카드">' +
        cardOptionsHTML(rec.cardId || (primaryCard() ? primaryCard().id : ''), '카드 없음') + '</select></div>' : '') +
      '<div class="result-actions"><button class="btn soft" type="button" id="scanCancel">취소</button><button class="btn" type="button" id="scanAdd">지출에 추가</button></div>';
    $('#scanCancel').addEventListener('click', function () {
      state.scanDraft = null;
      $('#scanResultCard').classList.add('hidden');
    });
    $('#scanAdd').addEventListener('click', function () {
      var rec2 = state.scanDraft;
      if (!rec2) return;
      rec2.sticker = rec2.waste > 0 ? 'reflect' : '';
      assign(rec2, cardFields($('#scanCard') ? $('#scanCard').value : ''));
      if (!addExpense(rec2)) return;
      state.scanDraft = null;
      $('#scanResultCard').classList.add('hidden');
      toast('지출에 추가했어요 · ' + won(rec2.amount) + '원');
      renderHome(); renderReportIfVisible(); renderSettingsData();
    });
    setTimeout(function () { $('#scanResultCard').scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 120);
  }

  async function runScan() {
    if (!scanFile) { toast('사진을 먼저 선택해 주세요'); return; }
    if (!hasScanQuota()) { openPaywall('오늘 무료 AI 스캔 ' + FREE_SCAN_PER_DAY + '회를 다 썼어요. 패스로 무제한 스캔을 열 수 있어요.'); return; }
    if (!state.apiKey) {
      toast('아래 AI 엔진 연결에 Gemini API 키를 넣어 주세요', true);
      $('#apiKeyInput').focus();
      $('#apiKeyInput').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    var btn = $('#analyzeBtn');
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span> AI가 영수증을 읽는 중…';
    try {
      var r = await geminiScan(scanFile, function (i, total, model, phase) {
        btn.innerHTML = '<span class="spin"></span> AI가 영수증을 읽는 중 (' + (i + 1) + '/' + total + ')';
      });
      if (!isPremium()) useQuota();
      showScanDraft(r, 'ai');
      toast('인식 완료! ' + won(r.amount) + '원 · ' + ENG.catOf(r.category).name);
    } catch (e) {
      toast(e.message || '분석에 실패했어요', true, 6000);
    } finally {
      btn.disabled = !scanFile;
      btn.textContent = 'AI로 영수증 읽기';
      syncPassUI();
    }
  }

  function renderSmsExampleState() {
    if (!$('#smsParsed').innerHTML) return;
  }

  function parseSmsNow() {
    var raw = $('#smsInput').value || '';
    var rows = ENG.parseSms(raw);
    var box = $('#smsParsed');
    if (!rows.length) {
      box.innerHTML = '<div class="parsed"><div class="parsed-h">읽은 지출 <span>0건</span></div><div class="list-empty">금액이 들어간 결제 문자를 찾지 못했어요. 한 줄에 한 건씩 넣어 주세요.</div></div>';
      return;
    }
    rows.forEach(function (r) { r.matchedCard = ENG.matchCard(r.cardHint, state.cards); });
    var matchedCount = rows.filter(function (r) { return r.matchedCard; }).length;
    box.innerHTML = '<div class="parsed"><div class="parsed-h">읽은 지출 <span>' + rows.length + '건 · 합계 ' + won(rows.reduce(function (a, r) { return a + r.amount; }, 0)) + '원' +
      (state.cards.length ? ' · 카드 매칭 ' + matchedCount + '건' : '') + '</span></div>' +
      rows.map(function (r, i) {
        var c = ENG.catOf(r.category);
        var cardLine = '';
        if (state.cards.length) {
          cardLine = '<span class="p-card"><select class="p-card-sel" data-sms-card="' + i + '" aria-label="결제 카드">' +
            cardOptionsHTML(r.matchedCard ? r.matchedCard.id : '', '카드 미등록') + '</select>' +
            (r.matchedCard ? '<i class="p-card-auto">🤖 자동 매칭</i>' : '<i class="p-card-none">직접 고르기</i>') + '</span>';
        }
        return '<div class="parsed-row"><input type="checkbox" checked data-sms-row="' + i + '" />' +
          '<span class="p-meta"><b>' + esc(r.merchant) + '</b><span>' + dayLabel(r.date) + ' · ' + c.emoji + ' ' + c.name + '</span>' + cardLine + '</span>' +
          '<span class="p-amt">' + won(r.amount) + '원</span></div>';
      }).join('') +
      '<div class="parsed-foot"><button class="btn soft tiny" type="button" id="smsClear">지우기</button><button class="btn" type="button" id="smsAdd">선택한 지출 추가</button></div></div>';
    $('#smsClear').addEventListener('click', function () { $('#smsInput').value = ''; box.innerHTML = ''; });
    $('#smsAdd').addEventListener('click', function () {
      var added = 0, withCard = 0;
      rows.forEach(function (r, i) {
        var cb = box.querySelector('[data-sms-row="' + i + '"]');
        if (!cb || !cb.checked) return;
        var sel = box.querySelector('[data-sms-card="' + i + '"]');
        var cardId = sel ? sel.value : (r.matchedCard ? r.matchedCard.id : '');
        var rec = assign({
          id: newId('e'), date: r.date, merchant: r.merchant, amount: r.amount, category: r.category,
          items: [], source: 'sms', waste: 0, note: r.note || '', sticker: '', photo: '', createdAt: new Date().toISOString()
        }, cardFields(cardId));
        if (addExpense(rec)) { added++; if (rec.cardId) withCard++; }
      });
      if (added) {
        toast(added + '건을 지출에 추가했어요' + (withCard ? ' · 카드 ' + withCard + '건 연결' : ''));
        $('#smsInput').value = '';
        box.innerHTML = '';
        renderHome(); renderReportIfVisible(); renderSettingsData();
      } else {
        toast('추가할 지출을 선택해 주세요');
      }
    });
  }

  /* ───────── 결제 시트 ───────── */
  function openPaywall(sub) {
    if (sub) $('#sheetSub').textContent = sub;
    else $('#sheetSub').textContent = 'AI 영수증 스캔을 무제한으로, 리포트도 내보내요.';
    $('#sheetState').textContent = '';
    $('#sheetState').className = 'set-state';
    openSheet($('#sheet'));
  }
  function useVoucher(inputSel, stateSel) {
    var raw = $(inputSel).value;
    var r = parseVoucher(raw);
    var st = $(stateSel);
    if (!r.ok) {
      st.textContent = r.msg;
      st.className = 'set-state bad';
      return;
    }
    var used = get(KEYS.used, []) || [];
    if (used.indexOf(r.code) !== -1) {
      st.textContent = '이미 등록한 코드예요.';
      st.className = 'set-state bad';
      return;
    }
    activatePass(r.plan, r.code);
    st.textContent = r.label + ' 활성화 완료! 이제 모든 기능이 열려요.';
    st.className = 'set-state ok';
    $(inputSel).value = '';
    toast(r.label + ' 활성화!');
    setTimeout(function () { closeSheet($('#sheet')); }, 900);
  }

  /* ───────── 데이터 ───────── */
  function backupJson() {
    var data = {
      app: APP.name, version: APP.version, exportedAt: new Date().toISOString(),
      expenses: state.expenses, fixed: state.fixed, savings: state.savings, cards: state.cards, rates: state.rates
    };
    download('돈모아AI_백업_' + todayKey() + '.json', JSON.stringify(data, null, 2), 'application/json');
    toast('백업 파일을 저장했어요');
  }
  function restoreJson(file) {
    if (!file) return;
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var data = JSON.parse(String(fr.result || '{}'));
        if (!data || (!Array.isArray(data.expenses) && !Array.isArray(data.fixed))) throw new Error('형식');
        if (!confirmDialog('백업 파일로 현재 기록을 덮어쓸까요? 지금 기록은 사라져요.')) return;
        state.expenses = Array.isArray(data.expenses) ? data.expenses : [];
        state.fixed = Array.isArray(data.fixed) ? data.fixed : [];
        state.savings = Array.isArray(data.savings) ? data.savings : [];
        if (Array.isArray(data.cards)) state.cards = data.cards;
        if (data.rates) state.rates = data.rates;
        set(KEYS.expenses, state.expenses); set(KEYS.fixed, state.fixed);
        set(KEYS.savings, state.savings); set(KEYS.cards, state.cards); set(KEYS.rates, state.rates);
        renderAll();
        toast('복원 완료 · 지출 ' + state.expenses.length + '건');
      } catch (e) {
        toast('백업 파일을 읽지 못했어요', true);
      }
    };
    fr.readAsText(file);
  }
  function resetAll() {
    if (!confirmDialog('모든 지출·고정비·절약 기록과 등록 카드를 삭제할까요? 되돌릴 수 없어요.\n(이용권과 API 키는 유지됩니다)')) return;
    state.expenses = []; state.fixed = []; state.savings = []; state.cards = [];
    set(KEYS.expenses, []); set(KEYS.fixed, []); set(KEYS.savings, []); set(KEYS.cards, []);
    renderAll();
    toast('전체 기록을 삭제했어요');
  }
  function fillDemo() {
    if (state.expenses.length || state.fixed.length) {
      if (!confirmDialog('예시 데이터를 추가할까요? 지금 기록에 더해집니다.')) return;
    }
    state.expenses = state.expenses.concat(ENG.demoExpenses());
    state.fixed = state.fixed.concat(ENG.demoFixed());
    state.savings = state.savings.concat(ENG.demoSavings());
    var addCards = ENG.demoCards().filter(function (c) { return !state.cards.some(function (x) { return x.id === c.id; }); });
    if (addCards.length) state.cards = state.cards.concat(addCards);
    set(KEYS.expenses, state.expenses); set(KEYS.fixed, state.fixed); set(KEYS.savings, state.savings); set(KEYS.cards, state.cards);
    renderAll();
    syncQuickCardSelect();
    toast('예시 데이터로 채웠어요. 신용·체크카드 예시도 함께 들어갔어요!');
  }

  function renderAll() {
    renderHome();
    renderFixed();
    renderReportIfVisible();
    renderSettingsData();
    syncPassUI();
    renderPlans();
    syncQuickCardSelect();
  }

  /* ───────── 스플래시 ───────── */
  function startSplash() {
    var splash = $('#splash');
    if (!splash) return;
    var skip = function () { hideSplash(); };
    var hideSplash = function () {
      if (splash.classList.contains('out')) return;
      splash.classList.add('out');
      setTimeout(function () { splash.hidden = true; }, 600);
    };
    var params = new URLSearchParams(location.search);
    if (params.get('nosplash') === '1') {
      splash.hidden = true;
      return;
    }
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var wait = reduced ? 700 : 2000;
    var timer = setTimeout(hideSplash, wait);
    splash.addEventListener('click', function () { clearTimeout(timer); hideSplash(); });
    $('#splashSkip').addEventListener('click', function (e) { e.stopPropagation(); clearTimeout(timer); hideSplash(); });
    document.addEventListener('keydown', function onKey(e) {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { clearTimeout(timer); hideSplash(); document.removeEventListener('keydown', onKey); }
    });
  }

  /* ───────── 이벤트 연결 ───────── */
  function bind() {
    $$('.tab').forEach(function (b) { b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); }); });
    $('#topSettings').addEventListener('click', function () { setTab('settings'); });
    $('#footSettings').addEventListener('click', function () { setTab('settings'); });
    $$('[data-go]').forEach(function (b) { b.addEventListener('click', function () { setTab(b.getAttribute('data-go')); }); });
    $('#qaSms').addEventListener('click', function () { setTab('scan'); setTimeout(function () { $('#smsInput').focus(); $('#smsCard').scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 200); });
    $('#passPill').addEventListener('click', function () { if (isPremium()) setTab('settings'); else openPaywall(''); });
    $('#fillDemo').addEventListener('click', fillDemo);
    $('#openCards').addEventListener('click', function () {
      setTab('fixed');
      setTimeout(scrollToManage, 140);
    });
    $('#addCard').addEventListener('click', function () { openCardSheet(null); });

    /* 카드 등록 시트 */
    $('#cardBack').addEventListener('click', function () { closeSheet($('#cardSheet')); });
    $('#cardClose').addEventListener('click', function () { closeSheet($('#cardSheet')); });
    $('#cardCancel').addEventListener('click', function () { closeSheet($('#cardSheet')); });
    $('#cardForm').addEventListener('submit', saveCardForm);
    $('#cardTypeSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ctype]');
      if (!b || !cardDraft) return;
      cardDraft.type = b.getAttribute('data-ctype');
      syncCardTypeSeg();
    });
    $('#cardCompany').addEventListener('change', function () {
      if (!cardDraft) return;
      cardDraft.company = $('#cardCompany').value;
      $('#cardCompanyEtcWrap').classList.toggle('hidden', cardDraft.company !== 'etc');
      if (!$('#cardAlias').value && cardDraft.company && cardDraft.company !== 'etc') {
        $('#cardAlias').value = ENG.cardCompanyInfo(cardDraft.company).name;
      }
    });
    $('#ruleAdd').addEventListener('click', addRuleFromPreset);
    $('#ruleAddCustom').addEventListener('click', addRuleCustom);
    $('#ruleAmount').addEventListener('input', function () {
      var v = String(this.value || '').replace(/[^0-9]/g, '');
      this.value = v ? Number(v).toLocaleString('ko-KR') : '';
    });

    $('#entryType').addEventListener('click', function (e) {
      var b = e.target.closest('[data-type]');
      if (b) setEntryType(b.getAttribute('data-type'));
    });
    $('#quickForm').addEventListener('submit', submitQuick);
    $('#qMerchant').addEventListener('input', function () {
      if (state.qType !== 'expense' || !state.qCatAuto) return;
      var guess = ENG.guessCategory($('#qMerchant').value);
      if (guess && guess !== state.qCategory) { state.qCategory = guess; renderQuickCats(); }
    });
    $('#qAmount').addEventListener('input', function () {
      var v = String(this.value || '').replace(/[^0-9]/g, '');
      this.value = v ? Number(v).toLocaleString('ko-KR') : '';
    });
    $('#openMoreAdd').addEventListener('click', function () { $('#qMerchant').focus(); });
    $('#photoBtn').addEventListener('click', function () { $('#qPhoto').click(); });
    $('#qPhoto').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) handlePhoto(f, 'quick');
      e.target.value = '';
    });
    $('#qThumbDel').addEventListener('click', function () {
      state.qPhoto = '';
      $('#qThumb').classList.add('hidden');
      $('#qThumb').querySelector('img').src = '';
    });
    $('#stickerBtn').addEventListener('click', function () { openStickerSheet('quick'); });
    $('#listMore').addEventListener('click', function () { state.listLimit += 10; renderRecent(currentSummary()); });

    /* 스캔 */
    $('#pickGallery').addEventListener('click', function () { $('#fileGallery').click(); });
    $('#pickCamera').addEventListener('click', function () { $('#fileCamera').click(); });
    $('#dropZone').addEventListener('click', function (e) { if (e.target.closest('button')) return; $('#fileGallery').click(); });
    $('#fileGallery').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; if (f) handlePhoto(f, 'scan'); });
    $('#fileCamera').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; if (f) handlePhoto(f, 'scan'); });
    $('#clearPhoto').addEventListener('click', clearScanFile);
    $('#analyzeBtn').addEventListener('click', runScan);
    $('#smsExample').addEventListener('click', function () {
      $('#smsInput').value = '신한카드(1234) 승인 이원철 15,800원 일시불 12/05 18:32 스타벅스 강남2호점\n카카오뱅크 출금 43,200원 12/05 19:10 이마트 명지점\n[Web발신] 국민카드 승인 24,500원 (배달의민족) 12/05 20:05';
      parseSmsNow();
    });
    $('#smsParse').addEventListener('click', parseSmsNow);

    /* 고정비 폼 */
    bindFixedForm();

    /* 리포트 */
    $('#prevMonth').addEventListener('click', function () {
      state.reportMonth = ENG.prevMonthKey(state.reportMonth); renderReport();
    });
    $('#nextMonth').addEventListener('click', function () {
      if (state.reportMonth >= ENG.monthKey(new Date())) { toast('이번 달까지만 볼 수 있어요'); return; }
      state.reportMonth = ENG.nextMonthKey(state.reportMonth); renderReport();
    });
    $('#exportCsv').addEventListener('click', exportCsv);
    $('#exportPdf').addEventListener('click', exportPdf);

    /* 설정 */
    $('#saveKey').addEventListener('click', saveKey);
    $('#saveKey2').addEventListener('click', saveKey);
    $('#delKey').addEventListener('click', deleteKey);
    $('#delKey2').addEventListener('click', deleteKey);
    $('#testKey').addEventListener('click', testKey);
    $('#testKey2').addEventListener('click', testKey);
    $('#eyeKey').addEventListener('click', function () { var i = $('#apiKeyInput'); i.type = i.type === 'password' ? 'text' : 'password'; });
    $('#eyeKey2').addEventListener('click', function () { var i = $('#apiKeyInput2'); i.type = i.type === 'password' ? 'text' : 'password'; });
    $('#apiKeyInput').addEventListener('change', function () { $('#apiKeyInput2').value = this.value; });
    $('#apiKeyInput2').addEventListener('change', function () { $('#apiKeyInput').value = this.value; });
    $('#useCode').addEventListener('click', function () { useVoucher('#codeInput', '#codeState'); });
    $('#sheetUse').addEventListener('click', function () { useVoucher('#sheetCode', '#sheetState'); });
    $('#codeInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') useVoucher('#codeInput', '#codeState'); });
    $('#sheetCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') useVoucher('#sheetCode', '#sheetState'); });
    $('#copyAccount').addEventListener('click', function () { copyText('3333-06-3329778'); });
    $('#copyAccount2').addEventListener('click', function () { copyText('3333-06-3329778'); });
    $('#backupJson').addEventListener('click', backupJson);
    $('#restoreJson').addEventListener('click', function () { $('#restoreFile').click(); });
    $('#restoreFile').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; if (f) restoreJson(f); e.target.value = ''; });
    $('#exportCsv2').addEventListener('click', exportCsv);
    $('#resetAll').addEventListener('click', resetAll);

    /* 시트 닫기 */
    $('#sheetBack').addEventListener('click', function () { closeSheet($('#sheet')); });
    $('#sheetClose').addEventListener('click', function () { closeSheet($('#sheet')); });
    $('#stickerBack').addEventListener('click', function () { closeSheet($('#stickerSheet')); });
    $('#stickerClose').addEventListener('click', function () { closeSheet($('#stickerSheet')); });
    $('#stickerClear').addEventListener('click', function () {
      if (state.photoTarget === 'edit') { state.editSticker = ''; renderEditChosen(); }
      else { state.qSticker = ''; renderQuickChosen(); }
      closeSheet($('#stickerSheet'));
    });
    $('#editBack').addEventListener('click', function () { closeSheet($('#editSheet')); });
    $('#editClose').addEventListener('click', function () { closeSheet($('#editSheet')); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') ['#sheet', '#stickerSheet', '#editSheet', '#cardSheet'].forEach(function (s) { var el = $(s); if (el && !el.hidden) closeSheet(el); });
    });
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('계좌번호를 복사했어요'); }, function () { toast('복사하지 못했어요: ' + text, true); });
    } else {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('계좌번호를 복사했어요'); } catch (e) { toast('복사하지 못했어요: ' + text, true); }
      ta.remove();
    }
  }

  /* ───────── 시작 ───────── */
  function init() {
    state.qCategory = 'food';
    state.qDate = todayKey();
    bind();
    syncKeyUI();
    syncPassUI();
    renderPlans();
    renderQuickCats();
    setEntryType('expense');
    $('#qDate').value = todayKey();
    renderAll();
    syncQuickCardSelect();
    renderSamples();
    var hash = (location.hash || '').replace('#', '');
    if (['home', 'scan', 'fixed', 'report', 'settings'].indexOf(hash) !== -1) setTab(hash);
    startSplash();
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
    if (!state.expenses.length && !state.fixed.length) {
      setTimeout(function () { $('#homeEmpty').hidden = false; }, 400);
    }
    /* 등록 카드의 정기결제·고정비를 이번 달분 자동 기입 */
    var autoCount = 0;
    if (state.cards.length) {
      autoCount = autoFillCards({ silent: true });
      if (autoCount) setTimeout(function () { toast('💳 등록 카드 자동 기입 ' + autoCount + '건 완료'); }, 2500);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
