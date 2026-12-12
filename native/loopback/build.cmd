@echo off
rem Compila hz-loopback.exe con las Build Tools de Visual Studio (x64).
setlocal
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
for /f "usebackq delims=" %%i in (`call "%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set VS=%%i
if not defined VS (
  echo No se encontraron las Build Tools de Visual Studio con C++.
  exit /b 1
)
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cd /d "%~dp0"
if not exist "..\..\resources" mkdir "..\..\resources"
cl /nologo /O2 /EHsc /std:c++17 /W3 /DUNICODE /D_UNICODE loopback.cpp /Fe:..\..\resources\hz-loopback.exe /link ole32.lib mmdevapi.lib || exit /b 1
del /q loopback.obj 2>nul
echo Listo: resources\hz-loopback.exe
