/* ============================================================
   돈모아 AI DonMoa AI — AI 영수증·고정비 절약 가계부
   engine.js : 데이터·계산 엔진 (API 키 없이 100% 동작)
   - 카테고리 6그룹 / 고정비 시세표 / 영수증 샘플 3종
   - 카드 결제 문자·이체 내역 파서
   - 숨은 고정비 누수 진단 규칙
   - 월 요약·카테고리 비중·6개월 추이
   - 절약 시뮬레이터 / 절약 스티커
   ============================================================ */
(function (global) {
  'use strict';

  /* ───────── 카테고리 그룹 (화면 필터 단위) ───────── */
  var GROUPS = [
    { id: 'food', name: '식비·카페', short: '식비', emoji: '🍚', color: '#f59e0b', soft: '#fff7e6' },
    { id: 'sub', name: '구독·통신', short: '구독', emoji: '🔁', color: '#6366f1', soft: '#eef0ff' },
    { id: 'shop', name: '쇼핑·생활', short: '쇼핑', emoji: '🛍️', color: '#10b981', soft: '#e9fbf3' },
    { id: 'move', name: '교통·주유', short: '교통', emoji: '🚌', color: '#3b82f6', soft: '#eaf2ff' },
    { id: 'care', name: '의료·보험', short: '의료', emoji: '💊', color: '#14b8a6', soft: '#e8fbf8' },
    { id: 'etc', name: '여가·기타', short: '여가', emoji: '🎬', color: '#a855f7', soft: '#f7efff' }
  ];
  var GROUP_MAP = {};
  GROUPS.forEach(function (g) { GROUP_MAP[g.id] = g; });
  function groupInfo(id) { return GROUP_MAP[id] || GROUP_MAP.etc; }

  /* ───────── 카테고리 ───────── */
  var CATS = [
    { id: 'food', name: '식비', emoji: '🍚', group: 'food' },
    { id: 'cafe', name: '카페·간식', emoji: '☕', group: 'food' },
    { id: 'grocery', name: '장보기', emoji: '🛒', group: 'food' },
    { id: 'fixed', name: '구독', emoji: '🔁', group: 'sub' },
    { id: 'telecom', name: '통신·인터넷', emoji: '📶', group: 'sub' },
    { id: 'shopping', name: '쇼핑', emoji: '🛍️', group: 'shop' },
    { id: 'living', name: '생활·공과금', emoji: '🏠', group: 'shop' },
    { id: 'transport', name: '교통·주유', emoji: '🚌', group: 'move' },
    { id: 'health', name: '의료·건강', emoji: '💊', group: 'care' },
    { id: 'insurance', name: '보험', emoji: '🛡️', group: 'care' },
    { id: 'leisure', name: '여가·취미', emoji: '🎬', group: 'etc' },
    { id: 'etc', name: '기타', emoji: '📦', group: 'etc' }
  ];
  var CAT_MAP = {};
  CATS.forEach(function (c) {
    c.color = groupInfo(c.group).color;
    c.soft = groupInfo(c.group).soft;
    CAT_MAP[c.id] = c;
  });
  function catOf(id) { return CAT_MAP[id] || CAT_MAP.etc; }
  function groupOfCat(catId) { return catOf(catId).group; }

  /* ───────── 고정비 그룹 ───────── */
  var FIXED_GROUPS = [
    { id: 'ott', name: 'OTT·영상', emoji: '📺' },
    { id: 'music', name: '음악', emoji: '🎧' },
    { id: 'shop', name: '쇼핑 멤버십', emoji: '🛒' },
    { id: 'ai', name: 'AI·앱', emoji: '🤖' },
    { id: 'telecom', name: '통신·인터넷', emoji: '📶' },
    { id: 'insurance', name: '보험', emoji: '🛡️' },
    { id: 'health', name: '건강·운동', emoji: '💪' },
    { id: 'life', name: '생활·구독', emoji: '🧾' }
  ];
  var FIXED_MAP = {};
  FIXED_GROUPS.forEach(function (g) { FIXED_MAP[g.id] = g; });
  function fixedGroupInfo(id) { return FIXED_MAP[id] || FIXED_MAP.life; }

  /* 고정비 그룹 → 지출 카테고리 */
  function catForFixedGroup(g) {
    if (g === 'telecom') return 'telecom';
    if (g === 'insurance') return 'insurance';
    if (g === 'health') return 'health';
    if (g === 'ott' || g === 'music' || g === 'ai' || g === 'shop') return 'fixed';
    return 'living';
  }

  /* ───────── 자주 쓰는 고정비 시세표 (2026년 기준 대표 요금) ───────── */
  var PRESETS = [
    { key: 'netflix', name: '넷플릭스', amount: 13500, group: 'ott', hint: '스탠다드 · 광고형 5,500원', downgrade: 8000, downgradeLabel: '광고형 요금제로 변경' },
    { key: 'youtube', name: '유튜브 프리미엄', amount: 14900, group: 'ott', hint: '개인 요금제' },
    { key: 'disney', name: '디즈니+', amount: 9900, group: 'ott', hint: '스탠다드' },
    { key: 'tving', name: '티빙', amount: 13900, group: 'ott', hint: '스탠다드' },
    { key: 'watcha', name: '왓챠', amount: 9900, group: 'ott', hint: '베이직' },
    { key: 'appletv', name: 'Apple TV+', amount: 6500, group: 'ott', hint: '월 구독' },
    { key: 'melon', name: '멜론 스트리밍', amount: 10900, group: 'music', hint: '스트리밍 클럽' },
    { key: 'genie', name: '지니뮤직', amount: 9900, group: 'music', hint: '음악 감상권' },
    { key: 'coupang', name: '쿠팡 와우 멤버십', amount: 7890, group: 'shop', hint: '무료배송·쿠팡플레이' },
    { key: 'naverplus', name: '네이버플러스 멤버십', amount: 4900, group: 'shop', hint: '콘텐츠+ 쇼핑 적립' },
    { key: 'baemin', name: '배민클럽', amount: 3990, group: 'shop', hint: '배달비 무료' },
    { key: 'chatgpt', name: 'ChatGPT Plus', amount: 29000, group: 'ai', hint: '월 20달러' },
    { key: 'gemini', name: 'Gemini Advanced', amount: 29000, group: 'ai', hint: 'Google AI Pro' },
    { key: 'claude', name: 'Claude Pro', amount: 29000, group: 'ai', hint: '월 20달러' },
    { key: 'millie', name: '밀리의 서재', amount: 9900, group: 'life', hint: '전자책 구독' },
    { key: 'telecom', name: '통신비', amount: 55000, group: 'telecom', hint: '요금제 + 약정 할인' },
    { key: 'internet', name: '인터넷·IPTV', amount: 33000, group: 'telecom', hint: '결합 상품' },
    { key: 'insurance', name: '보험료', amount: 120000, group: 'insurance', hint: '실손·종합보험 합계' },
    { key: 'gym', name: '헬스장', amount: 60000, group: 'health', hint: '3개월·6개월권' },
    { key: 'pilates', name: '필라테스·요가', amount: 150000, group: 'health', hint: '주 2회 기준' },
    { key: 'rental', name: '정수기·렌털', amount: 25000, group: 'life', hint: '약정 기간 확인' },
    { key: 'storage', name: '클라우드 저장공간', amount: 3300, group: 'life', hint: 'iCloud·Google One' }
  ];
  var PRESET_MAP = {};
  PRESETS.forEach(function (p) { PRESET_MAP[p.key] = p; });

  var USAGE = {
    often: { id: 'often', label: '자주 써요', emoji: '🔥', weight: 1 },
    sometimes: { id: 'sometimes', label: '가끔 써요', emoji: '🙂', weight: 0.6 },
    rarely: { id: 'rarely', label: '거의 안 써요', emoji: '😴', weight: 0.2 },
    never: { id: 'never', label: '한 번도 안 썼어요', emoji: '🚫', weight: 0 }
  };
  var USAGE_ORDER = ['often', 'sometimes', 'rarely', 'never'];

  /* ───────── 카드사 · 내 카드 · 정기 자동기입 ───────── */
  var CARD_COMPANIES = [
    { id: 'shinhan', name: '신한카드', short: '신한', badge: '신한카드', aliases: ['신한'], color: '#1f4fd8' },
    { id: 'kb', name: 'KB국민카드', short: 'KB국민', badge: 'KB국민', aliases: ['국민', 'kb'], color: '#e2a300' },
    { id: 'samsung', name: '삼성카드', short: '삼성', badge: '삼성카드', aliases: ['삼성'], color: '#1b3fa0' },
    { id: 'hyundai', name: '현대카드', short: '현대', badge: '현대카드', aliases: ['현대'], color: '#101c4c' },
    { id: 'lotte', name: '롯데카드', short: '롯데', badge: '롯데카드', aliases: ['롯데'], color: '#c8102e' },
    { id: 'hana', name: '하나카드', short: '하나', badge: '하나카드', aliases: ['하나'], color: '#00857e' },
    { id: 'woori', name: '우리카드', short: '우리', badge: '우리카드', aliases: ['우리'], color: '#0067ac' },
    { id: 'nh', name: 'NH농협카드', short: '농협', badge: '농협카드', aliases: ['농협', 'nh'], color: '#0a8a3c' },
    { id: 'kakao', name: '카카오뱅크', short: '카뱅', badge: '카뱅', aliases: ['카카오'], color: '#a08b00' },
    { id: 'toss', name: '토스뱅크', short: '토스', badge: '토스', aliases: ['토스'], color: '#2f6fed' },
    { id: 'etc', name: '기타 카드사', short: '기타', badge: '기타', aliases: [], color: '#63796f' }
  ];
  var CARD_COMPANY_MAP = {};
  CARD_COMPANIES.forEach(function (c) { CARD_COMPANY_MAP[c.id] = c; });
  function cardCompanyInfo(id) { return CARD_COMPANY_MAP[id] || CARD_COMPANY_MAP.etc; }
  function cardTypeLabel(type) { return type === 'check' ? '체크' : '신용'; }

  /* 카드에 묶을 수 있는 정기 지출 프리셋 (대표 시세) */
  var CARD_RULE_PRESETS = [
    { key: 'telecom', name: '통신비', amount: 55000, day: 15, category: 'telecom', emoji: '📶' },
    { key: 'netflix', name: '넷플릭스', amount: 13500, day: 8, category: 'fixed', emoji: '📺' },
    { key: 'coupang', name: '쿠팡 와우 멤버십', amount: 7890, day: 5, category: 'fixed', emoji: '🛒' },
    { key: 'maint', name: '관리비', amount: 180000, day: 25, category: 'living', emoji: '🏠' },
    { key: 'transport', name: '교통비 충전', amount: 50000, day: 1, category: 'transport', emoji: '🚌' },
    { key: 'insurance', name: '보험료', amount: 128000, day: 10, category: 'insurance', emoji: '🛡️' },
    { key: 'internet', name: '인터넷·IPTV', amount: 33000, day: 20, category: 'telecom', emoji: '🌐' },
    { key: 'youtube', name: '유튜브 프리미엄', amount: 14900, day: 12, category: 'fixed', emoji: '▶️' },
    { key: 'gym', name: '헬스장', amount: 55000, day: 3, category: 'health', emoji: '💪' },
    { key: 'rental', name: '정수기·렌탈', amount: 25000, day: 18, category: 'living', emoji: '💧' }
  ];
  var CARD_RULE_MAP = {};
  CARD_RULE_PRESETS.forEach(function (p) { CARD_RULE_MAP[p.key] = p; });

  function cardNameOf(card) {
    if (!card) return '카드';
    return card.alias || card.companyName || cardCompanyInfo(card.company).name;
  }
  function cardBadge(card) {
    if (!card) return '';
    return cardTypeLabel(card.type) + '·' + (cardCompanyInfo(card.company).badge || card.companyName || '카드');
  }
  function activeCards(list) { return (list || []).filter(function (c) { return c && c.active !== false; }); }

  /* 문자에서 카드사 힌트·끝 4자리 뽑기 */
  function cardHintOf(text) {
    var s = String(text || '');
    var low = s.toLowerCase();
    var hint = { companyId: '', company: '', last4: '' };
    for (var i = 0; i < CARD_COMPANIES.length; i++) {
      var c = CARD_COMPANIES[i];
      for (var j = 0; j < c.aliases.length; j++) {
        if (low.indexOf(c.aliases[j]) !== -1) { hint.companyId = c.id; hint.company = c.name; break; }
      }
      if (hint.companyId) break;
    }
    var m = s.match(/[([\uFF08]\s*(\d{4})\s*[)\]\uFF09]/);
    if (!m) m = s.match(/끝\s*(\d{4})(?!\d)/);
    if (!m) m = s.match(/카드\s*(\d{4})(?!\d)/);
    if (m) hint.last4 = m[1];
    return hint;
  }

  /* 힌트(끝 4자리 → 카드사)로 내 카드 찾기 */
  function matchCard(hint, cards) {
    if (!hint) return null;
    var list = activeCards(cards);
    if (!list.length) return null;
    if (hint.last4) {
      for (var i = 0; i < list.length; i++) if (String(list[i].last4 || '') && String(list[i].last4) === String(hint.last4)) return list[i];
    }
    if (hint.companyId) {
      var same = list.filter(function (c) { return c.company === hint.companyId; });
      if (same.length) return same.filter(function (c) { return c.primary; })[0] || same[0];
    }
    return null;
  }
  function matchCardText(text, cards) { return matchCard(cardHintOf(text), cards); }

  /* 자동 기입 중복 방지 키: 카드 + 규칙 + 연월 */
  function ruleKey(cardId, ruleId, mkey) { return String(cardId) + '|' + String(ruleId) + '|' + String(mkey); }

  /* 이번 달 아직 안 들어간, 날짜가 도래한(또는 force면 전부) 규칙 */
  function dueCardRules(cards, expenses, mkey, todayDay, force) {
    var used = {};
    (expenses || []).forEach(function (e) {
      if (e && e.autoKey && String(e.date || '').slice(0, 7) === mkey) used[e.autoKey] = true;
    });
    var out = [];
    activeCards(cards).forEach(function (card) {
      (card.rules || []).forEach(function (rule) {
        if (!rule || rule.active === false) return;
        var key = ruleKey(card.id, rule.id, mkey);
        if (used[key]) return;
        var day = Math.max(1, Number(rule.day) || 1);
        if (!force && day > Number(todayDay || 1)) return;
        out.push({ card: card, rule: rule, key: key });
      });
    });
    return out;
  }

  /* 규칙 → 이번 달 지출 기록 */
  function cardFillExpense(card, rule, mkey) {
    var parts = String(mkey || monthKey(new Date())).split('-');
    var y = Number(parts[0]), m = Number(parts[1]);
    var last = new Date(y, m, 0).getDate();
    var day = Math.min(Math.max(1, Number(rule.day) || 1), last || 28);
    return {
      id: 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date: String(mkey) + '-' + pad(day),
      merchant: String(rule.name || '정기 결제'),
      amount: num(rule.amount),
      category: CAT_MAP[rule.category] ? rule.category : guessCategory(rule.name),
      items: [], source: 'card', waste: 0,
      note: cardNameOf(card) + ' 정기결제 자동 기입',
      sticker: '', photo: '', createdAt: new Date().toISOString(),
      cardId: card.id, cardName: cardNameOf(card), cardType: card.type || 'credit',
      cardCompany: cardCompanyInfo(card.company).name,
      ruleId: rule.id, autoKey: ruleKey(card.id, rule.id, mkey)
    };
  }

  /* 카드별 이번 달 사용 합계 */
  function cardMonthTotals(cards, expenses, mkey) {
    var map = {}, counts = {};
    (expenses || []).forEach(function (e) {
      if (!e || !e.cardId) return;
      if (mkey && String(e.date || '').slice(0, 7) !== mkey) return;
      map[e.cardId] = (map[e.cardId] || 0) + num(e.amount);
      counts[e.cardId] = (counts[e.cardId] || 0) + 1;
    });
    return { total: map, count: counts };
  }

  /* ───────── 영수증 샘플 3종 ───────── */
  var SAMPLES = [
    {
      id: 'gs25', store: 'GS25 명지오션점', dayOffset: 0, category: 'cafe',
      emoji: '🏪', tone: 'violet', time: '18:32',
      items: [
        { name: '삼각김밥 참치마요', qty: 2, price: 1700, cat: 'food' },
        { name: '아이스 아메리카노', qty: 1, price: 2000, cat: 'cafe' },
        { name: '포카칩 오리지널', qty: 1, price: 1900, cat: 'cafe', wasteful: true, why: '장보기 목록에 없던 충동 간식' },
        { name: '초코우유 300ml', qty: 1, price: 1700, cat: 'cafe' }
      ],
      note: '편의점 간식·야식'
    },
    {
      id: 'starbucks', store: '스타벅스 강남2호점', dayOffset: 1, category: 'cafe',
      emoji: '☕', tone: 'amber', time: '09:14',
      items: [
        { name: '아메리카노 톨', qty: 2, price: 4500, cat: 'cafe' },
        { name: '크루아상', qty: 1, price: 4800, cat: 'cafe' }
      ],
      note: '출근길 커피'
    },
    {
      id: 'emart', store: '이마트 명지점', dayOffset: 3, category: 'grocery',
      emoji: '🛒', tone: 'emerald', time: '19:10',
      items: [
        { name: '삼겹살 1,200g', qty: 1, price: 23900, cat: 'grocery' },
        { name: '상추·깻잎 세트', qty: 1, price: 2980, cat: 'grocery' },
        { name: '우유 2.3L', qty: 1, price: 2750, cat: 'grocery' },
        { name: '세탁세제 리필', qty: 1, price: 8900, cat: 'living' },
        { name: '과자 묶음 3봉', qty: 1, price: 5980, cat: 'cafe', wasteful: true, why: '행사에 끌려 산 대용량 과자' }
      ],
      note: '주말 장보기'
    }
  ];

  /* ───────── 절약 스티커 32종 ───────── */
  var STICKERS = [
    { id: 'no-spend', emoji: '💸', label: '무지출 성공', tone: 'mint' },
    { id: 'coffee', emoji: '☕', label: '커피 참기', tone: 'amber' },
    { id: 'cut-sub', emoji: '✂️', label: '구독 컷', tone: 'violet' },
    { id: 'payday', emoji: '💰', label: '월급날', tone: 'gold' },
    { id: 'no-impulse', emoji: '🛑', label: '충동구매 참기', tone: 'coral' },
    { id: 'save-goal', emoji: '🐷', label: '저축 달성', tone: 'mint' },
    { id: 'no-delivery', emoji: '🛵', label: '배달 참기', tone: 'amber' },
    { id: 'cook', emoji: '🍳', label: '집밥 해먹기', tone: 'amber' },
    { id: 'grocery', emoji: '🛒', label: '장보기 절약', tone: 'mint' },
    { id: 'tumbler', emoji: '🥤', label: '텀블러 사용', tone: 'sky' },
    { id: 'walk', emoji: '🚶', label: '걸어가기', tone: 'sky' },
    { id: 'secondhand', emoji: '♻️', label: '중고 판매', tone: 'mint' },
    { id: 'point', emoji: '🎁', label: '포인트 적립', tone: 'violet' },
    { id: 'coupon', emoji: '🎟️', label: '쿠폰 사용', tone: 'coral' },
    { id: 'goal', emoji: '🎯', label: '목표 달성', tone: 'gold' },
    { id: 'first', emoji: '✍️', label: '첫 기록', tone: 'sky' },
    { id: 'tidy', emoji: '🧹', label: '가계부 정리', tone: 'violet' },
    { id: 'fridge', emoji: '🧊', label: '냉장고 파먹기', tone: 'sky' },
    { id: 'done', emoji: '✅', label: '구독 정리 완료', tone: 'mint' },
    { id: 'telecom', emoji: '📶', label: '통신비 다이어트', tone: 'violet' },
    { id: 'insurance', emoji: '🛡️', label: '보험 점검', tone: 'sky' },
    { id: 'coffee-save', emoji: '☕', label: '커피값 저축', tone: 'gold' },
    { id: 'lucky', emoji: '🍀', label: '오늘도 무지출', tone: 'mint' },
    { id: 'check', emoji: '🔍', label: '지출 체크', tone: 'sky' },
    { id: 'budget', emoji: '🧮', label: '예산 지킴', tone: 'violet' },
    { id: 'allowance', emoji: '👛', label: '용돈 지킴', tone: 'coral' },
    { id: 'rice', emoji: '🍚', label: '식비 절약', tone: 'amber' },
    { id: 'no-shop', emoji: '🛍️', label: '쇼핑 참기', tone: 'coral' },
    { id: 'receipt', emoji: '🧾', label: '영수증 정리', tone: 'sky' },
    { id: 'challenge', emoji: '🔥', label: '절약 챌린지', tone: 'coral' },
    { id: 'bonus', emoji: '🎉', label: '보너스 저축', tone: 'gold' },
    { id: 'reflect', emoji: '🤔', label: '소비 반성', tone: 'violet' }
  ];
  var STICKER_MAP = {};
  STICKERS.forEach(function (s) { STICKER_MAP[s.id] = s; });
  function stickerOf(id) { return STICKER_MAP[id] || null; }

  /* ───────── 유틸 ───────── */
  function num(v) { var n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function monthKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
  function parseDate(v) {
    if (!v) return new Date();
    var m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var d = new Date(v);
    return isNaN(d.getTime()) ? new Date() : d;
  }
  function fmtWon(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function sampleDate(sample) {
    var d = new Date();
    d.setDate(d.getDate() - (sample.dayOffset || 0));
    return isoDate(d);
  }
  function sampleItems(sample) {
    return sample.items.map(function (it) {
      return { name: it.name, qty: it.qty || 1, price: it.price, amount: it.price * (it.qty || 1), cat: it.cat || sample.category, wasteful: !!it.wasteful, why: it.why || '' };
    });
  }
  function sampleTotal(sample) { return sampleItems(sample).reduce(function (s, it) { return s + it.amount; }, 0); }
  function sampleExpense(sample) {
    var items = sampleItems(sample);
    var total = items.reduce(function (s, it) { return s + it.amount; }, 0);
    var waste = items.filter(function (it) { return it.wasteful; }).reduce(function (s, it) { return s + it.amount; }, 0);
    return {
      id: 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date: sampleDate(sample), merchant: sample.store, amount: total, category: sample.category,
      items: items, source: 'sample', sampleId: sample.id, waste: waste, note: sample.note || '',
      sticker: waste > 0 ? '' : '', photo: '', createdAt: new Date().toISOString()
    };
  }

  /* ───────── 카드 문자 파서 ───────── */
  var CARD_RE = /(신한|국민|삼성|현대|롯데|하나|우리|농협|기업|카카오뱅크|카카오|토스뱅크|토스|케이뱅크|BC|씨티|IBK|SC제일|부산|대구|광주|전북|제주|수협|우체국|새마을|MG)\s*(카드|은행|뱅크)?/g;
  var NOISE_RE = /(승인|승인취소|취소|거절|실패|일시불|할부|체크|출금|입금|이체|자동이체|누적|잔액|결제|결제예정|해외|국내|사용|후불|교통|충전|포인트|Web발신|web발신|광고|안내|알림|정상|부분취소)/g;

  var KEYWORDS = [
    { cat: 'cafe', words: ['스타벅스', '투썸', '이디야', '메가커피', '메가엠지씨', '컴포즈', '커피', '카페', '베이커리', '파리바게', '뚜레쥬르', '던킨', '크리스피', '배스킨', '베스킨', '아이스크림', 'GS25', '지에스25', 'CU', '씨유', '세븐일레븐', '이마트24', '편의점', '과자', '초콜릿', '디저트'] },
    { cat: 'food', words: ['배달', '배민', '요기요', '쿠팡이츠', '김밥', '치킨', '식당', '국밥', '분식', '피자', '버거', '맥도날드', '롯데리아', '서브웨이', '한식', '중식', '일식', '고기', '삼겹', '곱창', '뷔페', '도시락', '식대', '주점', '호프', '포차'] },
    { cat: 'grocery', words: ['이마트', '홈플러스', '롯데마트', '코스트코', '하나로', '마트', '청과', '수산', '정육', '식자재', '컬리', '마켓컬리', '오아시스', '쿠팡프레시', '채소', '과일'] },
    { cat: 'transport', words: ['카카오T', '카카오택시', '택시', '지하철', '버스', '티머니', 'SRT', 'KTX', '코레일', '주유', 'GS칼텍스', 'SK에너지', '에너지', '충전소', '하이패스', '주차', '대리운전'] },
    { cat: 'shopping', words: ['쿠팡', '네이버쇼핑', '스마트스토어', '무신사', '유니클로', '자라', '다이소', '올리브영', '이케아', '11번가', 'G마켓', '지마켓', 'SSG', '롯데온', '백화점', '아울렛', '마켓'] },
    { cat: 'living', words: ['관리비', '전기', '도시가스', '수도', 'KT', 'SKT', 'LGU', '인터넷', '가스', '공과금'] },
    { cat: 'leisure', words: ['영화', 'CGV', '메가박스', '롯데시네마', '공연', '예스24', '교보문고', '알라딘', '게임', '스팀', '닌텐도', 'PC방', '노래방'] },
    { cat: 'health', words: ['약국', '병원', '의원', '치과', '한의원', '클리닉', '헬스', '필라테스', '요가', '수영', '피트니스'] },
    { cat: 'telecom', words: ['통신', 'SKT', 'KT', 'LGU', '알뜰폰', '인터넷'] },
    { cat: 'insurance', words: ['보험', '실손', '생명', '화재'] },
    { cat: 'fixed', words: ['넷플릭스', '유튜브', '디즈니', '티빙', '왓챠', '멜론', '지니뮤직', '쿠팡와우', '와우멤버십', '챗GPT', 'ChatGPT', 'Claude', 'Gemini', '헬스장'] }
  ];

  function guessCategory(text) {
    var s = String(text || '');
    for (var i = 0; i < KEYWORDS.length; i++) {
      for (var j = 0; j < KEYWORDS[i].words.length; j++) {
        if (s.indexOf(KEYWORDS[i].words[j]) !== -1) return KEYWORDS[i].cat;
      }
    }
    return 'etc';
  }

  function cleanMerchant(text) {
    var s = String(text || '');
    s = s.replace(/\[[^\]]*\]/g, ' ');
    s = s.replace(CARD_RE, ' ');
    s = s.replace(NOISE_RE, ' ');
    s = s.replace(/\(주\)|㈜|주식회사/g, ' ');
    s = s.replace(/[\d,]+원/g, ' ');
    s = s.replace(/\b\d{1,2}[\/.\-]\d{1,2}\b/g, ' ');
    s = s.replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ');
    s = s.replace(/[0-9]/g, ' ');
    s = s.replace(/[\[\](){}<>|·•:;+*=~^_\\/"'`]/g, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  function pickDate(text, now) {
    var base = now ? new Date(now) : new Date();
    var y = base.getFullYear();
    var full = text.match(/(20\d{2})[\/.\-](\d{1,2})[\/.\-](\d{1,2})/);
    if (full) return full[1] + '-' + pad(Number(full[2])) + '-' + pad(Number(full[3]));
    var md = text.match(/(\d{1,2})[\/.\-](\d{1,2})(?!\d)/);
    if (md) {
      var mo = Number(md[1]), da = Number(md[2]);
      if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
        var yy = y;
        if (mo > base.getMonth() + 1) yy = y - 1;
        return yy + '-' + pad(mo) + '-' + pad(da);
      }
    }
    var kr = text.match(/(\d{1,2})월\s*(\d{1,2})일/);
    if (kr) return y + '-' + pad(Number(kr[1])) + '-' + pad(Number(kr[2]));
    return isoDate(base);
  }

  function amountsIn(text) {
    var out = [];
    var re = /([0-9][0-9,]{1,})\s*원/g;
    var m;
    while ((m = re.exec(text))) {
      var before = text.slice(Math.max(0, m.index - 6), m.index);
      if (/누적|잔액/.test(before)) continue;
      out.push({ value: Number(m[1].replace(/,/g, '')), index: m.index, end: m.index + m[0].length, raw: m[0] });
    }
    return out;
  }

  function parseLine(line, now) {
    var text = String(line || '').trim();
    if (!text || text.length < 4) return null;
    if (/취소|거절|실패|승인내역 없음|이용내역 없음/.test(text)) return null;
    var amts = amountsIn(text);
    if (!amts.length) return null;
    var amt = amts[0];
    if (!amt.value || amt.value < 100) return null;

    var tail = text.slice(amt.end);
    var merchant = cleanMerchant(tail);
    if (merchant.length < 2) {
      var head = text.slice(0, amt.index).replace(/^.*?\]/, ' ');
      merchant = cleanMerchant(head);
    }
    if (!merchant || merchant.length < 2) merchant = '가맹점 미확인';
    if (merchant.length > 26) merchant = merchant.slice(0, 26);

    return {
      date: pickDate(text, now),
      merchant: merchant,
      amount: amt.value,
      category: guessCategory(text),
      source: 'sms',
      note: text.length > 90 ? '' : text,
      cardHint: cardHintOf(text)
    };
  }

  function parseSms(raw, now) {
    var lines = String(raw || '').split(/\r?\n/);
    var out = [], seen = {};
    lines.forEach(function (line) {
      var r = parseLine(line, now);
      if (!r) return;
      var k = r.date + '|' + r.amount + '|' + r.merchant;
      if (seen[k]) return;
      seen[k] = true;
      out.push(r);
    });
    return out;
  }

  /* ───────── 고정비 정규화 ───────── */
  function monthlyOf(item) {
    var amt = num(item.amount);
    return item.cycle === 'yearly' ? Math.round(amt / 12) : amt;
  }
  function yearlyOf(item) { return monthlyOf(item) * 12; }
  function activeFixed(list) { return (list || []).filter(function (f) { return f.active !== false; }); }
  function fixedMonthlyTotal(list) { return activeFixed(list).reduce(function (s, f) { return s + monthlyOf(f); }, 0); }

  /* ───────── 숨은 고정비 누수 진단 ───────── */
  function diagnose(list) {
    var items = activeFixed(list).map(function (f) {
      return {
        id: f.id, name: f.name, amount: num(f.amount), cycle: f.cycle,
        group: f.group || 'life', usage: f.usage || 'sometimes',
        monthly: monthlyOf(f), preset: f.preset || ''
      };
    });
    var findings = [], used = {};
    function add(f, o) {
      if (used[f.id]) return;
      used[f.id] = true;
      findings.push({
        id: 'f' + findings.length, fixedId: f.id, name: f.name, monthly: f.monthly,
        saveMonthly: Math.round(o.save), saveYearly: Math.round(o.save) * 12,
        severity: o.severity, action: o.action, title: o.title, reason: o.reason, suggestion: o.suggestion || ''
      });
    }

    items.forEach(function (f) {
      if (f.group === 'insurance' || f.group === 'telecom') return;
      if (f.usage === 'never') {
        add(f, {
          save: f.monthly, severity: 'high', action: '해지 검토',
          title: f.name + ', 한 번도 안 썼어요',
          reason: '쓰지 않는 구독은 100% 새는 돈이에요. 1년이면 ' + fmtWon(f.monthly * 12) + '원이 그냥 나갑니다.',
          suggestion: '해지하거나, 필요할 때만 결제하는 쪽이 좋아요.'
        });
      } else if (f.usage === 'rarely') {
        var isHealth = f.group === 'health';
        add(f, {
          save: isHealth ? Math.round(f.monthly * 0.5) : f.monthly,
          severity: 'high', action: isHealth ? '일시정지 검토' : '해지 검토',
          title: f.name + ' — 거의 안 쓰는데 매달 나가요',
          reason: isHealth
            ? '한 달에 몇 번 못 가는 운동이라면 남은 기간 일시정지나 횟수권 전환이 유리해요.'
            : '사용 빈도에 비해 금액이 커요. 최근 한 달 사용 기록을 떠올려 보세요.',
          suggestion: isHealth ? '헬스장은 1~3개월 일시정지 제도가 있는 곳이 많아요.' : '해지 후 필요할 때 한 달만 결제해도 충분해요.'
        });
      }
    });

    ['ott', 'music', 'ai'].forEach(function (g) {
      var same = items.filter(function (f) { return f.group === g && !used[f.id]; });
      if (same.length < 2) return;
      same.sort(function (a, b) {
        return (USAGE[b.usage] ? USAGE[b.usage].weight : 0) - (USAGE[a.usage] ? USAGE[a.usage].weight : 0) || a.monthly - b.monthly;
      });
      var keep = same[0];
      same.slice(1).forEach(function (f) {
        if (used[f.id]) return;
        add(f, {
          save: f.monthly, severity: 'mid', action: '중복 정리',
          title: fixedGroupInfo(g).name + ' 구독이 ' + same.length + '개 겹쳐요',
          reason: '가장 많이 쓰는 "' + keep.name + '"만 남기고 정리하면 매달 ' + fmtWon(f.monthly) + '원을 아낄 수 있어요.',
          suggestion: '보고 싶은 작품이 있을 때만 한 달씩 번갈아 결제하는 방법도 있어요.'
        });
      });
    });

    items.forEach(function (f) {
      if (used[f.id]) return;
      var preset = PRESET_MAP[f.preset] || null;
      if (f.group === 'telecom') {
        if (f.monthly >= 45000) {
          add(f, {
            save: Math.round(f.monthly * 0.3), severity: 'mid', action: '요금제 조정',
            title: f.name + ' ' + fmtWon(f.monthly) + '원, 하향 여지가 있어요',
            reason: '최근 3개월 데이터 사용량을 확인해 보세요. 알뜰폰·저가 요금제로 바꾸면 보통 30% 안팎 줄어요.',
            suggestion: '통신사 앱에서 데이터 사용량을 확인하고, 남으면 한 단계 낮춰 보세요.'
          });
        }
      } else if (f.group === 'insurance') {
        if (f.monthly >= 80000) {
          add(f, {
            save: Math.round(f.monthly * 0.1), severity: 'low', action: '특약 점검',
            title: f.name + ' — 중복 특약이 있는지 확인하세요',
            reason: '실손·상해·운전자 보험이 여러 곳에 겹쳐 있으면 같은 보장에 두 번 내는 경우가 있어요.',
            suggestion: '보험사 앱의 "내 보장 분석"으로 중복 특약만 먼저 확인해 보세요.'
          });
        }
      } else if (preset && preset.downgrade && f.usage !== 'never') {
        add(f, {
          save: preset.downgrade, severity: 'low', action: '요금제 변경',
          title: f.name + ' — ' + preset.downgradeLabel,
          reason: '같은 서비스를 더 낮은 요금제로도 쓸 수 있는 경우가 많아요. 화질·동시 시청만 줄어듭니다.',
          suggestion: preset.downgradeLabel + ' 시 월 ' + fmtWon(preset.downgrade) + '원 절약.'
        });
      } else if (f.group === 'shop' && f.usage === 'rarely') {
        add(f, {
          save: f.monthly, severity: 'mid', action: '해지 검토',
          title: f.name + ' — 혜택을 못 받고 있어요',
          reason: '멤버십은 배송·적립 혜택을 실제로 써야 이득이에요. 최근 한 달 주문이 없다면 손해예요.',
          suggestion: '다음 달 한 번만 쉬어 보고, 필요하면 다시 가입하세요.'
        });
      }
    });

    var shops = items.filter(function (f) { return f.group === 'shop'; });
    if (shops.length >= 2) {
      var cheapest = shops.slice().sort(function (a, b) { return a.monthly - b.monthly; })[0];
      if (!used[cheapest.id]) {
        add(cheapest, {
          save: cheapest.monthly, severity: 'low', action: '중복 확인',
          title: '쇼핑 멤버십을 ' + shops.length + '개나 쓰고 있어요',
          reason: '쿠팡·네이버·배민 멤버십은 혜택이 겹칩니다. 실제로 가장 많이 쓰는 하나만 남기는 편이 좋아요.',
          suggestion: '지난달 주문 내역에서 어느 멤버십 혜택을 가장 많이 받았는지 확인해 보세요.'
        });
      }
    }

    findings.sort(function (a, b) {
      var order = { high: 0, mid: 1, low: 2 };
      return order[a.severity] - order[b.severity] || b.saveMonthly - a.saveMonthly;
    });

    var saveMonthly = findings.reduce(function (s, f) { return s + f.saveMonthly; }, 0);
    var monthlyTotal = items.reduce(function (s, f) { return s + f.monthly; }, 0);
    var wastedRatio = monthlyTotal ? findings.filter(function (f) { return f.severity === 'high'; }).reduce(function (s, f) { return s + f.monthly; }, 0) / monthlyTotal : 0;
    var score = Math.round(clamp(96 - wastedRatio * 90 - Math.max(0, findings.length - 2) * 3, 22, 98));

    return {
      monthlyTotal: monthlyTotal, yearlyTotal: monthlyTotal * 12,
      findings: findings, saveMonthly: saveMonthly, saveYearly: saveMonthly * 12,
      score: score, unusedCount: findings.filter(function (f) { return f.severity === 'high'; }).length,
      checkedAt: new Date().toISOString()
    };
  }

  /* ───────── 월 요약 ───────── */
  function inMonth(dateStr, mkey) { return String(dateStr || '').slice(0, 7) === mkey; }
  function sum(list) { return list.reduce(function (s, x) { return s + num(x); }, 0); }

  function summary(expenses, fixedList, mkey, savings) {
    var mk = mkey || monthKey(new Date());
    var monthExp = (expenses || []).filter(function (e) { return inMonth(e.date, mk); });
    var variable = monthExp.filter(function (e) { return e.category !== 'fixed' && e.category !== 'telecom' && e.category !== 'insurance'; });
    var fixedSpent = monthExp.filter(function (e) { return e.category === 'fixed' || e.category === 'telecom' || e.category === 'insurance'; });

    var fixedMonthly = fixedMonthlyTotal(fixedList);
    var variableTotal = sum(variable.map(function (e) { return e.amount; }));
    var fixedActual = sum(fixedSpent.map(function (e) { return e.amount; }));
    /* 실제 고정비 결제가 기록돼 있으면 그 금액, 없으면 등록한 월 고정비로 한 번만 센다 */
    var fixedForTotal = fixedActual > 0 ? fixedActual : fixedMonthly;
    var total = variableTotal + fixedForTotal;

    var byCat = {};
    variable.forEach(function (e) {
      var c = e.category || 'etc';
      byCat[c] = (byCat[c] || 0) + num(e.amount);
    });
    if (fixedActual === 0) {
      activeFixed(fixedList).forEach(function (f) {
        var cid = catForFixedGroup(f.group || 'life');
        byCat[cid] = (byCat[cid] || 0) + monthlyOf(f);
      });
    }
    var catRows = Object.keys(byCat).map(function (id) {
      return { id: id, name: catOf(id).name, emoji: catOf(id).emoji, color: catOf(id).color, amount: byCat[id], pct: total ? Math.round(byCat[id] / total * 100) : 0 };
    }).sort(function (a, b) { return b.amount - a.amount; });

    /* 그룹별 합계 — 고정비·통신·보험 실제 결제도 그룹에 포함해 보여준다 */
    var byGroup = {};
    GROUPS.forEach(function (g) { byGroup[g.id] = 0; });
    variable.forEach(function (e) { byGroup[groupOfCat(e.category)] += num(e.amount); });
    fixedSpent.forEach(function (e) { byGroup[catOf(e.category).group] += num(e.amount); });
    if (fixedActual === 0) {
      activeFixed(fixedList).forEach(function (f) {
        byGroup[groupOfCat(catForFixedGroup(f.group || 'life'))] += monthlyOf(f);
      });
    }
    var groupRows = GROUPS.map(function (g) {
      var amt = byGroup[g.id] || 0;
      return { id: g.id, name: g.name, short: g.short, emoji: g.emoji, color: g.color, amount: amt, pct: total ? Math.round(amt / total * 100) : 0 };
    }).filter(function (r) { return r.amount > 0; }).sort(function (a, b) { return b.amount - a.amount; });

    var waste = monthExp.reduce(function (s, e) { return s + num(e.waste); }, 0);
    var diag = diagnose(fixedList);
    var saveRecords = (savings || []).filter(function (s) { return inMonth(s.date, mk); });

    return {
      month: mk, total: total, variableTotal: variableTotal,
      fixedTotal: fixedForTotal, fixedMonthly: fixedMonthly, fixedActual: fixedActual,
      fixedPct: total ? Math.round(fixedForTotal / total * 100) : 0,
      count: monthExp.length, byCat: catRows, byGroup: groupRows,
      waste: waste, saveMonthly: diag.saveMonthly, saveYearly: diag.saveYearly, diag: diag,
      topCat: catRows[0] || null,
      savingsCount: saveRecords.length,
      savingsTotal: sum(saveRecords.map(function (s) { return s.amount; })),
      savings: saveRecords
    };
  }

  function prevMonthKey(mkey) {
    var m = String(mkey || monthKey(new Date())).match(/^(\d{4})-(\d{2})$/);
    if (!m) return mkey;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
    d.setMonth(d.getMonth() - 1);
    return monthKey(d);
  }
  function nextMonthKey(mkey) {
    var m = String(mkey || monthKey(new Date())).match(/^(\d{4})-(\d{2})$/);
    if (!m) return mkey;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
    d.setMonth(d.getMonth() + 1);
    return monthKey(d);
  }
  function monthDelta(expenses, fixedList, mkey, savings) {
    var cur = summary(expenses, fixedList, mkey, savings);
    var prev = summary(expenses, fixedList, prevMonthKey(mkey), savings);
    var hasPrev = (expenses || []).some(function (e) { return inMonth(e.date, prevMonthKey(mkey)); });
    return { cur: cur, prev: prev, hasPrev: hasPrev, diff: hasPrev ? cur.total - prev.total : null };
  }

  function monthList(endKey, n) {
    var m = String(endKey || monthKey(new Date())).match(/^(\d{4})-(\d{2})$/);
    var d = m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : new Date();
    var out = [];
    for (var i = n - 1; i >= 0; i--) out.push(monthKey(new Date(d.getFullYear(), d.getMonth() - i, 1)));
    return out;
  }
  function trend(expenses, fixedList, endKey, n, savings) {
    var months = monthList(endKey, n || 6);
    var rows = months.map(function (mk) {
      var s = summary(expenses, fixedList, mk, savings);
      return { month: mk, label: Number(mk.slice(5)) + '월', total: s.total, variable: s.variableTotal, fixed: s.fixedTotal };
    });
    var max = Math.max.apply(null, rows.map(function (r) { return r.total; }).concat([1]));
    rows.forEach(function (r) { r.height = Math.round(r.total / max * 100); });
    return rows;
  }

  /* ───────── 절약 시뮬레이터 ───────── */
  var LEVERS = [
    { id: 'cafe', name: '카페·간식', emoji: '☕', cats: ['cafe'], rate: 30, desc: '커피·간식을 3번 중 1번만 참기' },
    { id: 'food', name: '배달·외식', emoji: '🛵', cats: ['food'], rate: 20, desc: '배달을 주 1회 줄이기' },
    { id: 'shopping', name: '쇼핑', emoji: '🛍️', cats: ['shopping', 'leisure'], rate: 25, desc: '장바구니에 하루 묵혔다 사기' },
    { id: 'waste', name: '충동 지출', emoji: '🚫', cats: [], rate: 100, desc: '영수증에서 AI가 찾은 낭비 항목' }
  ];

  function simulate(expenses, fixedList, mkey, rates, savings) {
    var s = summary(expenses, fixedList, mkey, savings);
    var monthExp = (expenses || []).filter(function (e) { return inMonth(e.date, mkey) && e.category !== 'fixed' && e.category !== 'telecom' && e.category !== 'insurance'; });
    var rows = LEVERS.map(function (lv) {
      var base = 0;
      if (lv.id === 'waste') base = s.waste;
      else base = monthExp.filter(function (e) { return lv.cats.indexOf(e.category) !== -1; }).reduce(function (a, e) { return a + num(e.amount); }, 0);
      var rate = rates && typeof rates[lv.id] === 'number' ? rates[lv.id] : lv.rate;
      return { id: lv.id, name: lv.name, emoji: lv.emoji, desc: lv.desc, base: base, rate: rate, save: Math.round(base * rate / 100) };
    });
    var diag = diagnose(fixedList);
    var saveMonth = rows.reduce(function (a, r) { return a + r.save; }, 0) + diag.saveMonthly;
    return { rows: rows, fixedSave: diag.saveMonthly, saveMonthly: saveMonth, saveYearly: saveMonth * 12, baseMonthly: s.variableTotal + s.fixedTotal };
  }

  /* ───────── Gemini 영수증 응답 정규화 ───────── */
  function normalizeScan(data, fallbackDate) {
    var items = (data.items || []).map(function (it) {
      var qty = Math.max(1, Math.round(num(it.qty) || 1));
      var price = Math.round(num(it.price != null ? it.price : it.amount));
      var amount = Math.round(num(it.amount) || price * qty);
      return {
        name: String(it.name || '품목'), qty: qty,
        price: price || Math.round(amount / qty), amount: amount,
        cat: CAT_MAP[it.category] ? it.category : guessCategory(it.name),
        wasteful: !!it.wasteful, why: String(it.wasteful_reason || it.why || '')
      };
    }).filter(function (it) { return it.amount > 0; });

    var total = Math.round(num(data.total) || items.reduce(function (s, it) { return s + it.amount; }, 0));
    var waste = items.filter(function (it) { return it.wasteful; }).reduce(function (s, it) { return s + it.amount; }, 0);
    var mainCat = data.category && CAT_MAP[data.category] ? data.category : '';
    if (!mainCat) {
      var byCat = {};
      items.forEach(function (it) { byCat[it.cat] = (byCat[it.cat] || 0) + it.amount; });
      mainCat = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; })[0] || 'etc';
    }
    var date = String(data.date || '').match(/^\d{4}-\d{2}-\d{2}$/) ? data.date : (fallbackDate || isoDate(new Date()));
    return {
      id: 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date: date, merchant: String(data.merchant || data.store || '영수증'),
      amount: total, category: mainCat, items: items, source: 'ai', waste: waste,
      note: String(data.note || ''), confidence: String(data.confidence || 'medium'),
      sticker: '', photo: '', createdAt: new Date().toISOString()
    };
  }

  /* ───────── 예시 데이터 ───────── */
  function demoExpenses() {
    var now = new Date();
    var y = now.getFullYear(), mo = now.getMonth();
    function d(day) { return isoDate(new Date(y, mo, Math.min(day, now.getDate()))); }
    var C1 = { cardId: 'card-shinhan', cardName: '주력 신한카드', cardType: 'credit', cardCompany: '신한카드' };
    var C2 = { cardId: 'card-kb-check', cardName: '생활비 체크카드', cardType: 'check', cardCompany: 'KB국민카드' };
    function mix(a, b) { var o = {}; for (var k in a) o[k] = a[k]; for (var j in b) o[j] = b[j]; return o; }
    function mk(id, date, merchant, amount, category, extra) {
      var e = { id: id, date: date, merchant: merchant, amount: amount, category: category, items: [], source: 'demo', note: '', waste: 0, sticker: '', photo: '', createdAt: new Date().toISOString() };
      if (extra) { for (var k in extra) e[k] = extra[k]; }
      return e;
    }
    return [
      mk('d01', d(1), '이마트 명지점', 68400, 'grocery', mix({ sticker: 'grocery', items: [{ name: '주간 장보기', qty: 1, price: 68400, amount: 68400, cat: 'grocery' }] }, C2)),
      mk('d02', d(2), '배달의민족 · 교촌치킨', 24500, 'food', mix({ sticker: 'no-delivery' }, C1)),
      mk('d03', d(2), '스타벅스 강남2호점', 9000, 'cafe', mix({ sticker: 'coffee' }, C1)),
      mk('d04', d(3), '카카오T 택시', 14200, 'transport', mix({}, C1)),
      mk('d05', d(4), '올리브영', 32800, 'shopping', mix({ waste: 9800, sticker: 'reflect', items: [{ name: '핸드크림', qty: 2, price: 11500, amount: 23000, cat: 'shopping' }, { name: '한정판 립밤', qty: 1, price: 9800, amount: 9800, cat: 'shopping', wasteful: true, why: '필요 없이 눈에 띄어 산 화장품' }] }, C1)),
      mk('d06', d(5), 'GS25 명지오션점', 8600, 'cafe', mix({ waste: 1900, items: [{ name: '삼각김밥', qty: 1, price: 3400, amount: 3400, cat: 'food' }, { name: '아이스 아메리카노', qty: 1, price: 2000, amount: 2000, cat: 'cafe' }, { name: '포카칩', qty: 1, price: 1900, amount: 1900, cat: 'cafe', wasteful: true, why: '장보기 목록에 없던 간식' }, { name: '초코우유', qty: 1, price: 1300, amount: 1300, cat: 'cafe' }] }, C2)),
      mk('d07', d(5), '쿠팡', 45900, 'shopping', mix({}, C1)),
      mk('d08', d(6), '김밥천국', 9500, 'food', mix({ sticker: 'cook' }, C2)),
      mk('d09', d(6), '메가커피', 3500, 'cafe', mix({}, C2)),
      mk('d10', d(7), '관리비 자동이체', 187000, 'living'),
      mk('d11', d(7), 'CGV 영화 2인', 30000, 'leisure', mix({}, C1)),
      mk('d12', d(8), '파리바게뜨', 12800, 'cafe', mix({}, C2)),
      mk('d13', d(8), '쿠팡이츠 · 샐러드', 16900, 'food', mix({ sticker: 'no-delivery' }, C1)),
      mk('d14', d(9), '지하철 교통카드 충전', 50000, 'transport', mix({}, C2)),
      mk('d15', d(9), '다이소', 8500, 'living', mix({}, C2)),
      mk('d16', d(10), '네이버쇼핑 · 생활용품', 27400, 'shopping', mix({ waste: 6900, sticker: 'no-shop', items: [{ name: '주방 수납용품', qty: 1, price: 20500, amount: 20500, cat: 'living' }, { name: '미니 가습기', qty: 1, price: 6900, amount: 6900, cat: 'living', wasteful: true, why: '이미 가습기가 있는데 하나 더 삼' }] }, C1)),
      mk('d17', d(10), '투썸플레이스', 6300, 'cafe', mix({}, C1)),
      mk('d18', d(11), '이마트24', 11200, 'cafe', mix({ waste: 2400, items: [{ name: '샌드위치', qty: 1, price: 4800, amount: 4800, cat: 'food' }, { name: '바나나우유', qty: 1, price: 4000, amount: 4000, cat: 'cafe' }, { name: '과자 2봉', qty: 1, price: 2400, amount: 2400, cat: 'cafe', wasteful: true, why: '계산대 앞에서 충동구매' }] }, C2))
    ];
  }
  function demoFixed() {
    function f(id, preset, name, amount, group, usage, cycle) {
      return { id: id, preset: preset, name: name, amount: amount, group: group, usage: usage, cycle: cycle || 'monthly', active: true, createdAt: new Date().toISOString() };
    }
    return [
      f('fx01', 'netflix', '넷플릭스', 13500, 'ott', 'often'),
      f('fx02', 'disney', '디즈니+', 9900, 'ott', 'rarely'),
      f('fx03', 'youtube', '유튜브 프리미엄', 14900, 'ott', 'often'),
      f('fx04', 'coupang', '쿠팡 와우 멤버십', 7890, 'shop', 'often'),
      f('fx05', 'naverplus', '네이버플러스 멤버십', 4900, 'shop', 'sometimes'),
      f('fx06', 'telecom', '통신비 (SKT)', 65000, 'telecom', 'often'),
      f('fx07', 'insurance', '보험료 (실손+종합)', 128000, 'insurance', 'often'),
      f('fx08', 'gym', '헬스장 6개월권', 55000, 'health', 'rarely'),
      f('fx09', 'melon', '멜론 스트리밍', 10900, 'music', 'never'),
      f('fx10', 'chatgpt', 'ChatGPT Plus', 29000, 'ai', 'often')
    ];
  }
  function demoCards() {
    var stamp = new Date().toISOString();
    return [
      {
        id: 'card-shinhan', type: 'credit', company: 'shinhan', companyName: '신한카드',
        alias: '주력 신한카드', last4: '1234', primary: true, active: true, createdAt: stamp,
        rules: [
          { id: 'cr-s1', name: '통신비 (SKT)', amount: 65000, day: 15, category: 'telecom', preset: 'telecom' },
          { id: 'cr-s2', name: '넷플릭스', amount: 13500, day: 8, category: 'fixed', preset: 'netflix' },
          { id: 'cr-s3', name: '관리비 자동이체', amount: 187000, day: 25, category: 'living', preset: 'maint' }
        ]
      },
      {
        id: 'card-kb-check', type: 'check', company: 'kb', companyName: 'KB국민카드',
        alias: '생활비 체크카드', last4: '8842', primary: false, active: true, createdAt: stamp,
        rules: [
          { id: 'cr-k1', name: '교통비 충전', amount: 50000, day: 1, category: 'transport', preset: 'transport' },
          { id: 'cr-k2', name: '쿠팡 와우 멤버십', amount: 7890, day: 5, category: 'fixed', preset: 'coupang' }
        ]
      }
    ];
  }
  function demoSavings() {
    var now = new Date();
    function d(day) { return isoDate(new Date(now.getFullYear(), now.getMonth(), Math.min(day, now.getDate()))); }
    return [
      { id: 'sv01', date: d(2), title: '커피 대신 집에서', amount: 4500, sticker: 'coffee', note: '출근길 스타벅스 한 잔 참음', photo: '', createdAt: new Date().toISOString() },
      { id: 'sv02', date: d(5), title: '배달 대신 집밥', amount: 24000, sticker: 'no-delivery', note: '저녁 배달 주문 취소', photo: '', createdAt: new Date().toISOString() },
      { id: 'sv03', date: d(8), title: '안 쓰는 구독 해지', amount: 10900, sticker: 'cut-sub', note: '멜론 해지 완료', photo: '', createdAt: new Date().toISOString() }
    ];
  }

  global.CBEngine = {
    GROUPS: GROUPS, groupInfo: groupInfo, groupOfCat: groupOfCat,
    CATS: CATS, CAT_MAP: CAT_MAP, catOf: catOf,
    FIXED_GROUPS: FIXED_GROUPS, fixedGroupInfo: fixedGroupInfo, catForFixedGroup: catForFixedGroup,
    PRESETS: PRESETS, PRESET_MAP: PRESET_MAP,
    USAGE: USAGE, USAGE_ORDER: USAGE_ORDER,
    SAMPLES: SAMPLES, STICKERS: STICKERS, STICKER_MAP: STICKER_MAP, stickerOf: stickerOf,
    LEVERS: LEVERS,
    guessCategory: guessCategory, parseSms: parseSms, parseLine: parseLine,
    CARD_COMPANIES: CARD_COMPANIES, cardCompanyInfo: cardCompanyInfo, cardTypeLabel: cardTypeLabel,
    CARD_RULE_PRESETS: CARD_RULE_PRESETS, CARD_RULE_MAP: CARD_RULE_MAP,
    cardHintOf: cardHintOf, matchCard: matchCard, matchCardText: matchCardText,
    ruleKey: ruleKey, dueCardRules: dueCardRules, cardFillExpense: cardFillExpense,
    cardMonthTotals: cardMonthTotals, cardNameOf: cardNameOf, cardBadge: cardBadge,
    sampleItems: sampleItems, sampleTotal: sampleTotal, sampleExpense: sampleExpense,
    monthlyOf: monthlyOf, yearlyOf: yearlyOf, fixedMonthlyTotal: fixedMonthlyTotal,
    diagnose: diagnose, summary: summary, monthDelta: monthDelta, trend: trend,
    simulate: simulate, normalizeScan: normalizeScan,
    demoExpenses: demoExpenses, demoFixed: demoFixed, demoSavings: demoSavings, demoCards: demoCards,
    fmtWon: fmtWon, isoDate: isoDate, monthKey: monthKey, parseDate: parseDate,
    prevMonthKey: prevMonthKey, nextMonthKey: nextMonthKey, inMonth: inMonth
  };
})(typeof window !== 'undefined' ? window : globalThis);
