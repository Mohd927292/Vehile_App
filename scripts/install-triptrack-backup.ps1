# Install per-user daily Firestore snapshots without putting secrets in the task.
$ErrorActionPreference = 'Stop'
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$name = 'TripTrack - daily Firestore backup'
$folder = Join-Path $env:LOCALAPPDATA 'TripTrack\Backups'
$source = Join-Path $PSScriptRoot 'backup-triptrack.py'
$runner = Join-Path $folder 'backup-triptrack.py'
$python = (Get-Command pythonw.exe -CommandType Application | Select-Object -First 1).Source
if (-not $python -or -not (Test-Path -LiteralPath "$env:LOCALAPPDATA\Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd")) {
  throw 'Install Python 3 for Windows and the Google Cloud CLI in the current user profile.'
}
$previous = Get-ScheduledTask -TaskName $name -TaskPath '\' -ErrorAction SilentlyContinue
if ($previous -and ($previous.Actions.Count -ne 1 -or $previous.Actions[0].Arguments -ne "-I ""$runner""")) {
  throw 'A different task uses this name.'
}

New-Item -ItemType Directory -Path $folder -Force | Out-Null
if ((Get-Item -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint) {
  throw 'The backup folder must not be a link.'
}
$acl = [System.Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in @($identity.User.Value, 'S-1-5-18', 'S-1-5-32-544')) {
  $account = [System.Security.Principal.SecurityIdentifier]::new($sid)
  $acl.SetAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new(
    $account, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
}
if ($PSVersionTable.PSVersion.Major -ge 7) {
  [IO.FileSystemAclExtensions]::SetAccessControl([IO.DirectoryInfo]::new($folder), $acl)
} else {
  [IO.Directory]::SetAccessControl($folder, $acl)
}
Copy-Item -LiteralPath $source -Destination $runner -Force
if ((Get-FileHash -LiteralPath $runner).Hash -ne (Get-FileHash -LiteralPath $source).Hash) {
  throw 'Installed script does not match the source.'
}
$action = New-ScheduledTaskAction -Execute $python -Argument "-I ""$runner""" -WorkingDirectory $folder
$trigger = New-ScheduledTaskTrigger -Daily -At '17:10'
$principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RunOnlyIfNetworkAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -Priority 5 -RestartCount 1 -RestartInterval (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName $name -TaskPath '\' -Description 'Encrypted TripTrack Firestore snapshots. Read only. Keep seven completed days.' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Get-ScheduledTaskInfo -TaskName $name -TaskPath '\' | Select-Object TaskName,NextRunTime
