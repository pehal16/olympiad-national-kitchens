param([ValidateSet('Sync','History','Force','Restore')][string]$Action='Sync',[string]$Archive='')
$ErrorActionPreference='Stop'
$vault=Join-Path $env:LOCALAPPDATA 'GKTS-CabinetVault'
if ((Resolve-Path -LiteralPath $PSScriptRoot).Path -ne (Resolve-Path -LiteralPath $vault).Path) {throw 'Run only the installed copy'}
$guard=[Threading.Mutex]::new($false,'Local\GKTS-CabinetVault-v1')
$held=$false
try {
  try {$held=$guard.WaitOne(0)} catch [Threading.AbandonedMutexException] {$held=$true}
  if (!$held) {throw 'Backup check already running'}
  Add-Type -AssemblyName System.Security
  $key=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes("$vault\device.dpapi"),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $arguments=@("$vault\vault.cjs")
  if ($Action -eq 'Restore') {
    if ($Archive -notmatch '^[a-f0-9]{64}\.(olybackup|history)$') {throw 'Specify a local archive filename'}
    $arguments+=@('--restore',$Archive)
  } elseif ($Action -ne 'Sync') { $arguments+='--'+$Action.ToLowerInvariant() }
  [Convert]::ToBase64String($key) | & "$vault\node.exe" @arguments
  $result=$LASTEXITCODE
  if ($Action -in @('Sync','Force')) {
    $warnings=@('connection')
    if(Test-Path -LiteralPath "$vault\last-check.json") {
      $report=Get-Content -LiteralPath "$vault\last-check.json" -Encoding UTF8 -Raw|ConvertFrom-Json
      if([datetime]$report.checkedAt -gt (Get-Date).ToUniversalTime().AddMinutes(-8)){$warnings=@($report.notices)}
    }
    if($result -ne 0 -and !$warnings.Count){$warnings=@('connection')}
    if($warnings.Count){
      $types=@{snapshots='Не удалось проверить хранение копий олимпиады';balance='Проверьте баланс Timeweb';domain='Пора продлить домен';history='Нет копии истории ИИ';connection='Не удалось проверить копию кабинета';disk='Мало места на сервере';tls='Проверьте сертификаты';schedule='Нет свежей копии на сервере';olympiad='Сайт олимпиады недоступен'}
      $alert=($warnings|Sort-Object -Unique|ForEach-Object {$types[$_]}) -join '. '
      $stamp=(Get-Date -Format yyyyMMdd)+' '+$alert
      $last=Get-Content -LiteralPath "$vault\last-notification.txt" -Encoding UTF8 -Raw -ErrorAction SilentlyContinue
      if($stamp -ne $last -and [Environment]::UserInteractive){
        try {
          Add-Type -AssemblyName System.Windows.Forms
          Add-Type -AssemblyName System.Drawing
          $tray=New-Object System.Windows.Forms.NotifyIcon
          $tray.Icon=[Drawing.SystemIcons]::Warning
          $tray.Visible=$true
          $tray.ShowBalloonTip(9000,'Состояние системы · Кабинет колледжа',$alert,[Windows.Forms.ToolTipIcon]::Warning)
          Start-Sleep -Seconds 10
          $tray.Dispose()
          [IO.File]::WriteAllText("$vault\last-notification.txt",$stamp)
        } catch { Write-Warning 'Desktop notification unavailable' }
      }
    }
  }
  exit $result
} finally {
  if ($key) {[Array]::Clear($key,0,$key.Length)}
  if ($held) {$guard.ReleaseMutex()}
  $guard.Dispose()
}
