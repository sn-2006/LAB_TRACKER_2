## Phase 9 pending golden-master changes (default set) vs approved golden

Changed: 12 · added: 3 · removed: 0 · unchanged: 45

### start-lab now

**request**: before


```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 60
  }
}
```

after

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 60,
    "lab_id": 1,
    "subject_id": 2
  }
}
```

**body**: before

```json
{
  "message": "Lab session started",
  "session": {
    "lab_session_id": 5,
    "lab_id": 1,
    "start_time": "2020-01-01T10:00:00.000Z",
    "end_time": "2020-01-01T11:00:00.000Z",
    "is_active": true
  },
  "status": "active"
}
```

after

```json
{
  "message": "Lab session started",
  "session": {
    "lab_session_id": 5,
    "lab_id": 1,
    "start_time": "2020-01-01T10:00:00.000Z",
    "end_time": "2020-01-01T11:00:00.000Z",
    "is_active": true,
    "subject_id": 2
  },
  "status": "active"
}
```

**queries**: before

```json
[
  {
    "text": "SELECT pg_advisory_xact_lock($1)",
    "params": [
      74001235
    ]
  },
  {
    "text": "SELECT lab_session_id FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND start_time < COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL AND end_time > COALESCE($2::TIMESTAMPTZ, NOW()) LIMIT 1;",
    "params": [
      "60 minutes",
      null
    ]
  },
  {
    "text": "INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active, created_by) VALUES (1, COALESCE($2::TIMESTAMPTZ, NOW()), COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL, TRUE, $3) RETURNING *;",
    "params": [
      "60 minutes",
      null,
      1
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT l.lab_id, l.lab_name, l.department, l.location, l.in_service, a.assistant_id, a.name AS assistant_name, a.login_id AS assistant_login_id FROM lab_sessions l LEFT JOIN lab_assistants a ON a.lab_id = l.lab_id AND a.is_active = TRUE WHERE l.lab_id = $1;",
    "params": [
      1
    ]
  },
  {
    "text": "SELECT s.subject_id, s.subject_code, s.subject_name, s.is_active FROM subjects s WHERE s.subject_id = $1;",
    "params": [
      2
    ]
  },
  {
    "text": "SELECT pg_advisory_xact_lock($1)",
    "params": [
      74001235
    ]
  },
  {
    "text": "SELECT lab_session_id, (lab_id = $3) AS same_lab FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND (lab_id = $3 OR created_by = $4) AND start_time < COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL AND end_time > COALESCE($2::TIMESTAMPTZ, NOW()) ORDER BY (lab_id = $3) DESC LIMIT 1;",
    "params": [
      "60 minutes",
      null,
      1,
      1
    ]
  },
  {
    "text": "INSERT INTO active_lab_sessions (lab_id, subject_id, start_time, end_time, is_active, created_by) VALUES ($4, $5, COALESCE($2::TIMESTAMPTZ, NOW()), COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL, TRUE, $3) RETURNING *;",
    "params": [
      "60 minutes",
      null,
      1,
      1,
      2
    ]
  }
]
```

**console**: before

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"lab.start\",\"teacher_id\":1,\"lab_session_id\":5,\"status\":\"active\",\"correlation_id\":\"<UUID>\"}"
  ]
]
```

after

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"lab.start\",\"teacher_id\":1,\"lab_session_id\":5,\"lab_id\":1,\"subject_id\":2,\"status\":\"active\",\"correlation_id\":\"<UUID>\"}"
  ]
]
```

### start-lab scheduled

**request**: before

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 30,
    "scheduled_start": "2099-01-01T10:00:00.000Z"
  }
}
```

