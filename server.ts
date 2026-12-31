import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_COOKIE_NAME = 'taskflow_sid';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const SESSION_MAX_AGE_SEC = Math.floor(SESSION_TTL_MS / 1000);

const VALID_PRIORITIES = new Set(['Low', 'Medium', 'High']);
const VALID_STATUSES = new Set(['Pending', 'In Progress', 'Completed']);
const ALLOWED_TASK_PATCH_KEYS = new Set(['title', 'description', 'priority', 'status', 'due_date']);

// Database setup (confined to instance/ directory by default)
const instanceDir = path.resolve(__dirname, 'instance');
fs.mkdirSync(instanceDir, { recursive: true });
const configuredDbPath = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(instanceDir, 'taskflow.db');
fs.mkdirSync(path.dirname(configuredDbPath), { recursive: true });

const db = new DatabaseSync(configuredDbPath);
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Low', 'Medium', 'High')),
    status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'In Progress', 'Completed')),
    due_date TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status);

  CREATE TABLE IF NOT EXISTS sessions (
    sid_hash TEXT PRIMARY KEY,
    user_id INTEGER,
    csrf_token TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
  );
`);

interface UserRow {
  id: number;
  name: string;
  email: string;
  password_hash?: string;
}

interface TaskRow {
  id: number;
  user_id: number;
  title: string;
  description: string;
  priority: 'Low' | 'Medium' | 'High';
  status: 'Pending' | 'In Progress' | 'Completed';
  due_date: string | null;
  created_at: string;
  updated_at: string;
}

interface SessionRow {
  sid_hash: string;
  user_id: number | null;
  csrf_token: string;
  created_at: string;
  expires_at: string;
}

interface AuthSession {
  sidHash: string;
  userId: number | null;
  csrfToken: string;
}

declare global {
  namespace Express {
    interface Request {
      taskflowSession?: AuthSession;
      currentUser?: { id: number; name: string; email: string } | null;
    }
  }
}

// Prepared statements (all parameterized)
const stmts = {
  pruneExpiredSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
  getSession: db.prepare('SELECT sid_hash, user_id, csrf_token, created_at, expires_at FROM sessions WHERE sid_hash = ?'),
  insertSession: db.prepare(
    'INSERT INTO sessions (sid_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  ),
  deleteSession: db.prepare('DELETE FROM sessions WHERE sid_hash = ?'),
  getUserById: db.prepare('SELECT id, name, email FROM users WHERE id = ?'),
  getUserByEmail: db.prepare('SELECT id, name, email, password_hash FROM users WHERE email = ?'),
  insertUser: db.prepare(
    'INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)'
  ),
  listTasks: db.prepare(`
    SELECT id, user_id, title, description, priority, status, due_date, created_at, updated_at
    FROM tasks
    WHERE user_id = ?
    ORDER BY
      CASE priority WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END,
      created_at DESC
  `),
  getTaskByIdAndUser: db.prepare(
    'SELECT id, user_id, title, description, priority, status, due_date, created_at, updated_at FROM tasks WHERE id = ? AND user_id = ?'
  ),
  insertTask: db.prepare(
    'INSERT INTO tasks (user_id, title, description, priority, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ),
  updateTask: db.prepare(
    'UPDATE tasks SET title = ?, description = ?, priority = ?, status = ?, due_date = ?, updated_at = ? WHERE id = ? AND user_id = ?'
  ),
  deleteTask: db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?'),
  getStats: db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress,
      SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed
    FROM tasks
    WHERE user_id = ?
  `),
};

function hashSessionId(rawSid: string): string {
  return crypto.createHash('sha256').update(rawSid).digest('hex');
}

function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      return resolve(false);
    }
    const [, salt, hexKey] = parts;
    const expectedBuffer = Buffer.from(hexKey, 'hex');
    crypto.scrypt(password, salt, expectedBuffer.length, (err, derivedKey) => {
      if (err) return reject(err);
      if (derivedKey.length !== expectedBuffer.length) return resolve(false);
      resolve(crypto.timingSafeEqual(derivedKey, expectedBuffer));
    });
  });
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

function setSessionCookie(_req: Request, res: Response, rawSid: string): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawSid)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=None',
    'Secure',
    'Partitioned',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function createSession(req: Request, res: Response, userId: number | null): AuthSession {
  const rawSid = crypto.randomBytes(32).toString('base64url');
  const sidHash = hashSessionId(rawSid);
  const csrfToken = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

  stmts.insertSession.run(sidHash, userId, csrfToken, now.toISOString(), expiresAt.toISOString());
  setSessionCookie(req, res, rawSid);

  return { sidHash, userId, csrfToken };
}

