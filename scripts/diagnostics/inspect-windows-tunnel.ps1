# Read-only Windows tunnel recovery triage.
# Deliberately never reads or prints the Tunnel ID, Runtime API key, process
# command lines, raw logs, profile YAML or untrusted diagnostics.
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion.Major -lt 7) { throw 'PowerShell 7 or later is required.' }

$root = Join-Path $env:LOCALAPPDATA 'Equinox Local'
$log = Join-Path $root 'logs\windows-shell-runtime.log'
$phases = @()
$gateExits = 0
$runtimeErrors = 0
if (Test-Path -LiteralPath $log -PathType Leaf) {
  foreach ($line in @(Get-Content -LiteralPath $log -Tail 160 -ErrorAction Stop)) {
    if ($line -match ' runtime-start-phase (job-created|gate-started|assign-started|assigned|gate-released|child-started)(?:\s|$)') {
      $phases += $Matches[1]
    }
    elseif ($line -match ' runtime-gate-exit (?:exit=(-?[0-9]+))') { $gateExits++ }
    elseif ($line -match ' runtime-(restart|start) ') { $runtimeErrors++ }
  }
}

# The Electron Control Center no longer listens on TCP 24891. Observe only
# presence and privacy of its fixed current-user IPC discovery descriptor.
$ipcDescriptor = Join-Path $root 'state\cli-ipc.json'

# Classify startup barriers without reading any private values. Use the
# installed, version-pinned helper to verify ACLs; do not repair anything.
$nativePointer = Join-Path $root 'state\main-update\current-native.json'
$version = $null
$release = $null
$nativeIdentityVerified = $false
if (Test-Path -LiteralPath $nativePointer -PathType Leaf) {
  try {
    $item = Get-Item -LiteralPath $nativePointer -Force
    if ($item.Length -gt 4096 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe native pointer' }
    $native = Get-Content -LiteralPath $nativePointer -Raw | ConvertFrom-Json
    if ($native.channel -cne 'main' -or $native.sourceSha -cnotmatch '^[a-f0-9]{40}$' -or $native.target -cnotmatch '^win32-(arm64|x64)$') { throw 'Invalid native pointer' }
    $guardian = Join-Path $root 'runtime\guardian\EquinoxLocalGuardian.exe'
    $guardianItem = Get-Item -LiteralPath $guardian -Force
    if ($guardianItem.PSIsContainer -or ($guardianItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe Guardian' }
    & $guardian '--audit-installed-signed-main' 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Guardian verification failed' }
    $again = Get-Content -LiteralPath $nativePointer -Raw | ConvertFrom-Json
    if ($again.sourceSha -cne $native.sourceSha -or $again.target -cne $native.target -or $again.runtimeContractSha256 -cne $native.runtimeContractSha256) { throw 'Native pointer changed' }
    $store = Join-Path (Join-Path (Join-Path $root 'state\main-update\native-store') $native.target) $native.sourceSha
    $selector = Get-Item -LiteralPath (Join-Path $store 'signed-selector.json') -Force
    if ($selector.Length -gt 16384 -or ($selector.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe selector' }
    $identity = Get-Content -LiteralPath $selector.FullName -Raw | ConvertFrom-Json
    if ($identity.version -notmatch '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' -or $identity.sourceSha -cne $native.sourceSha) { throw 'Invalid signed identity' }
    $release = Join-Path $store 'release'
    $version = $identity.version
    $nativeIdentityVerified = $true
  } catch { $release = $null; $version = $null }
} else {
  $pointer = Join-Path $root 'current-version.json'
  try {
    if ((Get-Item -LiteralPath $pointer -Force -ErrorAction Stop).Length -le 4096) {
      $candidate = (Get-Content -LiteralPath $pointer -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop).version
      if ($candidate -is [string] -and $candidate -match '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$') { $version = $candidate }
    }
  } catch { }
  $release = if ($version) { Join-Path (Join-Path $root 'releases') $version } else { $null }
}
$privateHelper = if ($release) { Join-Path $release 'equinox-local-windows-private-state.ps1' } else { $null }
$helperPresent = [bool]($privateHelper -and (Test-Path -LiteralPath $privateHelper -PathType Leaf))
$secretFile = Join-Path $root 'secrets\openai-runtime-key'
$profileDirectory = Join-Path $root 'tunnel-profile'
function Test-PrivateStateAcl([string]$Target, [string]$Type) {
  if (-not $script:helperPresent) { return 'helper-missing' }
  if (-not (Test-Path -LiteralPath $Target)) { return 'missing' }
  try {
    $nativePowerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $result = & $nativePowerShell -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $script:privateHelper -Action verify -Target $Target -Type $Type 2>$null
    if ($LASTEXITCODE -ne 0) { return 'helper-execution-failed' }
    $parsed = $result | ConvertFrom-Json -ErrorAction Stop
    if ($parsed.safe -eq $true) { return 'safe' }
    if ($parsed.reason -is [string] -and $parsed.reason -match '^[a-z-]{1,48}$') { return 'unsafe-' + $parsed.reason }
    return 'unsafe-other'
  } catch { return 'helper-execution-failed' }
}
$profileFilesExist = $false
try {
  $profileFilesExist = @(Get-ChildItem -LiteralPath $profileDirectory -File -ErrorAction Stop |
    Where-Object { $_.Extension -in @('.yaml', '.yml') }).Count -gt 0
} catch { }

[pscustomobject]@{
  ShellRunning = @(Get-Process -Name 'EquinoxLocal' -ErrorAction SilentlyContinue).Count -gt 0
  TunnelClientRunning = @(Get-Process -Name 'tunnel-client' -ErrorAction SilentlyContinue).Count -gt 0
  NodeProcessCount = @(Get-Process -Name 'node' -ErrorAction SilentlyContinue).Count
  PrivateControlIpcDescriptorPresent = Test-Path -LiteralPath $ipcDescriptor -PathType Leaf
  PrivateControlIpcDescriptorAcl = Test-PrivateStateAcl $ipcDescriptor 'file'
  TransportConfigExists = Test-Path -LiteralPath (Join-Path $root 'transport.json') -PathType Leaf
  RuntimeKeyFileExists = Test-Path -LiteralPath (Join-Path $root 'secrets\openai-runtime-key') -PathType Leaf
  TunnelProfileDirectoryExists = Test-Path -LiteralPath (Join-Path $root 'tunnel-profile') -PathType Container
  ShellLogExists = Test-Path -LiteralPath $log -PathType Leaf
  LastShellPhase = if ($phases.Count -gt 0) { $phases[-1] } else { 'none' }
  RecentGateExitCount = $gateExits
  RecentRuntimeErrorCount = $runtimeErrors
  NativeSignedIdentityVerified = $nativeIdentityVerified
  InstalledVersion = if ($version) { $version } else { 'unavailable' }
  TunnelClientExeExists = [bool]($release -and (Test-Path -LiteralPath (Join-Path $release 'runtime\tunnel\tunnel-client.exe') -PathType Leaf))
  RuntimeNodeExeExists = [bool]($release -and (Test-Path -LiteralPath (Join-Path $release 'runtime\node\bin\node.exe') -PathType Leaf))
  PrivateAclHelperExists = $helperPresent
  RuntimeKeyAcl = Test-PrivateStateAcl $secretFile 'file'
  TunnelProfileAcl = Test-PrivateStateAcl $profileDirectory 'directory'
  TunnelProfileYamlPresent = $profileFilesExist
}
