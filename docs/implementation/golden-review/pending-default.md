## Pending golden-master changes P4-3..P4-8 (default set) vs approved P4-2 golden

Changed: 25 · added: 0 · removed: 0 · unchanged: 27

### login unknown user

**queries**: before

```json
[
  {
    "text": "SELECT teacher_id, login_id, name, password FROM teachers WHERE login_id = $1",
    "params": [
      "nobody"
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT teacher_id, login_id, name, password_hash FROM teachers WHERE login_id = $1",
    "params": [
      "nobody"
    ]
  }
]
```

**console**: before

```json
[]
```

after

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"auth.login.failure\",\"login_id\":\"nobody\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\",\"reason\":\"invalid_credentials\"}"
  ]
]
```

### login wrong password

**queries**: before

```json
[
  {
    "text": "SELECT teacher_id, login_id, name, password FROM teachers WHERE login_id = $1",
    "params": [
      "teacher.demo"
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT teacher_id, login_id, name, password_hash FROM teachers WHERE login_id = $1",
    "params": [
      "teacher.demo"
    ]
  }
]
```

**console**: before

```json
[]
```

after

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"auth.login.failure\",\"login_id\":\"teacher.demo\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\",\"reason\":\"invalid_credentials\"}"
  ]
]
```

### login success

**body**: before

```json
{
  "token": "<jwt signed with configured secret>",
  "teacher": {
    "login_id": "teacher.demo",
    "name": "Demo Teacher"
  },
  "tokenClaims": {
    "teacher_id": 1,
    "login_id": "teacher.demo",
    "name": "Demo Teacher"
  }
}
```

after

```json
{
  "token": "<jwt signed with configured secret>",
  "teacher": {
    "login_id": "teacher.demo",
    "name": "Demo Teacher"
  },
  "tokenClaims": {
    "teacher_id": 1,
    "login_id": "teacher.demo",
    "name": "Demo Teacher",
    "role": "teacher",
    "aud": "lab-tracker-api",
    "iss": "lab-tracker",
    "sub": "1"
  }
}
```

**queries**: before

```json
[
  {
    "text": "SELECT teacher_id, login_id, name, password FROM teachers WHERE login_id = $1",
    "params": [
      "teacher.demo"
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT teacher_id, login_id, name, password_hash FROM teachers WHERE login_id = $1",
    "params": [
      "teacher.demo"
    ]
  }
]
```

**console**: before

```json
[]
```

after

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"auth.login.success\",\"login_id\":\"teacher.demo\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
  ]
]
```

### login db error

**queries**: before

```json
[
  {
    "text": "SELECT teacher_id, login_id, name, password FROM teachers WHERE login_id = $1",
    "params": [
      "teacher.demo"
    ]
  }
]
```

after

```json
[
  {
    "text": "SELECT teacher_id, login_id, name, password_hash FROM teachers WHERE login_id = $1",
    "params": [
      "teacher.demo"
    ]
  }
]
```

### me valid token

**body**: before

```json
{
  "teacher": {
    "teacher_id": 1,
    "login_id": "teacher.demo",
    "name": "Demo Teacher"
  }
}
```

after

```json
{
  "teacher": {
    "teacher_id": 1,
    "login_id": "teacher.demo",
    "name": "Demo Teacher",
    "role": "teacher",
    "aud": "lab-tracker-api",
    "iss": "lab-tracker",
    "sub": "1"
  }
}
```

### start-lab now

**queries**: before

```json
[
  {
    "text": "INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active) VALUES (1, NOW(), NOW() + $1::INTERVAL, TRUE) RETURNING *;",
    "params": [
      "60 minutes"
    ]
  }
]
```

after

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

**console**: before

```json
[]
```

after

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"lab.start\",\"teacher_id\":1,\"lab_session_id\":5,\"status\":\"active\",\"correlation_id\":\"<UUID>\"}"
  ]
]
```

### start-lab scheduled

**queries**: before

```json
[
  {
    "text": "INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active) VALUES (1, '2099-01-01T10:00:00.000Z'::TIMESTAMPTZ, '2099-01-01T10:00:00.000Z'::TIMESTAMPTZ + $1::INTERVAL, TRUE) RETURNING *;",
    "params": [
      "30 minutes"
    ]
  }
]
```

after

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

**console**: before

```json
[]
```