after

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 30,
    "scheduled_start": "2099-01-01T10:00:00.000Z",
    "lab_id": 1,
    "subject_id": 2
  }
}
```

**body**: before

```json
{
  "message": "Lab session scheduled",
  "session": {
    "lab_session_id": 6,
    "lab_id": 1,
    "start_time": "2099-01-01T10:00:00.000Z",
    "end_time": "2099-01-01T10:30:00.000Z",
    "is_active": true
  },
  "status": "scheduled"
}
```

after

```json
{
  "message": "Lab session scheduled",
  "session": {
    "lab_session_id": 6,
    "lab_id": 1,
    "start_time": "2099-01-01T10:00:00.000Z",
    "end_time": "2099-01-01T10:30:00.000Z",
    "is_active": true,
    "subject_id": 2
  },
  "status": "scheduled"
}
```

**queries**: before

```json
[
  {
    "text": "SELECT pg_advisory_xact_lock($1)",
    "params": [
      74001235
    ]
  },
  {
    "text": "SELECT lab_session_id FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND start_time < COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL AND end_time > COALESCE($2::TIMESTAMPTZ, NOW()) LIMIT 1;",
    "params": [
      "30 minutes",
      "2099-01-01T10:00:00.000Z"
    ]
  },
  {
    "text": "INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active, created_by) VALUES (1, COALESCE($2::TIMESTAMPTZ, NOW()), COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL, TRUE, $3) RETURNING *;",
    "params": [
      "30 minutes",
      "2099-01-01T10:00:00.000Z",
      1
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT l.lab_id, l.lab_name, l.department, l.location, l.in_service, a.assistant_id, a.name AS assistant_name, a.login_id AS assistant_login_id FROM lab_sessions l LEFT JOIN lab_assistants a ON a.lab_id = l.lab_id AND a.is_active = TRUE WHERE l.lab_id = $1;",
    "params": [
      1
    ]
  },
  {
    "text": "SELECT s.subject_id, s.subject_code, s.subject_name, s.is_active FROM subjects s WHERE s.subject_id = $1;",
    "params": [
      2
    ]
  },
  {
    "text": "SELECT pg_advisory_xact_lock($1)",
    "params": [
      74001235
    ]
  },
  {
    "text": "SELECT lab_session_id, (lab_id = $3) AS same_lab FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND (lab_id = $3 OR created_by = $4) AND start_time < COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL AND end_time > COALESCE($2::TIMESTAMPTZ, NOW()) ORDER BY (lab_id = $3) DESC LIMIT 1;",
    "params": [
      "30 minutes",
      "2099-01-01T10:00:00.000Z",
      1,
      1
    ]
  },
  {
    "text": "INSERT INTO active_lab_sessions (lab_id, subject_id, start_time, end_time, is_active, created_by) VALUES ($4, $5, COALESCE($2::TIMESTAMPTZ, NOW()), COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL, TRUE, $3) RETURNING *;",
    "params": [
      "30 minutes",
      "2099-01-01T10:00:00.000Z",
      1,
      1,
      2
    ]
  }
]
```

**console**: before

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"lab.start\",\"teacher_id\":1,\"lab_session_id\":6,\"status\":\"scheduled\",\"correlation_id\":\"<UUID>\"}"
  ]
]
```

after

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"lab.start\",\"teacher_id\":1,\"lab_session_id\":6,\"lab_id\":1,\"subject_id\":2,\"status\":\"scheduled\",\"correlation_id\":\"<UUID>\"}"
  ]
]
```

### start-lab overlap (Phase 8)

**request**: before

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 30,
    "scheduled_start": "2099-01-01T10:15:00.000Z"
  }
}
```

after

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 30,
    "scheduled_start": "2099-01-01T10:15:00.000Z",
    "lab_id": 1,
    "subject_id": 2
  }
}
```

**body**: before

```json
{
  "error": "Another lab session is running or scheduled in this time",
  "code": "OVERLAP",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "error": "This laboratory already has a lab session running or scheduled in this time",
  "code": "OVERLAP",
  "correlation_id": "<UUID>"
}
```

**queries**: before

```json
[
  {
    "text": "SELECT pg_advisory_xact_lock($1)",
    "params": [
      74001235
    ]
  },
  {
    "text": "SELECT lab_session_id FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND start_time < COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL AND end_time > COALESCE($2::TIMESTAMPTZ, NOW()) LIMIT 1;",
    "params": [
      "30 minutes",
      "2099-01-01T10:15:00.000Z"
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT l.lab_id, l.lab_name, l.department, l.location, l.in_service, a.assistant_id, a.name AS assistant_name, a.login_id AS assistant_login_id FROM lab_sessions l LEFT JOIN lab_assistants a ON a.lab_id = l.lab_id AND a.is_active = TRUE WHERE l.lab_id = $1;",
    "params": [
      1
    ]
  },
  {
    "text": "SELECT s.subject_id, s.subject_code, s.subject_name, s.is_active FROM subjects s WHERE s.subject_id = $1;",
    "params": [
      2
    ]
  },
  {
    "text": "SELECT pg_advisory_xact_lock($1)",
    "params": [
      74001235
    ]
  },
  {
    "text": "SELECT lab_session_id, (lab_id = $3) AS same_lab FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND (lab_id = $3 OR created_by = $4) AND start_time < COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL AND end_time > COALESCE($2::TIMESTAMPTZ, NOW()) ORDER BY (lab_id = $3) DESC LIMIT 1;",
    "params": [
      "30 minutes",
      "2099-01-01T10:15:00.000Z",
      1,
      1
    ]
  }
]
```

### start-lab duration over MAX_LAB_MINUTES (Phase 8)

**request**: before

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 481
  }
}
```

after

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 481,
    "lab_id": 1,
    "subject_id": 2
  }
}
```

### start-lab start in the past (Phase 8)

**request**: before

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 30,
    "scheduled_start": "2020-01-01T10:00:00.000Z"
  }
}
```