function rotateSession(req: Request, res: Response, oldSidHash: string | undefined, userId: number | null): AuthSession {
  if (oldSidHash) {
    stmts.deleteSession.run(oldSidHash);
  }
  const session = createSession(req, res, userId);
  req.taskflowSession = session;
  return session;
}

function loadSession(req: Request, res: Response, next: NextFunction): void {
  const nowIso = new Date().toISOString();
  stmts.pruneExpiredSessions.run(nowIso);

  const cookies = parseCookies(req.headers.cookie);
  const rawSid = cookies[SESSION_COOKIE_NAME];
  let activeSession: AuthSession | null = null;

  if (rawSid) {
    const sidHash = hashSessionId(rawSid);
    const row = stmts.getSession.get(sidHash) as SessionRow | undefined;
    if (row && row.expires_at > nowIso) {
      activeSession = {
        sidHash: row.sid_hash,
        userId: row.user_id,
        csrfToken: row.csrf_token,
      };
    }
  }

  if (!activeSession) {
    // Only mint a cookie on GET /api/me or page loads to avoid unnecessary writes
    req.taskflowSession = undefined;
    req.currentUser = null;
    return next();
  }

  req.taskflowSession = activeSession;
  if (activeSession.userId !== null) {
    const user = stmts.getUserById.get(activeSession.userId) as UserRow | undefined;
    req.currentUser = user ? { id: user.id, name: user.name, email: user.email } : null;
  } else {
    req.currentUser = null;
  }
  next();
}

