import express from 'express';
import cors from 'cors';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const PORT = process.env.PORT || 4000;
fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });

// ───────────────────────── Database ─────────────────────────
const db = new DatabaseSync(path.join(dir, 'data', 'lionlogo.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','user')),
  company TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL, brand TEXT, category TEXT, facility TEXT, blend_sheet TEXT, receipt_no TEXT,
  declaration INTEGER DEFAULT 0, fast_requested INTEGER DEFAULT 0, fast_track INTEGER DEFAULT 0,
  renews_certificate_id INTEGER, status TEXT NOT NULL, return_reason TEXT,
  report TEXT, decision_reason TEXT, agreement_signed INTEGER DEFAULT 0,
  clock_start TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL REFERENCES applications(id),
  filename TEXT NOT NULL, original TEXT NOT NULL, uploaded_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL REFERENCES applications(id),
  text TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS assessments (
  id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL REFERENCES applications(id),
  kind TEXT NOT NULL, result TEXT NOT NULL, notes TEXT, recorded_by TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS certificates (
  id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL REFERENCES applications(id),
  user_id INTEGER NOT NULL REFERENCES users(id), number TEXT UNIQUE NOT NULL, qr_token TEXT UNIQUE NOT NULL,
  issued_at TEXT NOT NULL, expires_at TEXT NOT NULL, status TEXT NOT NULL, status_reason TEXT);
CREATE TABLE IF NOT EXISTS nonconformities (
  id INTEGER PRIMARY KEY, certificate_id INTEGER NOT NULL REFERENCES certificates(id),
  description TEXT NOT NULL, due_date TEXT NOT NULL, status TEXT NOT NULL, response TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS appeals (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  application_id INTEGER, certificate_id INTEGER, reason TEXT NOT NULL,
  status TEXT NOT NULL, decision TEXT, created_at TEXT NOT NULL);
`);
try { db.exec('ALTER TABLE events ADD COLUMN step INTEGER'); } catch { /* column exists */ }
const get = (sql, ...p) => db.prepare(sql).get(...p);
const all = (sql, ...p) => db.prepare(sql).all(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);

const now = () => new Date().toISOString();
const seedUser = (name, email, pw, role, company) => {
  if (!get('SELECT id FROM users WHERE email=?', email))
    run('INSERT INTO users (name,email,password_hash,role,company,created_at) VALUES (?,?,?,?,?,?)',
      name, email, bcrypt.hashSync(pw, 10), role, company, now());
};
seedUser('Lion Logo Unit', 'admin@sltb.lk', 'Admin@123', 'admin', 'Sri Lanka Tea Board');
seedUser('Demo Applicant', 'user@example.com', 'User@123', 'user', 'Ceylon Leaf Exports (Pvt) Ltd');

// ───────────────────── Working-day clock (flowchart targets) ─────────────────────
// Cumulative working-day deadline for the stage an application is currently waiting in.
const STAGE_DAYS = {
  standard: { submitted: 5, assessment: 12, report: 15, decision: 20, approved: 22 },
  fast: { submitted: 2, assessment: 7, report: 8, decision: 9, approved: 10 },
};
function addWorkingDays(start, n) {
  const d = new Date(start);
  while (n > 0) { d.setUTCDate(d.getUTCDate() + 1); if (![0, 6].includes(d.getUTCDay())) n--; }
  return d;
}
function decorate(a) {
  const fast = a.fast_track || (a.status === 'submitted' && a.fast_requested);
  const days = (fast ? STAGE_DAYS.fast : STAGE_DAYS.standard)[a.status];
  a.target_days = a.fast_track || a.fast_requested ? 10 : 22;
  a.due_date = days ? addWorkingDays(a.clock_start, days).toISOString() : null;
  a.overdue = !!(a.due_date && new Date(a.due_date) < new Date());
  return a;
}

// ───────────────────── Flowchart steps 1–10 (shown to admin and applicant) ─────────────────────
const STEP_DEFS = [
  [1, 'Application Submission', 'Applicant → Lion Logo Unit'],
  [2, 'Compliance Review', 'Lion Logo Unit'],
  [3, 'Facility Visit', 'Warehouse & GMP Inspection Team'],
  [4, 'Sampling', 'Tea Inspectorate'],
  [5, 'Tasting & Laboratory Check', 'Tea Tasting Panel · Analytical Laboratory'],
  [6, 'Committee Report', 'Lion Logo Unit (Secretariat)'],
  [7, 'Committee Decision', 'Certification Committee'],
  [8, 'Agreement & Certificate', 'Lion Logo Unit / Applicant'],
  [9, 'Surveillance', 'Lion Logo Unit · Tea Inspectorate · Tasting Panel · Laboratory'],
  [10, 'Records & Traceability', 'Lion Logo Unit · Tea Value Chain System'],
];
const STEP_DUE = {
  standard: { 1: 2, 2: 5, 3: 12, 4: 12, 5: 12, 6: 15, 7: 20, 8: 22 },
  fast: { 1: 1, 2: 2, 4: 7, 5: 7, 6: 8, 7: 9, 8: 10 },
};
const KIND_OF = { 3: 'facility', 4: 'sampling', 5: 'tasting' };
// state: done | current | pending | skipped | returned | stopped
function buildSteps(a, assessments, cert) {
  const o = { submitted: 0, returned: 0, assessment: 1, report: 2, decision: 3, approved: 4, rejected: 4, certified: 5 }[a.status];
  const rejected = a.status === 'rejected';
  const table = a.fast_track || a.fast_requested ? STEP_DUE.fast : STEP_DUE.standard;
  return STEP_DEFS.map(([n, title, who]) => {
    let state = 'pending', note = '';
    const ass = assessments.find(x => x.kind === KIND_OF[n]);
    if (n === 1) state = 'done';
    else if (n === 2) { state = o === 0 ? (a.status === 'returned' ? 'returned' : 'current') : 'done'; if (a.status === 'returned') note = `Returned: ${a.return_reason}. Applicant must resubmit.`; }
    else if (n <= 5) {
      if (n === 3 && a.fast_track) { state = 'skipped'; note = 'Fast-track: facility visit not required'; }
      else if (o === 0) state = 'pending';
      else if (ass) { state = 'done'; note = `${ass.result.toUpperCase()}${ass.notes ? ' · ' + ass.notes : ''}`; }
      else state = o === 1 ? 'current' : 'done';
    }
    else if (n === 6) state = o === 2 ? 'current' : o > 2 ? 'done' : 'pending';
    else if (n === 7) { state = o === 3 ? 'current' : o > 3 ? (rejected ? 'stopped' : 'done') : 'pending'; if (rejected) note = `Not approved: ${a.decision_reason}`; }
    else if (rejected) { state = 'skipped'; note = 'Not reached: application not approved'; }
    else if (n === 8) {
      if (a.status === 'approved') { state = 'current'; note = a.agreement_signed ? 'Agreement signed. Certificate being issued.' : 'Waiting for the applicant to sign the agreement and settle the fee.'; }
      else if (cert) { state = 'done'; note = `Certificate ${cert.number}, valid until ${cert.expires_at.slice(0, 10)}`; }
    }
    else if (n === 10 && cert) { state = 'done'; note = 'Registry entry and QR code created'; }
    else if (n === 9 && cert) {
      const open = cert.nonconformities.filter(x => x.status !== 'closed').length;
      if (['suspended', 'cancelled'].includes(cert.status)) { state = 'stopped'; note = `Certificate ${cert.status}${cert.status_reason ? ': ' + cert.status_reason : ''}`; }
      else { state = 'current'; note = open ? `${open} nonconformity(ies) open: corrective action required` : 'Certificate active. Risk-based surveillance applies.'; }
    }
    const days = table[n];
    const done_at = state === 'done' ? get('SELECT created_at FROM events WHERE application_id=? AND step=? ORDER BY id DESC', a.id, n)?.created_at || null : null;
    return { n, title, who, state, note, done_at,
      due: days && state !== 'skipped' ? addWorkingDays(a.clock_start, days).toISOString() : null };
  });
}
const certView = c => {
  const expired = c.status === 'active' && new Date(c.expires_at) < new Date();
  return { ...c, status: expired ? 'expired' : c.status,
    days_left: Math.ceil((new Date(c.expires_at) - new Date()) / 864e5),
    nonconformities: all('SELECT * FROM nonconformities WHERE certificate_id=? ORDER BY id DESC', c.id) };
};
const activeCert = userId => get(`SELECT * FROM certificates WHERE user_id=? AND status='active' AND expires_at>?`, userId, now());
const log = (appId, text, actor, step = null) =>
  run('INSERT INTO events (application_id,text,actor,created_at,step) VALUES (?,?,?,?,?)', appId, text, actor, now(), step);
const setStatus = (id, status, extra = '', ...p) =>
  run(`UPDATE applications SET status=?, updated_at=? ${extra} WHERE id=?`, status, now(), ...p, id);

// ───────────────────────── Middleware ─────────────────────────
const app = express();
app.use(cors());
app.use(express.json());
const upload = multer({ dest: path.join(dir, 'uploads'), limits: { fileSize: 10 * 1024 * 1024 } });
const wrap = fn => (req, res) => { try { fn(req, res); } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); } };
const fail = (res, code, error) => res.status(code).json({ error });

const auth = (req, res, next) => {
  try {
    const t = (req.headers.authorization || '').replace('Bearer ', '');
    req.user = jwt.verify(t, SECRET);
    next();
  } catch { fail(res, 401, 'Please sign in'); }
};
const only = role => (req, res, next) => (req.user.role === role ? next() : fail(res, 403, 'Not allowed for your role'));
const admin = [auth, only('admin')];
const applicant = [auth, only('user')];

function loadApp(req, res) {
  const a = get(`SELECT a.*, u.name AS owner_name, u.company FROM applications a JOIN users u ON u.id=a.user_id WHERE a.id=?`, req.params.id);
  if (!a) { fail(res, 404, 'Application not found'); return null; }
  if (req.user.role === 'user' && a.user_id !== req.user.id) { fail(res, 403, 'Not your application'); return null; }
  return a;
}

// ───────────────────────── Auth ─────────────────────────
const token = u => jwt.sign({ id: u.id, role: u.role, name: u.name }, SECRET, { expiresIn: '8h' });
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, company: u.company, created_at: u.created_at });

app.post('/api/auth/register', wrap((req, res) => {
  const { name, email, password, company } = req.body;
  if (!name || !email || !password || password.length < 8) return fail(res, 400, 'Name, email and a password of 8+ characters are required');
  if (get('SELECT id FROM users WHERE email=?', email.toLowerCase())) return fail(res, 409, 'That email is already registered');
  const r = run('INSERT INTO users (name,email,password_hash,role,company,created_at) VALUES (?,?,?,?,?,?)',
    name, email.toLowerCase(), bcrypt.hashSync(password, 10), 'user', company || '', now()); // public sign-up is always "user"
  const u = get('SELECT * FROM users WHERE id=?', r.lastInsertRowid);
  res.json({ token: token(u), user: publicUser(u) });
}));
app.post('/api/auth/login', wrap((req, res) => {
  const u = get('SELECT * FROM users WHERE email=?', (req.body.email || '').toLowerCase());
  if (!u || !bcrypt.compareSync(req.body.password || '', u.password_hash)) return fail(res, 401, 'Email or password is incorrect');
  res.json({ token: token(u), user: publicUser(u) });
}));
app.get('/api/me', auth, wrap((req, res) => res.json(publicUser(get('SELECT * FROM users WHERE id=?', req.user.id)))));
app.patch('/api/me', auth, wrap((req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return fail(res, 400, 'Name is required');
  run('UPDATE users SET name=?, company=? WHERE id=?', name, String(req.body.company || '').trim(), req.user.id);
  res.json(publicUser(get('SELECT * FROM users WHERE id=?', req.user.id)));
}));

// ───────────────────────── Applications (applicant) ─────────────────────────
const FIELDS = ['brand', 'category', 'facility', 'blend_sheet', 'receipt_no'];
const saveDocs = (appId, files = []) => files.forEach(f =>
  run('INSERT INTO documents (application_id,filename,original,uploaded_at) VALUES (?,?,?,?)', appId, f.filename, f.originalname, now()));

app.get('/api/applications', auth, wrap((req, res) => {
  const where = [], p = [];
  if (req.user.role === 'user') { where.push('a.user_id=?'); p.push(req.user.id); }
  if (req.query.status) { where.push('a.status=?'); p.push(req.query.status); }
  const rows = all(`SELECT a.*, u.name AS owner_name, u.company FROM applications a JOIN users u ON u.id=a.user_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC`, ...p);
  res.json(rows.map(decorate));
}));

app.post('/api/applications', applicant, upload.array('documents', 8), wrap((req, res) => {
  const b = req.body;
  const type = ['standard', 'fast_track', 'renewal'].includes(b.type) ? b.type : 'standard';
  if (FIELDS.some(f => !b[f]?.trim())) return fail(res, 400, 'Brand, category, facility, blend sheet and payment receipt number are required');
  if (type === 'fast_track') {
    if (b.declaration !== 'true') return fail(res, 400, 'Fast-track needs the declaration of no change');
    if (!activeCert(req.user.id)) return fail(res, 400, 'Fast-track is only for holders of a valid certificate');
  }
  let renews = null;
  if (type === 'renewal') {
    const c = get('SELECT * FROM certificates WHERE id=? AND user_id=?', b.renews_certificate_id, req.user.id);
    if (!c) return fail(res, 400, 'Choose the certificate you are renewing');
    if (certView(c).days_left > 90) return fail(res, 400, 'Renewal opens 3 months before expiry');
    renews = c.id;
  }
  const t = now();
  const r = run(`INSERT INTO applications (user_id,type,brand,category,facility,blend_sheet,receipt_no,declaration,fast_requested,renews_certificate_id,status,clock_start,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, req.user.id, type, b.brand, b.category, b.facility, b.blend_sheet, b.receipt_no,
    b.declaration === 'true' ? 1 : 0, type === 'fast_track' ? 1 : 0, renews, 'submitted', t, t, t);
  saveDocs(r.lastInsertRowid, req.files);
  log(r.lastInsertRowid, `Application submitted (${type.replace('_', '-')}). Processing clock started.`, req.user.name, 1);
  res.json({ id: r.lastInsertRowid });
}));

