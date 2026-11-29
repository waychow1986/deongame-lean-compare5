import { FormEvent, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError, UserSummary } from '../api';
import { useAuth } from '../auth';

function AuthCard(props: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="auth-wrap">
      <div className="auth-hero" aria-hidden="true">
        <div className="hero-pieces">
          <span className="hero-piece red">帅</span>
          <span className="hero-piece black">将</span>
          <span className="hero-card">A♠</span>
        </div>
        <h2>盲棋 · 德州</h2>
        <p>揭开暗子，翻出惊喜；筹码输成负数也能接着玩。</p>
      </div>
      <section className="card auth-card">
        <h1>{props.title}</h1>
        <p className="muted">{props.subtitle}</p>
        {props.children}
      </section>
    </div>
  );
}

export function LoginPage() {
  const { setMe } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const notice = (loc.state as { notice?: string } | null)?.notice;
  const [username, setUsername] = useState((loc.state as { username?: string } | null)?.username ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username || !password) return setError('请输入用户名和密码');
    setBusy(true);
    try {
      const r = await api<{ user: UserSummary; currentRoomId: string | null }>('POST', '/api/auth/login', { username, password });
      setMe(r!.user, r!.currentRoomId);
      nav(r!.currentRoomId ? `/rooms/${r!.currentRoomId}` : '/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '登录失败');
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title="登录" subtitle="登录后即可开房间、加入房间与对战">
      {notice && <p className="notice" role="status">{notice}</p>}
      <form onSubmit={submit} className="form" noValidate>
        <label className="field">
          <span>用户名</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus />
        </label>
        <label className="field">
          <span>密码</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <div role="alert" className="error">{error}</div>}
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>登录</button>
      </form>
      <p className="muted center">还没有账号？<Link to="/register">注册账号</Link></p>
    </AuthCard>
  );
}

export function RegisterPage() {
  const nav = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api('POST', '/api/auth/register', { username, password });
      nav('/login', { state: { notice: '注册成功，请登录', username } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '注册失败');
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title="注册" subtitle="新账号赠送象棋积分 1000、德州筹码 1000">
      <form onSubmit={submit} className="form" noValidate>
        <label className="field">
          <span>用户名</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus aria-describedby="u-hint" />
        </label>
        <small className="hint" id="u-hint">2～20 个字符，可用汉字、字母、数字和下划线</small>
        <label className="field">
          <span>密码</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" aria-describedby="p-hint" />
        </label>
        <small className="hint" id="p-hint">至少 6 个字符</small>
        {error && <div role="alert" className="error">{error}</div>}
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>注册</button>
      </form>
      <p className="muted center">已有账号？<Link to="/login">去登录</Link></p>
    </AuthCard>
  );
}
