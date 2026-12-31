# TaskFlow — Full-Stack Task Management App

TaskFlow is a responsive full-stack web application that lets users create an account, sign in, and manage personal tasks.

## Features
- User registration, login and logout
- Secure password hashing with Werkzeug
- SQLite database with separate users and tasks tables
- Session-based authentication and CSRF protection for state-changing requests
- REST API endpoints returning JSON
- Create, view, edit, complete and delete tasks
- Task priority, status, due date, search and status filter
- Dashboard statistics
- Responsive rounded-card interface
- User-scoped task access: users can only access their own tasks

## Technology
- Frontend: HTML5, CSS3, JavaScript (Fetch API)
- Backend: Python, Flask
- Database: SQLite
- Deployment: Gunicorn / Render

## Run locally
Requires Python 3.10 or newer.

```bash
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
source .venv/bin/activate

pip install -r requirements.txt
python app.py
```

Open `http://127.0.0.1:5000`.

## REST API
All successful responses are JSON. Authenticated endpoints use the session cookie.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | API health check |
| GET | `/api/me` | Current session |
| POST | `/api/register` | Create account |
| POST | `/api/login` | Sign in |
| POST | `/api/logout` | Sign out |
| GET | `/api/tasks` | List current user's tasks |
| POST | `/api/tasks` | Create a task |
| PATCH | `/api/tasks/<id>` | Update a task |
| DELETE | `/api/tasks/<id>` | Delete a task |
| GET | `/api/stats` | Current user's task statistics |

For POST/PATCH/DELETE requests, send JSON and the `X-CSRF-Token` header. The token is provided in the page as `window.TASKFLOW_CSRF` and returned by `/api/me` and authentication endpoints.

### Example task JSON
```json
{
  "title": "Complete project documentation",
  "description": "Review the README and API endpoints",
  "priority": "High",
  "due_date": "2027-01-10"
}
```

Valid priorities: `Low`, `Medium`, `High`.
Valid statuses: `Pending`, `In Progress`, `Completed`.

## Deploy on Render
1. Push this project to a GitHub repository.
2. In Render, create a new **Blueprint** and connect the repository containing `render.yaml`.
3. Review and deploy the service. The blueprint configures Gunicorn, a generated secret key and a persistent disk for SQLite.
4. After deployment, open the Render URL and test registration, login and task operations.
5. Copy the live Render URL and GitHub repository URL into your assignment submission.

## Important
- The default secret key is for local development only. Set a strong `SECRET_KEY` in production (the Render blueprint generates one).
- SQLite data is persistent on Render only when the configured persistent disk is mounted.
- This project is an educational starter application. For a public production service, add email verification, password reset, rate limiting, monitoring, backups and a managed database.
