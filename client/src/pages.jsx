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
function Due({ a }) {
  if (!a.due_date) return <span className="muted">—</span>;
  return <span className={a.overdue ? 'overdue' : ''}>{fmt(a.due_date)}{a.overdue && ' · overdue'}</span>;
}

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

// ───────────── dashboard ─────────────
export function Dashboard() {
  const { user } = useAuth();
  const nav = useNavigate();
  const admin = user.role === 'admin';
  const [filter, setFilter] = useState('');
  const [apps, , e1] = useLoad(() => api.get('/applications' + (filter ? `?status=${filter}` : '')), [filter], 5000);
  const [stats] = useLoad(() => (admin ? api.get('/admin/stats') : Promise.resolve(null)), [admin], 5000);
  return (
    <>
      <header className="page-head">
        <h1>{admin ? 'Applications' : 'My applications'}</h1>
        {!admin && <Link className="btn primary" to="/applications/new">New application</Link>}
      </header>
      {stats && (
        <div className="tiles">
          <div><b>{stats.total}</b><span>applications</span></div>
          <div className={stats.overdue ? 'alert' : ''}><b>{stats.overdue}</b><span>past target date</span></div>
          <div><b>{stats.activeCertificates}</b><span>active certificates</span></div>
          <div><b>{stats.openNonconformities}</b><span>open nonconformities</span></div>
          <div><b>{stats.pendingAppeals}</b><span>appeals to decide</span></div>
        </div>
      )}
      {admin && (
        <div className="filter">
          <Field label="Show">
            <select value={filter} onChange={e => setFilter(e.target.value)}>
              <option value="">All statuses</option>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
      )}
      {!apps ? <Loading error={e1} /> : apps.length === 0 ? (
        <Card><p>{admin ? 'No applications match this filter.' : 'You have no applications yet. Start one to begin certification.'}</p></Card>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Ref</th><th>Brand</th>{admin && <th>Applicant</th>}<th>Route</th><th>Status</th><th>Target date</th></tr></thead>
            <tbody>
              {[...apps].sort((x, y) => x.id - y.id).map(a => (
                <tr key={a.id} className="clickable" onClick={() => nav(`/applications/${a.id}`)}>
                  <td><Link to={`/applications/${a.id}`} onClick={e => e.stopPropagation()}>#{a.id}</Link></td>
                  <td>{a.brand}</td>
                  {admin && <td>{a.company || a.owner_name}</td>}
                  <td>{TYPE[a.type]}{a.fast_track ? ' (confirmed)' : ''}</td>
                  <td><Badge s={a.status} /></td>
                  <td><Due a={a} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ───────────── application form (new + resubmit) ─────────────
const MAX_FILES = 8, MAX_MB = 10;
const fileSize = b => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`);
function FileDrop({ files, onChange }) {
  const [drag, setDrag] = useState(false);
  const [msg, setMsg] = useState('');
  const input = useRef(null);
  const add = list => {
    const next = [...files], problems = [];
    for (const f of list) {
      if (f.size > MAX_MB * 1048576) problems.push(`${f.name} is over ${MAX_MB} MB`);
      else if (next.length >= MAX_FILES) problems.push(`Only ${MAX_FILES} files are allowed`);
      else if (!next.some(x => x.name === f.name && x.size === f.size)) next.push(f);
    }
    setMsg([...new Set(problems)].join('. '));
    onChange(next);
  };
  const open = () => input.current.click();
  return (
    <div className="filedrop">
      <div className={`dropzone ${drag ? 'drag' : ''}`} role="button" tabIndex={0} onClick={open}
        onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open())}
        onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); add([...e.dataTransfer.files]); }}>
        <input ref={input} type="file" multiple hidden onChange={e => { add([...e.target.files]); e.target.value = ''; }} />
        <Icon name="upload" size={40} />
        <b>Choose a file or drag &amp; drop it here.</b>
        <small>Up to {MAX_FILES} files, {MAX_MB} MB each.</small>
        <span className="browse">Browse files</span>
      </div>
      <Err>{msg}</Err>
      {files.length > 0 && (
        <ul className="filelist">
          {files.map(f => (
            <li key={f.name + f.size}>
              <span className="ftype">{(f.name.split('.').pop() || 'file').slice(0, 4).toUpperCase()}</span>
              <div><b>{f.name}</b><small>{fileSize(f.size)} · Ready to upload</small></div>
              <button type="button" className="icon-btn" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter(x => x !== f))}><Icon name="x" size={16} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Profile() {
  const { user, setUser, signOut } = useAuth();
  const nav = useNavigate();
  const [name, setName] = useState(user.name);
  const [company, setCompany] = useState(user.company || '');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const save = async e => {
    e.preventDefault(); setErr(''); setMsg('');
    try { setUser(await api.patch('/me', { name, company })); setMsg('Profile saved'); } catch (x) { setErr(x.message); }
  };
  return (
    <Card title="My profile" tone="profile-card">
      <div className="profile-head">
        <span className="avatar">{user.name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}</span>
        <div><b>{user.name}</b><small className="muted">{user.role === 'admin' ? 'Administrator' : 'Applicant'} · member since {fmt(user.created_at)}</small></div>
      </div>
      <form onSubmit={save} className="profile-form">
        <Field label="Full name"><input required value={name} onChange={e => setName(e.target.value)} /></Field>
        {user.role === 'user' && <Field label="Company"><input value={company} onChange={e => setCompany(e.target.value)} /></Field>}
        <Field label="Email"><input value={user.email} disabled /></Field>
        <Err>{err}</Err>
        {msg && <p className="ok" role="status">{msg}</p>}
        <div className="profile-actions">
          <button className="primary">Save changes</button>
          <button type="button" className="danger" onClick={() => { signOut(); nav('/login'); }}>Sign out</button>
        </div>
      </form>
    </Card>
  );
}

function ApplicationForm({ initial = {}, onSubmit, submitLabel, lockType, certs = [] }) {
  const [f, setF] = useState({ type: 'standard', brand: '', category: '', facility: '', blend_sheet: '', receipt_no: '', declaration: false, renews_certificate_id: '', ...initial });
  const [files, setFiles] = useState([]);
  const [err, setErr] = useState('');
  const set = k => e => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async e => {
    e.preventDefault(); setErr('');
    const fd = new FormData();
    Object.entries(f).forEach(([k, v]) => fd.append(k, v));
    files.forEach(x => fd.append('documents', x));
    try { await onSubmit(fd); } catch (x) { setErr(x.message); }
  };
  return (
    <form className="card form" onSubmit={submit}>
      {!lockType && (
        <Field label="Application route">
          <select value={f.type} onChange={set('type')}>
            <option value="standard">Standard: new applicant or first brand</option>
            <option value="fast_track">Fast-track: existing holder, same facility, no changes</option>
            <option value="renewal">Renewal: certificate expires within 3 months</option>
          </select>
        </Field>
      )}
      {f.type === 'fast_track' && (
        <label className="check"><input type="checkbox" checked={f.declaration} onChange={set('declaration')} />
          I declare there is no change to the facility and I have no open nonconformities.</label>
      )}
      {f.type === 'renewal' && (
        <Field label="Certificate to renew">
          <select required value={f.renews_certificate_id} onChange={set('renews_certificate_id')}>
            <option value="">Choose a certificate</option>
            {certs.map(c => <option key={c.id} value={c.id}>{c.number} · {c.brand} · expires {fmt(c.expires_at)}</option>)}
          </select>
        </Field>
      )}
      <div className="grid2">
        <Field label="Brand name"><input required value={f.brand} onChange={set('brand')} /></Field>
        <Field label="Product category"><input required value={f.category} onChange={set('category')} placeholder="e.g. Black tea, BOP" /></Field>
        <Field label="Packing house / facility"><input required value={f.facility} onChange={set('facility')} /></Field>
        <Field label="Payment receipt number"><input required value={f.receipt_no} onChange={set('receipt_no')} /></Field>
      </div>
      <Field label="Blend sheet"><textarea required rows={4} value={f.blend_sheet} onChange={set('blend_sheet')} placeholder="Components, grades and proportions" /></Field>
      <div className="field"><span>Supporting documents (up to 8 files, 10 MB each)</span><FileDrop files={files} onChange={setFiles} /></div>
      <Err>{err}</Err>
      <button className="primary">{submitLabel}</button>
    </form>
  );
}
export function NewApplication() {
  const nav = useNavigate();
  const [q] = useSearchParams();
  const renew = q.get('renew');
  const [certs] = useLoad(() => api.get('/certificates'));
  return (
    <>
      <header className="page-head"><h1>New application</h1></header>
      <p className="muted lead">The processing clock starts when you submit a complete application. Target: 22 working days, or 10 on the fast-track.</p>
      <ApplicationForm certs={certs || []} initial={renew ? { type: 'renewal', renews_certificate_id: renew } : {}} submitLabel="Submit application"
        onSubmit={async fd => nav(`/applications/${(await api.post('/applications', fd)).id}`)} />
    </>
  );
}

export function ApplicationDetail() { return null; }
export function Certificates() { return null; }
export function Appeals() { return null; }
export function Verify() { return null; }
