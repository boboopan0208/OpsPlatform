param(
    [ValidateSet("all", "amd64", "arm64", "loong64")]
    [string]$Arch = "all"
)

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

$TargetArchs = if ($Arch -eq "all") {
    @(
        @{ GoArch = "amd64";   Label = "x86_64 通用服务器 / 麒麟 / 统信 UOS / Rocky / Ubuntu" },
        @{ GoArch = "arm64";   Label = "华为鲲鹏 Kunpeng / 飞腾 Phytium ARM64 信创服务器" },
        @{ GoArch = "loong64"; Label = "龙芯 LoongArch64 (3C5000 / 3C6000) 信创服务器" }
    )
} else {
    @(
        @{ GoArch = $Arch; Label = "Linux $Arch" }
    )
}

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  OpsPlatform $Version M6 跨架构 Linux 离线发布包构建" -ForegroundColor Cyan
Write-Host "  目标架构: $(($TargetArchs | ForEach-Object { 'linux/' + $_.GoArch }) -join ' | ')" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

Write-Host "`n[1/4] 构建 React 19 PWA 前端产物并同步至 Go embed.FS..." -ForegroundColor Cyan
& pnpm --dir (Join-Path $RootDir "web") build
if ($LASTEXITCODE -ne 0) { throw "前端构建失败" }
Sync-EmbeddedAssets

$ReleaseDir = Join-Path $RootDir "releases\$Version"
if (-not (Test-Path $ReleaseDir)) { New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null }

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$ConfigYaml = @"
# OpsPlatform 服务器部署配置示例 ($Version)
# 可通过环境变量覆盖，未配置外部数据库时自动回退至内置纯 Go SQLite

server:
  # HTTP 监听地址 (对应环境变量 OPS_ADDR)
  addr: ":8080"
  # 本地数据目录 (对应环境变量 OPS_DATA_DIR，仅内置 SQLite 模式使用)
  data_dir: "./data"

cluster_ha:
  # 无状态多副本集群共享 JWT 签名密钥（多副本部署必须保持完全一致，生产环境务必修改！）
  # 对应环境变量: OPS_JWT_SECRET
  jwt_secret: "CHANGE-ME-TO-A-32-BYTE-RANDOM-SECRET"
  # 当前副本标识与 10-bit Snowflake 节点号 (1..1023)，各副本唯一防主键冲突
  # 对应环境变量: OPS_INSTANCE_ID / OPS_NODE_ID
  instance_id: "ops-node-1"
  node_id: 1

database:
  # 可选值: auto | sqlite | postgres | mysql | kingbase | opengauss
  # 生产环境多副本部署强制推荐使用 PostgreSQL 16+ / 人大金仓 KingbaseES / openGauss / MySQL 8.0+
  # 对应环境变量: OPS_DB_DIALECT / OPS_DB_DSN / OPS_DB_MAX_OPEN / OPS_DB_MAX_IDLE
  dialect: "auto"
  # PostgreSQL / KingbaseES / openGauss 示例:
  #   postgres://opsplatform:password@127.0.0.1:5432/opsplatform?sslmode=disable
  # MySQL 8.0 示例:
  #   opsplatform:password@tcp(127.0.0.1:3306)/opsplatform?parseTime=true&loc=UTC
  dsn: ""
  max_open_conns: 50
  max_idle_conns: 10
"@

$SystemdUnit = @"
[Unit]
Description=OpsPlatform $Version Enterprise AIOps Kernel (Stateless Single Binary)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/ops-platform
EnvironmentFile=-/opt/ops-platform/ops-platform.env
ExecStart=/opt/ops-platform/platformd serve --addr :8080 --data-dir /opt/ops-platform/data
Restart=always
RestartSec=3
LimitNOFILE=65536
TimeoutStopSec=15

[Install]
WantedBy=multi-user.target
"@

$NginxConf = @"
# OpsPlatform $Version 无状态多副本高可用 Nginx 负载均衡示例
upstream opsplatform_cluster {
    least_conn;
    server 10.0.0.11:8080 max_fails=3 fail_timeout=15s;
    server 10.0.0.12:8080 max_fails=3 fail_timeout=15s;
    server 10.0.0.13:8080 max_fails=3 fail_timeout=15s;
    keepalive 64;
}

