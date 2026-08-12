param(
  [ValidateSet('edge', 'chrome')]
  [string]$Browser = 'edge',
  [int]$Port = 9365
)

# 自动冒烟测试：启动临时浏览器（独立配置目录）→ 加载扩展 → 运行 CDP 测试 → 自动清理。
# 注意：新版 Chrome（实测 151）已忽略 --load-extension，因此默认用 Edge 驱动；
# 手动加载扩展不受影响（chrome://extensions → 开发者模式）。

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$edgePath = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$chromePath = 'C:\Program Files\Google\Chrome\Application\chrome.exe'

if ($Browser -eq 'edge' -and -not (Test-Path $edgePath)) {
  throw "未找到 Edge: $edgePath"
}
if ($Browser -eq 'chrome' -and -not (Test-Path $chromePath)) {
  throw "未找到 Chrome: $chromePath"
}
$exe = if ($Browser -eq 'edge') { $edgePath } else { $chromePath }

$profile = Join-Path $env:TEMP ('gvc-smoke-' + [guid]::NewGuid().ToString('N'))
$args = @(
  "--remote-debugging-port=$Port",
  "--user-data-dir=$profile",
  "--load-extension=$root",
  "--disable-extensions-except=$root",
  '--no-first-run',
  '--no-default-browser-check'
)

$proc = Start-Process -FilePath $exe -ArgumentList $args -WindowStyle Hidden -PassThru
$ready = $false
for ($i = 0; $i -lt 40; $i++) {
  try {
    Invoke-RestMethod "http://127.0.0.1:$Port/json/version" -TimeoutSec 1 | Out-Null
    $ready = $true
    break
  } catch {
    Start-Sleep -Milliseconds 500
  }
}

if (-not $ready) {
  taskkill /PID $proc.Id /T /F 2>$null | Out-Null
  throw "浏览器调试端口未就绪（${Browser}:${Port}）"
}

try {
  node (Join-Path $PSScriptRoot 'smoke-test.mjs') $Port
  $code = $LASTEXITCODE
} finally {
  taskkill /PID $proc.Id /T /F 2>$null | Out-Null
  Start-Sleep -Milliseconds 800
  if (Test-Path -LiteralPath $profile) {
    Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue
  }
}

exit $code
