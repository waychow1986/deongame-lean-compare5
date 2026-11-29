import { Page } from '@playwright/test';
import { Player, TOKEN, db, expect, newPlayer, roomState, test } from './fixtures.js';

async function createChess(p: Player, mode: '联机对战' | '对战电脑') {
  await p.page.goto('/');
  await p.page.getByRole('button', { name: '创建房间' }).click();
  const d = p.page.getByRole('dialog', { name: '创建房间' });
  await d.getByRole('radio', { name: '中国象棋盲棋' }).check();
  await d.getByRole('radio', { name: mode }).check();
  await d.getByRole('button', { name: '确定' }).click();
  await expect(p.page.getByRole('grid', { name: '棋盘' })).toBeVisible();
  return p.page.url().split('/rooms/')[1];
}

const square = (page: Page, name: string) => page.getByRole('grid', { name: '棋盘' }).getByRole('button', { name, exact: true });

async function setPosition(p: Player, roomId: string, turn: 'red' | 'black', pieces: object[]) {
  const r = await p.api.post(`/api/test/rooms/${roomId}/chess/position`, { data: { turn, pieces }, headers: { 'X-Test-Hooks-Token': TOKEN } });
  expect(r.status()).toBe(200);
}

async function onlineGame(browser: import('@playwright/test').Browser, created: Player[]) {
  const a = await newPlayer(browser, created, 'a');
  const b = await newPlayer(browser, created, 'b');
  const roomId = await createChess(a, '联机对战');
  await b.page.goto('/');
  await b.page.getByRole('table', { name: '房间列表' }).getByRole('row').filter({ hasText: a.username }).getByRole('button', { name: '加入' }).click();
  await expect(b.page.getByRole('grid', { name: '棋盘' })).toBeVisible();
  await a.page.getByRole('button', { name: '开始' }).click();
  await b.page.getByRole('button', { name: '开始' }).click();
  await expect(a.page.getByRole('status', { name: '对局状态' })).toHaveText('对局中');
  const aColor = (await roomState(a, roomId)).chess.myColor;
  const red = aColor === 'red' ? a : b;
  const black = red === a ? b : a;
  return { roomId, red, black };
}

test('AC-4/AC-7/AC-9: two browsers play online; opponent sees the move and revealed piece without reload; resign ends it', async ({ browser, created }) => {
  const { roomId, red, black } = await onlineGame(browser, created);
  await expect(square(red.page, '4,0 红帅')).toBeVisible();
  await expect(square(red.page, '4,9 黑将')).toBeVisible();
  await expect(red.page.getByRole('grid', { name: '棋盘' }).getByRole('button', { name: /暗子$/ })).toHaveCount(30);
  await expect(red.page.getByRole('status', { name: '轮到' })).toHaveText('红方');
  // AC-17: no identity of hidden pieces in the state the browser receives
  const st = await roomState(black, roomId);
  expect(st.chess.board.filter((p: { revealed: boolean; type: unknown }) => !p.revealed && p.type !== null)).toHaveLength(0);

  await square(red.page, '1,0 红方暗子').click();
  await square(red.page, '2,2 空').click();
  await expect(black.page.getByRole('status', { name: '轮到' })).toHaveText('黑方');
  const revealed = (await roomState(black, roomId)).chess.lastMove.revealedType as string;
  const NAME: Record<string, string> = { advisor: '仕', elephant: '相', horse: '马', chariot: '车', cannon: '炮', soldier: '兵' };
  await expect(square(black.page, `2,2 红${NAME[revealed]}`)).toBeVisible();

  await square(black.page, '1,9 黑方暗子').click();
  await square(black.page, '2,7 空').click();
  await expect(red.page.getByRole('status', { name: '轮到' })).toHaveText('红方');

  red.page.once('dialog', (d) => d.accept());
  await red.page.getByRole('button', { name: '认输' }).click();
  for (const p of [red, black]) {
    const res = p.page.getByRole('region', { name: '对局结果' });
    await expect(res).toContainText('黑方胜');
    await expect(res).toContainText('认输');
  }
  await expect(black.page.getByRole('region', { name: '对局结果' })).toContainText(`${black.username} 1000 → 1010（+10）`);
});

