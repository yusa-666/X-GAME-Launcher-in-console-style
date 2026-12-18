<#
    Возвращает Проводник Windows (explorer.exe) в качестве оболочки входа и
    запускает его, если он не запущен. Использует резервную копию
    shell-backup.json, созданную лаунчером или скриптом Enable-ConsoleShell.ps1.
    Если копии нет — прописывает explorer.exe.

    Это аварийный/внешний способ: в самом лаунчере рабочий стол возвращает кнопка
    «Восстановить рабочий стол» (Guide, Настройки -> Система или меню в трее) —
    она действует сразу, без перезагрузки и выхода из системы.

    Пример:
        powershell -ExecutionPolicy Bypass -File tools\Restore-Explorer.ps1

    Параметры:
        -DataDir   Папка данных лаунчера (по умолчанию %APPDATA%\XboxLauncher)
        -SignOut   Сразу выйти из системы, чтобы применить изменение
#>
[CmdletBinding()]
param(
    [string]$DataDir = (Join-Path $env:APPDATA 'XboxLauncher'),
    [switch]$SignOut
)

$ErrorActionPreference = 'Stop'
$key = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon'
$backupFile = Join-Path $DataDir 'shell-backup.json'
$original = 'explorer.exe'

if (Test-Path -LiteralPath $backupFile) {
    try {
        $backup = Get-Content -LiteralPath $backupFile -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($backup.originalShell -and ($backup.originalShell -notlike '*XboxLauncher*--shell*') -and ($backup.originalShell -notlike '*XPCLauncher*--shell*') -and ($backup.originalShell -notlike '*X-GAME*--shell*')) {
            $original = [string]$backup.originalShell
        }
    } catch {
        Write-Host "Не удалось прочитать резервную копию ($backupFile): $($_.Exception.Message)" -ForegroundColor Yellow
        Write-Host 'Будет использовано значение explorer.exe.'
    }
} else {
    Write-Host 'Резервная копия не найдена — будет использовано значение explorer.exe.'
}

$current = (Get-ItemProperty -Path $key -Name Shell -ErrorAction SilentlyContinue).Shell
if ($current) { Write-Host "Текущая оболочка: $current" }

Set-ItemProperty -Path $key -Name Shell -Value $original
Write-Host "Оболочка восстановлена: $original" -ForegroundColor Green

$explorer = Get-Process -Name explorer -ErrorAction SilentlyContinue
if (-not $explorer) {
    Write-Host 'Запускаем Проводник…'
    Start-Process -FilePath 'explorer.exe'
} else {
    Write-Host 'Проводник уже запущен.'
}

Write-Host 'Рабочий стол должен появиться сразу. Если лаунчер ещё работает как оболочка, закройте его или нажмите в нём «Восстановить рабочий стол».'
Write-Host 'Если Windows всё ещё не показывает рабочий стол, выйдите из системы или перезагрузите компьютер.'

if ($SignOut) {
    Write-Host 'Выход из системы через 3 секунды…'
    Start-Sleep -Seconds 3
    shutdown.exe /l
}