after

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 30,
    "scheduled_start": "2020-01-01T10:00:00.000Z",
    "lab_id": 1,
    "subject_id": 2
  }
}
```

### start-lab invalid scheduled_start

**request**: before

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 30,
    "scheduled_start": "not-a-date"
  }
}
```

after

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 30,
    "scheduled_start": "not-a-date",
    "lab_id": 1,
    "subject_id": 2
  }
}
```

### start-lab db error

**request**: before

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 60
  }
}
```

after

```json
{
  "method": "POST",
  "path": "/api/start-lab",
  "auth": "valid",
  "body": {
    "duration": 60,
    "lab_id": 1,
    "subject_id": 2
  }
}
```

**queries**: before

```json
[
  {
    "text": "SELECT pg_advisory_xact_lock($1)",
    "params": [
      74001235
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT l.lab_id, l.lab_name, l.department, l.location, l.in_service, a.assistant_id, a.name AS assistant_name, a.login_id AS assistant_login_id FROM lab_sessions l LEFT JOIN lab_assistants a ON a.lab_id = l.lab_id AND a.is_active = TRUE WHERE l.lab_id = $1;",
    "params": [
      1
    ]
  },
  {
    "text": "SELECT s.subject_id, s.subject_code, s.subject_name, s.is_active FROM subjects s WHERE s.subject_id = $1;",
    "params": [
      2
    ]
  }
]
```

### end-lab with session

**queries**: before

```json
[
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND $1::TIMESTAMPTZ >= start_time AND $1::TIMESTAMPTZ <= end_time ORDER BY lab_session_id DESC LIMIT 1;",
    "params": [
      "<NOW>"
    ]
  },
  {
    "text": "UPDATE active_lab_sessions SET end_time = $2::TIMESTAMPTZ, ended_at = $2::TIMESTAMPTZ, is_active = FALSE WHERE lab_session_id = $1 AND is_active = TRUE AND cancelled_at IS NULL AND start_time <= $2::TIMESTAMPTZ AND end_time > $2::TIMESTAMPTZ RETURNING *;",
    "params": [
      5,
      "<NOW>"
    ]
  },
  {
    "text": "UPDATE student_lab_sessions SET logout_time = GREATEST($1::TIMESTAMPTZ, login_time), close_reason = $2 WHERE logout_time IS NULL AND participation_id IN ( SELECT participation_id FROM lab_participations WHERE lab_session_id = $3 ) RETURNING student_lab_id;",
    "params": [
      "<NOW>",
      "TEACHER_ENDED",
      5
    ]
  },
  {
    "text": "UPDATE lab_participations SET closed_at = GREATEST($1::TIMESTAMPTZ, first_joined_at) WHERE lab_session_id = $2 AND closed_at IS NULL;",
    "params": [
      "<NOW>",
      5
    ]
  },
  {
    "text": "UPDATE student_lab_sessions SET logout_time = $1::TIMESTAMPTZ, close_reason = 'TEACHER_ENDED' WHERE logout_time IS NULL AND participation_id IS NULL RETURNING student_lab_id;",
    "params": [
      "<NOW>"
    ]
  },
  {
    "text": "SELECT lab_session_id, created_by, start_time::TIMESTAMPTZ AS start_time, end_time::TIMESTAMPTZ AS end_time, cancelled_at, attendance_finalized_at FROM active_lab_sessions WHERE lab_session_id = $1;",
    "params": [
      5
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND created_by = $1 AND $2::TIMESTAMPTZ >= start_time AND $2::TIMESTAMPTZ <= end_time ORDER BY start_time DESC LIMIT 1;",
    "params": [
      1,
      "<NOW>"
    ]
  },
  {
    "text": "UPDATE active_lab_sessions SET end_time = $2::TIMESTAMPTZ, ended_at = $2::TIMESTAMPTZ, is_active = FALSE WHERE lab_session_id = $1 AND is_active = TRUE AND cancelled_at IS NULL AND start_time <= $2::TIMESTAMPTZ AND end_time > $2::TIMESTAMPTZ RETURNING *;",
    "params": [
      5,
      "<NOW>"
    ]
  },
  {
    "text": "UPDATE student_lab_sessions SET logout_time = GREATEST($1::TIMESTAMPTZ, login_time), close_reason = $2 WHERE logout_time IS NULL AND participation_id IN ( SELECT participation_id FROM lab_participations WHERE lab_session_id = $3 ) RETURNING student_lab_id;",
    "params": [
      "<NOW>",
      "TEACHER_ENDED",
      5
    ]
  },
  {
    "text": "UPDATE lab_participations SET closed_at = GREATEST($1::TIMESTAMPTZ, first_joined_at) WHERE lab_session_id = $2 AND closed_at IS NULL;",
    "params": [
      "<NOW>",
      5
    ]
  },
  {
    "text": "UPDATE student_lab_sessions SET logout_time = $1::TIMESTAMPTZ, close_reason = 'TEACHER_ENDED' WHERE logout_time IS NULL AND participation_id IS NULL AND ($2::INTEGER IS NULL OR lab_id = $2) RETURNING student_lab_id;",
    "params": [
      "<NOW>",
      1
    ]
  },
  {
    "text": "SELECT lab_session_id, created_by, start_time::TIMESTAMPTZ AS start_time, end_time::TIMESTAMPTZ AS end_time, cancelled_at, attendance_finalized_at FROM active_lab_sessions WHERE lab_session_id = $1;",
    "params": [
      5
    ]
  }
]
```

