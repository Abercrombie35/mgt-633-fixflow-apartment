@echo off
setlocal
title FixFlow

pushd "%~dp0"
if errorlevel 1 (
    echo Could not open the FixFlow project folder.
    pause
    exit /b 1
)

where.exe node.exe >nul 2>&1
if errorlevel 1 (
    echo Node.js is required to start FixFlow.
    popd
    pause
    exit /b 1
)

powershell.exe -NoLogo -NoProfile -Command ^
    "$ErrorActionPreference = 'Stop';" ^
    "if ([string]::IsNullOrWhiteSpace($env:OPENAI_API_KEY)) {" ^
    "    $fixflowKey = Read-Host 'OpenAI API key (press Enter to skip voice)' -AsSecureString;" ^
    "    $env:OPENAI_API_KEY = [System.Net.NetworkCredential]::new('', $fixflowKey).Password;" ^
    "    Remove-Variable fixflowKey;" ^
    "}" ^
    "$fixflowPort = if ($env:PORT) { $env:PORT } else { '3000' };" ^
    "Write-Host ('Tenant portal: http://127.0.0.1:' + $fixflowPort + '/#/tenant');" ^
    "Write-Host 'Keep this window open while using FixFlow.';" ^
    "& node.exe server.js;" ^
    "exit $LASTEXITCODE"

set "FIXFLOW_EXIT=%ERRORLEVEL%"
popd
echo.
echo FixFlow stopped. See the output above for any startup error.
pause
exit /b %FIXFLOW_EXIT%
