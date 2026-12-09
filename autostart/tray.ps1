# ArtemJump: иконка в трее — пульт службы сервера (без окна консоли).
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$mutex = New-Object System.Threading.Mutex($false, 'ArtemJumpTray')
if (-not $mutex.WaitOne(0)) { exit }

$root = Split-Path -Parent $PSScriptRoot
$service = 'ArtemJump'

$bmp = New-Object System.Drawing.Bitmap (Join-Path $root 'resources\Artem.png')
$small = New-Object System.Drawing.Bitmap 32, 32
$g = [System.Drawing.Graphics]::FromImage($small)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.DrawImage($bmp, 0, 0, 32, 32)
$g.Dispose()
$bmp.Dispose()

$ni = New-Object System.Windows.Forms.NotifyIcon
$ni.Icon = [System.Drawing.Icon]::FromHandle($small.GetHicon())
$ni.Text = 'ArtemJump'
$ni.Visible = $true

function Update-Tip {
  $s = (Get-Service -Name $service -ErrorAction SilentlyContinue).Status
  if ($s -eq 'Running') { $ni.Text = 'ArtemJump: сервер работает' }
  elseif ($s) { $ni.Text = "ArtemJump: сервер $s" }
  else { $ni.Text = 'ArtemJump: служба не установлена' }
}

function Invoke-ServiceAction([string]$verb) {
  try {
    if ($verb -eq 'restart') { Restart-Service -Name $service -Force }
    elseif ($verb -eq 'stop') { Stop-Service -Name $service -Force }
    else { Start-Service -Name $service }
  } catch {
    # Прав на службу не хватило — повторяем с повышением (один клик UAC).
    Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList "-NoProfile -Command $verb-Service -Name $service -Force"
  }
  Start-Sleep -Milliseconds 700
  Update-Tip
}

$menu = New-Object System.Windows.Forms.ContextMenuStrip
function Add-Item([string]$text, [scriptblock]$action) {
  $item = $menu.Items.Add($text)
  $item.add_Click($action)
}
Add-Item 'Открыть игру' { Start-Process 'http://localhost:3000' }
Add-Item 'Админ-панель' { Start-Process 'http://localhost:3000/admin' }
$menu.Items.Add('-') | Out-Null
Add-Item 'Перезапустить сервер' { Invoke-ServiceAction 'Restart' }
Add-Item 'Остановить сервер' { Invoke-ServiceAction 'Stop' }
Add-Item 'Запустить сервер' { Invoke-ServiceAction 'Start' }
$menu.Items.Add('-') | Out-Null
Add-Item 'Выход (только трей)' {
  $ni.Visible = $false
  [System.Windows.Forms.Application]::Exit()
}
$ni.ContextMenuStrip = $menu
$ni.add_DoubleClick({ Start-Process 'http://localhost:3000' })

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 5000
$timer.add_Tick({ Update-Tip })
$timer.Start()
Update-Tip

[System.Windows.Forms.Application]::Run()
$timer.Stop()
$ni.Dispose()
$mutex.ReleaseMutex()