function isOriginAllowed(req: Request): boolean {
  const origin = req.header('origin');
  if (!origin) return true;
  const host = (req.header('x-forwarded-host') || req.header('host') || '').split(',')[0].trim();
  if (!host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (!isOriginAllowed(req)) {
    res.status(403).json({ error: 'Cross-origin request rejected.' });
    return;
  }
  const supplied = req.header('x-csrf-token') || '';
  const expected = req.taskflowSession?.csrfToken || '';
  if (!expected || !supplied || !safeEqual(supplied, expected)) {
    res.status(403).json({ error: 'Invalid or missing CSRF token. Refresh the page and try again.' });
    return;
  }
  next();
}

function loginRequired(req: Request, res: Response, next: NextFunction): void {
  if (!req.currentUser) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function formatTask(row: TaskRow) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    priority: row.priority,
    status: row.status,
    due_date: row.due_date,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function isSqliteUniqueError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.message.includes('UNIQUE constraint failed');
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use(loadSession);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'TaskFlow API' });
  });

  // Current session & CSRF bootstrap
  app.get('/api/me', (req, res) => {
    const session = req.taskflowSession ?? createSession(req, res, null);
    res.json({
      authenticated: Boolean(req.currentUser),
      user: req.currentUser ?? null,
      csrf_token: session.csrfToken,
    });
  });

  // Register
  app.post('/api/register', requireCsrf, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');

    if (!name || name.length > 80 || !email || !email.includes('@') || email.length > 160) {
      res.status(400).json({ error: 'Enter a valid name and email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must contain at least 8 characters.' });
      return;
    }
    if (password.length > 256) {
      res.status(400).json({ error: 'Password is too long.' });
      return;
    }

    try {
      const passwordHash = await hashPassword(password);
      const result = stmts.insertUser.run(name, email, passwordHash, new Date().toISOString());
      const newUserId = Number(result.lastInsertRowid);
      const newSession = rotateSession(req, res, req.taskflowSession?.sidHash, newUserId);
      const user = stmts.getUserById.get(newUserId) as unknown as UserRow;

      res.status(201).json({
        message: 'Account created successfully.',
        user: { id: user.id, name: user.name, email: user.email },
        csrf_token: newSession.csrfToken,
      });
    } catch (err) {
      if (isSqliteUniqueError(err)) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      console.error('Register error:', err);
      res.status(500).json({ error: 'Unable to create account right now.' });
    }
  });

  // Login
  app.post('/api/login', requireCsrf, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');

    if (!email || !password) {
      res.status(401).json({ error: 'Incorrect email or password.' });
      return;
    }

    try {
      const user = stmts.getUserByEmail.get(email) as UserRow | undefined;
      if (!user || !user.password_hash || !(await verifyPassword(password, user.password_hash))) {
        res.status(401).json({ error: 'Incorrect email or password.' });
        return;
      }

      const newSession = rotateSession(req, res, req.taskflowSession?.sidHash, user.id);
      res.json({
        message: 'Login successful.',
        user: { id: user.id, name: user.name, email: user.email },
        csrf_token: newSession.csrfToken,
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  // Logout
  app.post('/api/logout', loginRequired, requireCsrf, (req, res) => {
    const newSession = rotateSession(req, res, req.taskflowSession?.sidHash, null);
    res.json({ message: 'Logged out.', csrf_token: newSession.csrfToken });
  });

  // List tasks
  app.get('/api/tasks', loginRequired, (req, res) => {
    const rows = stmts.listTasks.all(req.currentUser!.id) as unknown as TaskRow[];
    res.json({ tasks: rows.map(formatTask) });
  });

  // Create task
  app.post('/api/tasks', loginRequired, requireCsrf, (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const title = String(body.title ?? '').trim();
    const description = String(body.description ?? '').trim();
    const priority = String(body.priority ?? 'Medium');
    const rawDue = body.due_date;
    const dueDate = rawDue === undefined || rawDue === null || rawDue === '' ? null : String(rawDue);

    if (!title || title.length > 120) {
      res.status(400).json({ error: 'Task title is required (maximum 120 characters).' });
      return;
    }
    if (description.length > 2000) {
      res.status(400).json({ error: 'Description is too long (maximum 2000 characters).' });
      return;
    }
    if (!VALID_PRIORITIES.has(priority)) {
      res.status(400).json({ error: 'Invalid priority.' });
      return;
    }
    if (dueDate !== null && !isValidDateString(dueDate)) {
      res.status(400).json({ error: 'Due date must use YYYY-MM-DD format.' });
      return;
    }

    const now = new Date().toISOString();
    const result = stmts.insertTask.run(
      req.currentUser!.id,
      title,
      description,
      priority,
      dueDate,
      now,
      now
    );
    const created = stmts.getTaskByIdAndUser.get(
      Number(result.lastInsertRowid),
      req.currentUser!.id
    ) as unknown as TaskRow;

    res.status(201).json({ message: 'Task created.', task: formatTask(created) });
  });

  // Update task
  app.patch('/api/tasks/:id', loginRequired, requireCsrf, (req, res) => {
    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId) || taskId <= 0) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
    const keys = body ? Object.keys(body) : [];
    if (!body || keys.length === 0 || keys.some((k) => !ALLOWED_TASK_PATCH_KEYS.has(k))) {
      res.status(400).json({ error: 'Provide valid task fields to update.' });
      return;
    }

    const existing = stmts.getTaskByIdAndUser.get(taskId, req.currentUser!.id) as unknown as TaskRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const title = body.title !== undefined ? String(body.title).trim() : existing.title;
    const description =
      body.description !== undefined ? String(body.description ?? '').trim() : existing.description;
    const priority = body.priority !== undefined ? String(body.priority) : existing.priority;
    const status = body.status !== undefined ? String(body.status) : existing.status;
    const rawDue = body.due_date !== undefined ? body.due_date : existing.due_date;
    const dueDate = rawDue === undefined || rawDue === null || rawDue === '' ? null : String(rawDue);

    if (!title || title.length > 120) {
      res.status(400).json({ error: 'Task title is required (maximum 120 characters).' });
      return;
    }
    if (description.length > 2000) {
      res.status(400).json({ error: 'Description is too long (maximum 2000 characters).' });
      return;
    }
    if (!VALID_PRIORITIES.has(priority) || !VALID_STATUSES.has(status)) {
      res.status(400).json({ error: 'Invalid priority or status.' });
      return;
    }
    if (dueDate !== null && !isValidDateString(dueDate)) {
      res.status(400).json({ error: 'Due date must use YYYY-MM-DD format.' });
      return;
    }

    stmts.updateTask.run(
      title,
      description,
      priority,
      status,
      dueDate,
      new Date().toISOString(),
      taskId,
      req.currentUser!.id
    );
    const updated = stmts.getTaskByIdAndUser.get(taskId, req.currentUser!.id) as unknown as TaskRow;
    res.json({ message: 'Task updated.', task: formatTask(updated) });
  });

  // Delete task
  app.delete('/api/tasks/:id', loginRequired, requireCsrf, (req, res) => {
    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId) || taskId <= 0) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const result = stmts.deleteTask.run(taskId, req.currentUser!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ message: 'Task deleted.' });
  });

  // Dashboard statistics
  app.get('/api/stats', loginRequired, (req, res) => {
    const row = stmts.getStats.get(req.currentUser!.id) as {
      total: number | null;
      pending: number | null;
      in_progress: number | null;
      completed: number | null;
    };
    res.json({
      total: row.total ?? 0,
      pending: row.pending ?? 0,
      in_progress: row.in_progress ?? 0,
      completed: row.completed ?? 0,
    });
  });

  // Unknown API route handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint not found.' });
  });

  // Body parser & unexpected error handler for API
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      if (err instanceof SyntaxError && 'status' in err) {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }
      console.error('API error:', err);
      res.status(500).json({ error: 'Something went wrong.' });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TaskFlow running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TaskFlow server:', err);
  process.exit(1);
});
