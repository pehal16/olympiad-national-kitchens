param(
    [ValidateSet('Check', 'Run', 'RegisterTask')]
    [string]$Mode = 'Check'
)

$ErrorActionPreference = 'Stop'
if ($env:COMPUTERNAME -ne 'DESKTOP-SF3K6M4') {
    throw 'The image runtime is configured for the college iRU.'
}

$install = Join-Path $env:LOCALAPPDATA 'GKTSImageAssistant-v046'
$runtime = Join-Path $install 'extract\ComfyUI_windows_portable'
$python = Join-Path $runtime 'python_embeded\python.exe'
$entry = Join-Path $runtime 'ComfyUI\main.py'
$checkpoint = Join-Path $runtime 'ComfyUI\models\checkpoints\sd_xl_base_1.0.safetensors'
$data = Join-Path $install 'runtime-data'
$logs = Join-Path $install 'logs'
$taskName = 'GKTS-TeacherAssistant-ComfyUI'
$origin = 'http://127.0.0.1:8188'

if (-not (Test-Path -LiteralPath $python -PathType Leaf) -or
    -not (Test-Path -LiteralPath $entry -PathType Leaf) -or
    -not (Test-Path -LiteralPath $checkpoint -PathType Leaf) -or
    (Get-Item -LiteralPath $checkpoint).Length -ne 6938078334) {
    throw 'The isolated ComfyUI runtime or the pinned SDXL checkpoint is missing.'
}

if ($Mode -eq 'Check') {
    $listeners = @(Get-NetTCPConnection -State Listen -LocalPort 8188 -ErrorAction SilentlyContinue)
    if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1') {
        throw 'Expected one private ComfyUI loopback listener.'
    }
    $serverProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$($listeners[0].OwningProcess)"
    if ($serverProcess.ExecutablePath -ne $python -or
        -not $serverProcess.CommandLine.Contains($entry)) {
        throw 'The loopback process does not belong to the isolated image runtime.'
    }
    $stats = Invoke-RestMethod -Uri "$origin/system_stats" -TimeoutSec 4
    $nodes = Invoke-RestMethod -Uri "$origin/object_info/CheckpointLoaderSimple" -TimeoutSec 4
    $gpu = @($stats.devices | Where-Object { $_.type -eq 'cuda' -and $_.name -match 'RTX 5070' })
    $models = $nodes.CheckpointLoaderSimple.input.required.ckpt_name[0]
    if ($gpu.Count -ne 1 -or $models -notcontains (Split-Path $checkpoint -Leaf)) {
        throw 'ComfyUI did not report the RTX 5070 and the expected checkpoint.'
    }
    [pscustomobject]@{
        computer = $env:COMPUTERNAME
        origin = $origin
        comfyui = $stats.system.comfyui_version
        checkpoint = Split-Path $checkpoint -Leaf
        device = $gpu[0].name
    } | ConvertTo-Json -Compress
    return
}

if ($Mode -eq 'RegisterTask') {
    $script = Join-Path $install 'Start-TeacherAssistantImages.ps1'
    if ($PSCommandPath -ne $script) {
        throw 'Copy this launcher to the isolated runtime directory before registration.'
    }
    if (Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue) {
        throw 'The image task already exists. Verify its registration before changing it.'
    }
    $owner = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $launcher = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $script + '" -Mode Run'
    $action = New-ScheduledTaskAction -Execute $launcher -Argument $arguments -WorkingDirectory $install
    $principal = New-ScheduledTaskPrincipal -UserId $owner -LogonType Interactive -RunLevel Limited
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $owner
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval ([TimeSpan]::FromMinutes(1))
    Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $action -Principal $principal -Trigger $trigger -Settings $settings | Out-Null
    return
}

if (Get-NetTCPConnection -State Listen -LocalPort 8188 -ErrorAction SilentlyContinue) {
    throw 'Port 8188 is already occupied.'
}

$runtimeArgs = @(
    '-s', ('"' + $entry + '"'),
    '--listen', '127.0.0.1', '--port', '8188',
    '--offline', '--disable-all-custom-nodes', '--disable-assets',
    '--disable-metadata', '--disable-auto-launch', '--preview-method', 'none'
)
foreach ($name in @('input', 'output', 'temp', 'user')) {
    $directory = Join-Path $data $name
    [IO.Directory]::CreateDirectory($directory) | Out-Null
    $runtimeArgs += @("--$name-directory", ('"' + $directory + '"'))
}
[IO.Directory]::CreateDirectory($logs) | Out-Null
$startOptions = @{
    FilePath = $python
    ArgumentList = $runtimeArgs
    WorkingDirectory = $runtime
    WindowStyle = 'Hidden'
    PassThru = $true
    Wait = $true
    RedirectStandardOutput = Join-Path $logs 'comfy.stdout.log'
    RedirectStandardError = Join-Path $logs 'comfy.stderr.log'
}
$serverProcess = Start-Process @startOptions
if ($serverProcess.ExitCode -ne 0) {
    exit $serverProcess.ExitCode
}
