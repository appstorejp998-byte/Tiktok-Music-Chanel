$project = (Resolve-Path $PSScriptRoot).Path
$stale = Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -like "*$project*" }
foreach ($process in $stale) {
  Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
}
npm start
