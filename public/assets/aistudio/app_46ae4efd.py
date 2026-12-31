import os
import sqlite3
import secrets
from functools import wraps
from datetime import datetime
from flask import Flask, g, jsonify, render_template, request, session
from werkzeug.security import generate_password_hash, check_password_hash

app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "dev-only-change-this-secret")
app.config["DATABASE"] = os.environ.get("DATABASE_PATH", os.path.join(app.instance_path, "taskflow.db"))
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = os.environ.get("COOKIE_SECURE", "0") == "1"
os.makedirs(app.instance_path, exist_ok=True)

def get_db():
    if "db" not in g:
        os.makedirs(os.path.dirname(os.path.abspath(app.config["DATABASE"])), exist_ok=True)
        g.db = sqlite3.connect(app.config["DATABASE"])
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db

@app.teardown_appcontext
def close_db(_error=None):
    db = g.pop("db", None)
    if db is not None:
        db.close()

def init_db():
    db = get_db()
    db.executescript("""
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
        priority TEXT NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Low','Medium','High')),
        status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','In Progress','Completed')),
        due_date TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status);
    """)
    db.commit()

with app.app_context():
    init_db()

def current_user():
    user_id = session.get("user_id")
    if not user_id:
        return None
    return get_db().execute("SELECT id, name, email FROM users WHERE id = ?", (user_id,)).fetchone()

def login_required(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not current_user():
            return jsonify({"error": "Authentication required"}), 401
        return fn(*args, **kwargs)
    return wrapped

def csrf_valid():
    supplied = request.headers.get("X-CSRF-Token", "")
    expected = session.get("csrf_token", "")
    return bool(expected and secrets.compare_digest(supplied, expected))

def require_csrf():
    if not csrf_valid():
        return jsonify({"error": "Invalid or missing CSRF token. Refresh the page and try again."}), 403
    return None

def task_dict(row):
    return {key: row[key] for key in ("id", "title", "description", "priority", "status", "due_date", "created_at", "updated_at")}

@app.get("/")
def home():
    if "csrf_token" not in session:
        session["csrf_token"] = secrets.token_urlsafe(32)
    return render_template("index.html", csrf_token=session["csrf_token"])

@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "service": "TaskFlow API"})

@app.get("/api/me")
def me():
    user = current_user()
    return jsonify({"authenticated": bool(user), "user": dict(user) if user else None, "csrf_token": session.setdefault("csrf_token", secrets.token_urlsafe(32))})

@app.post("/api/register")
def register():
    csrf_error = require_csrf()
    if csrf_error: return csrf_error
    data = request.get_json(silent=True) or {}
    name, email, password = (str(data.get(k, "")).strip() for k in ("name", "email", "password"))
    if not name or len(name) > 80 or not email or "@" not in email or len(email) > 160:
        return jsonify({"error": "Enter a valid name and email address."}), 400
    if len(password) < 8:
        return jsonify({"error": "Password must contain at least 8 characters."}), 400
    db = get_db()
    try:
        cur = db.execute("INSERT INTO users(name,email,password_hash,created_at) VALUES(?,?,?,?)",
                         (name, email.lower(), generate_password_hash(password), datetime.utcnow().isoformat()))
        db.commit()
    except sqlite3.IntegrityError:
        return jsonify({"error": "An account with this email already exists."}), 409
    session.clear()
    session["user_id"] = cur.lastrowid
    session["csrf_token"] = secrets.token_urlsafe(32)
    return jsonify({"message": "Account created successfully.", "user": dict(current_user()), "csrf_token": session["csrf_token"]}), 201

@app.post("/api/login")
def login():
    csrf_error = require_csrf()
    if csrf_error: return csrf_error
    data = request.get_json(silent=True) or {}
    email, password = str(data.get("email", "")).strip().lower(), str(data.get("password", ""))
    user = get_db().execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify({"error": "Incorrect email or password."}), 401
    session.clear()
    session["user_id"] = user["id"]
    session["csrf_token"] = secrets.token_urlsafe(32)
    return jsonify({"message": "Login successful.", "user": {"id": user["id"], "name": user["name"], "email": user["email"]}, "csrf_token": session["csrf_token"]})

@app.post("/api/logout")
@login_required
def logout():
    csrf_error = require_csrf()
    if csrf_error: return csrf_error
    session.clear()
    session["csrf_token"] = secrets.token_urlsafe(32)
    return jsonify({"message": "Logged out.", "csrf_token": session["csrf_token"]})

