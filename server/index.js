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
