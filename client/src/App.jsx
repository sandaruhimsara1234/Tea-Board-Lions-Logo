import React, { useEffect, useState } from 'react';
import { Routes, Route, Navigate, NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { api, session } from './api.js';
import { Auth, useAuth } from './auth.js';
import { Login, Register, Dashboard, NewApplication, ApplicationDetail, Certificates, Appeals, Verify, Profile } from './pages.jsx';
import { Icon } from './icons.jsx';


function Logo() {
  const [ok, setOk] = useState(true);
  return ok
    ? <img className="mark" src="/logo.png" alt="Lion Logo" onError={() => setOk(false)} />
    : <span className="mark" aria-hidden>🦁</span>;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!session.token()) return setReady(true);
    api.get('/me').then(setUser).catch(() => session.clear()).finally(() => setReady(true));
  }, []);
  const signIn = ({ token, user }) => { session.save(token); setUser(user); };
  const signOut = () => { session.clear(); setUser(null); };
  if (!ready) return null;

  return (
    <Auth.Provider value={{ user, signIn, signOut, setUser }}>
      <Routes>
        <Route path="/verify/:token" element={<Verify />} />
        <Route path="/login" element={user ? <Navigate to="/" /> : <Login />} />
        <Route path="/register" element={user ? <Navigate to="/" /> : <Register />} />
        <Route element={user ? <Shell /> : <Navigate to="/login" />}>
          <Route index element={<Dashboard />} />
          <Route path="applications/new" element={user?.role === 'user' ? <NewApplication /> : <Navigate to="/" />} />
          <Route path="applications/:id" element={<ApplicationDetail />} />
          <Route path="certificates" element={<Certificates />} />
          <Route path="appeals" element={<Appeals />} />
          <Route path="profile" element={<Profile />} />
        </Route>
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Auth.Provider>
  );
}

class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="card">
        <h2>Something went wrong on this page</h2>
        <p className="error">{String(this.state.error.message || this.state.error)}</p>
        <button className="primary" onClick={() => window.location.reload()}>Reload</button>
      </section>
    );
  }
}

const NavItem = ({ to, end, icon, label }) => (
  <NavLink to={to} end={end} title={label} aria-label={label}>
    <Icon name={icon} /><span className="lbl">{label}</span>
  </NavLink>
);

function Shell() {
  const { user } = useAuth();
  const loc = useLocation();
  return (
    <div className="shell">
      <div className="panel">
        <header className="topbar">
          <div className="brand"><Logo /><div><b>Lion Logo</b><small>Tea certification</small></div></div>
          <div className="topbar-right">
            <nav aria-label="Main">
              <NavItem to="/" end icon="home" label={user.role === 'admin' ? 'Applications' : 'My applications'} />
              {user.role === 'user' && <NavItem to="/applications/new" icon="plus" label="New application" />}
              <NavItem to="/certificates" icon="award" label="Certificates" />
              <NavItem to="/appeals" icon="appeal" label="Appeals" />
              <NavItem to="/profile" icon="user" label="Profile" />
            </nav>
            <div className="who">
              <div><b>{user.name}</b><small>{user.role === 'admin' ? 'Administrator' : user.company || 'Applicant'}</small></div>
            </div>
          </div>
        </header>
        <main><ErrorBoundary key={loc.pathname}><Outlet /></ErrorBoundary></main>
      </div>
    </div>
  );
}