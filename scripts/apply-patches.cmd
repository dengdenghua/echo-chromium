@echo off
setlocal EnableExtensions

set "REPO_ROOT=%~dp0.."
for %%I in ("%REPO_ROOT%") do set "REPO_ROOT=%%~fI"
set "SRC_DIR=%REPO_ROOT%\src"
set "PATCH_DIR=%REPO_ROOT%\patches"

if not exist "%SRC_DIR%\.git" (
    echo [ERROR] Chromium source tree not found at "%SRC_DIR%".
    echo         Fetch Chromium 159.0.8154.13 ^(commit 4d790f9eb4c8abe65b8aaa3feba664e7c734ba56^) into "%SRC_DIR%" first.
    exit /b 1
)

set "GIT_EXE=git"
where git.exe >nul 2>&1
if errorlevel 1 (
    if exist "%REPO_ROOT%\depot_tools\git.bat" (
        set "GIT_EXE=%REPO_ROOT%\depot_tools\git.bat"
    )
)

for %%P in (
    "01-chromium159-lean.patch"
    "02-chromium159-ego-native.patch"
    "03-chromium159-echo-shell.patch"
) do (
    echo [STEP] Checking %%~P ...
    call "%GIT_EXE%" -C "%SRC_DIR%" apply --check "%PATCH_DIR%\%%~P"
    if errorlevel 1 (
        echo [WARN] %%~P cannot be cleanly applied ^(already applied or conflict^). Checking reverse...
        call "%GIT_EXE%" -C "%SRC_DIR%" apply --check --reverse "%PATCH_DIR%\%%~P" >nul 2>&1
        if errorlevel 1 (
            echo [ERROR] Patch %%~P failed check. Resolve conflicts before continuing.
            exit /b 1
        ) else (
            echo [SKIP] %%~P is already applied.
        )
    ) else (
        echo [APPLY] Applying %%~P ...
        call "%GIT_EXE%" -C "%SRC_DIR%" apply "%PATCH_DIR%\%%~P" || exit /b 1
    )
)

echo [DONE] All 3 Echo-Chromium patches are applied cleanly.
exit /b 0
