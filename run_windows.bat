@echo off
setlocal
cd /d "%~dp0"
title PALMA - Group Launcher

echo ==========================================
echo          PALMA GROUP SETUP
echo ==========================================

set "PY="

py -3.11 -c "import sys,struct; assert sys.version_info[:2]==(3,11) and struct.calcsize('P')==8" >nul 2>&1
if not errorlevel 1 set "PY=py -3.11"

if not defined PY (
    python -c "import sys,struct; assert sys.version_info[:2]==(3,11) and struct.calcsize('P')==8" >nul 2>&1
    if not errorlevel 1 set "PY=python"
)

if not defined PY (
    echo ERROR: Python 3.11 64-bit is required.
    echo Install Python 3.11 from python.org
    goto fail
)

echo Python 3.11 detected.

if exist ".venv_palma311\Scripts\python.exe" (
    ".venv_palma311\Scripts\python.exe" -c "import sys; assert sys.version_info[:2]==(3,11)" >nul 2>&1
    if errorlevel 1 (
        rmdir /s /q ".venv_palma311"
    )
)

if not exist ".venv_palma311\Scripts\python.exe" (
    echo Creating virtual environment...
    %PY% -m venv ".venv_palma311"
    if errorlevel 1 goto fail
)

echo Installing required libraries...
".venv_palma311\Scripts\python.exe" -m pip install --upgrade pip
if errorlevel 1 goto fail

".venv_palma311\Scripts\python.exe" -m pip install --only-binary=:all: -r requirements.txt
if errorlevel 1 goto fail

".venv_palma311\Scripts\python.exe" -m pip check
if errorlevel 1 goto fail

if not exist ".env" if exist ".env.example" copy ".env.example" ".env" >nul

echo.
echo Starting PALMA...
echo Open the local URL shown below.
echo.

".venv_palma311\Scripts\python.exe" app.py
if errorlevel 1 goto fail

pause
exit /b 0

:fail
echo.
echo PALMA setup or startup failed.
pause
exit /b 1
