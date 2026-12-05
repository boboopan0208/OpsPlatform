$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

function Ensure-ToolPaths {
    $extra = @(
        (Join-Path $env:LOCALAPPDATA "Programs\Go\bin"),
        "C:\Program Files\Go\bin",
        (Join-Path $env:APPDATA "npm")
    )
    foreach ($p in $extra) {
        if ((Test-Path $p) -and ($env:PATH -notlike "*$p*")) {
            $env:PATH = "$p;$env:PATH"
        }
    }
}

function Sync-EmbeddedAssets {
    $webDist = Join-Path $RootDir "web\apps\portal-pwa\dist"
    $embWeb = Join-Path $RootDir "server\embedded\web"
    $embBundles = Join-Path $RootDir "server\embedded\bundles"
    $embSchemas = Join-Path $RootDir "server\embedded\schemas"
    $embMigrations = Join-Path $RootDir "server\embedded\migrations"

    foreach ($dir in @($embWeb, $embBundles, $embSchemas, $embMigrations)) {
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
        Get-ChildItem -Path $dir -Force | Where-Object { $_.Name -ne ".gitkeep" } | Remove-Item -Recurse -Force
    }

    if (Test-Path (Join-Path $webDist "index.html")) {
        Copy-Item -Path (Join-Path $webDist "*") -Destination $embWeb -Recurse -Force
    }
    Copy-Item -Path (Join-Path $RootDir "bundles\*") -Destination $embBundles -Recurse -Force
    Copy-Item -Path (Join-Path $RootDir "schemas\v1\*") -Destination $embSchemas -Recurse -Force
    Copy-Item -Path (Join-Path $RootDir "db\migrations\*") -Destination $embMigrations -Recurse -Force
}

Ensure-ToolPaths

$Version = (Get-Content (Join-Path $RootDir "VERSION") -Raw).Trim()
$BinDir = Join-Path $RootDir "bin"
$BinExe = Join-Path $BinDir "platformd.exe"
$WebDistIndex = Join-Path $RootDir "web\apps\portal-pwa\dist\index.html"
$Port = if ($env:OPS_PORT) { $env:OPS_PORT } else { "8080" }
$Url = "http://localhost:$Port"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  OpsPlatform $Version 一键启动平台" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# 自动清理残留旧 platformd 进程，避免端口冲突访问到旧版本
$existingProcs = Get-Process -Name "platformd" -ErrorAction SilentlyContinue
if ($null -ne $existingProcs) {
    Write-Host "[清理] 检测到旧版 platformd 正在运行，正在停止以加载最新版本..." -ForegroundColor Yellow
    $existingProcs | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
}

$needBuild = $false
if (-not (Test-Path $BinExe)) {
    $needBuild = $true
} else {
    $binVer = (& $BinExe version 2>$null | Select-Object -First 1)
    if ($binVer -ne $Version) {
        Write-Host "[更新] 检测到版本变更 ($binVer -> $Version)，自动触发增量重编..." -ForegroundColor Yellow
        $needBuild = $true
    }
}

if ((-not (Test-Path $WebDistIndex)) -or $needBuild) {
    Write-Host "[1/3] 正在构建最新 React 19 PWA 前端产物..." -ForegroundColor Yellow
    & pnpm --dir (Join-Path $RootDir "web") build
    if ($LASTEXITCODE -ne 0) { throw "前端构建失败" }
}

if ($needBuild) {
    Write-Host "[2/3] 正在编译纯静态单二进制服务 (CGO_ENABLED=0, $Version)..." -ForegroundColor Yellow
    Sync-EmbeddedAssets
    New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
    Push-Location (Join-Path $RootDir "server")
    try {
        $env:CGO_ENABLED = "0"
        & go build -buildvcs=false -trimpath -ldflags "-s -w -X main.Version=$Version" -o $BinExe ./cmd/platformd
        if ($LASTEXITCODE -ne 0) { throw "Go 编译失败" }
    } finally {
        Pop-Location
    }
}

Write-Host "[3/3] 正在启动 OpsPlatform ($Url) ..." -ForegroundColor Green
Write-Host "提示：关闭本窗口即可停止服务。服务就绪后将自动打开浏览器。" -ForegroundColor Gray

# 异步检测端口就绪后打开默认浏览器（禁用代理直连 127.0.0.1）
$browserJob = Start-Job -ScriptBlock {
    param($targetUrl)
    Add-Type -AssemblyName System.Net.Http
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.UseProxy = $false
    $client = New-Object System.Net.Http.HttpClient($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(2)
    try {
        for ($i = 0; $i -lt 40; $i++) {
            try {
                $resp = $client.GetAsync("$targetUrl/api/v1/system/health").GetAwaiter().GetResult()
                if ([int]$resp.StatusCode -eq 200) {
                    Start-Process $targetUrl
                    return
                }
            } catch {
                Start-Sleep -Milliseconds 300
            }
        }
    } finally {
        $client.Dispose()
    }
} -ArgumentList $Url

try {
    & $BinExe serve --addr ":$Port" --data-dir (Join-Path $RootDir "data")
} finally {
    Stop-Job -Job $browserJob -ErrorAction SilentlyContinue | Out-Null
    Remove-Job -Job $browserJob -Force -ErrorAction SilentlyContinue | Out-Null
}