app.get('/api/applications/:id', auth, wrap((req, res) => {
  const a = loadApp(req, res); if (!a) return;
  const assessments = all('SELECT * FROM assessments WHERE application_id=? ORDER BY id', a.id);
  const certRow = get('SELECT * FROM certificates WHERE application_id=?', a.id);
  const cert = certRow && certView(certRow);
  res.json({
    ...decorate(a),
    steps: buildSteps(a, assessments, cert),
    documents: all('SELECT id, original, uploaded_at FROM documents WHERE application_id=?', a.id),
    events: all('SELECT * FROM events WHERE application_id=? ORDER BY id DESC', a.id),
    assessments,
    certificate: cert,
    appeals: all('SELECT * FROM appeals WHERE application_id=? ORDER BY id DESC', a.id),
  });
}));

app.put('/api/applications/:id', applicant, upload.array('documents', 8), wrap((req, res) => {
  const a = loadApp(req, res); if (!a) return;
  if (a.status !== 'returned') return fail(res, 400, 'Only returned applications can be resubmitted');
  if (FIELDS.some(f => !req.body[f]?.trim())) return fail(res, 400, 'All fields are required');
  run(`UPDATE applications SET brand=?,category=?,facility=?,blend_sheet=?,receipt_no=?,return_reason=NULL,clock_start=? WHERE id=?`,
    ...FIELDS.map(f => req.body[f]), now(), a.id);
  setStatus(a.id, 'submitted');
  saveDocs(a.id, req.files);
  log(a.id, 'Application resubmitted. Processing clock restarted.', req.user.name, 1);
  res.json({ ok: true });
}));

app.get('/api/documents/:id', auth, wrap((req, res) => {
  const d = get('SELECT d.*, a.user_id FROM documents d JOIN applications a ON a.id=d.application_id WHERE d.id=?', req.params.id);
  if (!d) return fail(res, 404, 'Document not found');
  if (req.user.role === 'user' && d.user_id !== req.user.id) return fail(res, 403, 'Not your document');
  res.download(path.join(dir, 'uploads', d.filename), d.original);
}));

app.listen(PORT, () => console.log(`Lion Logo API on http://localhost:${PORT}`));