@app.get("/api/tasks")
@login_required
def list_tasks():
    user = current_user()
    rows = get_db().execute("SELECT * FROM tasks WHERE user_id=? ORDER BY CASE priority WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END, created_at DESC", (user["id"],)).fetchall()
    return jsonify({"tasks": [task_dict(r) for r in rows]})

@app.post("/api/tasks")
@login_required
def create_task():
    csrf_error = require_csrf()
    if csrf_error: return csrf_error
    data = request.get_json(silent=True) or {}
    title = str(data.get("title", "")).strip()
    description = str(data.get("description", "")).strip()
    priority = data.get("priority", "Medium")
    due_date = data.get("due_date") or None
    if not title or len(title) > 120:
        return jsonify({"error": "Task title is required (maximum 120 characters)."}), 400
    if priority not in ("Low", "Medium", "High"):
        return jsonify({"error": "Invalid priority."}), 400
    if due_date:
        try: datetime.strptime(due_date, "%Y-%m-%d")
        except ValueError: return jsonify({"error": "Due date must use YYYY-MM-DD format."}), 400
    now = datetime.utcnow().isoformat()
    db = get_db()
    cur = db.execute("INSERT INTO tasks(user_id,title,description,priority,due_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                     (current_user()["id"], title, description, priority, due_date, now, now))
    db.commit()
    row = db.execute("SELECT * FROM tasks WHERE id=?", (cur.lastrowid,)).fetchone()
    return jsonify({"message": "Task created.", "task": task_dict(row)}), 201

@app.patch("/api/tasks/<int:task_id>")
@login_required
def update_task(task_id):
    csrf_error = require_csrf()
    if csrf_error: return csrf_error
    data = request.get_json(silent=True) or {}
    allowed = {"title", "description", "priority", "status", "due_date"}
    if not data or set(data) - allowed:
        return jsonify({"error": "Provide valid task fields to update."}), 400
    db = get_db()
    row = db.execute("SELECT * FROM tasks WHERE id=? AND user_id=?", (task_id, current_user()["id"])).fetchone()
    if not row: return jsonify({"error": "Task not found."}), 404
    values = {k: data.get(k, row[k]) for k in allowed}
    values["title"] = str(values["title"]).strip()
    values["description"] = str(values["description"]).strip()
    if not values["title"] or len(values["title"]) > 120: return jsonify({"error": "Task title is required (maximum 120 characters)."}), 400
    if values["priority"] not in ("Low", "Medium", "High") or values["status"] not in ("Pending", "In Progress", "Completed"):
        return jsonify({"error": "Invalid priority or status."}), 400
    if values["due_date"]:
        try: datetime.strptime(values["due_date"], "%Y-%m-%d")
        except (ValueError, TypeError): return jsonify({"error": "Due date must use YYYY-MM-DD format."}), 400
    db.execute("UPDATE tasks SET title=?,description=?,priority=?,status=?,due_date=?,updated_at=? WHERE id=? AND user_id=?",
               (values["title"], values["description"], values["priority"], values["status"], values["due_date"] or None, datetime.utcnow().isoformat(), task_id, current_user()["id"]))
    db.commit()
    updated = db.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
    return jsonify({"message": "Task updated.", "task": task_dict(updated)})

@app.delete("/api/tasks/<int:task_id>")
@login_required
def delete_task(task_id):
    csrf_error = require_csrf()
    if csrf_error: return csrf_error
    cur = get_db().execute("DELETE FROM tasks WHERE id=? AND user_id=?", (task_id, current_user()["id"]))
    get_db().commit()
    if cur.rowcount == 0: return jsonify({"error": "Task not found."}), 404
    return jsonify({"message": "Task deleted."})

@app.get("/api/stats")
@login_required
def stats():
    row = get_db().execute("""SELECT COUNT(*) total,
        SUM(CASE WHEN status='Pending' THEN 1 ELSE 0 END) pending,
        SUM(CASE WHEN status='In Progress' THEN 1 ELSE 0 END) in_progress,
        SUM(CASE WHEN status='Completed' THEN 1 ELSE 0 END) completed
        FROM tasks WHERE user_id=?""", (current_user()["id"],)).fetchone()
    return jsonify({k: (row[k] or 0) for k in ("total", "pending", "in_progress", "completed")})

@app.errorhandler(404)
def not_found(_error):
    if request.path.startswith("/api/"): return jsonify({"error": "Endpoint not found."}), 404
    return "Page not found", 404

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), debug=False)
