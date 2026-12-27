@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "version=v22.24.0"
set "platform="
set "arch=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "arch=%PROCESSOR_ARCHITEW6432%"
if /i "%arch%"=="AMD64" set "platform=win-x64"
if /i "%arch%"=="ARM64" set "platform=win-arm64"
if not defined platform (
  echo MEGA requires x64 or ARM64 Windows.
  goto failed
)

set "name=node-%version%-%platform%"
set "runtime=%CD%\.runtime"
if exist "%runtime%\%name%\npm.cmd" goto dependencies
echo Downloading Node.js %version% with npm...
powershell.exe -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue';" ^
  "$zip = $env:name + '.zip'; $tempDir = Join-Path $env:runtime ([guid]::NewGuid().ToString());" ^
  "New-Item -ItemType Directory -Path $tempDir -Force | Out-Null;" ^
  "try {" ^
  "  $path = Join-Path $tempDir $zip;" ^
  "  Invoke-WebRequest -UseBasicParsing -Uri ('https://nodejs.org/dist/' + $env:version + '/' + $zip) -OutFile $path;" ^
  "  $expected = Get-Content -LiteralPath 'node-shasums.txt' | Where-Object { $_.EndsWith('  ' + $zip) };" ^
  "  if ($expected -ne ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash + '  ' + $zip)) { throw 'Invalid Node.js checksum' };" ^
  "  Expand-Archive -LiteralPath $path -DestinationPath $tempDir;" ^
  "  Move-Item -LiteralPath (Join-Path $tempDir $env:name) -Destination $env:runtime;" ^
  "} finally { Remove-Item -LiteralPath $tempDir -Recurse -Force }"
if errorlevel 1 goto failed

:dependencies
set "PATH=%runtime%\%name%;%PATH%"
set "npm_config_cache=%runtime%\npm-cache"
call "%runtime%\%name%\npm.cmd" ci --omit=optional --no-audit --no-fund
if errorlevel 1 goto failed
echo MEGA installed. Start with .runtime\%name%\node.exe server.js
popd
exit /b 0

:failed
echo MEGA installation failed.
popd
exit /b 1
