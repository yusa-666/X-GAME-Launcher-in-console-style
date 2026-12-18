<#
    Включает режим оболочки: Windows при входе в систему запускает X-GAME
    вместо рабочего стола и Проводника (explorer.exe). Текущее значение оболочки
    сохраняется в резервную копию, которую использует Restore-Explorer.ps1 и сам
    лаунчер.

    Скрипт меняет только значение оболочки входа (HKCU) и резервную копию и не
    закрывает Проводник. Чтобы режим оболочки включился сразу, без перезагрузки,
    включите его переключателем в лаунчере (Настройки -> Система -> Режим
    оболочки): лаунчер сохранит копию, закроет explorer.exe и развернётся на весь
    экран. Либо после запуска скрипта выйдите из системы/перезагрузитесь.

    Пример:
        powershell -ExecutionPolicy Bypass -File tools\Enable-ConsoleShell.ps1
        powershell -ExecutionPolicy Bypass -File tools\Enable-ConsoleShell.ps1 -ExePath "D:\X-GAME\X-GAME.exe"

    Параметры:
        -ExePath   Путь к X-GAME.exe (по умолчанию ищется в dist\X-GAME-win32-x64)
        -DataDir   Папка данных лаунчера (по умолчанию %APPDATA%\XboxLauncher)
        -SignOut   Сразу выйти из системы, чтобы применить изменение
#>
[CmdletBinding()]
param(
    [string]$ExePath = '',
    [string]$DataDir = (Join-Path $env:APPDATA 'XboxLauncher'),
    [switch]$SignOut
)

$ErrorActionPreference = 'Stop'
$key = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon'

if (-not $ExePath) {
    $candidates = @(
        (Join-Path $PSScriptRoot 'X-GAME.exe'),
        (Join-Path (Split-Path $PSScriptRoot -Parent) 'dist\X-GAME-win32-x64\X-GAME.exe')
    )
    $ExePath = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}
if (-not $ExePath -or -not (Test-Path -LiteralPath $ExePath)) {
    Write-Host 'X-GAME.exe не найден. Укажите путь параметром -ExePath.' -ForegroundColor Red
    exit 1
}
$ExePath = (Resolve-Path -LiteralPath $ExePath).Path
$newShell = '"' + $ExePath + '" --shell'

$current = (Get-ItemProperty -Path $key -Name Shell -ErrorAction SilentlyContinue).Shell
if (-not $current) { $current = 'explorer.exe' }
Write-Host "Текущая оболочка: $current"

if (($current -like '*XboxLauncher*--shell*') -or ($current -like '*XPCLauncher*--shell*') -or ($current -like '*X-GAME*--shell*')) {
    Write-Host 'Режим оболочки уже включён.' -ForegroundColor Yellow
} else {
    New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
    $backupFile = Join-Path $DataDir 'shell-backup.json'
    $backup = @{ originalShell = $current; savedAt = (Get-Date).ToString('o'); exePath = $ExePath }
    $backup | ConvertTo-Json | Set-Content -LiteralPath $backupFile -Encoding UTF8
    Write-Host "Резервная копия оболочки: $backupFile"

    Set-ItemProperty -Path $key -Name Shell -Value $newShell
    Write-Host "Режим оболочки включён: $newShell" -ForegroundColor Green
    Write-Host 'Чтобы применить изменение сразу, без перезагрузки, включите режим оболочки в самом лаунчере'
    Write-Host '(Настройки -> Система -> Режим оболочки): он закроет explorer.exe и развернётся на весь экран.'
    Write-Host 'Либо выйдите из системы или перезагрузите Windows (можно с параметром -SignOut).'
    Write-Host 'Вернуть рабочий стол: кнопка «Восстановить рабочий стол» в лаунчере (Guide или Настройки) или tools\Restore-Explorer.ps1.'
}

if ($SignOut) {
    Write-Host 'Выход из системы через 3 секунды…'
    Start-Sleep -Seconds 3
    shutdown.exe /l
}
