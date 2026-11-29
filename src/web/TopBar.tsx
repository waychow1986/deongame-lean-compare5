import { Link, useNavigate } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './auth';

export function TopBar() {
  const { user, loaded, setMe } = useAuth();
  const nav = useNavigate();
  const logout = async () => {
    await api('POST', '/api/auth/logout').catch(() => null);
    setMe(null, null);
    nav('/');
  };
  return (
    <header className="topbar">
      <Link to="/" className="brand">
        <span className="brand-mark" aria-hidden="true">帅</span>
        <span>DeonGame</span>
        <span className="brand-sub">对战游戏大厅</span>
      </Link>
      <div className="topbar-right">
        {loaded && user && (
          <>
            <span className="avatar" aria-hidden="true">{[...user.username][0]?.toUpperCase()}</span>
            <span role="status" aria-label="当前用户" className="topbar-user">{user.username}</span>
            <button className="btn btn-ghost" onClick={logout}>退出登录</button>
          </>
        )}
        {loaded && !user && (
          <>
            <Link className="btn btn-primary" to="/login">登录</Link>
          </>
        )}
      </div>
    </header>
  );
}