test('AC-6/AC-8/AC-11/AC-12: hidden piece moves by its square, revealed elephant crosses the river, checkmate settles rating', async ({ browser, created }) => {
  const { roomId, red, black } = await onlineGame(browser, created);
  await setPosition(red, roomId, 'red', [
    { x: 4, y: 0, color: 'red', type: 'king', revealed: true },
    { x: 2, y: 0, color: 'red', type: 'chariot', revealed: false },
    { x: 2, y: 4, color: 'red', type: 'elephant', revealed: true },
    { x: 0, y: 8, color: 'red', type: 'chariot', revealed: true },
    { x: 3, y: 9, color: 'black', type: 'king', revealed: true },
    { x: 8, y: 6, color: 'black', type: 'soldier', revealed: false },
  ]);
  // hidden piece on the elephant square cannot move like a chariot
  await square(red.page, '2,0 红方暗子').click();
  await square(red.page, '2,3 空').click();
  await expect(red.page.getByRole('alert')).toBeVisible();
  await expect(square(red.page, '2,0 红方暗子')).toBeVisible();
  // revealed elephant crosses the river
  await square(red.page, '2,4 红相').click();
  await square(red.page, '4,6 空').click();
  await expect(square(black.page, '4,6 红相')).toBeVisible();
  await square(black.page, '8,6 黑方暗子').click();
  await square(black.page, '8,5 空').click();
  await expect(red.page.getByRole('status', { name: '轮到' })).toHaveText('红方');
  // hidden piece on elephant square moves like an elephant and reveals as chariot
  await square(red.page, '2,0 红方暗子').click();
  await square(red.page, '0,2 空').click();
  await expect(square(black.page, '0,2 红车')).toBeVisible();
  await square(black.page, '3,9 黑将').click();
  await square(black.page, '4,9 空').click();
  await expect(red.page.getByRole('status', { name: '轮到' })).toHaveText('红方');
  // checkmate: chariots on files 0 / ranks
  await setPosition(red, roomId, 'red', [
    { x: 4, y: 0, color: 'red', type: 'king', revealed: true },
    { x: 0, y: 8, color: 'red', type: 'chariot', revealed: true },
    { x: 1, y: 7, color: 'red', type: 'chariot', revealed: true },
    { x: 3, y: 9, color: 'black', type: 'king', revealed: true },
  ]);
  await expect(square(red.page, '1,7 红车')).toBeVisible();
  await square(red.page, '1,7 红车').click();
  await square(red.page, '1,9 空').click();
  for (const p of [red, black]) {
    await expect(p.page.getByRole('region', { name: '对局结果' })).toContainText('红方胜');
    await expect(p.page.getByRole('region', { name: '对局结果' })).toContainText('将死');
  }
  await expect(red.page.getByRole('region', { name: '对局结果' })).toContainText(`${red.username} 1000 → 1010（+10）`);
  await red.page.getByRole('button', { name: '离开房间' }).click();
  await expect(red.page.getByRole('status', { name: '象棋积分' })).toHaveText('1010');
  await expect(red.page.getByRole('region', { name: '我的战绩' }).getByRole('status', { name: '胜' })).toHaveText('1');
  const lb = red.page.getByRole('table', { name: '积分排行榜' });
  await expect(lb).toBeVisible();
});

test('AC-10: play against the computer; computer replies with a legal move', async ({ browser, created }) => {
  const a = await newPlayer(browser, created);
  const roomId = await createChess(a, '对战电脑');
  await expect(a.page.getByRole('status', { name: '我的执子' })).toHaveText('红方');
  await square(a.page, '1,0 红方暗子').click();
  await square(a.page, '2,2 空').click();
  await expect.poll(async () => (await roomState(a, roomId)).chess.moveCount, { timeout: 10_000 }).toBe(2);
  await expect(a.page.getByRole('status', { name: '轮到' })).toHaveText('红方');
  a.page.once('dialog', (d) => d.accept());
  await a.page.getByRole('button', { name: '认输' }).click();
  await expect(a.page.getByRole('region', { name: '对局结果' })).toContainText('黑方胜');
  await expect(a.page.getByRole('region', { name: '对局结果' })).toContainText(`${a.username} 1000 → 990（-10）`);
  void db;
});
