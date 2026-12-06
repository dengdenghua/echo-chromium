@echo off
setlocal EnableExtensions

set "REPO_ROOT=%~dp0.."
for %%I in ("%REPO_ROOT%") do set "REPO_ROOT=%%~fI"
set "SRC_DIR=%REPO_ROOT%\src"

if not exist "%SRC_DIR%\.git" (
    echo [ERROR] Chromium source tree not found at "%SRC_DIR%".
    exit /b 1
)

set "GIT_EXE=git"
where git.exe >nul 2>&1
if errorlevel 1 (
    if exist "%REPO_ROOT%\depot_tools\git.bat" (
        set "GIT_EXE=%REPO_ROOT%\depot_tools\git.bat"
    )
)

echo [STEP] Resetting tracked changes in "%SRC_DIR%" (preserving out\ build cache)...
call "%GIT_EXE%" -C "%SRC_DIR%" checkout -- . || exit /b 1

if exist "%SRC_DIR%\chrome\browser\ego" (
    echo [STEP] Removing previous src\chrome\browser\ego ...
    rmdir /s /q "%SRC_DIR%\chrome\browser\ego" || exit /b 1
)
if exist "%SRC_DIR%\echo_shell" (
    echo [STEP] Removing previous src\echo_shell ...
    rmdir /s /q "%SRC_DIR%\echo_shell" || exit /b 1
)

echo [STEP] Re-applying all 3 Echo-Chromium patches...
call "%~dp0apply-patches.cmd"
exit /b %errorlevel%