after

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"lab.start\",\"teacher_id\":1,\"lab_session_id\":6,\"status\":\"scheduled\",\"correlation_id\":\"<UUID>\"}"
  ]
]
```

### start-lab invalid scheduled_start

**status**: before

```json
500
```

after

```json
400
```

**body**: before

```json
{
  "error": "Failed to schedule lab session",
  "code": "INTERNAL_ERROR",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "error": "scheduled_start must be an ISO-8601 date-time with time zone, e.g. 2026-01-31T09:00:00.000Z",
  "code": "VALIDATION",
  "correlation_id": "<UUID>"
}
```

**console**: before

```json
[
  [
    "error",
    "{\"time\":\"<TIME>\",\"level\":\"error\",\"event\":\"http.error\",\"correlation_id\":\"<UUID>\",\"method\":\"POST\",\"path\":\"/api/start-lab\",\"status\":500,\"code\":\"INTERNAL_ERROR\",\"error_name\":\"RangeError\",\"error_message\":\"Invalid time value\"}"
  ]
]
```

after

```json
[]
```

### start-lab db error

**queries**: before

```json
[
  {
    "text": "INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active) VALUES (1, NOW(), NOW() + $1::INTERVAL, TRUE) RETURNING *;",
    "params": [
      "60 minutes"
    ]
  }
]
```

after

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

### end-lab with session

**console**: before

```json
[]
```

after

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"lab.end\",\"teacher_id\":1,\"lab_session_id\":5,\"correlation_id\":\"<UUID>\"}"
  ]
]
```

### end-lab nothing to end

**console**: before

```json
[]
```

after

```json
[
  [
    "log",
    "{\"time\":\"<TIME>\",\"level\":\"info\",\"event\":\"lab.end\",\"teacher_id\":1,\"lab_session_id\":null,\"correlation_id\":\"<UUID>\"}"
  ]
]
```

### start-session missing login_id

**status**: before

```json
400
```

after

```json
404
```

**body**: before

