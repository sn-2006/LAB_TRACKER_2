## New golden set: legacy endpoints enabled (P4-4), all cases new

Changed: 0 · added: 63 · removed: 0 · unchanged: 0

### (added) start-session missing login_id

```json
{
  "name": "start-session missing login_id",
  "request": {
    "method": "POST",
    "path": "/api/start-session",
    "auth": "none",
    "body": {}
  },
  "status": 400,
  "body": {
    "error": "login_id required",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/start-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) start-session non-string login_id

```json
{
  "name": "start-session non-string login_id",
  "request": {
    "method": "POST",
    "path": "/api/start-session",
    "auth": "none",
    "body": {
      "login_id": {
        "$ne": null
      }
    }
  },
  "status": 400,
  "body": {
    "error": "login_id must be a non-empty string of at most 128 characters",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/start-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) start-session unknown student

```json
{
  "name": "start-session unknown student",
  "request": {
    "method": "POST",
    "path": "/api/start-session",
    "auth": "none",
    "body": {
      "login_id": "ghost"
    }
  },
  "status": 404,
  "body": {
    "error": "User not registered! (ghost)",
    "code": "NOT_REGISTERED",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT usn FROM students WHERE login_id = $1",
      "params": [
        "ghost"
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/start-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) start-session no active lab

```json
{
  "name": "start-session no active lab",
  "request": {
    "method": "POST",
    "path": "/api/start-session",
    "auth": "none",
    "body": {
      "login_id": "demo_student1"
    }
  },
  "status": 403,
  "body": {
    "error": "Lab session not active",
    "code": "NO_ACTIVE_LAB",
    "correlation_id": "<UUID>"
  },
  "queries": [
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
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/start-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) start-session duplicate

```json
{
  "name": "start-session duplicate",
  "request": {
    "method": "POST",
    "path": "/api/start-session",
    "auth": "none",
    "body": {
      "login_id": "demo_student1"
    }
  },
  "status": 409,
  "body": {
    "error": "Session already active",
    "code": "SESSION_ALREADY_ACTIVE",
    "correlation_id": "<UUID>"
  },
  "queries": [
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
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/start-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) start-session success

```json
{
  "name": "start-session success",
  "request": {
    "method": "POST",
    "path": "/api/start-session",
    "auth": "none",
    "body": {
      "login_id": "demo_student1"
    }
  },
  "status": 200,
  "body": {
    "session_id": 8
  },
  "queries": [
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
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/start-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) start-session db error

```json
{
  "name": "start-session db error",
  "request": {
    "method": "POST",
    "path": "/api/start-session",
    "auth": "none",
    "body": {
      "login_id": "demo_student1"
    }
  },
  "status": 500,
  "body": {
    "error": "Database error",
    "code": "INTERNAL_ERROR",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT usn FROM students WHERE login_id = $1",
      "params": [
        "demo_student1"
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/start-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ],
    [
      "error",
      "{\"time\":\"<TIME>\",\"level\":\"error\",\"event\":\"http.error\",\"correlation_id\":\"<UUID>\",\"method\":\"POST\",\"path\":\"/api/start-session\",\"status\":500,\"code\":\"INTERNAL_ERROR\",\"error_name\":\"Error\",\"error_message\":\"db down\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session missing id

```json
{
  "name": "end-session missing id",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {}
  },
  "status": 400,
  "body": {
    "error": "session_id required",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session ok

```json
{
  "name": "end-session ok",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": 8
    }
  },
  "status": 200,
  "body": {
    "success": true
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        8
      ]
    },
    {
      "text": "UPDATE student_lab_sessions SET logout_time = NOW() WHERE student_lab_id = $1",
      "params": [
        8
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session unknown session

```json
{
  "name": "end-session unknown session",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": 99
    }
  },
  "status": 404,
  "body": {
    "error": "Session not found",
    "code": "SESSION_NOT_FOUND",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        99
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session already closed

```json
{
  "name": "end-session already closed",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": 8
    }
  },
  "status": 409,
  "body": {
    "error": "Session already ended",
    "code": "SESSION_CLOSED",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        8
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session db error

```json
{
  "name": "end-session db error",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": 8
    }
  },
  "status": 500,
  "body": {
    "error": "Database error",
    "code": "INTERNAL_ERROR",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        8
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ],
    [
      "error",
      "{\"time\":\"<TIME>\",\"level\":\"error\",\"event\":\"http.error\",\"correlation_id\":\"<UUID>\",\"method\":\"POST\",\"path\":\"/api/end-session\",\"status\":500,\"code\":\"INTERNAL_ERROR\",\"error_name\":\"Error\",\"error_message\":\"db down\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id "../probe"

```json
{
  "name": "end-session rejects session_id \"../probe\"",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": "../probe"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id "..\\probe"

```json
{
  "name": "end-session rejects session_id \"..\\\\probe\"",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": "..\\probe"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id "1/.."

```json
{
  "name": "end-session rejects session_id \"1/..\"",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": "1/.."
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id "-1"

```json
{
  "name": "end-session rejects session_id \"-1\"",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": "-1"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id "0"

```json
{
  "name": "end-session rejects session_id \"0\"",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": "0"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id "1;rm -rf x"

```json
{
  "name": "end-session rejects session_id \"1;rm -rf x\"",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": "1;rm -rf x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id "%2e%2e%2fprobe"

```json
{
  "name": "end-session rejects session_id \"%2e%2e%2fprobe\"",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": "%2e%2e%2fprobe"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id "01"

```json
{
  "name": "end-session rejects session_id \"01\"",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": "01"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id 1.5

```json
{
  "name": "end-session rejects session_id 1.5",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": 1.5
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id "1e3"

```json
{
  "name": "end-session rejects session_id \"1e3\"",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": "1e3"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id ["8"]

```json
{
  "name": "end-session rejects session_id [\"8\"]",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": [
        "8"
      ]
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id {"id":8}

```json
{
  "name": "end-session rejects session_id {\"id\":8}",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": {
        "id": 8
      }
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) end-session rejects session_id "2147483648"

```json
{
  "name": "end-session rejects session_id \"2147483648\"",
  "request": {
    "method": "POST",
    "path": "/api/end-session",
    "auth": "none",
    "body": {
      "session_id": "2147483648"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/end-session\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command missing fields

```json
{
  "name": "log-command missing fields",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": 8
    }
  },
  "status": 400,
  "body": {
    "error": "session_id and command required",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command ok

```json
{
  "name": "log-command ok",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": 8,
      "command": "gcc main.c -o main"
    }
  },
  "status": 200,
  "body": {
    "success": true
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        8
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {
    "sessions/8_commands.log": "gcc main.c -o main\n"
  },
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command ok (digit-string id)

```json
{
  "name": "log-command ok (digit-string id)",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "8",
      "command": "ls -la"
    }
  },
  "status": 200,
  "body": {
    "success": true
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        8
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {
    "sessions/8_commands.log": "gcc main.c -o main\nls -la\n"
  },
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command non-string command

```json
{
  "name": "log-command non-string command",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": 8,
      "command": [
        "rm",
        "-rf"
      ]
    }
  },
  "status": 400,
  "body": {
    "error": "command must be a non-empty string of at most 65536 characters",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command unknown session

```json
{
  "name": "log-command unknown session",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": 99,
      "command": "ls"
    }
  },
  "status": 404,
  "body": {
    "error": "Session not found",
    "code": "SESSION_NOT_FOUND",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        99
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command closed session

```json
{
  "name": "log-command closed session",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": 8,
      "command": "ls"
    }
  },
  "status": 409,
  "body": {
    "error": "Session already ended",
    "code": "SESSION_CLOSED",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        8
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id "../probe"

```json
{
  "name": "log-command rejects session_id \"../probe\"",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "../probe",
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id "..\\probe"

```json
{
  "name": "log-command rejects session_id \"..\\\\probe\"",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "..\\probe",
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id "1/.."

```json
{
  "name": "log-command rejects session_id \"1/..\"",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "1/..",
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id "-1"

```json
{
  "name": "log-command rejects session_id \"-1\"",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "-1",
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id "0"

```json
{
  "name": "log-command rejects session_id \"0\"",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "0",
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id "1;rm -rf x"

```json
{
  "name": "log-command rejects session_id \"1;rm -rf x\"",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "1;rm -rf x",
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id "%2e%2e%2fprobe"

```json
{
  "name": "log-command rejects session_id \"%2e%2e%2fprobe\"",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "%2e%2e%2fprobe",
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id "01"

```json
{
  "name": "log-command rejects session_id \"01\"",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "01",
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id 1.5

```json
{
  "name": "log-command rejects session_id 1.5",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": 1.5,
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id "1e3"

```json
{
  "name": "log-command rejects session_id \"1e3\"",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "1e3",
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id ["8"]

```json
{
  "name": "log-command rejects session_id [\"8\"]",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": [
        "8"
      ],
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id {"id":8}

```json
{
  "name": "log-command rejects session_id {\"id\":8}",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": {
        "id": 8
      },
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-command rejects session_id "2147483648"

```json
{
  "name": "log-command rejects session_id \"2147483648\"",
  "request": {
    "method": "POST",
    "path": "/api/log-command",
    "auth": "none",
    "body": {
      "session_id": "2147483648",
      "command": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-command\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file missing fields

```json
{
  "name": "log-file missing fields",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id and content required",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file ok

```json
{
  "name": "log-file ok",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": 8,
      "content": "MODIFIED: /w/main.c"
    }
  },
  "status": 200,
  "body": {
    "success": true
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        8
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {
    "sessions/8.log": "MODIFIED: /w/main.c\n"
  },
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file unknown session

```json
{
  "name": "log-file unknown session",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": 99,
      "content": "x"
    }
  },
  "status": 404,
  "body": {
    "error": "Session not found",
    "code": "SESSION_NOT_FOUND",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        99
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file closed session

```json
{
  "name": "log-file closed session",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": 8,
      "content": "x"
    }
  },
  "status": 409,
  "body": {
    "error": "Session already ended",
    "code": "SESSION_CLOSED",
    "correlation_id": "<UUID>"
  },
  "queries": [
    {
      "text": "SELECT student_lab_id, logout_time FROM student_lab_sessions WHERE student_lab_id = $1",
      "params": [
        8
      ]
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id "../probe"

```json
{
  "name": "log-file rejects session_id \"../probe\"",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": "../probe",
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id "..\\probe"

```json
{
  "name": "log-file rejects session_id \"..\\\\probe\"",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": "..\\probe",
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id "1/.."

```json
{
  "name": "log-file rejects session_id \"1/..\"",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": "1/..",
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id "-1"

```json
{
  "name": "log-file rejects session_id \"-1\"",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": "-1",
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id "0"

```json
{
  "name": "log-file rejects session_id \"0\"",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": "0",
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id "1;rm -rf x"

```json
{
  "name": "log-file rejects session_id \"1;rm -rf x\"",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": "1;rm -rf x",
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id "%2e%2e%2fprobe"

```json
{
  "name": "log-file rejects session_id \"%2e%2e%2fprobe\"",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": "%2e%2e%2fprobe",
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id "01"

```json
{
  "name": "log-file rejects session_id \"01\"",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": "01",
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id 1.5

```json
{
  "name": "log-file rejects session_id 1.5",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": 1.5,
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id "1e3"

```json
{
  "name": "log-file rejects session_id \"1e3\"",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": "1e3",
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id ["8"]

```json
{
  "name": "log-file rejects session_id [\"8\"]",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": [
        "8"
      ],
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id {"id":8}

```json
{
  "name": "log-file rejects session_id {\"id\":8}",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": {
        "id": 8
      },
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) log-file rejects session_id "2147483648"

```json
{
  "name": "log-file rejects session_id \"2147483648\"",
  "request": {
    "method": "POST",
    "path": "/api/log-file",
    "auth": "none",
    "body": {
      "session_id": "2147483648",
      "content": "x"
    }
  },
  "status": 400,
  "body": {
    "error": "session_id must be a whole number between 1 and 2147483647",
    "code": "VALIDATION",
    "correlation_id": "<UUID>"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [
    [
      "log",
      "{\"time\":\"<TIME>\",\"level\":\"warn\",\"event\":\"legacy.call\",\"path\":\"/api/log-file\",\"ip\":\"127.0.0.1\",\"correlation_id\":\"<UUID>\"}"
    ]
  ],
  "headers": {
    "deprecation": "true",
    "sunset": "Wed, 30 Jun 2027 00:00:00 GMT"
  }
}
```

### (added) unknown route (flag on)

```json
{
  "name": "unknown route (flag on)",
  "request": {
    "method": "GET",
    "path": "/api/does-not-exist",
    "auth": "none",
    "body": null
  },
  "status": 404,
  "body": {
    "nonJsonBodyStartsWith": "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n"
  },
  "queries": [],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": []
}
```

### (added) current-lab has no deprecation headers

```json
{
  "name": "current-lab has no deprecation headers",
  "request": {
    "method": "GET",
    "path": "/api/current-lab",
    "auth": "none",
    "body": null
  },
  "status": 200,
  "body": null,
  "queries": [
    {
      "text": "SELECT * FROM active_lab_sessions WHERE is_active = TRUE AND NOW() >= start_time AND NOW() <= end_time ORDER BY lab_session_id DESC LIMIT 1;",
      "params": null
    }
  ],
  "unusedScriptedResults": 0,
  "fileChanges": {},
  "console": [],
  "headers": {
    "deprecation": null,
    "sunset": null
  }
}
```