### end-lab nothing to end

**queries**: before

```json
[
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND $1::TIMESTAMPTZ >= start_time AND $1::TIMESTAMPTZ <= end_time ORDER BY lab_session_id DESC LIMIT 1;",
    "params": [
      "<NOW>"
    ]
  },
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND start_time > $1::TIMESTAMPTZ ORDER BY start_time ASC LIMIT 1;",
    "params": [
      "<NOW>"
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND created_by = $1 AND $2::TIMESTAMPTZ >= start_time AND $2::TIMESTAMPTZ <= end_time ORDER BY start_time DESC LIMIT 1;",
    "params": [
      1,
      "<NOW>"
    ]
  },
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND created_by = $1 AND start_time > $2::TIMESTAMPTZ ORDER BY start_time ASC LIMIT 1;",
    "params": [
      1,
      "<NOW>"
    ]
  }
]
```

### end-lab cancels the scheduled lab (Phase 8)

**queries**: before

```json
[
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND $1::TIMESTAMPTZ >= start_time AND $1::TIMESTAMPTZ <= end_time ORDER BY lab_session_id DESC LIMIT 1;",
    "params": [
      "<NOW>"
    ]
  },
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND start_time > $1::TIMESTAMPTZ ORDER BY start_time ASC LIMIT 1;",
    "params": [
      "<NOW>"
    ]
  },
  {
    "text": "UPDATE active_lab_sessions SET cancelled_at = $2::TIMESTAMPTZ, is_active = FALSE WHERE lab_session_id = $1 AND is_active = TRUE AND cancelled_at IS NULL AND start_time > $2::TIMESTAMPTZ RETURNING *;",
    "params": [
      6,
      "<NOW>"
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND created_by = $1 AND $2::TIMESTAMPTZ >= start_time AND $2::TIMESTAMPTZ <= end_time ORDER BY start_time DESC LIMIT 1;",
    "params": [
      1,
      "<NOW>"
    ]
  },
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND created_by = $1 AND start_time > $2::TIMESTAMPTZ ORDER BY start_time ASC LIMIT 1;",
    "params": [
      1,
      "<NOW>"
    ]
  },
  {
    "text": "UPDATE active_lab_sessions SET cancelled_at = $2::TIMESTAMPTZ, is_active = FALSE WHERE lab_session_id = $1 AND is_active = TRUE AND cancelled_at IS NULL AND start_time > $2::TIMESTAMPTZ RETURNING *;",
    "params": [
      6,
      "<NOW>"
    ]
  }
]
```