server {
    listen 80;
    server_name ops.example.com;
    client_max_body_size 50m;

    location / {
        proxy_pass http://opsplatform_cluster;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host `$host;
        proxy_set_header X-Real-IP `$remote_addr;
        proxy_set_header X-Forwarded-For `$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto `$scheme;
    }

    # 存活与就绪探针透传
    location = /readyz {
        proxy_pass http://opsplatform_cluster/readyz;
    }
}
"@

$InstallSh = @"
#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/opt/ops-platform"
SCRIPT_DIR="`$(cd "`$(dirname "`${BASH_SOURCE[0]}")" && pwd)"
INSTALL_SYSTEMD=false
if [ "`${1:-}" = "--install-systemd" ]; then
  INSTALL_SYSTEMD=true
fi

echo "=== OpsPlatform $Version Linux 离线一键部署脚本 ==="
mkdir -p "`${APP_DIR}/data"
cp "`${SCRIPT_DIR}/platformd" "`${APP_DIR}/platformd"
chmod +x "`${APP_DIR}/platformd"

for f in config.example.yaml ops-platform.service nginx-ha-upstream.conf THIRD_PARTY_NOTICES.md README-DEPLOY.md; do
  if [ -f "`${SCRIPT_DIR}/`${f}" ]; then
    cp "`${SCRIPT_DIR}/`${f}" "`${APP_DIR}/`${f}"
  fi
done

if [ ! -f "`${APP_DIR}/ops-platform.env" ]; then
  cat <<'EOF' > "`${APP_DIR}/ops-platform.env"
OPS_ADDR=:8080
OPS_INSTANCE_ID=ops-node-1
OPS_NODE_ID=1
OPS_JWT_SECRET=CHANGE-ME-TO-A-32-BYTE-RANDOM-SECRET
# OPS_DB_DIALECT=postgres
# OPS_DB_DSN=postgres://opsplatform:password@127.0.0.1:5432/opsplatform?sslmode=disable
EOF
fi

echo "[1/2] 正在校验内置应用包契约 (Bundle Linter)..."
"`${APP_DIR}/platformd" bundle lint

echo "[2/2] 正在初始化数据库迁移..."
"`${APP_DIR}/platformd" migrate up --data-dir "`${APP_DIR}/data"

if [ "`${INSTALL_SYSTEMD}" = "true" ] && command -v systemctl >/dev/null 2>&1; then
  cp "`${APP_DIR}/ops-platform.service" /etc/systemd/system/ops-platform.service
  systemctl daemon-reload
  systemctl enable --now ops-platform
  echo "systemd 服务已启动，可使用: systemctl status ops-platform"
else
  echo ""
  echo "离线部署就绪！可直接执行以下命令启动服务："
  echo "  `${APP_DIR}/platformd serve --addr :8080 --data-dir `${APP_DIR}/data"
  echo "或安装为 systemd 后台服务："
  echo "  sudo bash `${SCRIPT_DIR}/install.sh --install-systemd"
fi
"@

$ReadmeDeploy = @"
# OpsPlatform $Version Linux 离线部署指南

1. **零外部运行时依赖**：本包内置纯静态单二进制 `platformd`（`CGO_ENABLED=0`），已完整内嵌 React 19 PWA 前端、3 大业务应用包（`cmdb.core` / `itsm.incident` / `itsm.change`）、JSON Schemas 与全量跨库迁移脚本。
2. **一键部署**：
   ```bash
   sudo bash install.sh
   # 或直接注册并启动 systemd 守护服务：
   sudo bash install.sh --install-systemd
   ```
3. **无状态多副本高可用**：
   - 在各节点 `/opt/ops-platform/ops-platform.env` 中配置相同的 `OPS_JWT_SECRET`、`OPS_DB_DIALECT`、`OPS_DB_DSN`，以及互不相同的 `OPS_INSTANCE_ID` 与 `OPS_NODE_ID`（1～1023）。
   - 参考 `nginx-ha-upstream.conf` 配置负载均衡；存活探针 `/healthz`，就绪探针 `/readyz`。
   - 内置压测命令验证集群：
     ```bash
     /opt/ops-platform/platformd bench --targets http://10.0.0.11:8080,http://10.0.0.12:8080 --concurrency 16 --requests 320
     ```
4. **开源合规声明**：详见同目录 `THIRD_PARTY_NOTICES.md`（零 GPL/AGPL/SSPL/BUSL 依赖）。
"@

$NoticesPath = Join-Path $RootDir "THIRD_PARTY_NOTICES.md"
$BuiltArchives = New-Object System.Collections.Generic.List[object]

Write-Host "`n[2/4] 交叉编译并生成各架构离线发布包 (CGO_ENABLED=0)..." -ForegroundColor Cyan
foreach ($t in $TargetArchs) {
    $goArch = $t.GoArch
    $StageName = "ops-platform-$Version-linux-$goArch"
    $StageDir = Join-Path $ReleaseDir $StageName
    $ArchiveName = "$StageName.tar.gz"
    $ArchivePath = Join-Path $ReleaseDir $ArchiveName

    if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
    New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

    Write-Host "  -> 正在编译 linux/$goArch ($($t.Label))..." -ForegroundColor Yellow
    Push-Location (Join-Path $RootDir "server")
    try {
        $env:CGO_ENABLED = "0"
        $env:GOOS = "linux"
        $env:GOARCH = $goArch
        & go build -buildvcs=false -trimpath -ldflags "-s -w -X main.Version=$Version" -o (Join-Path $StageDir "platformd") ./cmd/platformd
        if ($LASTEXITCODE -ne 0) { throw "linux/$goArch 交叉编译失败" }
    } finally {
        Remove-Item Env:GOOS -ErrorAction SilentlyContinue
        Remove-Item Env:GOARCH -ErrorAction SilentlyContinue
        Pop-Location
    }

    [System.IO.File]::WriteAllText((Join-Path $StageDir "config.example.yaml"), ($ConfigYaml -replace "`r`n", "`n"), $utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $StageDir "ops-platform.service"), ($SystemdUnit -replace "`r`n", "`n"), $utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $StageDir "nginx-ha-upstream.conf"), ($NginxConf -replace "`r`n", "`n"), $utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $StageDir "install.sh"), ($InstallSh -replace "`r`n", "`n"), $utf8NoBom)
    [System.IO.File]::WriteAllText((Join-Path $StageDir "README-DEPLOY.md"), ($ReadmeDeploy -replace "`r`n", "`n"), $utf8NoBom)
    if (Test-Path $NoticesPath) {
        Copy-Item -Path $NoticesPath -Destination (Join-Path $StageDir "THIRD_PARTY_NOTICES.md") -Force
    }

    if (Test-Path $ArchivePath) { Remove-Item -Force $ArchivePath }
    & tar -czf $ArchivePath -C $ReleaseDir $StageName
    if ($LASTEXITCODE -ne 0) { throw "tar 打包失败: $ArchiveName" }

    Remove-Item -Recurse -Force $StageDir
    $sizeMB = [Math]::Round(((Get-Item $ArchivePath).Length / 1MB), 2)
    $sha256 = (Get-FileHash -Path $ArchivePath -Algorithm SHA256).Hash.ToLower()
    $BuiltArchives.Add([PSCustomObject]@{
        Arch   = "linux/$goArch"
        Name   = $ArchiveName
        Path   = $ArchivePath
        SizeMB = $sizeMB
        SHA256 = $sha256
    })
    Write-Host "     [OK] $ArchiveName ($sizeMB MB) sha256:$($sha256.Substring(0,16))..." -ForegroundColor Green
}

Write-Host "`n[3/4] 生成 SHA256SUMS.txt 完整性校验清单..." -ForegroundColor Cyan
$ShaFile = Join-Path $ReleaseDir "SHA256SUMS.txt"
$shaLines = ($BuiltArchives | ForEach-Object { "$($_.SHA256)  $($_.Name)" }) -join "`n"
[System.IO.File]::WriteAllText($ShaFile, ($shaLines + "`n"), $utf8NoBom)

Write-Host "`n[4/4] 发布包交付汇总 ($ReleaseDir):" -ForegroundColor Green
foreach ($a in $BuiltArchives) {
    Write-Host "  - [$($a.Arch)] $($a.Name) ($($a.SizeMB) MB)" -ForegroundColor Green
}
Write-Host "  - [SHA256] $ShaFile" -ForegroundColor Green
Write-Host "`n[PASS] OpsPlatform $Version 离线发布包全部构建完成！" -ForegroundColor Green
