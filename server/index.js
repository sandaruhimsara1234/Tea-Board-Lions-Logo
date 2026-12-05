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
`);
