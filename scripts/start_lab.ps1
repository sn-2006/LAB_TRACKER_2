# Student launcher (Windows PowerShell 5.1 / PowerShell 7): starts the Lab Monitoring Agent with PowerShell.
#
#   powershell -ExecutionPolicy Bypass -File scripts\start_lab.ps1 [--backend http://<teacher-ip>:3001] [options]
#
# The agent resolves the backend URL itself: --backend, then LAB_BACKEND_URL, then LAB_BACKEND_URL in the
# repository .env, then http://localhost:3001. Any option is passed through (see --help).

$ErrorActionPreference = 'Stop'
$MinNodeMajor = 20
$RootDir = Split-Path -Parent $PSScriptRoot
$Agent = Join-Path (Join-Path $RootDir 'agent') (Join-Path 'bin' 'lab-agent.js')
$NodeBin = if ($env:LAB_NODE) { $env:LAB_NODE } else { 'node' }

$node = Get-Command $NodeBin -ErrorAction SilentlyContinue
if ($null -eq $node) {
    [Console]::Error.WriteLine("Node.js $MinNodeMajor or newer is required but was not found.")
    [Console]::Error.WriteLine('Install it from https://nodejs.org (LTS), open a new window and run this script again.')
    exit 2
}

$major = (& $NodeBin -p "process.versions.node.split('.')[0]") -as [int]
if ($null -eq $major) {
    [Console]::Error.WriteLine("Could not determine the Node.js version of '$NodeBin'.")
    exit 2
}
if ($major -lt $MinNodeMajor) {
    [Console]::Error.WriteLine("Node.js $MinNodeMajor or newer is required (found $(& $NodeBin --version)).")
    exit 2
}

if (-not (Test-Path -LiteralPath $Agent -PathType Leaf)) {
    [Console]::Error.WriteLine("The lab agent was not found at $Agent. Run this script from a complete copy of the repository.")
    exit 2
}

# --shell powershell first so that an explicit --shell given by the user still wins.
& $NodeBin $Agent --shell powershell @args
exit $LASTEXITCODE
