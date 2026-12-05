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

Ensure-ToolPaths

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  OpsPlatform M0 环境体检与初始化" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "工作区目录: $RootDir"

$tools = @(
    @{ Name = "git";    Args = @("--version") },
    @{ Name = "go";     Args = @("version") },
    @{ Name = "node";   Args = @("-v") },
    @{ Name = "pnpm";   Args = @("-v") },
    @{ Name = "docker"; Args = @("--version") }
)

$dockerAvailable = $false
foreach ($t in $tools) {
    $cmd = Get-Command $t.Name -ErrorAction SilentlyContinue
    if ($null -eq $cmd) {
        if ($t.Name -eq "docker") {
            Write-Host "[可选] docker : 未安装 (将自动使用纯 Go 内置 SQLite 零依赖模式)" -ForegroundColor Yellow
        } else {
            Write-Host "[缺失] $($t.Name) : 未找到，请先安装" -ForegroundColor Red
            exit 1
        }
    } else {
        $ver = (& $t.Name @($t.Args) 2>&1 | Select-Object -First 1)
        Write-Host "[就绪] $($t.Name) : $ver" -ForegroundColor Green
        if ($t.Name -eq "docker") {
            & docker info 2>&1 | Out-Null
            if ($LASTEXITCODE -eq 0) {
                $dockerAvailable = $true
                Write-Host "[就绪] Docker Engine 正在运行" -ForegroundColor Green
            } else {
                Write-Host "[提示] Docker CLI 已安装但守护进程未启动，将启用本地 SQLite 零依赖模式" -ForegroundColor Yellow
            }
        }
    }
}

$MigrationsDir = Join-Path $RootDir "db\migrations"
$ServerDir = Join-Path $RootDir "server"
$BinExe = Join-Path $RootDir "bin\platformd.exe"

function Invoke-Migrate {
    param([string]$Dialect, [string]$Dsn)
    $migArgs = @("migrate", "up", "--dialect", $Dialect, "--data-dir", (Join-Path $RootDir "data"), "--migrations-dir", $MigrationsDir)
    if (-not [string]::IsNullOrWhiteSpace($Dsn)) {
        $migArgs += @("--dsn", $Dsn)
    }
    if (Test-Path $BinExe) {
        & $BinExe @migArgs
    } else {
        Push-Location $ServerDir
        try {
            $env:CGO_ENABLED = "0"
            & go run ./cmd/platformd @migArgs
        } finally {
            Pop-Location
        }
    }
    if ($LASTEXITCODE -ne 0) {
        throw "数据库迁移失败 ($Dialect)"
    }
}

if ($dockerAvailable) {
    Write-Host "`n正在启动 PostgreSQL 16 (55432) 与 MySQL 8.0 (53306) 容器..." -ForegroundColor Cyan
    $ComposeFile = Join-Path $RootDir "db\docker-compose.db.yml"
    & docker compose -f $ComposeFile up -d
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose 启动失败"
    }
    Write-Host "等待数据库健康检查就绪 (最多 45 秒)..."
    Start-Sleep -Seconds 8
    Invoke-Migrate -Dialect "postgres" -Dsn "postgres://opsplatform:opsplatform_dev@127.0.0.1:55432/opsplatform?sslmode=disable"
    Invoke-Migrate -Dialect "mysql" -Dsn "opsplatform:opsplatform_dev@tcp(127.0.0.1:53306)/opsplatform?parseTime=true&loc=UTC"
    Write-Host "`n[成功] PostgreSQL 16 与 MySQL 8.0 双库迁移完成！" -ForegroundColor Green
} else {
    Write-Host "`n当前环境未启用 Docker，正在初始化零依赖内置 SQLite 数据库 (./data/dev_ops.db)..." -ForegroundColor Cyan
    Invoke-Migrate -Dialect "sqlite" -Dsn ""
    Write-Host "`n[成功] 本地内置数据库初始化完成，可直接双击 2-一键启动平台.cmd 启动体验！" -ForegroundColor Green
}
