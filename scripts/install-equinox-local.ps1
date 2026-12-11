param([switch]$Help)
if ($Help) {
  Write-Output 'Usage: install-equinox-local.ps1'
  Write-Output 'Downloads the latest production-signed Main and reinstalls only program files.'
  Write-Output 'User settings/data are preserved; installed versions are not compared.'
  return
}
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

$Target = $null
$MaxArtifactBytes = 1073741824
# Match the independently audited whole-shell bound; pinned Electron executables
# exceed the historical WPF-only 200 MB executable cap.
$MaxShellExecutableBytes = 450 * 1024 * 1024
$MainVerifyUrl = 'https://local.sametbasbug.dev/downloads/updates/install-main-verify-v5.mjs'
$MainVerifySha256 = '11944b9b6c575325b3012fdfde198ebc8292433e0e884750bb0a8ac68b9e37b7'
$MainVerifyBytes = 12402
$MainNodeVersion = '26.15.0'
$script:InstallClock = [Diagnostics.Stopwatch]::StartNew()

function Fail([string]$Message) { throw $Message }
function Write-InstallerAccent([string]$Message, [ConsoleColor]$Color) {
  if (Test-Path Env:NO_COLOR) { Write-Host $Message }
  else { Write-Host $Message -ForegroundColor $Color }
}
function Write-Info([string]$Message) {
  Write-Host ("       {0} (+{1}s)" -f $Message, [long][Math]::Floor($script:InstallClock.Elapsed.TotalSeconds))
}
function Write-Step([int]$Number, [string]$Message) {
  $elapsed = [long][Math]::Floor($script:InstallClock.Elapsed.TotalSeconds)
  Write-InstallerAccent ("[{0}/5]  {1} (+{2}s)" -f $Number, $Message, $elapsed) Cyan
}
function Get-Sha256([string]$Path) { return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function Get-NativeWindowsTarget {
  if (-not [Environment]::Is64BitProcess) { Fail 'native 64-bit Windows PowerShell is required' }
  $processArchitecture = [string]$env:PROCESSOR_ARCHITECTURE
  $nativeArchitecture = [string]$env:PROCESSOR_ARCHITEW6432
  if ([string]::IsNullOrWhiteSpace($processArchitecture)) {
    # Managed child processes may deliberately remove nonessential OS env vars.
    $processArchitecture = [string][System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture
    $nativeArchitecture = [string][System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture
  }
  if (-not [string]::IsNullOrWhiteSpace($nativeArchitecture) -and $nativeArchitecture -cne $processArchitecture) {
    Fail 'native 64-bit Windows PowerShell is required'
  }
  switch ($processArchitecture.ToUpperInvariant()) {
    'AMD64' { return 'win32-x64' }
    'X64' { return 'win32-x64' }
    'ARM64' { return 'win32-arm64' }
    default { Fail "unsupported Windows architecture: $processArchitecture" }
  }
}
function Assert-NormalFile([string]$Path, [long]$MinBytes, [long]$MaxBytes) {
  if (-not [IO.File]::Exists($Path)) { Fail "required file is missing: $Path" }
  $item = Get-Item -LiteralPath $Path -Force
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0 -or $item.PSIsContainer) { Fail "unsafe file: $Path" }
  if ($item.Length -lt $MinBytes -or $item.Length -gt $MaxBytes) { Fail "file size is outside the allowed range: $Path" }
  return $item
}
function Assert-NormalDirectory([string]$Path, [bool]$Create) {
  if ($Create) { [IO.Directory]::CreateDirectory($Path) | Out-Null }
  if (-not [IO.Directory]::Exists($Path)) { Fail "required directory is missing: $Path" }
  $item = Get-Item -LiteralPath $Path -Force
  if (-not $item.PSIsContainer -or (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0)) { Fail "unsafe managed directory: $Path" }
  return $item
}
function Save-BoundedHttpsFile([string]$Url, [string]$Destination, [long]$MaxBytes) {
  $uri = [Uri]$Url
  if ($uri.Scheme -ne 'https') { Fail 'HTTPS is required' }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $request = [Net.HttpWebRequest]::Create($uri)
  $request.AllowAutoRedirect = $false
  $request.Timeout = 30000
  $request.ReadWriteTimeout = 120000
  $request.UserAgent = 'EquinoxLocalBootstrap/1'
  $response = $request.GetResponse()
  try {
    if ([int]$response.StatusCode -lt 200 -or [int]$response.StatusCode -ge 300) { Fail "download returned HTTP $([int]$response.StatusCode)" }
    if ($response.ContentLength -gt $MaxBytes) { Fail 'download exceeds the allowed size' }
    $input = $response.GetResponseStream()
    $output = New-Object IO.FileStream($Destination, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try {
      $buffer = New-Object byte[] 65536
      [long]$total = 0
      while (($read = $input.Read($buffer, 0, $buffer.Length)) -gt 0) {
        $total += $read
        if ($total -gt $MaxBytes) { Fail 'download exceeds the allowed size' }
        $output.Write($buffer, 0, $read)
      }
      $output.Flush()
    } finally { $output.Dispose(); $input.Dispose() }
  } finally { $response.Dispose() }
}
function Invoke-PinnedMainNode([string]$Executable, [string[]]$Parameters, [switch]$ShowDownloadProgress) {
  $blocked = @('NODE_OPTIONS','NODE_PATH','NODE_EXTRA_CA_CERTS','NODE_TLS_REJECT_UNAUTHORIZED','NODE_USE_ENV_PROXY','NODE_DEBUG')
  $original = @{}
  foreach ($name in $blocked) {
    $original[$name] = [Environment]::GetEnvironmentVariable($name,'Process')
    [Environment]::SetEnvironmentVariable($name,$null,'Process')
  }
  try {
    if ($ShowDownloadProgress) {
      # Windows PowerShell 5.1 wraps redirected native stderr as ErrorRecord.
      # Route it to the host/transcript, not the JSON success receipt, while
      # preserving the native exit code as the authoritative failure signal.
      $previousPreference = $ErrorActionPreference
      try {
        $ErrorActionPreference = 'Continue'
        $result = @(& $Executable @Parameters 2>&1 | ForEach-Object {
          if ($_ -is [System.Management.Automation.ErrorRecord]) {
            $message = [string]$_
            if ($message -match '^Download: (\d{1,3})% \((\d+\.\d / \d+\.\d MB)\) \| (\d+\.\d MB/s)$' -and [int]$Matches[1] -le 100) {
              $percent = [int]$Matches[1]
              Write-Progress -Id 1 -Activity 'Downloading Equinox Local' -Status ($Matches[2] + ' | ' + $Matches[3]) -PercentComplete $percent
              if ($percent -eq 100) { Write-Progress -Id 1 -Activity 'Downloading Equinox Local' -Completed; Write-Info $message }
            } else { Write-Info $message }
          } else { $_ }
        })
      } finally {
        Write-Progress -Id 1 -Activity 'Downloading Equinox Local' -Completed
        $ErrorActionPreference = $previousPreference
      }
    } else { $result = @(& $Executable @Parameters) }
    if ($LASTEXITCODE -ne 0) { Fail ('verified Main Node operation failed at ' + [string]$Parameters[0] + ' (exit ' + [string]$LASTEXITCODE + ')') }
    return $result
  } finally {
    foreach ($name in $blocked) {
      [Environment]::SetEnvironmentVariable($name,$original[$name],'Process')
    }
  }
}
# The installed Main package already contains the official pinned Node runtime.
# Reuse it only after an exact independently pinned executable SHA-256 check.
# On first install, missing/mismatched/unknown previous state falls back to the
# original HTTPS ZIP + pinned ZIP digest, never to an ambient PATH executable.
function Get-VerifiedInstalledMainNode([string]$ExpectedDigest) {
  try {
    $root = Join-Path $env:LOCALAPPDATA 'Equinox Local\state\main-update'
    $pointerPath = Join-Path $root 'current-native.json'
    Assert-NormalFile $pointerPath 50 8192 | Out-Null
    $pointer = Get-Content -LiteralPath $pointerPath -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
    $sha = [string]$pointer.sourceSha
    if ($sha -cnotmatch '^[a-f0-9]{40}$' -or [string]$pointer.target -cne $Target) { return $null }
    $node = Join-Path (Join-Path (Join-Path (Join-Path (Join-Path (Join-Path $root 'native-store') $Target) $sha) 'release') 'runtime') 'node\bin\node.exe'
    Assert-NormalFile $node 1 200000000 | Out-Null
    if ((Get-Sha256 $node) -cne $ExpectedDigest) { return $null }
    return $node
  } catch { return $null }
}
# The original production-signed Main ZIP verifier shared with the macOS
# external installer. HTTPS alone is never a signature trust root.
function Invoke-VerifiedMainPreparation([string]$PrivateTemp) {
  $nodeBytes = [long]0
  $nodeSha = ''
  # Hash node.exe from the pinned ZIP; the standalone win-*/node.exe can differ.
  $nodeExeSha = ''
  switch ($Target) {
    'win32-arm64' { $nodeBytes = 36840146; $nodeSha = 'bc314197252db356d936f0e3d9c5e6f7fe3440769d1e34360994dae99cbdf32b'; $nodeExeSha = 'f685d121a87ce4effdea6380a064e50f209f315d31894e32d65a425e9e52a971' }
    'win32-x64' { $nodeBytes = 41178511; $nodeSha = '879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53'; $nodeExeSha = '0f5adbd4ce3862a1e2105a32f0eeef8343ce57292547ca2e41b2f82ffb86dc73' }
    default { Fail 'unsupported Main verification architecture' }
  }
  $architecture = if ($Target -ceq 'win32-arm64') { 'arm64' } else { 'x64' }
  $nodeBase = 'node-v' + $MainNodeVersion + '-win-' + $architecture
  $nodeZip = Join-Path $PrivateTemp 'pinned-node.zip'
  $nodeStage = Join-Path $PrivateTemp 'node'
  $source = Join-Path $PrivateTemp 'install-main-verify.mjs'
  $verifiedArchive = Join-Path $PrivateTemp 'main-native.zip'
  Write-Step 1 'Preparing secure installer'
  Save-BoundedHttpsFile $MainVerifyUrl $source $MainVerifyBytes
  Assert-NormalFile $source $MainVerifyBytes $MainVerifyBytes | Out-Null
  if ((Get-Sha256 $source) -cne $MainVerifySha256) { Fail 'Main verifier code digest is invalid' }
  $node = Join-Path (Join-Path $nodeStage $nodeBase) 'node.exe'
  Write-Step 2 'Preparing verified runtime'
  $installedNode = Get-VerifiedInstalledMainNode $nodeExeSha
  if ($null -ne $installedNode) {
    [IO.Directory]::CreateDirectory((Join-Path $nodeStage $nodeBase)) | Out-Null
    [IO.File]::Copy($installedNode, $node, $false)
    Assert-NormalFile $node 1 200000000 | Out-Null
    if ((Get-Sha256 $node) -cne $nodeExeSha) { Fail 'staged installed Node digest is invalid' }
  } else {
    $nodeUrl = 'https://nodejs.org/dist/v' + $MainNodeVersion + '/' + $nodeBase + '.zip'
    Save-BoundedHttpsFile $nodeUrl $nodeZip $nodeBytes
    Assert-NormalFile $nodeZip $nodeBytes $nodeBytes | Out-Null
    if ((Get-Sha256 $nodeZip) -cne $nodeSha) { Fail 'pinned Node SHA-256 is invalid' }
    [IO.Directory]::CreateDirectory($nodeStage) | Out-Null
    # Windows ships native bsdtar; avoid slow PowerShell ZIP expansion and PATH discovery.
    $nativeTar = Join-Path $env:WINDIR 'System32\tar.exe'
    Assert-NormalFile $nativeTar 1 5000000 | Out-Null
    $previousPreference = $ErrorActionPreference
    try { $ErrorActionPreference = 'Continue'; $tarOutput = @(& $nativeTar '-xf' $nodeZip '-C' $nodeStage 2>&1); $tarExit = $LASTEXITCODE }
    finally { $ErrorActionPreference = $previousPreference }
    if ($tarExit -ne 0) { Fail 'verified pinned Node ZIP extraction failed' }
    Assert-NormalFile $node 1 200000000 | Out-Null
    if ((Get-Sha256 $node) -cne $nodeExeSha) { Fail 'pinned Node executable digest is invalid' }
  }
  $nativeTar = Join-Path $env:WINDIR 'System32\tar.exe'
  Assert-NormalFile $nativeTar 1 5000000 | Out-Null
  # HTTPS/download/Node/content verification precede all execution.
  Write-Step 3 'Downloading and verifying Equinox Local'
  $receipt = @(Invoke-PinnedMainNode $node @($source, '--target', $Target, '--output', $verifiedArchive, '--pointer-output', (Join-Path $PrivateTemp 'main-signed-pointer.json')) -ShowDownloadProgress)
  Assert-NormalFile $verifiedArchive 1 $MaxArtifactBytes | Out-Null
  if ($receipt.Count -ne 1) { Fail 'signed Main verifier produced an unexpected receipt' }
  try { $parsed = $receipt[0] | ConvertFrom-Json -ErrorAction Stop }
  catch { Fail 'signed Main verification receipt is invalid' }
  if ($parsed.target -cne $Target -or $parsed.sourceSha -notmatch '^[a-f0-9]{40}$' -or
      $parsed.version -notmatch '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' -or
      $parsed.artifactSha256 -notmatch '^[a-f0-9]{64}$' -or
      [long]$parsed.artifactBytes -ne (Get-Item -LiteralPath $verifiedArchive).Length) {
    Fail 'signed Main archive receipt mismatch'
  }
  Write-Info 'Signed archive download and SHA-256 verified'
  $mainExtracted = Join-Path $PrivateTemp 'main-extracted'
  [IO.Directory]::CreateDirectory($mainExtracted) | Out-Null
  $previousPreference = $ErrorActionPreference
    try { $ErrorActionPreference = 'Continue'; $nativeOutput = @(& $nativeTar '-xf' $verifiedArchive '-C' $mainExtracted 2>&1); $tarExit = $LASTEXITCODE }
    finally { $ErrorActionPreference = $previousPreference }
  if ($tarExit -ne 0) { Fail 'verified Main ZIP candidate could not be unpacked' }
  Write-Info 'Signed archive unpacked'
  $candidate = Join-Path $mainExtracted 'release'
  Assert-NormalDirectory $candidate $false | Out-Null
  $inspector = Join-Path $candidate 'equinox-local-first-install.js'
  Assert-NormalFile $inspector 1 2097152 | Out-Null
  $admitted = @(Invoke-PinnedMainNode $node @($inspector, '--inspect-signed-main', '--staged-release', $candidate, '--source-sha', ([string]$parsed.sourceSha), '--version', ([string]$parsed.version), '--target', $Target, '--signed-pointer-file', (Join-Path $PrivateTemp 'main-signed-pointer.json'), '--desktop-lifecycle', 'electron-v1'))
  if ($admitted.Count -ne 1) { Fail 'Main native candidate exact source SHA admission failed' }
  try { $matched = $admitted[0] | ConvertFrom-Json -ErrorAction Stop }
  catch { Fail 'Main native candidate admission receipt is invalid' }
  if ($matched.status -cne 'admitted' -or $matched.sourceSha -cne $parsed.sourceSha -or
      $matched.version -cne $parsed.version -or $matched.target -cne $Target -or
      $matched.runtimeContractSha256 -cne $parsed.runtimeContractSha256 -or
      $matched.artifactSha256 -cne $parsed.artifactSha256 -or
      [long]$matched.artifactBytes -ne [long]$parsed.artifactBytes) {
    Fail 'Main native candidate admission changed the signed identity'
  }
  $script:CanRecoverRetirement = ($null -ne $matched.PSObject.Properties['retirementRecovery'] -and $matched.retirementRecovery -ceq 'v1')
  $script:CanPlaceMainReleaseInStore = ($null -ne $matched.PSObject.Properties['freshPlacement'] -and $matched.freshPlacement -ceq 'native-store-v1')
  Write-Info "Verified version $($parsed.version) ($Target)"
  Write-Output $receipt[0]
}

# This is a one-shot replacement of product EXECUTABLES, not an update of
# the prior source. Preserve config, secrets, workspace, tunnel, downloads and
# browser personal state in place. Retire only exact product-owned executable
# roots and selectors. No old-version backup or rollback is created.
# Ownership includes product scripts executed by system PowerShell and native
# messaging helpers, not just executables whose own path is under installRoot.
function Test-ExistingEquinoxOwnedProcess($Process, [string]$InstallRoot, [string]$ProgramRoot) {
  $executable = ([string]$Process.ExecutablePath).Replace('/', '\')
  if ([string]::IsNullOrWhiteSpace($executable)) { return $false }
  $full = [IO.Path]::GetFullPath($executable)
  $app = [IO.Path]::GetFullPath((Join-Path $ProgramRoot 'EquinoxLocal.exe'))
  if ([string]::Equals($full, $app, [StringComparison]::OrdinalIgnoreCase)) { return $true }
  foreach ($root in @('releases','runtime','state\main-update')) {
    $prefix = [IO.Path]::GetFullPath((Join-Path $InstallRoot $root)).TrimEnd('\') + '\'
    if ($full.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { return $true }
  }
  # Stock Windows PowerShell 5.1 or an external Node/Git executable can run
  # an exact product-owned entrypoint without itself residing in the product.
  $name = [string]$Process.Name
  if ($name -notin @('node.exe','powershell.exe','pwsh.exe','git.exe')) { return $false }
  $args = ([string]$Process.CommandLine).Replace('/', '\')
  $managedRoot = [IO.Path]::GetFullPath((Join-Path $InstallRoot 'state\main-update')).TrimEnd('\') + '\'
  $pattern = [regex]::Escape($managedRoot) + '[^"\r\n]+\.(?:js|mjs|ps1|git)(?:"|\s|$)'
  return [regex]::IsMatch($args,$pattern,[Text.RegularExpressions.RegexOptions]::IgnoreCase)
}
# Chrome can restart its still-registered OLD Native Messaging host after the
# previous WPF shuts down. Its old executable then pins the immutable Main
# directory even while the new independently signed installer is ready.
# Temporarily hide ONLY the verified, exclusively product-owned HKCU Chrome
# host registration while retiring the old runtime. On failed installation
# restore the same registration if cleanup fails before the new install.
# The verified new release re-registers its host after reinstall.
function Suspend-OldEquinoxChromeHost([string]$InstallRoot) {
  $subkey = 'Software\Google\Chrome\NativeMessagingHosts\dev.equinox.browser'
  $parent = 'Software\Google\Chrome\NativeMessagingHosts'
  $manifest = [IO.Path]::GetFullPath((Join-Path $InstallRoot 'browser\native-messaging\dev.equinox.browser.json'))
  $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($subkey, $false)
  if ($null -eq $key) { return $null }
  try {
    if ($key.SubKeyCount -ne 0 -or $key.ValueCount -ne 1 -or
        $key.GetValueKind('') -ne [Microsoft.Win32.RegistryValueKind]::String -or
        -not [string]::Equals([string]$key.GetValue('', $null), $manifest, [StringComparison]::OrdinalIgnoreCase)) {
      Fail 'existing Chrome Native Messaging registration is not exclusively owned by Equinox Local'
    }
  } finally { $key.Dispose() }
  Assert-NormalFile $manifest 1 16384 | Out-Null
  $record = Get-Content -LiteralPath $manifest -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
  $launcher = [IO.Path]::GetFullPath([string]$record.path)
  $allowedRoots = @('state\main-update', 'releases') | ForEach-Object {
    [IO.Path]::GetFullPath((Join-Path $InstallRoot $_)).TrimEnd('\') + '\'
  }
  $ownedLauncher = $false
  foreach ($prefix in $allowedRoots) {
    if ($launcher.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { $ownedLauncher = $true }
  }
  if ($record.name -cne 'dev.equinox.browser' -or $record.type -cne 'stdio' -or
      @($record.allowed_origins).Count -ne 1 -or
      [string]::IsNullOrWhiteSpace([string]$record.path) -or
      -not [IO.Path]::IsPathRooted([string]$record.path) -or
      -not $ownedLauncher -or
      -not $launcher.EndsWith('\runtime\browser\equinox-browser-native-host.exe', [StringComparison]::OrdinalIgnoreCase)) {
    Fail 'old Chrome Native Messaging manifest does not identify a product-owned Main launcher'
  }
  $registry = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($parent, $true)
  if ($null -eq $registry) { Fail 'Chrome Native Messaging registry parent is inaccessible' }
  try {
    $registry.DeleteSubKey('dev.equinox.browser', $false)
  } finally { $registry.Dispose() }
  return [pscustomobject]@{ Subkey=$subkey; Manifest=$manifest }
}
function Restore-OldEquinoxChromeHost($Suspended) {
  if ($null -eq $Suspended) { return }
  # Never leave the old installation without its browser bridge after a
  # failed reinstall. Refuse to overwrite a foreign registrant.
  Assert-NormalFile $Suspended.Manifest 1 16384 | Out-Null
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($Suspended.Subkey)
  if ($null -eq $key) { Fail 'old Chrome Native Messaging registration could not be restored' }
  try {
    $value = $key.GetValue('', $null)
    if ($null -ne $value -and -not [string]::Equals([string]$value, [string]$Suspended.Manifest, [StringComparison]::OrdinalIgnoreCase)) {
      Fail 'Chrome Native Messaging registration changed ownership during reinstall'
    }
    $key.SetValue('', [string]$Suspended.Manifest, [Microsoft.Win32.RegistryValueKind]::String)
  } finally { $key.Dispose() }
}

# CIM supplies the command line and exact ownership classification once per
# inventory. Pin a live process handle, then corroborate image and creation
# time immediately before acting. The retained handle prevents PID recycling
# while taskkill runs. CIM truncates FILETIME to microsecond precision.
function Get-VerifiedLiveEquinoxProcess($Snapshot) {
  # Windows PowerShell's Get-Process cmdlet repeatedly enumerates processes.
  # The direct PID lookup retains the same pinned handle and identity checks.
  try { $process = [Diagnostics.Process]::GetProcessById([int]$Snapshot.ProcessId) }
  catch [ArgumentException] { return $null }
  $admitted = $false
  try {
    $null = $process.Handle
    if ($process.HasExited) { return $null }
    $difference = [Math]::Abs(($process.StartTime.ToUniversalTime() - $Snapshot.CreationDate.ToUniversalTime()).Ticks)
    if ($difference -ge 10 -or -not [string]::Equals($process.MainModule.FileName, [string]$Snapshot.ExecutablePath, [StringComparison]::OrdinalIgnoreCase)) { return $null }
    if ($process.HasExited) { return $null }
    $admitted = $true
    return $process
  } catch {
    # Vanished processes are normal. An inaccessible surviving process must
    # not be mistaken for a stopped or verified owner.
    try { if ($process.HasExited) { return $null } } catch {}
    $current = Get-CimInstance Win32_Process -Filter ("ProcessId = " + [int]$Snapshot.ProcessId) -ErrorAction Stop
    if ($null -eq $current -or $current.CreationDate -ne $Snapshot.CreationDate) { return $null }
    throw
  } finally {
    if (-not $admitted) { $process.Dispose() }
  }
}

function Stop-ExistingEquinoxExecutables([string]$InstallRoot, [string]$ProgramRoot, [object[]]$InitialInventory = $null) {
  # Reuse the pre-retirement snapshot for shell discovery and the first pass.
  # Every subsequent pass is a fresh full OS inventory, including the final
  # proof that no owned process remains. Never accept the initial snapshot
  # alone as evidence that the installation is stopped.
  if ($null -eq $InitialInventory) { $InitialInventory = @(Get-CimInstance Win32_Process -ErrorAction Stop) }
  # Shut down the verified old product shell TREE before stopping individual
  # children. Stop-Process on only the root leaves detached old Node/job
  # helpers running, and those processes can keep the previous native-store
  # executable directory alive throughout the rename transaction.
  $app = [IO.Path]::GetFullPath((Join-Path $ProgramRoot 'EquinoxLocal.exe'))
  $systemKill = Join-Path ([Environment]::SystemDirectory) 'taskkill.exe'
  $oldShells = @($InitialInventory | Where-Object {
    $_.Name -eq 'EquinoxLocal.exe' -and [string]::Equals([string]$_.ExecutablePath, $app, [StringComparison]::OrdinalIgnoreCase)
  })
  # Stop shell trees before their Electron children. Each live handle is
  # verified against the original ownership snapshot before termination.
  $shellIds = @($oldShells | ForEach-Object { [int]$_.ProcessId })
  $orderedShells = @($oldShells | Where-Object { [int]$_.ParentProcessId -notin $shellIds }) + @($oldShells | Where-Object { [int]$_.ParentProcessId -in $shellIds })
  foreach ($shell in $orderedShells) {
    $live = Get-VerifiedLiveEquinoxProcess $shell
    if ($null -eq $live) { continue }
    # taskkill /T terminates only descendants of this exact, revalidated
    # signed product shell root, never all instances of a process by name.
    # taskkill can return nonzero if a verified descendant exits during /T.
    # PowerShell 5.1 turns native stderr into an error record even when 2>$null
    # is used. Suppress only this benign race; always re-query exact owned
    # process identities below and fail if any owned process remains.
    $previousPreference = $ErrorActionPreference
    try {
      $ErrorActionPreference = 'SilentlyContinue'
      & $systemKill /PID ([string]$shell.ProcessId) /T /F 2>$null | Out-Null
    } finally {
      $ErrorActionPreference = $previousPreference
      $live.Dispose()
    }
  }
  # The old supervisor may relaunch children while exiting, and Chrome may
  # still hold a Native Messaging host. Re-query exact OS identities until no
  # owned processes remain; never terminate a same-PID foreign replacement.
  $inventory = $InitialInventory
  for ($attempt = 0; $attempt -lt 24; $attempt++) {
    $owned = @($inventory | Where-Object {
      Test-ExistingEquinoxOwnedProcess $_ $InstallRoot $ProgramRoot
    })
    if ($attempt -gt 0 -and $owned.Count -eq 0) { return }
    foreach ($item in $owned) {
      $live = Get-VerifiedLiveEquinoxProcess $item
      if ($null -eq $live) { continue }
      try { $live.Kill() }
      catch { if (-not $live.HasExited) { throw } }
      finally { $live.Dispose() }
    }
    if ($owned.Count -gt 0) { Start-Sleep -Milliseconds 400 }
    $inventory = @(Get-CimInstance Win32_Process -ErrorAction Stop)
  }
  $remains=@($inventory | Where-Object {
    Test-ExistingEquinoxOwnedProcess $_ $InstallRoot $ProgramRoot
  } | ForEach-Object { "$($_.Name):$($_.ProcessId)" })
  if ($remains.Count -eq 0) { return }
  Fail ('old Equinox Local processes still hold the runtime: ' + ($remains -join ', '))
}

function Get-ExecutableReplacementPaths([string]$InstallRoot) {
  $localRoot = [IO.Path]::GetDirectoryName($InstallRoot)
  return @(
    [pscustomobject]@{ Name='releases'; Path=(Join-Path $InstallRoot 'releases') },
    [pscustomobject]@{ Name='runtime'; Path=(Join-Path $InstallRoot 'runtime') },
    [pscustomobject]@{ Name='main-update'; Path=(Join-Path $InstallRoot 'state\main-update') },
    [pscustomobject]@{ Name='current-version'; Path=(Join-Path $InstallRoot 'current-version.json') },
    [pscustomobject]@{ Name='program'; Path=(Join-Path $localRoot 'Programs\Equinox Local') },
    [pscustomobject]@{ Name='native-messaging'; Path=(Join-Path $InstallRoot 'browser\native-messaging\dev.equinox.browser.json') }
  )
}
function Get-NormalExistingEntry([string]$Path) {
  $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
  if ($null -ne $item -and (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0)) {
    Fail 'existing managed executable entry is a symbolic link or junction; refusing replacement'
  }
  return $item
}
# An update is the exact same verified fresh install. No second updater.
# A temporary executable-only safety copy is removed AFTER health succeeds.
# Never irreversibly delete a working installation before the new signed
# release has started, passed health checks and returned its exact receipt.
# Keep the old executable-only entries on the same volume so renames are fast.
function Restore-PreviousEquinoxExecutables([string]$InstallRoot, [string]$SavedRoot, [bool]$CleanNewOnly = $false) {
  $programRoot = Join-Path ([IO.Path]::GetDirectoryName($InstallRoot)) 'Programs\Equinox Local'
  Stop-ExistingEquinoxExecutables $InstallRoot $programRoot
  foreach ($entry in @(Get-ExecutableReplacementPaths $InstallRoot)) {
    $saved = Join-Path $SavedRoot ([string]$entry.Name)
    $current = Get-NormalExistingEntry ([string]$entry.Path)
    if ($null -eq (Get-NormalExistingEntry $saved)) {
      # After B started, this is a product-only path absent in A; remove
      # B's partial install. During a failed A preservation, however, entries
      # not yet moved still belong to A and MUST be left untouched.
      if ($CleanNewOnly -and $null -ne $current) {
        Remove-Item -LiteralPath ([string]$entry.Path) -Recurse -Force -ErrorAction Stop
      }
      continue
    }
    if ($null -ne $current) {
      Remove-Item -LiteralPath ([string]$entry.Path) -Recurse -Force -ErrorAction Stop
    }
    Move-Item -LiteralPath $saved -Destination ([string]$entry.Path) -ErrorAction Stop
  }
  if (Test-Path -LiteralPath $SavedRoot) {
    Remove-Item -LiteralPath $SavedRoot -ErrorAction Stop
  }
}
# If a signed B fails, restoring old files is not enough when the previous
# app shell was running before the installer stopped it. Relaunch ONLY that
# exact, restored product-owned shell; do not start a previously closed app.
function Resume-PreviousEquinoxShell([string]$ProgramRoot, [bool]$WasRunning) {
  if (-not $WasRunning) { return }
  $shellPath = [IO.Path]::GetFullPath((Join-Path $ProgramRoot 'EquinoxLocal.exe'))
  Assert-NormalFile $shellPath 1 $MaxShellExecutableBytes | Out-Null
  $alreadyRunning = @(Get-CimInstance Win32_Process -Filter "Name='EquinoxLocal.exe'" -ErrorAction Stop | Where-Object {
    [string]::Equals([string]$_.ExecutablePath, $shellPath, [StringComparison]::OrdinalIgnoreCase)
  })
  if ($alreadyRunning.Count -eq 0) {
    Start-Process -FilePath $shellPath -ErrorAction Stop | Out-Null
    Write-Info 'previous signed Equinox Local shell relaunch was requested after rollback'
  }
}

function Preserve-ExistingEquinoxExecutables([string]$InstallRoot, [object[]]$InitialInventory) {
  $savedRoot = Join-Path $InstallRoot '.equinox-main-reinstall-preserved'
  if ($null -ne (Get-NormalExistingEntry $savedRoot)) {
    Fail "previous interrupted installation may be recoverable at $savedRoot; refusing to overwrite it"
  }
  $entries = @(Get-ExecutableReplacementPaths $InstallRoot)
  foreach ($entry in $entries) { Get-NormalExistingEntry ([string]$entry.Path) | Out-Null }
  # Prepare recovery BEFORE stopping an otherwise healthy installed service.
  # This directory can fail to be created (permissions, disk full, etc.).
  # Even a fresh install with no A needs a marker to clean failed B programs.
  [IO.Directory]::CreateDirectory($savedRoot) | Out-Null
  $programRoot = Join-Path ([IO.Path]::GetDirectoryName($InstallRoot)) 'Programs\Equinox Local'
  try {
    Stop-ExistingEquinoxExecutables $InstallRoot $programRoot $InitialInventory
    Write-Info 'Previous executable processes stopped'
  } catch {
    # No old program was moved yet. Avoid leaving an empty recovery marker
    # that would otherwise block the next attempt.
    Remove-Item -LiteralPath $savedRoot -Force -ErrorAction SilentlyContinue
    throw
  }
  $present = @($entries | Where-Object { $null -ne (Get-NormalExistingEntry ([string]$_.Path)) })
  try {
    foreach ($entry in $present) {
      Move-Item -LiteralPath ([string]$entry.Path) -Destination (Join-Path $savedRoot ([string]$entry.Name)) -ErrorAction Stop
    }
  } catch {
    try { Restore-PreviousEquinoxExecutables $InstallRoot $savedRoot }
    catch { Fail "old program files are preserved in $savedRoot; automatic restoration failed" }
    throw
  }
  return $savedRoot
}

function Invoke-EquinoxLocalInstall {
  if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { Fail 'Windows is required' }
  $script:Target = Get-NativeWindowsTarget
  $arch = if ($Target -ceq 'win32-arm64') { 'arm64' } else { 'x86_64' }
  Write-Host ''
  Write-InstallerAccent 'Equinox Local | Installer' Cyan
  Write-Host "Windows / $arch"
  Write-Host ''
  $localAppData = $env:LOCALAPPDATA
  if ([string]::IsNullOrWhiteSpace($localAppData) -or -not [IO.Path]::IsPathRooted($localAppData)) { Fail 'trusted LOCALAPPDATA is required' }
  $installRoot = Join-Path $localAppData 'Equinox Local'
  $stagingRoot = Join-Path $installRoot 'staging'
  Assert-NormalDirectory $installRoot $true | Out-Null
  Assert-NormalDirectory $stagingRoot $true | Out-Null
  $tempRoot = Join-Path ([IO.Path]::GetTempPath()) ('equinox-local-install-' + [Guid]::NewGuid().ToString('N'))
  [IO.Directory]::CreateDirectory($tempRoot) | Out-Null
  try {
    # The SAME fully signed Main ZIP for fresh install, reinstall and update.
    $freshReceipt = @(Invoke-VerifiedMainPreparation $tempRoot)
    if ($freshReceipt.Count -ne 1) { Fail 'signed Main verifier did not return one receipt' }
    try { $main = $freshReceipt[0] | ConvertFrom-Json -ErrorAction Stop }
    catch { Fail 'signed Main verification receipt is malformed' }
    if ($main.sourceSha -notmatch '^[a-f0-9]{40}$' -or $main.target -cne $Target -or
        $main.version -notmatch '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$') {
      Fail 'production Main selector source SHA, target or version is invalid'
    }
    $mainArch = if ($Target -ceq 'win32-arm64') { 'arm64' } else { 'x64' }
    $mainNode = Join-Path (Join-Path (Join-Path $tempRoot 'node') ('node-v' + $MainNodeVersion + '-win-' + $mainArch)) 'node.exe'
    $mainInstaller = Join-Path (Join-Path $tempRoot 'main-extracted') 'release\equinox-local-first-install.js'
    $mainArchive = Join-Path $tempRoot 'main-native.zip'
    $mainSelector = Join-Path $tempRoot 'main-signed-pointer.json'
    Assert-NormalFile $mainNode 1 200000000 | Out-Null
    Assert-NormalFile $mainInstaller 1 2097152 | Out-Null
    Assert-NormalFile $mainArchive 1 $MaxArtifactBytes | Out-Null
    Assert-NormalFile $mainSelector 200 16384 | Out-Null
    # Reuse the exact original installer for fresh install and update.
    # Preserve old product binaries until the exact signed replacement is healthy.
    # No user settings, workspace or secrets are ever moved.
    $programRoot = Join-Path ([IO.Path]::GetDirectoryName($installRoot)) 'Programs\Equinox Local'
    $priorShellPath = [IO.Path]::GetFullPath((Join-Path $programRoot 'EquinoxLocal.exe'))
    Write-Step 4 "Installing Equinox Local $($main.version)"
    Write-Info 'Your settings and data will be preserved.'
    $priorInventory = @(Get-CimInstance Win32_Process -ErrorAction Stop)
    $priorShellWasRunning = @($priorInventory | Where-Object {
      $_.Name -eq 'EquinoxLocal.exe' -and [string]::Equals([string]$_.ExecutablePath, $priorShellPath, [StringComparison]::OrdinalIgnoreCase)
    }).Count -gt 0
    Write-Info 'Previous executable inventory captured'
    if ($script:CanRecoverRetirement) {
      Invoke-PinnedMainNode $mainNode @($mainInstaller,'--retire-completed-reinstall','recover') | Out-Null
    }
    $suspendedHost = Suspend-OldEquinoxChromeHost $installRoot
    Write-Info 'Previous browser host registration checked'
    $savedRoot = $null
    try {
      $savedRoot = Preserve-ExistingEquinoxExecutables $installRoot $priorInventory
      Write-Info 'Previous executable roots preserved'
      # An older published payload may not understand direct placement. Only
      # use it when its authenticated inspector advertised support. Never
      # move a running Node module: place the directory before invoking it.
      if ($script:CanPlaceMainReleaseInStore -and [string]::Equals([IO.Path]::GetPathRoot($tempRoot), [IO.Path]::GetPathRoot($installRoot), [StringComparison]::OrdinalIgnoreCase)) {
        $mainRoot = Join-Path $installRoot 'state\main-update'
        $storeRoot = Join-Path $mainRoot 'native-store'
        $targetRoot = Join-Path $storeRoot $Target
        $payloadRoot = Join-Path $targetRoot ([string]$main.sourceSha)
        foreach ($dir in @((Join-Path $installRoot 'state'),$mainRoot,$storeRoot,$targetRoot)) { Assert-NormalDirectory $dir $true | Out-Null }
        if (Test-Path -LiteralPath $payloadRoot) { Fail 'fresh Main store already exists' }
        [IO.Directory]::CreateDirectory($payloadRoot) | Out-Null
        Assert-NormalDirectory $payloadRoot $false | Out-Null
        $placedRelease = Join-Path $payloadRoot 'release'
        [IO.Directory]::Move([IO.Path]::GetDirectoryName($mainInstaller),$placedRelease)
        $mainInstaller = Join-Path $placedRelease 'equinox-local-first-install.js'
        Assert-NormalFile $mainInstaller 1 2097152 | Out-Null
        Write-Info 'Verified payload placed without a second copy'
      }
      $previousTimings = [Environment]::GetEnvironmentVariable('EQUINOX_LOCAL_INSTALLER_TIMINGS','Process')
      try {
        [Environment]::SetEnvironmentVariable('EQUINOX_LOCAL_INSTALLER_TIMINGS','1','Process')
        $freshResult = @(Invoke-PinnedMainNode $mainNode @($mainInstaller,
          '--install-main-fresh', '--signed-pointer-file', $mainSelector,
          '--archive', $mainArchive, '--desktop-lifecycle', 'electron-v1') -ShowDownloadProgress)
      } finally { [Environment]::SetEnvironmentVariable('EQUINOX_LOCAL_INSTALLER_TIMINGS',$previousTimings,'Process') }
      Write-Step 5 'Confirming healthy installation'
      if ($freshResult.Count -ne 1) { Fail 'signed Main has no verified completion receipt' }
      try { $installed = $freshResult[0] | ConvertFrom-Json -ErrorAction Stop }
      catch { Fail 'signed Main completion receipt is invalid' }
      if ($installed.status -cne 'installed' -or $installed.channel -cne 'main' -or
          $installed.sourceSha -cne $main.sourceSha -or
          $installed.version -cne $main.version -or $installed.target -cne $Target) {
        Fail 'running Main release does not match its exact signed source SHA'
      }
    } catch {
      $failed = $_
      if ($null -ne $savedRoot) {
        Write-Info 'signed Main activation failed; restoring previous program files'
        try { Restore-PreviousEquinoxExecutables $installRoot $savedRoot $true }
        catch { Fail "new install failed; original executable files remain under $savedRoot and must not be deleted" }
      }
      Restore-OldEquinoxChromeHost $suspendedHost
      try { Resume-PreviousEquinoxShell $programRoot $priorShellWasRunning }
      catch { Write-Warning ('old product files were recovered, but shell relaunch failed: ' + $_.Exception.Message) }
      throw $failed
    }
    # Healthy, signed exact-SHA receipt is the sole commit point. A cleanup
    # failure must never undo a running healthy installation.
    if ($null -ne $savedRoot) {
      try {
        if ($script:CanRecoverRetirement) {
          Invoke-PinnedMainNode $mainNode @($mainInstaller,'--retire-completed-reinstall','commit',([string]$main.sourceSha)) | Out-Null
        } else { Remove-Item -LiteralPath $savedRoot -Recurse -Force -ErrorAction Stop }
      }
      catch { Write-Warning "Old executable cleanup was deferred at $savedRoot" }
    }
    Write-Info 'Previous executable cleanup complete or deferred'
    # Use the current user's shell folders, including redirected desktops.
    # Keep each shortcut independent and never replace an existing link.
    foreach ($folder in @('Programs', 'DesktopDirectory')) {
      try {
        $directory = [Environment]::GetFolderPath([Environment+SpecialFolder]$folder)
        if (-not [IO.Path]::IsPathRooted($directory) -or -not [IO.Directory]::Exists($directory)) { continue }
        $shortcutPath = Join-Path $directory 'Equinox Local.lnk'
        if (Test-Path -LiteralPath $shortcutPath) { continue }
        $shell = New-Object -ComObject WScript.Shell
        try {
          $link = $shell.CreateShortcut($shortcutPath)
          $link.TargetPath = $priorShellPath
          $link.WorkingDirectory = $programRoot
          $link.Description = 'Equinox Local'
          $link.Save()
        } finally { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell) }
      } catch { Write-Warning ("Shortcut could not be created in ${folder}: " + $_.Exception.Message) }
    }
    Write-Host ''
    Write-InstallerAccent "[OK] Equinox Local $($main.version) is installed and ready." Green
    Write-Host ''
    return
  } finally {
    if ([IO.Directory]::Exists($tempRoot)) { Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue }
  }
}

if ($MyInvocation.InvocationName -ne '.') {
  try { Invoke-EquinoxLocalInstall }
  catch {
    Write-Host ''
    Write-InstallerAccent ("[ERROR] " + $_.Exception.Message) Red
    # A terminating error remains observable by the managed installer wrapper.
    throw
  }
}
