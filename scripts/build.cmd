@echo off
setlocal EnableExtensions

set "REPO_ROOT=%~dp0.."
for %%I in ("%REPO_ROOT%") do set "REPO_ROOT=%%~fI"
cd /d "%REPO_ROOT%"

set "PROFILE=lean"
set "TARGET=all"
set "DO_SYNC=0"
set "GEN_ONLY=0"
set "JOBS=10"
set "PINNED_REV=4d790f9eb4c8abe65b8aaa3feba664e7c734ba56"

:parse_args
if "%~1"=="" goto :args_done
if /i "%~1"=="lean" ( set "PROFILE=lean" & shift & goto :parse_args )
if /i "%~1"=="baseline" ( set "PROFILE=baseline" & shift & goto :parse_args )
if /i "%~1"=="--target" (
    if "%~2"=="" ( echo [ERROR] --target requires all^|browser^|echo & exit /b 2 )
    set "TARGET=%~2"
    shift & shift & goto :parse_args
)
if /i "%~1"=="--no-sync" ( set "DO_SYNC=0" & shift & goto :parse_args )
if /i "%~1"=="--sync" ( set "DO_SYNC=1" & shift & goto :parse_args )
if /i "%~1"=="--gen-only" ( set "GEN_ONLY=1" & shift & goto :parse_args )
if /i "%~1"=="--jobs" (
    if "%~2"=="" ( echo [ERROR] --jobs requires a positive integer & exit /b 2 )
    set "JOBS=%~2" & shift & shift & goto :parse_args
)
if /i "%~1"=="-j" (
    if "%~2"=="" ( echo [ERROR] -j requires a positive integer & exit /b 2 )
    set "JOBS=%~2" & shift & shift & goto :parse_args
)
if /i "%~1"=="--help" goto :usage
if /i "%~1"=="-h" goto :usage
echo [ERROR] Unknown argument: %~1
goto :usage

:usage
echo.
echo Usage: scripts\build.cmd [lean^|baseline] [--target all^|browser^|echo] [--sync^|--no-sync] [--gen-only] [--jobs N]
echo.
echo   lean                Use config\args.lean.gn -^> src\out\Lean ^(default^)
echo   baseline            Use config\args.baseline.gn -^> src\out\Baseline
echo   --target all        Build chrome, mini_installer, and echo_shell ^(default^)
echo   --target browser    Build chrome and mini_installer only
echo   --target echo       Build echo_shell ^(Electron alternative^) only
echo   --sync              Run gclient sync before generating/building
echo   --no-sync           Skip gclient sync ^(default^)
echo   --gen-only          Run gn gen only
echo   --jobs N            Ninja concurrency ^(default: 10^)
echo.
exit /b 0

:args_done
if /i "%PROFILE%"=="baseline" (
    set "OUT_DIR=out\Baseline"
    set "ARGS_SRC=%REPO_ROOT%\config\args.baseline.gn"
) else (
    set "OUT_DIR=out\Lean"
    set "ARGS_SRC=%REPO_ROOT%\config\args.lean.gn"
)

if not exist "%ARGS_SRC%" (
    echo [ERROR] Missing GN args file: %ARGS_SRC%
    exit /b 1
)

if exist "%REPO_ROOT%\depot_tools" set "PATH=%REPO_ROOT%\depot_tools;%PATH%"
set "DEPOT_TOOLS_WIN_TOOLCHAIN=0"

rem Pre-flight Visual Studio 2026 (18.x) + ATLMFC + Windows 11 SDK 10.0.28000+ check
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" (
    echo [ERROR] Visual Studio Installer not found: "%VSWHERE%"
    exit /b 1
)

set "VS_PATH="
for /f "usebackq delims=" %%I in (`call "%VSWHERE%" -products * -version "[18.0,19.0)" -requires Microsoft.VisualStudio.Component.VC.ATLMFC -property installationPath`) do (
    set "VS_PATH=%%I"
)
if not defined VS_PATH (
    echo [ERROR] Visual Studio 2026 ^(18.x^) with C++ ATLMFC component not found.
    exit /b 1
)
set "vs2026_install=%VS_PATH%"

set "WIN11_SDK_DIR="
for /d %%D in ("%ProgramFiles(x86)%\Windows Kits\10\Include\10.0.28*") do (
    set "WIN11_SDK_DIR=%%D"
)
if not defined WIN11_SDK_DIR (
    echo [ERROR] Windows 11 SDK 10.0.28000.0+ not found under "%ProgramFiles(x86)%\Windows Kits\10\Include".
    exit /b 1
)

echo [INFO] Repo Root  : %REPO_ROOT%
echo [INFO] Profile    : %PROFILE% ^(%ARGS_SRC% -^> src\%OUT_DIR%^)
echo [INFO] Target     : %TARGET%
echo [INFO] VS Path    : %VS_PATH%
echo [INFO] Win11 SDK  : %WIN11_SDK_DIR%
echo [INFO] Jobs       : %JOBS%

if not exist "%REPO_ROOT%\src\.git" (
    echo [ERROR] Chromium checkout not found at "%REPO_ROOT%\src".
    exit /b 1
)

if "%DO_SYNC%"=="1" (
    echo [STEP] Running gclient sync ^(pinned %PINNED_REV%^)...
    call gclient sync --no-history --revision src@%PINNED_REV% -j 4 || exit /b 1
)

cd /d "%REPO_ROOT%\src" || exit /b 1
if not exist "%OUT_DIR%" mkdir "%OUT_DIR%" || exit /b 1
copy /y "%ARGS_SRC%" "%OUT_DIR%\args.gn" >nul || exit /b 1

echo [STEP] Running gn gen %OUT_DIR% --fail-on-unused-args ...
call gn gen "%OUT_DIR%" --fail-on-unused-args || exit /b 1

if "%GEN_ONLY%"=="1" (
    echo [DONE] GN generation succeeded for src\%OUT_DIR%.
    exit /b 0
)

if /i "%TARGET%"=="browser" (
    set "NINJA_TARGETS=chrome mini_installer"
) else if /i "%TARGET%"=="echo" (
    set "NINJA_TARGETS=echo_shell"
) else (
    set "NINJA_TARGETS=chrome mini_installer echo_shell"
)

echo [STEP] Building %NINJA_TARGETS% ^(-j %JOBS%^)...
call autoninja -C "%OUT_DIR%" -j %JOBS% %NINJA_TARGETS%
exit /b %errorlevel%
