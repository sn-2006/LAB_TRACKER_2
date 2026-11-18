# Lab Monitor Pro

A centralized real-time lab monitoring system for educational computer labs.

Lab Monitor Pro allows teachers to:
- Schedule lab sessions
- Monitor student terminal activity live
- Track file creation/modification
- View attendance
- Access historical lab records
- Analyze student participation across labs

Students simply run a shell script to join the active lab session.

---

# Features

## Teacher Features
- Teacher authentication login
- Start immediate lab sessions
- Schedule future sessions
- Stop sessions remotely
- View active students live
- Monitor terminal commands in real time
- Monitor file activity in real time
- Attendance tracking
- Historical lab archive
- Student-wise activity history
- Present/Absent tracking
- Search registered students
- View previous labs and logs

## Student Features
- Simple shell-based login
- Automatic terminal command tracking
- Automatic file monitoring
- Automatic session termination
- No database installation required
- Works through backend APIs only

---

# System Architecture

```text
┌─────────────────────────────────────────────┐
│                Teacher System               │
│                                             │
│  React Frontend (Dashboard UI)              │
│          │                                  │
│          ▼                                  │
│   Node.js + Express Backend                 │
│          │                                  │
│          ▼                                  │
│      PostgreSQL Database                    │
└─────────────────────────────────────────────┘
                 ▲
                 │ HTTP APIs
                 ▼
┌─────────────────────────────────────────────┐
│             Student Machines                │
│                                             │
│  start_lab.sh                               │
│  track_files.sh                             │
│                                             │
│  Uses curl to communicate with backend      │
└─────────────────────────────────────────────┘
```

---

# Technologies Used

## Frontend
- React.js
- Vite
- CSS3

## Backend
- Node.js
- Express.js
- JWT Authentication
- bcryptjs

## Database
- PostgreSQL

## Shell Scripting
- Bash
- curl

---

# Database Tables

## teachers
Stores teacher authentication details.

## students
Stores registered student information.

## active_lab_sessions
Stores scheduled and active lab sessions.

## student_lab_sessions
Stores individual student session entries.

## command_logs
Stores terminal command history.

## file_logs
Stores file modification history.

## attendance_records
Stores present/absent records.

## lab_history
Stores completed lab archives.

---

# Authentication

Teachers authenticate using:
- login_id
- password

JWT tokens are used for:
- protected routes
- secure dashboard access

---

# Real-Time Monitoring

During active sessions:
- Terminal commands are streamed live
- File changes are tracked live
- Connected students appear instantly
- Teacher dashboard updates every 5 seconds

---

# Historical Archive

After a session ends:
- Attendance is permanently stored
- Commands are archived
- File logs are archived
- Student participation is recorded
- Teachers can access previous labs anytime

---

# Attendance Logic

## Present
A student is marked present if:
- they joined during the active lab session

## Absent
A student is marked absent if:
- they are registered
- but never joined the session

---

# Student Workflow

## Step 1
Student runs:

```bash
./scripts/start_lab.sh
```

## Step 2
Script:
- detects OS username using `whoami`
- contacts backend API
- validates active session
- creates student session

## Step 3
Monitoring begins:
- command tracking
- file tracking
- session polling

## Step 4
When session ends:
- terminal closes automatically

---

# Teacher Workflow

## Start Session
Teacher can:
- start immediately
- schedule future session

## Monitor
Teacher can:
- see active students
- inspect terminal activity
- inspect file activity

## View History
Teacher can:
- browse old labs
- open student history
- check attendance records

---

# API Endpoints

## Authentication

### POST `/api/login`
Teacher login.

### GET `/api/me`
Validate JWT token.

---

## Lab Management

### POST `/api/start-lab`
Start or schedule a lab.

### POST `/api/end-lab`
End current lab.

### GET `/api/current-lab`
Get active lab session.

### GET `/api/next-lab`
Get upcoming scheduled session.

---

## Student Sessions

### POST `/api/start-session`
Start student session.

### POST `/api/end-session`
End student session.

---

## Activity Logging

### POST `/api/log-command`
Store terminal commands.

### POST `/api/log-file`
Store file activity.

---

## Monitoring

### GET `/api/active-sessions`
Get active student monitoring data.

### GET `/api/attendance`
Get attendance data.

---

## Historical APIs

### GET `/api/lab-history`
Get all previous labs.

### GET `/api/lab-history/:id`
Get detailed lab archive.

### GET `/api/students`
Get registered students.

### GET `/api/student/:usn/history`
Get student-wise lab history.

---

# Installation

## 1. Clone Repository

```bash
git clone <repository-url>
cd Lab_tr2
```

---

## 2. Install Backend Dependencies

```bash
cd backend
npm install
```

---

## 3. Install Frontend Dependencies

```bash
cd frontend
npm install
```

---

# PostgreSQL Setup

Create database:

```sql
CREATE DATABASE lab_tracker;
```

Run schema (tables only):

```bash
psql -d lab_tracker -f db/schema.sql
```

Load seed data, choosing one of:

```bash
# fictional demo data (versioned); change the placeholder teacher password first
psql -d lab_tracker -f db/seeds/dev_seed.example.sql

# OR your own local seed (db/seeds/dev_seed.local.sql is ignored by Git and never committed)
psql -d lab_tracker -f db/seeds/dev_seed.local.sql
```

---

# Run Backend

`backend/.env` must define `JWT_SECRET` (a random string of at least 32 characters). The backend refuses to start without it.
Generate one with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

```bash
cd backend
node server.js
```

Run the backend tests (no database needed; 52 golden-master API cases plus domain unit tests):

```bash
cd backend
npm test
```

Backend runs on:

```text
http://localhost:3001
```

---

# Run Frontend

```bash
cd frontend
npm run dev
```

Frontend runs on:

```text
http://localhost:5173
```

---

# Student Configuration

Edit:

```bash
scripts/config.sh
```

Set:

```bash
BACKEND_URL="http://<teacher-ip>:3001"
```

---

# Teacher Login Example

With the example seed (`db/seeds/dev_seed.example.sql`):

```text
Login ID: teacher.demo
Password: the value you set in place of the CHANGE_ME_BEFORE_USE placeholder
```

---

# ER Diagram Concepts

Relationships used:
- One-to-Many
- Total Participation
- Partial Participation
- Foreign Key Constraints

Entities:
- Teachers
- Students
- Lab Sessions
- Student Sessions
- Attendance
- Commands
- File Logs

---

# Security Features

- JWT authentication
- Protected teacher APIs
- No direct DB access from student systems
- Backend-only database operations

---

# Future Enhancements

- Multi-teacher deployment
- Cloud hosting
- WebSocket live updates
- Screen monitoring
- Code plagiarism detection
- AI-based lab analytics
- Role-based admin panel

---

# Project Purpose

Designed for:
- Computer labs
- Programming labs
- University monitoring systems
- Educational institutions

---

# Authors

Lab Monitor Pro Development Team

---

# License

Educational / Academic Use Only
