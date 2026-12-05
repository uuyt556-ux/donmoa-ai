#!/usr/bin/env python3
"""돈모아 AI v1.1.0 — 신용·체크카드 등록 / 정기 자동 기입 / 결제 문자 카드 매칭 검증.

사용법:
    python3 -m http.server 8127 &          # work/receipt-book 에서
    python3 tests/cards-test.py

확인: 카드 등록 UI, 신용·체크 배지, 카드별 이번 달 합계, 정기 자동 기입(중복 방지 포함),
      지금 자동 기입 테스트, 문자 카드 자동 매칭, 수동 입력 카드 선택, 삭제·토글,
      콘솔 에러 0, 390/1440px 가로 넘침 0.
"""
import os
import pathlib
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:8127/")
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screenshots"

results = []


def ok(name, cond, extra=""):
    results.append((bool(cond), name, extra))
    print(("PASS  " if cond else "FAIL  ") + name + (("  · " + str(extra)) if extra and not cond else ""))


def attach_errors(page, sink):
    page.on("console", lambda m: sink.append("console: " + m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: sink.append("pageerror: " + str(e)))
    page.on("requestfailed", lambda r: sink.append("requestfailed: " + r.url + " " + str(r.failure)))


def shot(page, name, full=False):
    p = SHOTS / name
    page.screenshot(path=str(p), full_page=full)
    return str(p)


def overflow(page):
    return page.evaluate("document.documentElement.scrollWidth - window.innerWidth")


def ls(page, key):
    return page.evaluate("JSON.parse(localStorage.getItem('%s')||'[]')" % key)


def month_prefix(page):
    return page.evaluate("(() => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); })()")


def auto_keys(page):
    mk = month_prefix(page)
    return [e.get("autoKey") for e in ls(page, "donmoa.expenses") if e.get("autoKey") and str(e.get("date", "")).startswith(mk)]


def won(n):
    return format(int(n), ",")


def card_sum(page, card_id):
    mk = month_prefix(page)
    return sum(int(e.get("amount") or 0) for e in ls(page, "donmoa.expenses")
               if e.get("cardId") == card_id and str(e.get("date", "")).startswith(mk))


def run(browser):
    ctx = browser.new_context(
        viewport={"width": 390, "height": 844}, device_scale_factor=2,
        is_mobile=True, has_touch=True, accept_downloads=True,
        user_agent="Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",
        locale="ko-KR",
    )
    page = ctx.new_page()
    errs = []
    attach_errors(page, errs)

    # ── 1. 빈 상태 ──
    page.goto(BASE + "?nosplash=1", wait_until="networkidle")
    ok("버전 v1.1.0", page.inner_text("#appVersion") == "v1.1.0", page.inner_text("#appVersion"))
    ok("홈: 내 카드 섹션", page.is_visible("#homeCards"))
    ok("홈: 카드 없음 안내", "카드를 등록하면" in page.inner_text("#homeCardList"), page.inner_text("#homeCardList"))
    page.click('[data-tab="fixed"]')
    page.wait_for_timeout(350)
    ok("고정비: 내 카드 관리 섹션", page.is_visible("#cardManage"))
    ok("고정비: 카드 0개", page.inner_text("#cardCount") == "0개", page.inner_text("#cardCount"))
    ok("고정비: 카드 없음 문구", page.is_visible("#cardEmpty"))
    ok("웹앱 한계 안내 문구", "안드로이드 앱" in page.inner_text("#cardManage"), page.inner_text("#cardManage")[-120:])
    shot(page, "09a-cards-empty.png")

    # ── 2. 예시 데이터 → 신용 1 + 체크 1 ──
    page.click('[data-tab="home"]')
    page.wait_for_timeout(300)
    page.click("#hcDemo")
    page.wait_for_timeout(700)
    cards = ls(page, "donmoa.cards")
    ok("예시 카드 2개", len(cards) == 2, len(cards))
    ok("예시: 신용카드 1개", len([c for c in cards if c["type"] == "credit"]) == 1)
    ok("예시: 체크카드 1개", len([c for c in cards if c["type"] == "check"]) == 1)
    ok("예시: 주력 카드 지정", any(c.get("primary") for c in cards))
    ok("홈: 카드 2개 표시", page.locator("#homeCardList .hc-item").count() == 2, page.locator("#homeCardList .hc-item").count())
    home_txt = page.inner_text("#homeCardList")
    ok("홈: 신용 배지", "신용·신한카드" in home_txt, home_txt)
    ok("홈: 체크 배지", "체크·KB국민" in home_txt, home_txt)
    ok("홈: 카드별 사용액", won(card_sum(page, "card-shinhan")) in home_txt.replace(",", "") or won(card_sum(page, "card-shinhan")) in home_txt, home_txt)
    ok("최근 내역: 카드 배지", page.locator("#recentList .cd-tag").count() >= 3, page.locator("#recentList .cd-tag").count())
    shot(page, "09-cards-home.png")

    # ── 3. 고정비 탭 카드 관리 ──
    page.click('[data-tab="fixed"]')
    page.wait_for_timeout(400)
    ok("카드 관리: 2줄", page.locator("#cardList .cd-row").count() == 2, page.locator("#cardList .cd-row").count())
    ok("카드 관리: 규칙 칩 5개", page.locator("#cardList .rl-chip").count() == 5, page.locator("#cardList .rl-chip").count())
    ok("카드 관리: 자동 기입 테스트 버튼", page.locator("#cardList .cd-fill").count() == 2)
    ok("카드 관리: 이번 달 카드 사용 합계", "이번 달 카드 사용" in page.inner_text("#cardSum"), page.inner_text("#cardSum"))
    ok("카드 관리: 신한 합계 일치",
       won(card_sum(page, "card-shinhan")) in page.locator('[data-card="card-shinhan"] .cd-sum').inner_text(),
       page.locator('[data-card="card-shinhan"] .cd-sum').inner_text() + " vs " + won(card_sum(page, "card-shinhan")))
    shot(page, "10-cards-manage.png", full=True)

    # ── 4. 앱 다시 열면 정기 자동 기입 (중복 방지) ──
    before_auto = len(auto_keys(page))
    ok("재방문 전 자동 기입 0건", before_auto == 0, before_auto)
    page.goto(BASE + "?nosplash=1", wait_until="networkidle")
    page.wait_for_timeout(600)
    after_first = len(auto_keys(page))
    ok("앱 열면 자동 기입 2건(교통비 1일·쿠팡 5일)", after_first == 2, after_first)
    page.wait_for_timeout(2300)
    ok("자동 기입 토스트", "등록 카드 자동 기입 2건 완료" in page.inner_text("#toast"), page.inner_text("#toast"))
    ok("자동 기입 기록에 카드 정보", all(e.get("cardId") and e.get("cardType") for e in ls(page, "donmoa.expenses") if e.get("autoKey")), "")
    page.goto(BASE + "?nosplash=1", wait_until="networkidle")
    page.wait_for_timeout(600)
    ok("같은 달 두 번 기입 안 됨", len(auto_keys(page)) == after_first, len(auto_keys(page)))
    ok("자동 기입 후 카드 합계 증가",
       card_sum(page, "card-kb-check") > 0, card_sum(page, "card-kb-check"))

    # ── 5. '지금 이번 달분 자동 기입 테스트' ──
    page.click('[data-tab="fixed"]')
    page.wait_for_timeout(400)
    page.click('[data-cdfill="card-shinhan"]')
    page.wait_for_timeout(500)
    ok("테스트 기입: 3건", "등록 카드 자동 기입 3건 완료" in page.inner_text("#toast"), page.inner_text("#toast"))
    ok("테스트 기입: 규칙 칩 기입됨", page.locator('[data-card="card-shinhan"] .rl-chip.done').count() == 3,
       page.locator('[data-card="card-shinhan"] .rl-chip.done').count())
    shot(page, "11-cards-autofill.png", full=True)
    count_now = len(auto_keys(page))
    page.click('[data-cdfill="card-shinhan"]')
    page.wait_for_timeout(400)
    ok("테스트 재실행: 중복 없음", len(auto_keys(page)) == count_now, len(auto_keys(page)))
    ok("테스트 재실행 안내", "자동 기입할 항목이 없어요" in page.inner_text("#toast"), page.inner_text("#toast"))

    # ── 6. 카드 등록 (체크카드 + 프리셋 + 직접 입력) ──
    page.click("#addCard")
    page.wait_for_timeout(400)
    ok("카드 등록 시트 열림", page.is_visible("#cardSheet"))
    ok("카드사 11종", page.locator("#cardCompany option").count() == 12, page.locator("#cardCompany option").count())
    page.click('#cardTypeSeg [data-ctype="check"]')
    page.select_option("#cardCompany", "kakao")
    page.fill("#cardAlias", "카카오뱅크 생활체크")
    page.fill("#cardLast4", "4321")
    page.select_option("#rulePreset", "rental")
    page.click("#ruleAdd")
    page.wait_for_timeout(200)
    page.fill("#ruleName", "구독 정산")
    page.fill("#ruleAmount", "9900")
    page.select_option("#ruleDay", "1")
    page.click("#ruleAddCustom")
    page.wait_for_timeout(200)
    ok("등록: 규칙 2개", page.locator("#ruleList .rl-row").count() == 2, page.locator("#ruleList .rl-row").count())
    shot(page, "12-card-register.png")
    page.click("#cardSave")
    page.wait_for_timeout(700)
    cards = ls(page, "donmoa.cards")
    ok("등록: 카드 3개", len(cards) == 3, len(cards))
    new_card = [c for c in cards if c.get("alias") == "카카오뱅크 생활체크"]
    ok("등록: 체크·카카오뱅크", bool(new_card) and new_card[0]["type"] == "check" and new_card[0]["companyName"] == "카카오뱅크", new_card[:1])
    ok("등록: 끝 4자리 저장", bool(new_card) and new_card[0]["last4"] == "4321")
    ok("등록 토스트", "카드를 등록했어요" in page.inner_text("#toast"), page.inner_text("#toast"))
    ok("등록 즉시 자동 기입 1건", bool(new_card) and any(e.get("autoKey") == new_card[0]["id"] + "|" + new_card[0]["rules"][1]["id"] + "|" + month_prefix(page) for e in ls(page, "donmoa.expenses")), auto_keys(page))

    # ── 7. 수동 입력 카드 선택 ──
    page.click('[data-tab="home"]')
    page.wait_for_timeout(300)
    ok("빠른 입력: 카드 선택 노출", page.is_visible("#qCardWrap"))
    ok("빠른 입력: 주력 카드 기본", page.input_value("#qCard") == "card-shinhan", page.input_value("#qCard"))
    page.fill("#qMerchant", "테스트가맹점")
    page.fill("#qAmount", "12000")
    page.click("#qSubmit")
    page.wait_for_timeout(500)
    newest = ls(page, "donmoa.expenses")[0]
    ok("수동 입력: 카드 저장", newest.get("merchant") == "테스트가맹점" and newest.get("cardId") == "card-shinhan", newest.get("cardId"))
    ok("수동 입력: 토스트에 카드", "신용·신한카드" in page.inner_text("#toast"), page.inner_text("#toast"))
    ok("최근 내역: 배지 표시", page.locator('#recentList .exp').first.locator(".cd-tag").count() == 1)

    # ── 8. 결제 문자 카드 자동 매칭 ──
    page.click('[data-tab="scan"]')
    page.wait_for_timeout(350)
    page.fill("#smsInput",
              "신한카드(1234) 승인 이원철 15,800원 일시불 12/05 18:32 스타벅스 강남2호점\n"
              "KB국민체크(8842) 승인 24,500원 12/05 20:05 배달의민족 교촌치킨\n"
              "현대카드(9999) 승인 33,000원 12/05 21:00 쿠팡")
    page.click("#smsParse")
    page.wait_for_timeout(400)
    ok("문자: 3건 파싱", page.locator("#smsParsed .parsed-row").count() == 3, page.locator("#smsParsed .parsed-row").count())
    ok("문자: 카드 자동 매칭 2건", "카드 매칭 2건" in page.inner_text("#smsParsed .parsed-h"), page.inner_text("#smsParsed .parsed-h"))
    sel0 = page.input_value('[data-sms-card="0"]')
    sel1 = page.input_value('[data-sms-card="1"]')
    sel2 = page.input_value('[data-sms-card="2"]')
    ok("문자: 신한카드(1234) → 신한", sel0 == "card-shinhan", sel0)
    ok("문자: KB국민(8842) → 체크", sel1 == "card-kb-check", sel1)
    ok("문자: 미등록 카드는 비어 있음", sel2 == "", sel2)
    ok("문자: 자동 매칭 표시", page.locator("#smsParsed .p-card-auto").count() == 2, page.locator("#smsParsed .p-card-auto").count())
    shot(page, "13-sms-card-match.png")
    page.select_option('[data-sms-card="2"]', "card-shinhan")
    page.click("#smsAdd")
    page.wait_for_timeout(600)
    ok("문자: 3건 추가", "3건을 지출에 추가" in page.inner_text("#toast"), page.inner_text("#toast"))
    exp = ls(page, "donmoa.expenses")
    sms = [e for e in exp if e.get("source") == "sms"]
    ok("문자: 카드 정보 저장", len(sms) == 3 and all(e.get("cardId") for e in sms), [(e.get("merchant"), e.get("cardId")) for e in sms])
    ok("문자: 직접 고른 카드 반영", any(e.get("merchant", "").find("쿠팡") >= 0 and e.get("cardId") == "card-shinhan" for e in sms),
       [(e.get("merchant"), e.get("cardId")) for e in sms])

    # ── 8b. 영수증 샘플에도 결제 카드 선택 ──
    page.click('[data-sample="gs25"]')
    page.wait_for_timeout(500)
    ok("스캔: 결제 카드 선택 노출", page.is_visible("#scanCard"))
    ok("스캔: 주력 카드 기본 선택", page.input_value("#scanCard") == "card-shinhan", page.input_value("#scanCard"))
    page.select_option("#scanCard", "card-kb-check")
    page.click("#scanAdd")
    page.wait_for_timeout(500)
    sample = [e for e in ls(page, "donmoa.expenses") if e.get("sampleId") == "gs25"]
    ok("스캔: 카드 정보 저장", bool(sample) and sample[0].get("cardId") == "card-kb-check", sample[:1])
    shot(page, "17-scan-card.png")

    # ── 9. 카드 토글 OFF → 자동 기입 제외 ──
    page.click('[data-tab="fixed"]')
    page.wait_for_timeout(400)
    page.click('[data-cdtoggle="card-kb-check"]')
    page.wait_for_timeout(400)
    ok("토글: OFF 표시", "off" in page.get_attribute('[data-card="card-kb-check"]', "class"), page.get_attribute('[data-card="card-kb-check"]', "class"))
    ok("토글: 저장", any(c["id"] == "card-kb-check" and c["active"] is False for c in ls(page, "donmoa.cards")))
    page.click('[data-cdtoggle="card-kb-check"]')
    page.wait_for_timeout(300)
    ok("토글: 다시 ON", any(c["id"] == "card-kb-check" and c["active"] is True for c in ls(page, "donmoa.cards")))

    # ── 10. 카드 삭제 ──
    exp_before = len(ls(page, "donmoa.expenses"))
    del_id = new_card[0]["id"]
    page.once("dialog", lambda d: d.accept())
    page.click('[data-cddel="%s"]' % del_id)
    page.wait_for_timeout(500)
    ok("삭제: 카드 2개", len(ls(page, "donmoa.cards")) == 2, len(ls(page, "donmoa.cards")))
    ok("삭제: 지출 기록 유지", len(ls(page, "donmoa.expenses")) == exp_before, len(ls(page, "donmoa.expenses")))
    ok("삭제: 카드 기록 남음", any(e.get("cardId") == del_id for e in ls(page, "donmoa.expenses")))

    ok("모바일: 콘솔 에러 0", not errs, errs[:4])
    ok("모바일: 가로 넘침 없음", overflow(page) <= 1, overflow(page))
    ctx.close()


def run_desktop(browser):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1, locale="ko-KR")
    page = ctx.new_page()
    errs = []
    attach_errors(page, errs)
    page.goto(BASE + "?nosplash=1", wait_until="networkidle")
    page.click("#fillDemo")
    page.wait_for_timeout(600)
    ok("PC 1440: 가로 넘침 없음", overflow(page) <= 1, overflow(page))
    ok("PC: 홈 카드 2열", page.evaluate("getComputedStyle(document.querySelector('.hc-list')).gridTemplateColumns.split(' ').length") == 2,
       page.evaluate("getComputedStyle(document.querySelector('.hc-list')).gridTemplateColumns"))
    ok("PC: 카드별 사용액", page.locator("#homeCardList .hc-item").count() == 2)
    shot(page, "14-cards-desktop.png")
    page.click('[data-tab="fixed"]')
    page.wait_for_timeout(400)
    ok("PC: 카드 관리 넘침 없음", overflow(page) <= 1, overflow(page))
    ok("PC: 카드 행 렌더", page.locator("#cardList .cd-row").count() == 2)
    shot(page, "15-cards-manage-desktop.png")
    ok("PC: 콘솔 에러 0", not errs, errs[:3])
    ctx.close()


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        run(browser)
        run_desktop(browser)
        browser.close()
    fails = [r for r in results if not r[0]]
    print("\n== %d PASS / %d FAIL ==" % (len(results) - len(fails), len(fails)))
    for _, name, extra in fails:
        print("  FAIL", name, extra)
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
