## Phase 8 pending golden-master changes (default set) vs approved golden

Changed: 10 · added: 5 · removed: 0 · unchanged: 42

### active-sessions with log files

**body**: before

```json
[
  {
    "usn": "1XX24CS901",
    "name": "Demo Student One",
    "session_id": 101,
    "login_time": "2026-01-05T09:15:00.000Z",
    "terminal": "\"pwd\"\n\"ls\"\n",
    "files": "CREATED: /w/main.c\n----- CONTENT START -----\nint main(){}\n----- CONTENT END -----\n"
  },
  {
    "usn": "1XX24CS902",
    "name": "Demo Student Two",
    "session_id": 102,
    "login_time": "2026-01-05T09:15:00.000Z",
    "terminal": "",
    "files": ""
  }
]
```

after

```json
[
  {
    "usn": "1XX24CS901",
    "name": "Demo Student One",
    "session_id": 101,
    "login_time": "2026-01-05T09:15:00.000Z",
    "participation_id": null,
    "lab_session_id": null,
    "connection_state": null,
    "terminal": "\"pwd\"\n\"ls\"\n",
    "files": "CREATED: /w/main.c\n----- CONTENT START -----\nint main(){}\n----- CONTENT END -----\n"
  },
  {
    "usn": "1XX24CS902",
    "name": "Demo Student Two",
    "session_id": 102,
    "login_time": "2026-01-05T09:15:00.000Z",
    "participation_id": null,
    "lab_session_id": null,
    "connection_state": null,
    "terminal": "",
    "files": ""
  },
  {
    "usn": "1XX24CS903",
    "name": "Demo Student Three",
    "session_id": 103,
    "login_time": "2026-01-05T09:15:00.000Z",
    "participation_id": 12,
    "lab_session_id": 5,
    "connection_state": "STALE",
    "terminal": "",
    "files": ""
  }
]
```

**queries**: before

```json
[
  {
    "text": "SELECT DISTINCT ON (s.usn) s.usn, s.name, sls.student_lab_id AS session_id, sls.login_time FROM student_lab_sessions sls JOIN students s ON s.usn = sls.usn WHERE sls.logout_time IS NULL ORDER BY s.usn, sls.login_time DESC;",
    "params": null
  }
]
```

after

```json
[
  {
    "text": "SELECT DISTINCT ON (s.usn) s.usn, s.name, sls.student_lab_id AS session_id, sls.login_time, sls.participation_id, lp.lab_session_id, sls.last_seen_at FROM student_lab_sessions sls JOIN students s ON s.usn = sls.usn LEFT JOIN lab_participations lp ON lp.participation_id = sls.participation_id WHERE sls.logout_time IS NULL ORDER BY s.usn, sls.login_time DESC;",
    "params": null
  }
]
```

**console**: before

```json
[
  [
    "log",
    "Reading: <TMP>/sessions/101_commands.log <TMP>/sessions/101.log"
  ],
  [
    "log",
    "Reading: <TMP>/sessions/102_commands.log <TMP>/sessions/102.log"
  ]
]
```

after

```json
[]
```

### active-sessions db error

**queries**: before

```json
[
  {
    "text": "SELECT DISTINCT ON (s.usn) s.usn, s.name, sls.student_lab_id AS session_id, sls.login_time FROM student_lab_sessions sls JOIN students s ON s.usn = sls.usn WHERE sls.logout_time IS NULL ORDER BY s.usn, sls.login_time DESC;",
    "params": null
  }
]
```

after

```json
[
  {
    "text": "SELECT DISTINCT ON (s.usn) s.usn, s.name, sls.student_lab_id AS session_id, sls.login_time, sls.participation_id, lp.lab_session_id, sls.last_seen_at FROM student_lab_sessions sls JOIN students s ON s.usn = sls.usn LEFT JOIN lab_participations lp ON lp.participation_id = sls.participation_id WHERE sls.logout_time IS NULL ORDER BY s.usn, sls.login_time DESC;",
    "params": null
  }
]
```

