import { useCallback, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { usePoll } from '../usePoll';
import { GAME_NAME } from './Lobby';
import { ChessView, ChessState } from './Chess';
import { PokerView, PokerState } from './Poker';

export interface RoomView {
  roomId: string;
  game: 'chess' | 'poker';
  mode: 'online' | 'ai';
  version: number;
  host: string;
  members: { username: string; connected: boolean }[];
  chess?: ChessState;
  poker?: PokerState;
}

export function RoomPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, refresh } = useAuth();
  const [view, setView] = useState<RoomView | null>(null);
  const [error, setError] = useState('');
  const [gone, setGone] = useState('');
  const version = useRef<number | null>(null);

  usePoll(async () => {
    try {
      const v = await api<RoomView>('GET', `/api/rooms/${id}/state${version.current !== null ? `?since=${version.current}` : ''}`);
      if (v) {
        version.current = v.version;
        setView(v);
      }
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status === 401) nav('/login', { state: { notice: '请先登录' } });
        else if (e.status === 404 || e.status === 403) setGone(e.message);
      }
    }
  }, 1000, [id]);

  const act = useCallback(
    async (path: string, body?: unknown, method = 'POST') => {
      setError('');
      try {
        const v = await api<RoomView>(method, `/api/rooms/${id}/${path}`, body);
        if (v) {
          version.current = v.version;
          setView(v);
        }
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) nav('/login', { state: { notice: '请先登录' } });
        setError(e instanceof Error ? e.message : '操作失败');
        return false;
      }
    },
    [id, nav],
  );

  const leave = async () => {
    const playing = view?.chess?.status === 'playing';
    if (playing && !window.confirm('对局进行中离开房间将判负，确定离开吗？')) return;
    try {
      await api('POST', `/api/rooms/${id}/leave`);
    } catch {
      /* already gone */
    }
    await refresh();
    nav('/');
  };

  if (gone) {
    return (
      <section className="card narrow">
        <h1>无法进入房间</h1>
        <p role="alert" className="error">{gone}</p>
        <button className="btn btn-primary" onClick={() => nav('/')}>返回大厅</button>
      </section>
    );
  }
  if (!view) return <p className="empty">正在进入房间…</p>;

  return (
    <div className="room">
      <div className="room-head">
        <div>
          <h1>{GAME_NAME[view.game]}</h1>
          <p className="muted">
            {view.game === 'chess' ? (view.mode === 'ai' ? '对战电脑' : '联机对战') : '无限注 · 盲注 10/20 · 每手最多投入 1000'} · 房主 {view.host}
          </p>
        </div>
        <div className="room-head-right">
          <ul aria-label="房间成员" className="members">
            {view.members.map((m) => (
              <li key={m.username} className={m.connected ? '' : 'offline'}>
                <span className="dot" aria-hidden="true" />
                {m.username}
                {m.username === user?.username ? '（我）' : ''}
                {!m.connected && <span className="offline-tag">已断线</span>}
              </li>
            ))}
          </ul>
          <button className="btn btn-ghost" onClick={leave}>离开房间</button>
        </div>
      </div>
      {error && (
        <div role="alert" className="banner banner-error">
          <span>{error}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setError('')} aria-label="关闭提示">×</button>
        </div>
      )}
      {view.chess && <ChessView view={view} chess={view.chess} act={act} me={user?.username ?? ''} />}
      {view.poker && <PokerView view={view} poker={view.poker} act={act} />}
    </div>
  );
}