```json
{
  "error": "login_id required",
  "code": "VALIDATION",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

### start-session unknown student

**body**: before

```json
{
  "error": "User not registered! (ghost)",
  "code": "NOT_REGISTERED",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

**queries**: before

```json
[
  {
    "text": "SELECT usn FROM students WHERE login_id = $1",
    "params": [
      "ghost"
    ]
  }
]
```

after

```json
[]
```

**unusedScriptedResults**: before

```json
0
```

after

```json
1
```

### start-session no active lab

**status**: before

```json
403
```

after

```json
404
```

**body**: before

```json
{
  "error": "Lab session not active",
  "code": "NO_ACTIVE_LAB",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

**queries**: before

```json
[
  {
    "text": "SELECT usn FROM students WHERE login_id = $1",
    "params": [
      "demo_student1"
    ]
  },
  {
    "text": "SELECT COUNT(*) FROM active_lab_sessions WHERE NOW() BETWEEN start_time AND end_time AND is_active = TRUE",
    "params": null
  }
]
```

after

```json
[]
```

**unusedScriptedResults**: before

```json
0
```

after

```json
2
```

### start-session duplicate

**status**: before

```json
409
```

after

```json
404
```

**body**: before

```json
{
  "error": "Session already active",
  "code": "SESSION_ALREADY_ACTIVE",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

**queries**: before

```json
[
  {
    "text": "SELECT usn FROM students WHERE login_id = $1",
    "params": [
      "demo_student1"
    ]
  },
  {
    "text": "SELECT COUNT(*) FROM active_lab_sessions WHERE NOW() BETWEEN start_time AND end_time AND is_active = TRUE",
    "params": null
  },
  {
    "text": "SELECT student_lab_id FROM student_lab_sessions WHERE usn = $1 AND logout_time IS NULL",
    "params": [
      "1XX24CS901"
    ]
  }
]
```

after

```json
[]
```

**unusedScriptedResults**: before

```json
0
```

after

```json
3
```

### start-session success

**status**: before

```json
200
```

after

```json
404
```

**body**: before

```json
{
  "session_id": 8
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

**queries**: before

```json
[
  {
    "text": "SELECT usn FROM students WHERE login_id = $1",
    "params": [
      "demo_student1"
    ]
  },
  {
    "text": "SELECT COUNT(*) FROM active_lab_sessions WHERE NOW() BETWEEN start_time AND end_time AND is_active = TRUE",
    "params": null
  },
  {
    "text": "SELECT student_lab_id FROM student_lab_sessions WHERE usn = $1 AND logout_time IS NULL",
    "params": [
      "1XX24CS901"
    ]
  },
  {
    "text": "INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ($1, 1, NOW()) RETURNING student_lab_id;",
    "params": [
      "1XX24CS901"
    ]
  },
  {
    "text": "UPDATE student_lab_sessions SET session_log_file_path = $1 WHERE student_lab_id = $2",
    "params": [
      "<TMP>/sessions/8.log",
      8
    ]
  }
]
```

after

```json
[]
```

**unusedScriptedResults**: before

```json
0
```

after

```json
5
```

### start-session db error

**status**: before

```json
500
```

after

```json
404
```

**body**: before

```json
{
  "error": "Database error",
  "code": "INTERNAL_ERROR",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

**queries**: before

```json
[
  {
    "text": "SELECT usn FROM students WHERE login_id = $1",
    "params": [
      "demo_student1"
    ]
  }
]
```

after

```json
[]
```

**unusedScriptedResults**: before

```json
0
```

after

```json
1
```

**console**: before

```json
[
  [
    "error",
    "{\"time\":\"<TIME>\",\"level\":\"error\",\"event\":\"http.error\",\"correlation_id\":\"<UUID>\",\"method\":\"POST\",\"path\":\"/api/start-session\",\"status\":500,\"code\":\"INTERNAL_ERROR\",\"error_name\":\"Error\",\"error_message\":\"db down\"}"
  ]
]
```

after

```json
[]
```

### end-session missing id

**status**: before

```json
400
```

after

```json
404
```

**body**: before

```json
{
  "error": "session_id required",
  "code": "VALIDATION",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

### end-session ok

**status**: before

```json
200
```

after

```json
404
```

**body**: before

```json
{
  "success": true
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

**queries**: before

```json
[
  {
    "text": "UPDATE student_lab_sessions SET logout_time = NOW() WHERE student_lab_id = $1",
    "params": [
      8
    ]
  }
]
```

after

```json
[]
```

**unusedScriptedResults**: before

```json
0
```

after

```json
1
```

### end-session db error

**status**: before

```json
500
```

after

```json
404
```

**body**: before

```json
{
  "error": "Database error",
  "code": "INTERNAL_ERROR",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

**queries**: before

```json
[
  {
    "text": "UPDATE student_lab_sessions SET logout_time = NOW() WHERE student_lab_id = $1",
    "params": [
      8
    ]
  }
]
```

after

```json
[]
```

**unusedScriptedResults**: before

```json
0
```

after

```json
1
```

**console**: before

```json
[
  [
    "error",
    "{\"time\":\"<TIME>\",\"level\":\"error\",\"event\":\"http.error\",\"correlation_id\":\"<UUID>\",\"method\":\"POST\",\"path\":\"/api/end-session\",\"status\":500,\"code\":\"INTERNAL_ERROR\",\"error_name\":\"Error\",\"error_message\":\"db down\"}"
  ]
]
```

after

```json
[]
```

### log-command missing fields

**status**: before

```json
400
```

after

```json
404
```

**body**: before

```json
{
  "error": "session_id and command required",
  "code": "VALIDATION",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

### log-command ok

**status**: before

```json
200
```

after

```json
404
```

**body**: before

```json
{
  "success": true
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

**fileChanges**: before

```json
{
  "sessions/8_commands.log": "gcc main.c -o main\n"
}
```

after

```json
{}
```

### log-command traversal probe (temp copy only, documents TD-03)

**status**: before

```json
200
```

after

```json
404
```

**body**: before

```json
{
  "success": true
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

**fileChanges**: before

```json
{
  "probe_commands.log": "x\n"
}
```

after

```json
{}
```

### log-file missing fields

**status**: before

```json
400
```

after

```json
404
```

**body**: before

```json
{
  "error": "session_id and content required",
  "code": "VALIDATION",
  "correlation_id": "<UUID>"
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

### log-file ok

**status**: before

```json
200
```

after

```json
404
```

**body**: before

```json
{
  "success": true
}
```

after

```json
{
  "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
}
```

**fileChanges**: before

```json
{
  "sessions/8.log": "MODIFIED: /w/main.c\n"
}
```

after

```json
{}
```

