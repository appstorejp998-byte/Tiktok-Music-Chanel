param(
  [switch]$InstallDependencies,
  [switch]$OpenApp,
  [switch]$RunRendererBuild
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$app = Join-Path $root 'Tiktok Music App'
$engine = Join-Path $root 'Tiktok Studio files'
$output = Join-Path $root 'Video Tiktok'
$log = Join-Path $root ("QA report {0}.txt" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
$results = New-Object System.Collections.Generic.List[string]

function Pass($name, $detail='') { $line = "PASS | $name | $detail"; $results.Add($line); Write-Host $line -ForegroundColor Green }
function Fail($name, $detail='') { $line = "FAIL | $name | $detail"; $results.Add($line); Write-Host $line -ForegroundColor Red }
function Skip($name, $detail='') { $line = "SKIP | $name | $detail"; $results.Add($line); Write-Host $line -ForegroundColor Yellow }
function RunChecked($name, $file, [string[]]$args, $working) {
  & $file @args 2>&1 | Tee-Object -Variable outputLines
  if ($LASTEXITCODE -eq 0) { Pass $name (($outputLines -join ' ') -replace '\s+', ' ') }
  else { Fail $name (($outputLines -join ' ') -replace '\s+', ' ') }
}

"Tiktok Windows QA - $(Get-Date)" | Set-Content $log -Encoding UTF8
Write-Host "Project: $root" -ForegroundColor Cyan

if (-not (Test-Path $app)) { Fail 'Tiktok Music App folder' 'Missing'; exit 1 }
if (-not (Test-Path $engine)) { Fail 'Tiktok Studio files folder' 'Missing'; exit 1 }
if (-not (Test-Path $output)) { Fail 'Video Tiktok folder' 'Missing'; exit 1 }
Pass 'Project folders'

$node = Get-Command node -ErrorAction SilentlyContinue
$npm = Get-Command npm -ErrorAction SilentlyContinue
$python = Get-Command python -ErrorAction SilentlyContinue
$ffprobe = Get-Command ffprobe -ErrorAction SilentlyContinue
if ($node) { Pass 'Node.js' (& node --version) } else { Fail 'Node.js' 'Not found' }
if ($npm) { Pass 'npm' (& npm --version) } else { Fail 'npm' 'Not found' }
if ($python) { Pass 'Python' (& python --version) } else { Fail 'Python' 'Not found' }
if ($ffprobe) { Pass 'ffprobe' ((& ffprobe -version | Select-Object -First 1)) } else { Skip 'ffprobe' 'Not found; install FFmpeg to inspect MP4 metadata' }

if ($InstallDependencies -and $npm) {
  Push-Location $app
  Write-Host 'Installing Windows dependencies with npm ci...' -ForegroundColor Cyan
  & npm ci --no-audit --no-fund 2>&1 | Tee-Object -FilePath (Join-Path $root 'npm-ci.log')
  if ($LASTEXITCODE -eq 0) { Pass 'npm ci' } else { Fail 'npm ci' 'See npm-ci.log' }
  Pop-Location
} elseif (-not (Test-Path (Join-Path $app 'node_modules'))) {
  Skip 'node_modules' 'Missing; rerun with -InstallDependencies'
}

if ($RunRendererBuild -and $npm) {
  Push-Location $app
  & npm run build 2>&1 | Tee-Object -FilePath (Join-Path $root 'renderer-build.log')
  if ($LASTEXITCODE -eq 0 -and (Test-Path (Join-Path $app 'renderer.js'))) { Pass 'Electron renderer build' } else { Fail 'Electron renderer build' 'See renderer-build.log' }
  Pop-Location
} else { Skip 'Electron renderer build' 'Rerun with -RunRendererBuild' }

if ($node) {
  & node --check (Join-Path $app 'main.cjs') 2>&1
  if ($LASTEXITCODE -eq 0) { Pass 'main.cjs syntax' } else { Fail 'main.cjs syntax' }
  & node --check (Join-Path $app 'renderer.js') 2>&1
  if ($LASTEXITCODE -eq 0) { Pass 'renderer.js syntax' } else { Fail 'renderer.js syntax' }
}
if ($python) {
  $py = @'
import ast, pathlib, sys
root = pathlib.Path(sys.argv[1])
for name in ("tiktok_ai.py", "render_tiktok.py"):
    ast.parse((root/name).read_text(encoding="utf-8"), filename=name)
    print(name + " AST OK")
'@
  $tmp = Join-Path $env:TEMP 'tiktok_ast_check.py'
  $py | Set-Content $tmp -Encoding UTF8
  & python $tmp $engine 2>&1
  if ($LASTEXITCODE -eq 0) { Pass 'Python AST' } else { Fail 'Python AST' }
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
}

$videos = Get-ChildItem $output -Filter '*.mp4' -File -ErrorAction SilentlyContinue
if ($videos.Count -gt 0) { Pass 'MP4 outputs exist' "$($videos.Count) file(s)" } else { Fail 'MP4 outputs exist' 'No MP4 found' }
if ($ffprobe) {
  foreach ($video in $videos) {
    $probe = & ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,r_frame_rate -show_entries format=duration -of default=noprint_wrappers=1 $video.FullName 2>&1
    if ($LASTEXITCODE -eq 0 -and $probe -match 'codec_name=' -and $probe -match 'width=1080' -and $probe -match 'height=1920') { Pass "MP4 metadata: $($video.Name)" (($probe -join ' ') -replace '\s+', ' ') } else { Fail "MP4 metadata: $($video.Name)" (($probe -join ' ') -replace '\s+', ' ') }
  }
}

if ($OpenApp) {
  $electron = Join-Path $app 'node_modules\.bin\electron.cmd'
  if (Test-Path $electron) {
    Write-Host 'Launching Electron. Close the app after manual checks.' -ForegroundColor Cyan
    Start-Process -FilePath $electron -WorkingDirectory $app
    Pass 'Electron launch' 'Window started; perform manual checklist'
  } else { Fail 'Electron launch' 'electron.cmd missing; run with -InstallDependencies' }
} else { Skip 'Electron launch' 'Rerun with -OpenApp' }

$results | Out-File $log -Encoding UTF8 -Append
Write-Host "`nReport saved: $log" -ForegroundColor Cyan
Write-Host 'Manual checks still required: search, select correct song, preview, lyrics, translation, export with/without audio, cancel.' -ForegroundColor Yellow
