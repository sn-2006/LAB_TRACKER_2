# Lab Tracker agent hook for PowerShell 5.1 and 7. Loaded by the agent with:
#   powershell -NoLogo -NoExit -ExecutionPolicy Bypass -File <this>     (policy bypass for this process only)
# Records each command line that completes back to the prompt in THIS session as one JSON line
#   {"t": start time (UTC, ISO), "ok": $?, "ec": $LASTEXITCODE, "id": history id, "cwd": location, "cmd": command line}
# appended (UTF-8, no BOM) to $env:LAB_CMD_SPOOL (FR-CM-01..03, FR-CM-07). Only the history command line is
# recorded: input to Read-Host / Read-Host -AsSecureString / credential prompts never enters history and is
# never captured (FR-CM-04). Command output is never recorded. Limitations: monitoring-agent-design section 5.4.
# The student's profile is loaded by PowerShell itself before this script (no -NoProfile).

$h0 = Get-History -Count 1
$global:__labLastId = if ($h0) { $h0.Id } else { 0 }
$global:__labOrigPrompt = $function:prompt
$global:__labUtf8 = New-Object System.Text.UTF8Encoding $false

function global:__labRecord {
  param($Ok, $ExitCode)
  if (-not $env:LAB_CMD_SPOOL) { return }
  $h = Get-History -Count 1
  if (-not $h -or $h.Id -eq $global:__labLastId) { return }   # empty Enter: no new history entry
  $global:__labLastId = $h.Id
  $rec = [ordered]@{
    t   = $h.StartExecutionTime.ToUniversalTime().ToString('o')
    ok  = [bool]$Ok
    ec  = $ExitCode
    id  = $h.Id
    cwd = (Get-Location).ProviderPath
    cmd = $h.CommandLine
  }
  [System.IO.File]::AppendAllText($env:LAB_CMD_SPOOL, (ConvertTo-Json -InputObject $rec -Compress) + "`n", $global:__labUtf8)
}

function global:prompt {
  $ok = $?
  $ec = $global:LASTEXITCODE
  try { __labRecord -Ok $ok -ExitCode $ec } catch { }
  $global:LASTEXITCODE = $ec
  if ($global:__labOrigPrompt) { & $global:__labOrigPrompt } else { "PS $($executionContext.SessionState.Path.CurrentLocation)> " }
}