### start-lab now

**queries**: before

```json
[
  {
    "text": "INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active) VALUES (1, COALESCE($2::TIMESTAMPTZ, NOW()), COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL, TRUE) RETURNING *;",
    "params": [
      "60 minutes",
      null
    ]
  }
]
```

after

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

### start-lab scheduled

**queries**: before

```json
[
  {
    "text": "INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active) VALUES (1, COALESCE($2::TIMESTAMPTZ, NOW()), COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL, TRUE) RETURNING *;",
    "params": [
      "30 minutes",
      "2099-01-01T10:00:00.000Z"
    ]
  }
]
```

after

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

### start-lab db error

**queries**: before

```json
[
  {
    "text": "INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active) VALUES (1, COALESCE($2::TIMESTAMPTZ, NOW()), COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL, TRUE) RETURNING *;",
    "params": [
      "60 minutes",
      null
    ]
  }
]
```

after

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

### end-lab with session

**body**: before

```json
{
  "message": "Lab session ended",
  "session": {
    "lab_session_id": 5,
    "lab_id": 1,
    "start_time": "2020-01-01T10:00:00.000Z",
    "end_time": "2020-01-01T11:00:00.000Z",
    "is_active": true
  }
}
```

after

```json
{
  "message": "Lab session ended",
  "session": {
    "lab_session_id": 5,
    "lab_id": 1,
    "start_time": "2020-01-01T10:00:00.000Z",
    "end_time": "2020-01-01T11:00:00.000Z",
    "is_active": false,
    "ended_at": "2020-01-01T11:00:00.000Z"
  }
}
```

**queries**: before

```json
[
  {
    "text": "UPDATE active_lab_sessions SET is_active = FALSE, end_time = NOW() WHERE is_active = TRUE AND end_time > NOW() RETURNING *;",
    "params": null
  },
  {
    "text": "UPDATE student_lab_sessions SET logout_time = NOW() WHERE logout_time IS NULL;",
    "params": null
  }
]
```

after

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

### end-lab nothing to end

**queries**: before

```json
[
  {
    "text": "UPDATE active_lab_sessions SET is_active = FALSE, end_time = NOW() WHERE is_active = TRUE AND end_time > NOW() RETURNING *;",
    "params": null
  },
  {
    "text": "UPDATE student_lab_sessions SET logout_time = NOW() WHERE logout_time IS NULL;",
    "params": null
  }
]
```

after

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

### end-lab db error

**queries**: before

```json
[
  {
    "text": "UPDATE active_lab_sessions SET is_active = FALSE, end_time = NOW() WHERE is_active = TRUE AND end_time > NOW() RETURNING *;",
    "params": null
  }
]
```

after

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

### attendance rows

**queries**: before

```json
[
  {
    "text": "SELECT DISTINCT s.usn, st.name FROM student_lab_sessions s JOIN students st ON s.usn = st.usn JOIN active_lab_sessions l ON l.lab_session_id = ( SELECT lab_session_id FROM active_lab_sessions ORDER BY lab_session_id DESC LIMIT 1 ) WHERE s.login_time <= l.end_time AND (s.logout_time >= l.end_time OR s.logout_time IS NULL);",
    "params": null
  }
]
```

after

```json
[
  {
    "text": "SELECT lab_session_id, created_by, start_time::TIMESTAMPTZ AS start_time, end_time::TIMESTAMPTZ AS end_time, attendance_finalized_at FROM active_lab_sessions WHERE start_time <= $1::TIMESTAMPTZ AND cancelled_at IS NULL ORDER BY start_time DESC, lab_session_id DESC LIMIT 1;",
    "params": [
      "<NOW>"
    ]
  },
  {
    "text": "SELECT DISTINCT s.usn, st.name FROM student_lab_sessions s JOIN students st ON s.usn = st.usn JOIN active_lab_sessions l ON l.lab_session_id = ( SELECT lab_session_id FROM active_lab_sessions ORDER BY lab_session_id DESC LIMIT 1 ) WHERE s.login_time <= l.end_time AND (s.logout_time >= l.end_time OR s.logout_time IS NULL);",
    "params": null
  }
]
```

