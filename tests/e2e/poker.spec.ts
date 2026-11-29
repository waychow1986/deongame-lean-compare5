import { Player, TOKEN, db, expect, newPlayer, roomState, test } from './fixtures.js';

async function createPoker(p: Player) {
  await p.page.goto('/');
  await p.page.getByRole('button', { name: '创建房间' }).click();
  const d = p.page.getByRole('dialog', { name: '创建房间' });
  await d.getByRole('radio', { name: '德州扑克' }).check();
  await d.getByRole('button', { name: '确定' }).click();
  await expect(p.page.getByRole('region', { name: '牌桌' })).toBeVisible();
  return p.page.url().split('/rooms/')[1];
}

test('AC-13/AC-14/AC-19: one player with a computer player; negative balance keeps playing and is shown with a minus sign', async ({ browser, created }) => {
  const a = await newPlayer(browser, created);
  await db().query('UPDATE users SET poker_balance = -500 WHERE username = $1', [a.username]);
  const roomId = await createPoker(a);
  const mySeat = a.page.getByRole('region', { name: '座位 0' });
  await expect(mySeat.getByRole('status', { name: '余额' })).toHaveText('-500');
  // a is button / small blind heads-up; deal: bot, a, bot, a, board → a gets the aces
  const hook = await a.api.post(`/api/test/rooms/${roomId}/poker/next-hand`, {
    data: { deck: ['7c', 'Ah', '2d', 'Ad', 'Ac', '9s', 'Kd', '4h', '3s'], buttonSeat: 0 },
    headers: { 'X-Test-Hooks-Token': TOKEN },
  });
  expect(hook.status()).toBe(200);
  await a.page.getByRole('button', { name: '加入电脑玩家' }).click();
  const bot = a.page.getByRole('region', { name: '座位 1' });
  await expect(bot).toContainText('电脑');
  await expect(a.page.getByRole('status', { name: '牌局阶段' })).toHaveText('翻牌前');
  await expect(mySeat.getByRole('list', { name: '我的底牌' }).getByRole('listitem')).toHaveCount(2);
  await expect(a.page.getByRole('list', { name: '我的底牌' })).toContainText('A');
  // AC-17: the bot's hole cards are not in the state
  const st = await roomState(a, roomId);
  expect(st.poker.seats[1].occupant.holeCards).toBeNull();
  await expect(a.page.getByRole('status', { name: '本手剩余可投入' })).toHaveText('990');
  await a.page.getByRole('button', { name: '跟注 10' }).click();
  // keep checking / calling until the hand ends
  const result = a.page.getByRole('region', { name: '本手结果' });
  for (let i = 0; i < 40 && !(await result.isVisible()); i++) {
    const check = a.page.getByRole('button', { name: '过牌' });
    const call = a.page.getByRole('button', { name: /^跟注/ });
    if (await check.isVisible()) await check.click({ timeout: 1000 }).catch(() => {});
    else if (await call.isVisible()) await call.click({ timeout: 1000 }).catch(() => {});
    await a.page.waitForTimeout(250);
  }
  await expect(result).toBeVisible();
  const last = await expect.poll(async () => (await roomState(a, roomId)).poker.lastHand?.settled, { timeout: 10_000 }).toBe(true);
  void last;
  const lh = (await roomState(a, roomId)).poker.lastHand;
  expect(lh.deltas.reduce((s: number, d: { delta: number }) => s + d.delta, 0)).toBe(0);
  const mine = lh.deltas.find((d: { kind: string }) => d.kind === 'human').delta;
  const me = await (await a.api.get('/api/me')).json();
  expect(me.user.pokerBalance).toBe(-500 + mine);
  // next hand starts automatically
  await expect.poll(async () => (await roomState(a, roomId)).poker.handNumber, { timeout: 15_000 }).toBe(2);
});

test('AC-3: a second user joins a poker room from the lobby and both see each other', async ({ browser, created }) => {
  const a = await newPlayer(browser, created, 'a');
  const b = await newPlayer(browser, created, 'b');
  await createPoker(a);
  await b.page.goto('/');
  const row = b.page.getByRole('table', { name: '房间列表' }).getByRole('row').filter({ hasText: a.username });
  await expect(row).toContainText('德州扑克');
  await row.getByRole('button', { name: '加入' }).click();
  await expect(b.page.getByRole('list', { name: '房间成员' })).toContainText(a.username);
  await expect(a.page.getByRole('list', { name: '房间成员' })).toContainText(b.username);
  await expect(a.page.getByRole('status', { name: '牌局阶段' })).toHaveText('翻牌前');
  await expect(a.page.getByRole('status', { name: '当前行动' })).not.toHaveText('—');
});
