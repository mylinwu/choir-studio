param(
    [switch]$Offline,
    [ValidateSet('all', 'setup', 'offline')][string]$Bundles = 'all',
    [ValidateSet('patch', 'minor', 'major')][string]$Bump = 'patch',
    [ValidateRange(0, 2147483647)][int]$KeepReleases = 1,
    [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$releaseArgs = @("$PSScriptRoot/release.py", '--platform', 'windows', '--bump', $Bump, '--keep-releases', $KeepReleases)
if ($Offline) { $Bundles = 'offline' }
$releaseArgs += @('--windows-bundles', $Bundles)
if ($DryRun) { $releaseArgs += '--dry-run' }
python @releaseArgs
if ($LASTEXITCODE) { throw "构建或发布失败，请查看上方错误" }
