$ErrorActionPreference='Stop'
$projectRoot=Split-Path -Parent $PSScriptRoot
$infoPath=Join-Path $projectRoot 'runtime/private/friend-share-link.json'
if(-not(Test-Path -LiteralPath $infoPath)){Write-Output '没有分享入口记录。';exit}
$info=Get-Content -LiteralPath $infoPath -Raw | ConvertFrom-Json
$tunnelProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$info.tunnel_pid)"
$gatewayProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$info.gateway_pid)"
if($gatewayProcess -and $gatewayProcess.CommandLine -match 'start_friend_share\.mjs'){
  Stop-Process -Id $gatewayProcess.ProcessId -ErrorAction Stop
}
if($tunnelProcess -and $tunnelProcess.CommandLine -match 'nokey@localhost\.run' -and $tunnelProcess.CommandLine -match '80:127\.0\.0\.1:4180'){
  Stop-Process -Id $tunnelProcess.ProcessId -ErrorAction SilentlyContinue
}
$info | Add-Member -NotePropertyName active -NotePropertyValue $false -Force
$info | Add-Member -NotePropertyName stopped_at -NotePropertyValue ([DateTime]::UtcNow.ToString('o')) -Force
$info | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $infoPath -Encoding utf8
Write-Output '朋友外网入口已关闭；本机聊天服务和已有记录保留。'
