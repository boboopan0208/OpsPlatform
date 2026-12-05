$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RootDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Version = (Get-Content (Join-Path $RootDir "VERSION") -Raw).Trim()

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

    Copy-Item -Path (Join-Path $webDist "*") -Destination $embWeb -Recurse -Force
    Copy-Item -Path (Join-Path $RootDir "bundles\*") -Destination $embBundles -Recurse -Force
    Copy-Item -Path (Join-Path $RootDir "schemas\v1\*") -Destination $embSchemas -Recurse -Force
    Copy-Item -Path (Join-Path $RootDir "db\migrations\*") -Destination $embMigrations -Recurse -Force
}

Ensure-ToolPaths

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  OpsPlatform $Version Linux 离线发布包构建 (linux-amd64)" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

Write-Host "[1/4] 构建 React 19 PWA 前端产物..."
& pnpm --dir (Join-Path $RootDir "web") build
if ($LASTEXITCODE -ne 0) { throw "前端构建失败" }
Sync-EmbeddedAssets

$ReleaseDir = Join-Path $RootDir "releases\$Version"
$StageName = "ops-platform-$Version-linux-amd64"
$StageDir = Join-Path $ReleaseDir $StageName
$ArchivePath = Join-Path $ReleaseDir "$StageName.tar.gz"

if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

Write-Host "[2/4] 交叉编译 Linux amd64 纯静态二进制 (CGO_ENABLED=0)..."
Push-Location (Join-Path $RootDir "server")
try {
    $env:CGO_ENABLED = "0"
    $env:GOOS = "linux"
    $env:GOARCH = "amd64"
    & go build -buildvcs=false -trimpath -ldflags "-s -w -X main.Version=$Version" -o (Join-Path $StageDir "platformd") ./cmd/platformd
    if ($LASTEXITCODE -ne 0) { throw "Linux 交叉编译失败" }
} finally {
    Remove-Item Env:GOOS -ErrorAction SilentlyContinue
    Remove-Item Env:GOARCH -ErrorAction SilentlyContinue
    Pop-Location
}

Write-Host "[3/4] 生成中文注释配置模板与一键部署脚本..."
$ConfigYaml = @"
# OpsPlatform 服务器部署配置示例 ($Version)
# 可通过环境变量 OPS_DB_DIALECT / OPS_DB_DSN 覆盖，未配置外部库时自动使用本地 SQLite

server:
  # HTTP 监听地址，默认 8080
  addr: ":8080"
  # 本地数据目录（当使用内置零依赖 SQLite 时生效）
  data_dir: "./data"

database:
  # 可选值: auto | sqlite | postgres | mysql
  # 生产环境推荐使用 PostgreSQL 16+ / 人大金仓 KingbaseES / openGauss / MySQL 8.0+
  dialect: "auto"
  # PostgreSQL 示例: postgres://opsplatform:password@127.0.0.1:5432/opsplatform?sslmode=disable
  # MySQL 8.0 示例:  opsplatform:password@tcp(127.0.0.1:3306)/opsplatform?parseTime=true&loc=UTC
  dsn: ""
"@

$InstallSh = @"
#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/opt/ops-platform"
SCRIPT_DIR="`$(cd "`$(dirname "`${BASH_SOURCE[0]}")" && pwd)"

echo "=== OpsPlatform $Version Linux 一键部署脚本 ==="
mkdir -p "`${APP_DIR}/data"
cp "`${SCRIPT_DIR}/platformd" "`${APP_DIR}/platformd"
chmod +x "`${APP_DIR}/platformd"

if [ ! -f "`${APP_DIR}/config.yaml" ]; then
  cp "`${SCRIPT_DIR}/config.example.yaml" "`${APP_DIR}/config.yaml"
fi

echo "正在校验内置应用包契约..."
"`${APP_DIR}/platformd" bundle lint

echo "正在初始化数据库迁移..."
"`${APP_DIR}/platformd" migrate up --data-dir "`${APP_DIR}/data"

echo ""
echo "部署就绪！执行以下命令启动服务："
echo "  `${APP_DIR}/platformd serve --addr :8080 --data-dir `${APP_DIR}/data"
"@

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $StageDir "config.example.yaml"), ($ConfigYaml -replace "`r`n", "`n"), $utf8NoBom)
[System.IO.File]::WriteAllText((Join-Path $StageDir "install.sh"), ($InstallSh -replace "`r`n", "`n"), $utf8NoBom)

Write-Host "[4/4] 打包离线发布压缩包 ($ArchivePath)..."
if (Test-Path $ArchivePath) { Remove-Item -Force $ArchivePath }
& tar -czf $ArchivePath -C $ReleaseDir $StageName
if ($LASTEXITCODE -ne 0) { throw "tar 打包失败" }

Remove-Item -Recurse -Force $StageDir
$sizeMB = [Math]::Round(((Get-Item $ArchivePath).Length / 1MB), 2)
Write-Host "`n[PASS] 发布包已生成: $ArchivePath ($sizeMB MB)" -ForegroundColor Green
