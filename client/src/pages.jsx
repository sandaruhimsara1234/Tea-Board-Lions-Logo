import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, fmt, downloadDoc, STATUS, TYPE } from './api.js';
import { useAuth } from './auth.js';
import { Icon } from './icons.jsx';
import { QrCode } from '@ark-ui/react/qr-code';

// ───────────── small shared pieces ─────────────
function useLoad(fn, deps = [], poll = 0) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => fn()
    .then(d => { setError(''); setData(prev => (JSON.stringify(prev) === JSON.stringify(d) ? prev : d)); })
    .catch(e => setError(e.message)), deps); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  // optional auto-refresh (ms): keeps the page in step with changes made from another session
  useEffect(() => {
    if (!poll) return undefined;
    const tick = () => { if (!document.hidden) load(); };
    const t = setInterval(tick, poll);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [load, poll]);
  return [data, load, error];
}
const Err = ({ children }) => (children ? <p className="error" role="alert">{children}</p> : null);
const Loading = ({ error }) => <p className="muted">{error || 'Loading…'}</p>;
const Badge = ({ s }) => <span className={`badge ${s}`}>{STATUS[s] || s}</span>;
const Field = ({ label, children }) => <label className="field"><span>{label}</span>{children}</label>;
const Card = ({ title, children, tone }) => <section className={`card ${tone || ''}`}>{title && <h2>{title}</h2>}{children}</section>;
const Wrap = ({ inline, title, children }) => (inline ? <div className="pform-block">{children}</div> : <Card title={title}>{children}</Card>);

// ───────────── auth screens ─────────────
const SLIDES = ['/slides/1.jpg', '/slides/2.jpg', '/slides/3.jpg'];
function Slider() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI(n => (n + 1) % SLIDES.length), 4500);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="auth-art">
      {SLIDES.map((src, k) => <div key={k} className={`slide ${k === i ? 'on' : ''}`} style={{ backgroundImage: `url(${src})` }} />)}
      <div className="auth-art-body">
        <img className="mark" src="/logo.png" alt="Lion Logo" />
        <p>Certification for Ceylon tea, from application to certificate in about one month.</p>
      </div>
      <div className="dots">
        {SLIDES.map((_, k) => <button type="button" key={k} className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={`Go to slide ${k + 1}`} />)}
      </div>
    </div>
  );
}
function AuthFrame({ title, subtitle, children, foot }) {
  return (
    <div className="auth">
      <div className="auth-card">
        <Slider />
        <form className="auth-form">
          <h2>{title}</h2>
          {subtitle && <p className="muted auth-sub">{subtitle}</p>}
          {children}<p className="muted foot">{foot}</p>
        </form>
      </div>
    </div>
  );
}
export function Login() {
  const { signIn } = useAuth();
  const [f, setF] = useState({ email: '', password: '' });
  const [err, setErr] = useState('');
  const go = async e => { e.preventDefault(); try { signIn(await api.post('/auth/login', f)); } catch (x) { setErr(x.message); } };
  return (
    <AuthFrame title="Welcome back" subtitle="Enter your credentials to access your account." foot={<>New applicant? <Link to="/register">Create an account</Link></>}>
      <Field label="Email"><input type="email" required value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Password"><input type="password" required value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /></Field>
      <Err>{err}</Err>
      <button className="primary" onClick={go}>Sign in</button>
      <p className="hint">Demo accounts: admin@sltb.lk / Admin@123 · user@example.com / User@123</p>
    </AuthFrame>
  );
}
export function Register() {
  const { signIn } = useAuth();
  const [f, setF] = useState({ name: '', company: '', email: '', password: '' });
  const [err, setErr] = useState('');
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const go = async e => { e.preventDefault(); try { signIn(await api.post('/auth/register', f)); } catch (x) { setErr(x.message); } };
  return (
    <AuthFrame title="Create applicant account" foot={<>Already registered? <Link to="/login">Sign in</Link></>}>
      <Field label="Your name"><input required value={f.name} onChange={set('name')} /></Field>
      <Field label="Company"><input value={f.company} onChange={set('company')} /></Field>
      <Field label="Email"><input type="email" required value={f.email} onChange={set('email')} /></Field>
      <Field label="Password (8+ characters)"><input type="password" minLength={8} required value={f.password} onChange={set('password')} /></Field>
      <Err>{err}</Err>
      <button className="primary" onClick={go}>Create account</button>
    </AuthFrame>
  );
}

export function Dashboard() { return <p className="muted">Dashboard loading...</p>; }
export function NewApplication() { return null; }
export function ApplicationDetail() { return null; }
export function Certificates() { return null; }
export function Appeals() { return null; }
export function Verify() { return null; }
export function Profile() { return null; }
