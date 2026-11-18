#!/bin/bash
# =============================================================================
#  LEGACY MANUAL SMOKE TEST — run by hand only. NOT part of any automated suite.
#  (Not referenced by npm scripts, CI or other scripts; `npm test` runs only
#   backend/test/** and never executes this file.)
#
#  What it does: drives the OLD student launcher (scripts/start_lab.sh) with a
#  scripted session: creates test.c, creates and deletes file.txt, then exits.
#
#  Side effects (real, not simulated):
#   - creates a REAL student session on the backend configured in LAB_BACKEND_URL
#     for the current OS user (an active lab must exist);
#   - creates/deletes files in lab_users/<your-OS-user>/ and writes session logs.
#
#  Known limitations: commands are NOT logged (stdin is not a terminal, so the
#  rcfile hook is not loaded). Stops working once the legacy student endpoints
#  are disabled (Phase 4, LEGACY_STUDENT_API=false). To be removed together with
#  the legacy launcher at retirement stage R3 (docs/audit/existing-vs-proposed-architecture.md §6).
# =============================================================================
./scripts/start_lab.sh << 'INNER'
sleep 1
touch test.c
sleep 11
echo "hello" > file.txt
sleep 11
rm file.txt
sleep 11
exit
INNER
