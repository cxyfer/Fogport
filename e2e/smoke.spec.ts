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

  // 等到輪到自己（或任何需要自己決策的時候）：提示區出現可按的按鈕或可打的牌
  const actionable = page.locator('.fp-prompt__actions .uk-btn:not([disabled]), .fp-hand button.fa-card--highlight');
  await expect(actionable.first()).toBeVisible({ timeout: 60_000 });
  const before = await page.locator('.fp-log__list li').count();
  // 優先按「略過／結束」類的最後一個按鈕，沒有就打一張牌
  const buttons = page.locator('.fp-prompt__actions .uk-btn:not(.uk-btn--ghost):not([disabled])');
  if (await buttons.count()) await buttons.last().click();
  else await page.locator('.fp-hand button.fa-card--highlight').first().click();
  // 指令被接受後日誌會增加（或進入下一個決策）
  await expect.poll(async () => page.locator('.fp-log__list li').count(), { timeout: 20_000 }).toBeGreaterThan(before);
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