### end-lab unknown lab_session_id (Phase 8)

**queries**: before

```json
[
  {
    "text": "SELECT * FROM active_lab_sessions WHERE lab_session_id = $1;",
    "params": [
      999
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT als.*, l.lab_name, s.subject_code, s.subject_name, t.name AS teacher_name FROM active_lab_sessions als LEFT JOIN lab_sessions l ON l.lab_id = als.lab_id LEFT JOIN subjects s ON s.subject_id = als.subject_id LEFT JOIN teachers t ON t.teacher_id = als.created_by WHERE als.lab_session_id = $1;",
    "params": [
      999
    ]
  }
]
```

### end-lab db error

**queries**: before

```json
[
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND $1::TIMESTAMPTZ >= start_time AND $1::TIMESTAMPTZ <= end_time ORDER BY lab_session_id DESC LIMIT 1;",
    "params": [
      "<NOW>"
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND created_by = $1 AND $2::TIMESTAMPTZ >= start_time AND $2::TIMESTAMPTZ <= end_time ORDER BY start_time DESC LIMIT 1;",
    "params": [
      1,
      "<NOW>"
    ]
  }
]
```

### (added) start-lab without laboratory and subject (Phase 9)

```json
{
  "name": "start-lab without laboratory and subject (Phase 9)",
  "request": {
    "method": "POST",
    "path": "/api/start-lab",
    "auth": "valid",
    "body": {
      "duration": 60
    }
  },
  "status": 400,
  "body": {
    "error": "lab_id and subject_id are required",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": []
}
```

### (added) start-lab laboratory not found (Phase 9)

```json
{
  "name": "start-lab laboratory not found (Phase 9)",
  "request": {
    "method": "POST",
    "path": "/api/start-lab",
    "auth": "valid",
    "body": {
      "duration": 60,
      "lab_id": 99,
      "subject_id": 2
    }
  },
  "status": 404,
  "body": {
    "error": "Laboratory not found",
    "code": "LAB_NOT_FOUND",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT l.lab_id, l.lab_name, l.department, l.location, l.in_service, a.assistant_id, a.name AS assistant_name, a.login_id AS assistant_login_id FROM lab_sessions l LEFT JOIN lab_assistants a ON a.lab_id = l.lab_id AND a.is_active = TRUE WHERE l.lab_id = $1;",
      "params": [
        99
      ]
    },
    {
      "text": "SELECT s.subject_id, s.subject_code, s.subject_name, s.is_active FROM subjects s WHERE s.subject_id = $1;",
      "params": [
        2
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": []
}
```

### (added) start-lab teacher already busy in another laboratory (Phase 9)

```json
{
  "name": "start-lab teacher already busy in another laboratory (Phase 9)",
  "request": {
    "method": "POST",
    "path": "/api/start-lab",
    "auth": "valid",
    "body": {
      "duration": 30,
      "lab_id": 1,
      "subject_id": 2
    }
  },
  "status": 409,
  "body": {
    "error": "You already have a lab session running or scheduled in this time",
    "code": "OVERLAP",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT l.lab_id, l.lab_name, l.department, l.location, l.in_service, a.assistant_id, a.name AS assistant_name, a.login_id AS assistant_login_id FROM lab_sessions l LEFT JOIN lab_assistants a ON a.lab_id = l.lab_id AND a.is_active = TRUE WHERE l.lab_id = $1;",
      "params": [
        1
      ]
    },
    {
      "text": "SELECT s.subject_id, s.subject_code, s.subject_name, s.is_active FROM subjects s WHERE s.subject_id = $1;",
      "params": [
        2
      ]
    },
    {
      "text": "SELECT pg_advisory_xact_lock($1)",
      "params": [
        74001235
      ]
    },
    {
      "text": "SELECT lab_session_id, (lab_id = $3) AS same_lab FROM active_lab_sessions WHERE is_active = TRUE AND cancelled_at IS NULL AND (lab_id = $3 OR created_by = $4) AND start_time < COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL AND end_time > COALESCE($2::TIMESTAMPTZ, NOW()) ORDER BY (lab_id = $3) DESC LIMIT 1;",
      "params": [
        "30 minutes",
        null,
        1,
        1
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": []
}
```

