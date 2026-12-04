@echo off
rem VRF Viewer: converts new VALORANT replays and opens the 2D viewer.
rem   vrf.cmd            - convert everything new in %LOCALAPPDATA%\VALORANT\Saved\Demos and open the viewer
rem   vrf.cmd --force    - reconvert all replays
setlocal
cd /d "%~dp0"

set "EXE=converter\bin\Release\net10.0\VrfViewer.exe"
if not exist "%EXE%" (
  echo Building converter...
  dotnet build converter\VrfConvert.csproj -c Release -v q || goto :error
)

"%EXE%" "%LOCALAPPDATA%\VALORANT\Saved\Demos" data %*
start "" "%~dp0viewer\index.html"
exit /b 0

:error
echo Build failed. Is the .NET 10 SDK installed?
pause
exit /b 1
