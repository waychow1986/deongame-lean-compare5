import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, fmtInt } from '../api';
import { useAuth } from '../auth';
import { usePoll } from '../usePoll';

interface RoomItem {
  id: string;
  game: 'chess' | 'poker';
  host: string;
  members: string[];
  playerCount: number;
  capacity: number;
  full: boolean;
  status: 'waiting' | 'playing';
}
interface LbEntry {
  rank: number;
  username: string;
  chessRating: number;
}
export const GAME_NAME = { chess: '中国象棋盲棋', poker: '德州扑克' } as const;

export function LobbyPage() {
  const { user, currentRoomId, refresh } = useAuth();
  const nav = useNavigate();
  const [rooms, setRooms] = useState<RoomItem[] | null>(null);
  const [lb, setLb] = useState<LbEntry[] | null>(null);
  const [error, setError] = useState<{ message: string; roomId?: string } | null>(null);
  const [dialog, setDialog] = useState(false);
  const version = useRef<number | null>(null);

  usePoll(async () => {
    const r = await api<{ version: number; rooms: RoomItem[] }>('GET', `/api/rooms${version.current !== null ? `?since=${version.current}` : ''}`);
    if (r) {
      version.current = r.version;
      setRooms(r.rooms);
    }
    if (user) await refresh();
  }, 2000, [user?.id]);
  usePoll(async () => {
    const r = await api<{ entries: LbEntry[] }>('GET', '/api/leaderboard');
    setLb(r!.entries);
  }, 10000);

  const handle = (e: unknown) => {
    if (e instanceof ApiError) {
      if (e.status === 401) return nav('/login', { state: { notice: '请先登录' } });
      setError({ message: e.message, roomId: e.body.roomId });
      if (e.body.code === 'NOT_FOUND' || e.body.code === 'ROOM_FULL') version.current = null;
    }
  };
  const join = async (id: string) => {
    if (!user) return nav('/login', { state: { notice: '请先登录后再加入房间' } });
    try {
      await api('POST', `/api/rooms/${id}/join`);
      nav(`/rooms/${id}`);
    } catch (e) {
      handle(e);
    }
  };
  const openCreate = () => {
    if (!user) return nav('/login', { state: { notice: '请先登录后再创建房间' } });
    setDialog(true);
  };
  const create = async (game: 'chess' | 'poker', mode: 'online' | 'ai') => {
    try {
      const r = await api<{ roomId: string }>('POST', '/api/rooms', game === 'chess' ? { game, mode } : { game });
      setDialog(false);
      nav(`/rooms/${r!.roomId}`);
    } catch (e) {
      setDialog(false);
      handle(e);
    }
  };
  const back = error?.roomId ?? currentRoomId;

  return (
    <div className="lobby">
      <div className="lobby-main">
        {back && (
          <div role="alert" className="banner">
            <span>{error?.roomId ? error.message : '你正在一个房间中，对局仍为你保留。'}</span>
            <button className="btn btn-primary btn-sm" onClick={() => nav(`/rooms/${back}`)}>回到房间</button>
          </div>
        )}
        {error && !error.roomId && (
          <div role="alert" className="banner banner-error">
            <span>{error.message}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setError(null)} aria-label="关闭提示">×</button>
          </div>
        )}
        <section className="card">
          <div className="card-head">
            <div>
              <h1>游戏大厅</h1>
              <p className="muted">加入别人的房间，或者自己开一个。房间列表自动刷新。</p>
            </div>
            <button className="btn btn-primary" onClick={openCreate}>创建房间</button>
          </div>
          <table className="table" aria-label="房间列表">
            <thead>
              <tr>
                <th>游戏类型</th>
                <th>房主</th>
                <th>人数</th>
                <th>状态</th>
                <th><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {rooms?.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span className={`game-tag ${r.game}`} aria-hidden="true" />
                    {GAME_NAME[r.game]}
                  </td>
                  <td>{r.host}</td>
                  <td>{r.playerCount}/{r.capacity}</td>
                  <td>
                    <span className={`pill ${r.full ? 'pill-full' : r.status === 'playing' ? 'pill-playing' : 'pill-open'}`}>
                      {r.full ? '已满' : r.status === 'playing' ? '对局中' : '可加入'}
                    </span>
                  </td>
                  <td className="right">
                    <button className="btn btn-sm" disabled={r.full} onClick={() => join(r.id)}>加入</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rooms && rooms.length === 0 && <p className="empty">还没有房间，点“创建房间”开一个吧。</p>}
          {!rooms && <p className="empty">正在加载房间…</p>}
        </section>
      </div>
      <aside className="lobby-side">
        {user ? (
          <section className="card">
            <h2>我的资产</h2>
            <div className="stat-grid">
              <div className="stat">
                <span className="stat-label">象棋积分</span>
                <span role="status" aria-label="象棋积分" className="stat-value">{user.chessRating}</span>
              </div>
              <div className="stat">
                <span className="stat-label">德州筹码余额</span>
                <span role="status" aria-label="德州筹码余额" className={`stat-value ${user.pokerBalance < 0 ? 'neg' : ''}`}>
                  {fmtInt(user.pokerBalance)}
                </span>
              </div>
            </div>
            <section aria-label="我的战绩" className="record">
              <h3>我的战绩</h3>
              <div className="record-row">
                <span>胜 <b role="status" aria-label="胜">{user.chessStats.wins}</b></span>
                <span>负 <b role="status" aria-label="负">{user.chessStats.losses}</b></span>
                <span>和 <b role="status" aria-label="和">{user.chessStats.draws}</b></span>
                <span>总场数 <b role="status" aria-label="总场数">{user.chessStats.total}</b></span>
              </div>
            </section>
          </section>
        ) : (
          <section className="card">
            <h2>欢迎来到 DeonGame</h2>
            <p className="muted">登录后即可开房间、加入房间，与好友或电脑对战。</p>
            <Link className="btn btn-primary btn-block" to="/login">登录</Link>
          </section>
        )}
        <section className="card">
          <h2>象棋积分排行榜</h2>
          <table className="table table-compact" aria-label="积分排行榜">
            <thead>
              <tr>
                <th>名次</th>
                <th>用户名</th>
                <th className="right">积分</th>
              </tr>
            </thead>
            <tbody>
              {lb?.map((e) => (
                <tr key={e.username} className={user?.username === e.username ? 'me' : ''}>
                  <td><span className={`rank r${e.rank}`}>{e.rank}</span></td>
                  <td>{e.username}</td>
                  <td className="right">{e.chessRating}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {lb && lb.length === 0 && <p className="empty">暂无数据</p>}
        </section>
      </aside>
      {dialog && <CreateDialog onCancel={() => setDialog(false)} onConfirm={create} />}
    </div>
  );
}

function CreateDialog(props: { onCancel(): void; onConfirm(game: 'chess' | 'poker', mode: 'online' | 'ai'): void }) {
  const [game, setGame] = useState<'chess' | 'poker'>('chess');
  const [mode, setMode] = useState<'online' | 'ai'>('online');
  return (
    <div className="modal-backdrop" onClick={props.onCancel}>
      <div role="dialog" aria-modal="true" aria-labelledby="create-title" className="modal" onClick={(e) => e.stopPropagation()}>
        <h2 id="create-title">创建房间</h2>
        <fieldset className="choice">
          <legend>游戏</legend>
          <label className={`choice-item ${game === 'chess' ? 'on' : ''}`}>
            <input type="radio" name="game" checked={game === 'chess'} onChange={() => setGame('chess')} />
            <span>中国象棋盲棋</span>
          </label>
          <label className={`choice-item ${game === 'poker' ? 'on' : ''}`}>
            <input type="radio" name="game" checked={game === 'poker'} onChange={() => setGame('poker')} />
            <span>德州扑克</span>
          </label>
        </fieldset>
        {game === 'chess' ? (
          <fieldset className="choice">
            <legend>对局方式</legend>
            <label className={`choice-item ${mode === 'online' ? 'on' : ''}`}>
              <input type="radio" name="mode" checked={mode === 'online'} onChange={() => setMode('online')} />
              <span>联机对战</span>
            </label>
            <label className={`choice-item ${mode === 'ai' ? 'on' : ''}`}>
              <input type="radio" name="mode" checked={mode === 'ai'} onChange={() => setMode('ai')} />
              <span>对战电脑</span>
            </label>
          </fieldset>
        ) : (
          <p className="muted">无限注德州扑克，盲注 10/20，每桌最多 9 人，可加入电脑玩家补位。</p>
        )}
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={props.onCancel}>取消</button>
          <button className="btn btn-primary" onClick={() => props.onConfirm(game, mode)}>确定</button>
        </div>
      </div>
    </div>
  );
}
