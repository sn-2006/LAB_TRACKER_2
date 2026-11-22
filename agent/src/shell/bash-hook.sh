# Lab Tracker agent hook for Bash (Linux, Git Bash, WSL). Loaded by the agent with: bash --rcfile <this> -i
# Records each command line that completes back to the prompt in THIS shell (FR-CM-01..03, FR-CM-07):
#   <epoch ms> TAB <exit code> TAB <history number> TAB base64(cwd) TAB base64(command line)
# appended to $LAB_CMD_SPOOL. Only the command line from history is recorded: text typed at prompts of
# programs (sudo, ssh, passwd, read -s) never enters history and is never captured (FR-CM-04).
# Command output is never recorded. Limitations: docs/audit/monitoring-agent-design.md section 5.4.

# Keep the student's normal environment.
if [ -f "$HOME/.bashrc" ]; then . "$HOME/.bashrc"; fi

# ignorespace / ignoredups would hide commands from history, and therefore from the record.
HISTCONTROL=
HISTIGNORE=
set -o history

__lab_b64() { printf '%s' "$1" | base64 | tr -d '\n'; }

__lab_hook() {
  local __lab_ec=$? __lab_id __lab_cmd __lab_t
  __lab_id=$(builtin history 1 | sed -nE '1s/^ *([0-9]+).*/\1/p')
  # First prompt: everything in history so far (the student's history file, the lines of this rcfile)
  # was not typed in this session. Remember the position, record nothing.
  if [ -z "$__lab_ready" ]; then
    __lab_ready=1
    __lab_last_id=$__lab_id
    return $__lab_ec
  fi
  if [ -n "$LAB_CMD_SPOOL" ]; then
    # Empty Enter (or no new history entry) repeats the previous number: nothing to record.
    if [ -n "$__lab_id" ] && [ "$__lab_id" != "$__lab_last_id" ]; then
      __lab_last_id=$__lab_id
      __lab_cmd=$(HISTTIMEFORMAT= builtin history 1 | sed -E '1s/^ *[0-9]+[* ] ?//')
      if [ -n "$EPOCHREALTIME" ]; then
        __lab_t=${EPOCHREALTIME/[.,]/}
        __lab_t=${__lab_t:0:${#__lab_t}-3}
      else
        __lab_t="$(date +%s)000"
      fi
      printf '%s\t%s\t%s\t%s\t%s\n' "$__lab_t" "$__lab_ec" "$__lab_id" "$(__lab_b64 "$PWD")" "$(__lab_b64 "$__lab_cmd")" >> "$LAB_CMD_SPOOL"
    fi
  fi
  return $__lab_ec
}

__lab_ready=
__lab_last_id=
PROMPT_COMMAND="__lab_hook${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
