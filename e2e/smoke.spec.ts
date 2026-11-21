// 冒煙測試：訪客進站 → 練習賽開局 → 選角 → 輪到自己時能操作；另外檢查語系切換與規則頁
import { expect, test, type Page } from '@playwright/test';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

test('訪客自動建立帳號，從平台首頁進入遊戲大廳', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  // 平台首頁（D-PLAT-37）：標題是平台名稱，列出安裝的遊戲
  await expect(page.getByRole('heading', { name: 'DDDDD', level: 1 })).toBeVisible();
  await expect(page).toHaveTitle('DDDDD');
  await expect(page.getByText(/歡迎，訪客\d+/)).toBeVisible();
  await expect(page.locator('.conn--open')).toBeAttached();
  await page.locator('.game-list__item', { hasText: '霧港' }).getByRole('link', { name: '前往大廳' }).click();
  await expect(page).toHaveURL(/\/fogport$/);
  await expect(page.getByRole('heading', { name: '霧港', level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

/** 通用選擇面板（choose／setup）：選一個選項再確定（需要多選時逐個點） */
async function answerQuestion(page: Page): Promise<boolean> {
  const panel = page.locator('.fp-choose');
  if (!(await panel.isVisible())) return false;
  const confirm = panel.locator('.fp-choose__actions .uk-btn--primary');
  const options = panel.locator('.fp-choose__options .fa-card--button, .fp-choose__options button.uk-btn');
  for (let i = 0; i < 4; i++) {
    if (await confirm.isEnabled()) break;
    if ((await options.count()) <= i) break;
    await options.nth(i).click();
  }
  if (await confirm.isEnabled()) {
    await confirm.click();
    return true;
  }
  const fallback = panel.locator('.fp-choose__actions .uk-btn:not([disabled])').first();
  if (await fallback.count()) {
    await fallback.click();
    return true;
  }
  return false;
}

async function submitDecision(page: Page, before: number): Promise<void> {
  // 通用選擇／開局指定（choose、setup）：先回答面板
  if (await answerQuestion(page)) return;

  // 若先輪到自己的出牌階段（main），按「結束出牌」只會進到「傳出情報（transmit）」，不會產生日誌；接著傳出情報才會記錄
  const endBtn = page.locator('.fp-prompt__actions .uk-btn', { hasText: '結束出牌' });
  if (await endBtn.isVisible()) {
    await endBtn.click();
    await expect(endBtn).toBeHidden({ timeout: 10_000 });
    if ((await page.locator('.fp-log__list li').count()) > before) return;
    if (await answerQuestion(page)) return;
    await expect(
      page.locator('.fp-prompt__actions .uk-btn:not([disabled]), .fp-hand button.fa-card--highlight').first(),
    ).toBeVisible({ timeout: 10_000 });
  }

  // 回應窗口／收牌等有簡單按鈕（略過／收下／拒收）時直接點最後一個
  const buttons = page.locator('.fp-prompt__actions .uk-btn:not(.uk-btn--ghost):not([disabled])');
  if (await buttons.count()) {
    await buttons.last().click();
    return;
  }

  // 傳出情報／棄牌／交牌／指定繼承等需要選牌或目標的決策：先點一張可操作的牌，再依提示完成方向／目標與確認
  const highlight = page.locator('.fp-hand button.fa-card--highlight');
  if (await highlight.count()) await highlight.first().click();

  for (let step = 0; step < 5; step++) {
    if ((await page.locator('.fp-log__list li').count()) > before) return;
    const needMore = await page.locator('.fp-prompt__need').isVisible();
    const primary = page.locator('.fp-prompt__actions .uk-btn--primary:not([disabled])');
    if (await primary.count()) {
      await primary.first().click();
      if (!needMore) return;
      continue;
    }
    const target = page.locator('.fp-seat.is-targetable .fp-seat__btn, .fp-me.is-targetable .fp-me__portrait');
    if (await target.count()) {
      await target.first().click();
      continue;
    }
    break;
  }
}

test('練習賽：開局、選角、輪到自己時可以送出指令', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/fogport');
  await page.getByRole('button', { name: '開始練習' }).click();
  await expect(page).toHaveURL(/\/room\/[^?]+$/);
  await expect(page.locator('.fp-table')).toBeVisible({ timeout: 20_000 });

  // 選角：選第一位人物並確認（輕快可以選擇蓋著或翻開入場）
  const pick = page.locator('.fp-pick');
  await expect(pick).toBeVisible({ timeout: 20_000 });
  await pick.locator('.fp-pick__select').first().click();
  await pick.locator('.fp-pick__actions .uk-btn').first().click();
  await expect(pick).toBeHidden({ timeout: 20_000 });

  // 等到輪到自己（或任何需要自己決策的時候）：提示區出現可按的按鈕、可打的牌，或選擇面板
  const actionable = page.locator(
    '.fp-prompt__actions .uk-btn:not([disabled]), .fp-hand button.fa-card--highlight, .fp-choose__actions .uk-btn--primary',
  );
  await expect(actionable.first()).toBeVisible({ timeout: 60_000 });
  const before = await page.locator('.fp-log__list li').count();
  // 決策可能是純選擇（不寫日誌），多走幾步直到有指令被接受、日誌增加
  let progressed = false;
  for (let i = 0; i < 12 && !progressed; i++) {
    await submitDecision(page, before);
    await page.waitForTimeout(800);
    progressed = (await page.locator('.fp-log__list li').count()) > before;
    if (!progressed) await expect(actionable.first()).toBeVisible({ timeout: 30_000 });
  }
  expect(progressed).toBe(true);
  expect(errors).toEqual([]);
});

test('語系切換與規則頁', async ({ page }) => {
  await page.goto('/fogport/rules');
  await expect(page.getByRole('heading', { name: '勝利條件' })).toBeVisible();
  await page.getByRole('button', { name: '設定' }).click();
  await page.getByLabel('語言').selectOption('en');
  // 關閉鈕的 aria-label 跟著語系（× 與底部按鈕同名）
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await expect(page.getByRole('heading', { name: 'How to win' })).toBeVisible();
  // 偏好存在 localStorage：重新整理後仍是英文
  await page.reload();
  await expect(page.getByRole('heading', { name: 'How to win' })).toBeVisible();
});

test('訪客可以在個人頁設定性別（選填），重新整理後保留，也能改回不指定', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.locator('.conn--open')).toBeAttached();
  const me = (await (await page.request.get('/api/me')).json()) as { user: { id: string; gender: string | null } };
  expect(me.user.gender).toBeNull();
  await page.goto(`/u/${me.user.id}`);
  const group = page.getByRole('radiogroup', { name: '性別（選填）' });
  // 預設不指定；文案說明用途與可見範圍
  await expect(group.getByRole('radio', { name: '不指定' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('只用於部分遊戲的人物技能判定')).toBeVisible();
  await group.getByRole('radio', { name: '女' }).click();
  await expect(group.getByRole('radio', { name: '女' })).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(page.getByRole('radiogroup', { name: '性別（選填）' }).getByRole('radio', { name: '女' })).toHaveAttribute('aria-checked', 'true');
  expect(((await (await page.request.get('/api/me')).json()) as { user: { gender: string } }).user.gender).toBe('female');
  await page.getByRole('radiogroup', { name: '性別（選填）' }).getByRole('radio', { name: '不指定' }).click();
  await expect(page.getByRole('radiogroup', { name: '性別（選填）' }).getByRole('radio', { name: '不指定' })).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});