### attendance db error

**queries**: before

```json
[
  {
    "text": "SELECT DISTINCT s.usn, st.name FROM student_lab_sessions s JOIN students st ON s.usn = st.usn JOIN active_lab_sessions l ON l.lab_session_id = ( SELECT lab_session_id FROM active_lab_sessions ORDER BY lab_session_id DESC LIMIT 1 ) WHERE s.login_time <= l.end_time AND (s.logout_time >= l.end_time OR s.logout_time IS NULL);",
    "params": null
  }
]
```

after

```json
[
  {
    "text": "SELECT lab_session_id, created_by, start_time::TIMESTAMPTZ AS start_time, end_time::TIMESTAMPTZ AS end_time, attendance_finalized_at FROM active_lab_sessions WHERE start_time <= $1::TIMESTAMPTZ AND cancelled_at IS NULL ORDER BY start_time DESC, lab_session_id DESC LIMIT 1;",
    "params": [
      "<NOW>"
    ]
  }
]
```

### (added) start-lab overlap (Phase 8)

```json
{
  "name": "start-lab overlap (Phase 8)",
  "request": {
    "method": "POST",
    "path": "/api/start-lab",
    "auth": "valid",
    "body": {
      "duration": 30,
      "scheduled_start": "2099-01-01T10:15:00.000Z"
    }
  },
  "status": 409,
  "body": {
    "error": "Another lab session is running or scheduled in this time",
    "code": "OVERLAP",
    "correlation_id": "<UUID>"
  },
  "queries": [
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
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": []
}
```

### (added) start-lab duration over MAX_LAB_MINUTES (Phase 8)

```json
{
  "name": "start-lab duration over MAX_LAB_MINUTES (Phase 8)",
  "request": {
    "method": "POST",
    "path": "/api/start-lab",
    "auth": "valid",
    "body": {
      "duration": 481
    }
  },
  "status": 400,
  "body": {
    "error": "duration must be between 1 and 480 minutes",
    "code": "INVALID_DURATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": []
}
```

### (added) start-lab start in the past (Phase 8)

```json
{
  "name": "start-lab start in the past (Phase 8)",
  "request": {
    "method": "POST",
    "path": "/api/start-lab",
    "auth": "valid",
    "body": {
      "duration": 30,
      "scheduled_start": "2020-01-01T10:00:00.000Z"
    }
  },
  "status": 400,
  "body": {
    "error": "scheduled_start lies in the past",
    "code": "START_IN_PAST",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": []
}
```

### (added) end-lab cancels the scheduled lab (Phase 8)

```json
{
  "name": "end-lab cancels the scheduled lab (Phase 8)",
  "request": {
    "method": "POST",
    "path": "/api/end-lab",
    "auth": "valid",
    "body": null
  },
  "status": 200,
  "body": {
    "message": "Lab session cancelled",
    "session": {
      "lab_session_id": 6,
      "lab_id": 1,
      "start_time": "2099-01-01T10:00:00.000Z",
      "end_time": "2099-01-01T10:30:00.000Z",
      "is_active": false,
      "cancelled_at": "2020-01-01T11:00:00.000Z"
    }
  },
  "queries": [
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
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"lab.cancel\",\"teacher_id\":1,\"lab_session_id\":6,\"correlation_id\":\"<UUID>\"}"
    ]
  ]
}
```

### (added) end-lab unknown lab_session_id (Phase 8)

```json
{
  "name": "end-lab unknown lab_session_id (Phase 8)",
  "request": {
    "method": "POST",
    "path": "/api/end-lab",
    "auth": "valid",
    "body": {
      "lab_session_id": 999
    }
  },
  "status": 404,
  "body": {
    "error": "Lab session not found",
    "code": "NO_SESSION",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT * FROM active_lab_sessions WHERE lab_session_id = $1;",
      "params": [
        999
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": []
}
```

