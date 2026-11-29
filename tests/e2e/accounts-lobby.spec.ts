import { PASSWORD, db, expect, newPlayer, test, uname } from './fixtures.js';

test('AC-1/AC-15: register, login, duplicate name, wrong password, logout', async ({ page }) => {
  const username = uname();
  try {
    await page.goto('/register');
    await page.getByRole('textbox', { name: '用户名' }).fill(username);
    await page.getByLabel('密码').fill(PASSWORD);
    await page.getByRole('button', { name: '注册' }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.getByRole('textbox', { name: '用户名' }).fill(username);
    await page.getByLabel('密码').fill('wrong-password');
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page.getByRole('alert')).toContainText('用户名或密码错误');
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('密码').fill(PASSWORD);
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page.getByRole('status', { name: '当前用户' })).toHaveText(username);
    await expect(page.getByRole('status', { name: '象棋积分' })).toHaveText('1000');
    await expect(page.getByRole('status', { name: '德州筹码余额' })).toHaveText('1,000');

    await page.getByRole('button', { name: '退出登录' }).click();
    await expect(page.getByRole('link', { name: '登录' }).first()).toBeVisible();
    await page.getByRole('button', { name: '创建房间' }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.goto('/register');
    await page.getByRole('textbox', { name: '用户名' }).fill(username);
    await page.getByLabel('密码').fill(PASSWORD);
    await page.getByRole('button', { name: '注册' }).click();
    await expect(page.getByRole('alert')).toContainText('用户名已存在');
  } finally {
    await db().query('DELETE FROM users WHERE username = $1', [username]);
  }
});

test('AC-3/AC-16: B sees A\'s room in the lobby, joins, both see each other; a third user sees it full', async ({ browser, created }) => {
  const a = await newPlayer(browser, created, 'a');
  const b = await newPlayer(browser, created, 'b');
  const c = await newPlayer(browser, created, 'c');
  await a.page.goto('/');
  await a.page.getByRole('button', { name: '创建房间' }).click();
  const dialog = a.page.getByRole('dialog', { name: '创建房间' });
  await dialog.getByRole('radio', { name: '中国象棋盲棋' }).check();
  await dialog.getByRole('radio', { name: '联机对战' }).check();
  await dialog.getByRole('button', { name: '确定' }).click();
  await expect(a.page.getByRole('grid', { name: '棋盘' })).toBeVisible();

  await b.page.goto('/');
  const row = b.page.getByRole('table', { name: '房间列表' }).getByRole('row').filter({ hasText: a.username });
  await expect(row).toContainText('中国象棋盲棋');
  await expect(row).toContainText('1/2');
  await row.getByRole('button', { name: '加入' }).click();
  await expect(b.page.getByRole('list', { name: '房间成员' })).toContainText(a.username);
  await expect(a.page.getByRole('list', { name: '房间成员' })).toContainText(b.username);

  await c.page.goto('/');
  const full = c.page.getByRole('table', { name: '房间列表' }).getByRole('row').filter({ hasText: a.username });
  await expect(full).toContainText('已满');
  await expect(full.getByRole('button', { name: '加入' })).toBeDisabled();
});

test('AC-2: anonymous visitor is sent to login when creating or joining', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('table', { name: '积分排行榜' })).toBeVisible();
  await page.getByRole('button', { name: '创建房间' }).click();
  await expect(page).toHaveURL(/\/login$/);
});
