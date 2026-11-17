# Run as Administrator only if Windows Firewall blocks the same-Wi-Fi phone preview.
param([string]$WifiAddress='192.168.1.12',[int]$Port=4176)
$ErrorActionPreference='Stop'
if($WifiAddress -notmatch '^192\.168\.1\.\d{1,3}$' -or $Port -ne 4176){ throw '此脚本仅限当前确认的Wi-Fi地址和4176端口。' }
$nodeCommand=Get-Command node -ErrorAction SilentlyContinue
$nodeExe=if($nodeCommand){ $nodeCommand.Source }else{ Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe' }
if(-not(Test-Path -LiteralPath $nodeExe)){ throw '未找到本项目使用的Node程序。' }
$ruleName='XufeiFriend-Phone-Wifi-4176'
$rule=Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue
if(-not $rule){
  New-NetFirewallRule -Name $ruleName -DisplayName '许飞朋友：同Wi-Fi手机内测4176' -Direction Inbound -Action Allow -Protocol TCP -LocalAddress $WifiAddress -LocalPort $Port -RemoteAddress '192.168.1.0/24' -Profile Public,Private -Program $nodeExe | Out-Null
}
Write-Output '已允许当前Wi-Fi子网访问手机内测4176端口；未关闭或修改防火墙默认策略。'
