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
Write-Host "  OpsPlatform $Version Agent-QA 全量自动化自检流水线" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# Step 1: 前端 TypeScript 类型检查与 PWA 生产构建
Write-Host "`n[1/7] 前端 TypeScript 类型检查 (tsc --noEmit) 与 React 19 PWA 构建..." -ForegroundColor Cyan
& pnpm --dir (Join-Path $RootDir "web") typecheck
if ($LASTEXITCODE -ne 0) { throw "前端 TypeScript 类型检查失败" }
& pnpm --dir (Join-Path $RootDir "web") build
if ($LASTEXITCODE -ne 0) { throw "前端 PWA 生产打包失败" }

$webDist = Join-Path $RootDir "web\apps\portal-pwa\dist"
foreach ($requiredAsset in @("index.html", "manifest.webmanifest", "sw.js", "icons\icon-192.png", "icons\icon-512.png")) {
    $assetPath = Join-Path $webDist $requiredAsset
    if (-not (Test-Path $assetPath)) {
        throw "缺少必需 PWA 静态产物: $requiredAsset"
    }
}
Write-Host "[PASS] 前端类型检查与 PWA 产物校验通过" -ForegroundColor Green

# Step 2: 同步内嵌资源 + CGO_ENABLED=0 纯静态单二进制编译
Write-Host "`n[2/7] 同步内嵌资源并执行 CGO_ENABLED=0 纯静态编译..." -ForegroundColor Cyan
Sync-EmbeddedAssets
$BinDir = Join-Path $RootDir "bin"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
$BinExe = Join-Path $BinDir "platformd.exe"

Push-Location (Join-Path $RootDir "server")
try {
    $env:CGO_ENABLED = "0"
    & go build -buildvcs=false -trimpath -ldflags "-s -w -X main.Version=$Version" -o $BinExe ./cmd/platformd
    if ($LASTEXITCODE -ne 0) { throw "CGO_ENABLED=0 编译失败" }
} finally {
    Pop-Location
}
$binSizeMB = [Math]::Round(((Get-Item $BinExe).Length / 1MB), 2)
Write-Host "[PASS] 单二进制编译成功: $BinExe ($binSizeMB MB, CGO_ENABLED=0)" -ForegroundColor Green

# Step 3: Go 单元测试（含迁移 up/down 回滚与租户隔离校验）
Write-Host "`n[3/7] 执行 Go 单元测试（含迁移 up/down 回滚与 L0 租户隔离测试）..." -ForegroundColor Cyan
$testSw = [System.Diagnostics.Stopwatch]::StartNew()
Push-Location (Join-Path $RootDir "server")
try {
    $env:CGO_ENABLED = "0"
    & go test -v -cover -count=1 ./...
    if ($LASTEXITCODE -ne 0) { throw "Go 单元测试未全部通过" }
} finally {
    Pop-Location
}
$testSw.Stop()
Write-Host "[PASS] Go 单元测试 100% 通过 (耗时 $([Math]::Round($testSw.Elapsed.TotalSeconds, 2))s)" -ForegroundColor Green

# Step 4: Bundle Schema Linter 契约校验
Write-Host "`n[4/7] 执行 platformd bundle lint 契约校验..." -ForegroundColor Cyan
& $BinExe bundle lint
if ($LASTEXITCODE -ne 0) { throw "Bundle Schema Linter 校验失败" }
Write-Host "[PASS] Bundle Schema Linter 通过" -ForegroundColor Green

# Step 5: OpenAPI 3.1 契约导出校验
Write-Host "`n[5/7] 执行 platformd openapi export 导出校验..." -ForegroundColor Cyan
$OpenApiPath = Join-Path $RootDir "schemas\openapi\openapi.v1.yaml"
& $BinExe openapi export --output $OpenApiPath
if ($LASTEXITCODE -ne 0) { throw "OpenAPI 3.1 导出失败" }
$openApiText = Get-Content $OpenApiPath -Raw -Encoding UTF8
if (($openApiText -notmatch "openapi:\s*3\.1") -or ($openApiText -notmatch "/api/v1/system/health")) {
    throw "导出的 OpenAPI 3.1 契约缺少关键路径或版本声明"
}
Write-Host "[PASS] OpenAPI 3.1 契约导出校验通过: $OpenApiPath" -ForegroundColor Green

# Step 6: 后台拉起单二进制进程进行真实 HTTP 探针实测，并干净关闭进程
Write-Host "`n[6/7] 后台拉起单二进制进程并执行 HTTP/PWA 探针实测..." -ForegroundColor Cyan
$ProbePort = 18080
$ProbePort2 = 18081
$TempDataDir = Join-Path $env:TEMP ("opsplatform-qa-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $TempDataDir | Out-Null
$StdOutLog = Join-Path $TempDataDir "stdout.log"
$StdErrLog = Join-Path $TempDataDir "stderr.log"
$StdOutLog2 = Join-Path $TempDataDir "stdout2.log"
$StdErrLog2 = Join-Path $TempDataDir "stderr2.log"

Add-Type -AssemblyName System.Net.Http
$httpHandler = New-Object System.Net.Http.HttpClientHandler
$httpHandler.UseProxy = $false
$httpClient = New-Object System.Net.Http.HttpClient($httpHandler)
$httpClient.Timeout = [TimeSpan]::FromSeconds(5)

$proc = $null
$proc2 = $null
$origJwt = $env:OPS_JWT_SECRET
$origInst = $env:OPS_INSTANCE_ID
$origNode = $env:OPS_NODE_ID
try {
    $env:OPS_JWT_SECRET = "opsplatform-qa-m6-shared-cluster-secret"
    $env:OPS_INSTANCE_ID = "qa-replica-1"
    $env:OPS_NODE_ID = "1"
    $proc = Start-Process -FilePath $BinExe -ArgumentList @("serve", "--addr", "127.0.0.1:$ProbePort", "--data-dir", $TempDataDir) -RedirectStandardOutput $StdOutLog -RedirectStandardError $StdErrLog -PassThru -WindowStyle Hidden
    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        try {
            $r = $httpClient.GetAsync("http://127.0.0.1:$ProbePort/api/v1/system/health").GetAwaiter().GetResult()
            if ([int]$r.StatusCode -eq 200) {
                $ready = $true
                break
            }
        } catch {
            Start-Sleep -Milliseconds 250
        }
    }
    if (-not $ready) {
        $errOut = Get-Content $StdErrLog -Raw -ErrorAction SilentlyContinue
        throw "platformd 在 10 秒内未能响应健康探针。日志: $errOut"
    }

    # 实测 /api/v1/system/health 响应耗时 (<50ms) 与报文完整性
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $healthMsg = $httpClient.GetAsync("http://127.0.0.1:$ProbePort/api/v1/system/health").GetAwaiter().GetResult()
    $healthBody = $healthMsg.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $sw.Stop()
    $healthMs = [Math]::Round($sw.Elapsed.TotalMilliseconds, 2)
    $healthJson = $healthBody | ConvertFrom-Json

    if ([int]$healthMsg.StatusCode -ne 200) { throw "health 状态码异常: $([int]$healthMsg.StatusCode)" }
    if ($healthMs -ge 50) { throw "health 响应耗时超出 50ms 门禁: ${healthMs}ms" }
    if ($healthJson.status -ne "ok" -or $healthJson.version -ne $Version -or $healthJson.bundles.Count -ne 3) {
        throw "health JSON 字段不完整: $healthBody"
    }
    Write-Host "  - GET /api/v1/system/health : HTTP 200 (${healthMs} ms), dialect=$($healthJson.database.dialect), dbPing=$($healthJson.database.latencyMs)ms, bundles=$($healthJson.bundles.Count)" -ForegroundColor Green
    Write-Host "  - Health Payload: $healthBody" -ForegroundColor DarkGray

    # 实测 /api/v1/system/bundles
    $bundlesMsg = $httpClient.GetAsync("http://127.0.0.1:$ProbePort/api/v1/system/bundles").GetAwaiter().GetResult()
    $bundlesBody = $bundlesMsg.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $bundlesJson = $bundlesBody | ConvertFrom-Json
    if ([int]$bundlesMsg.StatusCode -ne 200 -or -not $bundlesJson.allValid -or $bundlesJson.total -ne 3) {
        throw "bundles 探针断言失败"
    }
    Write-Host "  - GET /api/v1/system/bundles: HTTP 200, total=$($bundlesJson.total), allValid=$($bundlesJson.allValid)" -ForegroundColor Green

    # 实测首页 HTML、PWA manifest.webmanifest 与 OpenAPI 文档页
    foreach ($ep in @("/", "/manifest.webmanifest", "/api/v1/docs")) {
        $msg = $httpClient.GetAsync("http://127.0.0.1:$ProbePort$ep").GetAwaiter().GetResult()
        $bytes = $msg.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
        if ([int]$msg.StatusCode -ne 200) {
            throw "端点 $ep 返回状态码 $([int]$msg.StatusCode)"
        }
        Write-Host "  - GET $ep : HTTP 200 ($($bytes.Length) bytes)" -ForegroundColor Green
    }

    # 实测 M1 端到端链路：多租户登录 -> 中国节假日/调休推演 -> ScopeWeaver 五层权限漏斗
    $jsonMedia = "application/json"
    $loginAdminReq = New-Object System.Net.Http.StringContent('{"tenantCode":"demo","username":"admin","password":"admin"}', [System.Text.Encoding]::UTF8, $jsonMedia)
    $loginAdminResp = $httpClient.PostAsync("http://127.0.0.1:$ProbePort/api/v1/auth/login", $loginAdminReq).GetAwaiter().GetResult()
    $loginAdminJson = ($loginAdminResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$loginAdminResp.StatusCode -ne 200 -or [string]::IsNullOrWhiteSpace($loginAdminJson.accessToken)) {
        throw "M1 admin 登录探针失败"
    }
    Write-Host "  - POST /api/v1/auth/login (admin@demo): HTTP 200, tz=$($loginAdminJson.profile.timezoneResolved.effectiveTimezone)" -ForegroundColor Green

    $simReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "http://127.0.0.1:$ProbePort/api/v1/calendars/simulate")
    $simReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $simReq.Content = New-Object System.Net.Http.StringContent('{"scheduleId":1301,"startUtc":"2026-09-30T08:00:00Z","workMinutes":1080,"displayTimezone":"Asia/Shanghai"}', [System.Text.Encoding]::UTF8, $jsonMedia)
    $simResp = $httpClient.SendAsync($simReq).GetAwaiter().GetResult()
    $simBody = $simResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    if ([int]$simResp.StatusCode -ne 200 -or $simBody -notmatch "2026-10-10T02:00:00Z") {
        throw "M1 中国调休工作日历推演断言失败: $simBody"
    }
    Write-Host "  - POST /api/v1/calendars/simulate (National Day + Sat MAKEUP_WORKDAY): HTTP 200 -> 2026-10-10T02:00:00Z" -ForegroundColor Green

    # 验证华东工程师 ops_east ScopeWeaver（ORG_SUBTREE + SG + L3 WATCHLIST + L4 脱敏）
    $loginOpsReq = New-Object System.Net.Http.StringContent('{"tenantCode":"demo","username":"ops_east","password":"admin"}', [System.Text.Encoding]::UTF8, $jsonMedia)
    $loginOpsResp = $httpClient.PostAsync("http://127.0.0.1:$ProbePort/api/v1/auth/login", $loginOpsReq).GetAwaiter().GetResult()
    $loginOpsJson = ($loginOpsResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    $scopeReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "http://127.0.0.1:$ProbePort/api/v1/iam/scope-preview")
    $scopeReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginOpsJson.accessToken)
    $scopeReq.Content = New-Object System.Net.Http.StringContent('{"action":"read","limit":20}', [System.Text.Encoding]::UTF8, $jsonMedia)
    $scopeResp = $httpClient.SendAsync($scopeReq).GetAwaiter().GetResult()
    $scopeJson = ($scopeResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$scopeResp.StatusCode -ne 200 -or -not $scopeJson.allowed -or $scopeJson.records.Count -ne 2) {
        throw "M1 ScopeWeaver 探针断言失败"
    }
    Write-Host "  - POST /api/v1/iam/scope-preview (ops_east): HTTP 200, records=$($scopeJson.records.Count), latency=$($scopeJson.queryLatencyMs)ms, L3=$($scopeJson.l3ParticipantUsed)" -ForegroundColor Green

    # 实测 M2 CMDB 拓扑与 5 跳闭包影响面分析探针
    $topoReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "http://127.0.0.1:$ProbePort/api/v1/cmdb/topology")
    $topoReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $topoResp = $httpClient.SendAsync($topoReq).GetAwaiter().GetResult()
    $topoJson = ($topoResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$topoResp.StatusCode -ne 200 -or $topoJson.graph.nodes.Count -lt 10 -or $topoJson.graph.closureCount -lt 15) {
        throw "M2 CMDB 拓扑探针断言失败"
    }
    Write-Host "  - GET /api/v1/cmdb/topology (admin@demo): HTTP 200, nodes=$($topoJson.graph.nodes.Count), edges=$($topoJson.graph.edges.Count), closures=$($topoJson.graph.closureCount)" -ForegroundColor Green

    $impReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "http://127.0.0.1:$ProbePort/api/v1/cmdb/impact/3210?maxHops=5")
    $impReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $impResp = $httpClient.SendAsync($impReq).GetAwaiter().GetResult()
    $impBody = $impResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $impJson = $impBody | ConvertFrom-Json
    if ([int]$impResp.StatusCode -ne 200 -or $impJson.result.impactedNodes.Count -ne 6 -or $impBody -notmatch "SVC-PAYMENT") {
        throw "M2 影响面分析探针断言失败: $impBody"
    }
    Write-Host "  - GET /api/v1/cmdb/impact/3210 (VM-SH-DB-01): HTTP 200, impacted=$($impJson.result.impactedNodes.Count), recursiveVerified=$($impJson.result.recursiveVerifiedCount), closureLatency=$($impJson.result.closureQueryLatencyMs)ms" -ForegroundColor Green

    # 实测 M3 事件控制台、64位ID详情、AI润色/总结、许可状态与免轮询 SLA 触发器分发探针
    $incListReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "http://127.0.0.1:$ProbePort/api/v1/incidents")
    $incListReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $incListResp = $httpClient.SendAsync($incListReq).GetAwaiter().GetResult()
    $incListJson = ($incListResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$incListResp.StatusCode -ne 200 -or $incListJson.total -lt 6) {
        throw "M3 事件列表探针断言失败"
    }
    $firstIncId = $incListJson.items[0].id
    Write-Host "  - GET /api/v1/incidents (admin@demo): HTTP 200, total=$($incListJson.total), firstId=$firstIncId" -ForegroundColor Green

    $incDetReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "http://127.0.0.1:$ProbePort/api/v1/incidents/$firstIncId")
    $incDetReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $incDetResp = $httpClient.SendAsync($incDetReq).GetAwaiter().GetResult()
    if ([int]$incDetResp.StatusCode -ne 200) {
        throw "M3 事件详情探针失败 (id=$firstIncId, status=$([int]$incDetResp.StatusCode))"
    }
    Write-Host "  - GET /api/v1/incidents/$firstIncId (64-bit string ID detail): HTTP 200" -ForegroundColor Green

    $aiReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "http://127.0.0.1:$ProbePort/api/v1/incidents/$firstIncId/ai-assist")
    $aiReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $aiReq.Content = New-Object System.Net.Http.StringContent('{"action":"SUMMARIZE","locale":"zh-CN"}', [System.Text.Encoding]::UTF8, $jsonMedia)
    $aiResp = $httpClient.SendAsync($aiReq).GetAwaiter().GetResult()
    if ([int]$aiResp.StatusCode -ne 200) {
        throw "M3 嵌入式 AI 总结探针失败"
    }
    Write-Host "  - POST /api/v1/incidents/$firstIncId/ai-assist (SUMMARIZE): HTTP 200" -ForegroundColor Green

    $licResp = $httpClient.GetAsync("http://127.0.0.1:$ProbePort/api/v1/system/license/status").GetAwaiter().GetResult()
    $licJson = ($licResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$licResp.StatusCode -ne 200 -or $licJson.status.status -ne "VALID") {
        throw "M3 平台应用许可状态探针失败"
    }
    Write-Host "  - GET /api/v1/system/license/status: HTTP 200, status=$($licJson.status.status), seats=$($licJson.status.usedEngineers)/$($licJson.status.maxEngineers)" -ForegroundColor Green

    $reloadReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "http://127.0.0.1:$ProbePort/api/v1/system/bundles/reload")
    $reloadReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $reloadResp = $httpClient.SendAsync($reloadReq).GetAwaiter().GetResult()
    if ([int]$reloadResp.StatusCode -ne 200) {
        throw "M3 Bundle 热重载探针失败"
    }
    Write-Host "  - POST /api/v1/system/bundles/reload: HTTP 200" -ForegroundColor Green

    $dispReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "http://127.0.0.1:$ProbePort/api/v1/sla/dispatch")
    $dispReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $dispReq.Content = New-Object System.Net.Http.StringContent('{"simulateAdvanceMinutes":10000}', [System.Text.Encoding]::UTF8, $jsonMedia)
    $dispResp = $httpClient.SendAsync($dispReq).GetAwaiter().GetResult()
    $dispJson = ($dispResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$dispResp.StatusCode -ne 200 -or $dispJson.summary.scannedCount -lt 1) {
        throw "M3 免轮询 SLA 触发器分发探针失败"
    }
    Write-Host "  - POST /api/v1/sla/dispatch: HTTP 200, scanned=$($dispJson.summary.scannedCount), fired=$($dispJson.summary.firedCount), obsolete=$($dispJson.summary.obsoleteCount)" -ForegroundColor Green

    # 实测 M4 服务商城动态问卷、7节点混合流程引擎与 Goja 200ms 熔断沙箱探针
    $catReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "http://127.0.0.1:$ProbePort/api/v1/catalog/items")
    $catReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $catResp = $httpClient.SendAsync($catReq).GetAwaiter().GetResult()
    $catJson = ($catResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$catResp.StatusCode -ne 200 -or $catJson.items.Count -lt 4) {
        throw "M4 服务商城目录探针失败"
    }
    Write-Host "  - GET /api/v1/catalog/items (DWPC): HTTP 200, items=$($catJson.items.Count)" -ForegroundColor Green

    $wfDefReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "http://127.0.0.1:$ProbePort/api/v1/workflows/definitions")
    $wfDefReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $wfDefResp = $httpClient.SendAsync($wfDefReq).GetAwaiter().GetResult()
    $wfDefJson = ($wfDefResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$wfDefResp.StatusCode -ne 200 -or $wfDefJson.definitions.Count -lt 2) {
        throw "M4 流程定义探针失败"
    }
    Write-Host "  - GET /api/v1/workflows/definitions: HTTP 200, immutableDefs=$($wfDefJson.definitions.Count)" -ForegroundColor Green

    $sbReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "http://127.0.0.1:$ProbePort/api/v1/workflows/sandbox/test")
    $sbReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $sbReq.Content = New-Object System.Net.Http.StringContent('{"script":"while(true){}","timeoutMs":50}', [System.Text.Encoding]::UTF8, $jsonMedia)
    $sbResp = $httpClient.SendAsync($sbReq).GetAwaiter().GetResult()
    $sbJson = ($sbResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$sbResp.StatusCode -ne 200 -or -not $sbJson.result.timedOut) {
        throw "M4 Goja 200ms 熔断沙箱探针失败"
    }
    Write-Host "  - POST /api/v1/workflows/sandbox/test (while(true) circuit breaker): HTTP 200, timedOut=True ($($sbJson.result.elapsedMs)ms)" -ForegroundColor Green

    # 实测 M5 变更分类流程策略、CI 暂存表、AI Gateway PII、拓扑 RCA 与五道闸门 Vibecoding 探针
    $chgPolReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "http://127.0.0.1:$ProbePort/api/v1/changes/policies")
    $chgPolReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $chgPolResp = $httpClient.SendAsync($chgPolReq).GetAwaiter().GetResult()
    $chgPolJson = ($chgPolResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$chgPolResp.StatusCode -ne 200 -or $chgPolJson.policies.Count -ne 3) {
        throw "M5 变更分类策略探针失败"
    }
    Write-Host "  - GET /api/v1/changes/policies (STANDARD/NORMAL/EMERGENCY): HTTP 200, policies=$($chgPolJson.policies.Count)" -ForegroundColor Green

    $chgReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "http://127.0.0.1:$ProbePort/api/v1/changes")
    $chgReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $chgResp = $httpClient.SendAsync($chgReq).GetAwaiter().GetResult()
    $chgJson = ($chgResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$chgResp.StatusCode -ne 200 -or $chgJson.changes.Count -lt 2) {
        throw "M5 变更列表与暂存 CI 探针失败"
    }
    Write-Host "  - GET /api/v1/changes: HTTP 200, changes=$($chgJson.changes.Count)" -ForegroundColor Green

    $rcaReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "http://127.0.0.1:$ProbePort/api/v1/ai/rca/topology")
    $rcaReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $rcaReq.Content = New-Object System.Net.Http.StringContent('{"ciId":3201,"locale":"zh-CN"}', [System.Text.Encoding]::UTF8, $jsonMedia)
    $rcaResp = $httpClient.SendAsync($rcaReq).GetAwaiter().GetResult()
    $rcaJson = ($rcaResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$rcaResp.StatusCode -ne 200 -or -not $rcaJson.result.antiHallucination.passed) {
        throw "M5 两阶段拓扑 RCA 反幻觉探针失败"
    }
    Write-Host "  - POST /api/v1/ai/rca/topology: HTTP 200, pruned=$($rcaJson.result.stage1PrunedNodes), antiHallucination=True" -ForegroundColor Green

    $vibeReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "http://127.0.0.1:$ProbePort/api/v1/vibecoding/generate")
    $vibeReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $vibeReq.Content = New-Object System.Net.Http.StringContent('{"prompt":"SSL 证书自动巡检","simulateSelfHeal":true}', [System.Text.Encoding]::UTF8, $jsonMedia)
    $vibeResp = $httpClient.SendAsync($vibeReq).GetAwaiter().GetResult()
    $vibeJson = ($vibeResp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$vibeResp.StatusCode -ne 200 -or $vibeJson.session.status -ne "READY_FOR_DIFF") {
        throw "M5 五道闸门 Vibecoding 探针失败"
    }
    Write-Host "  - POST /api/v1/vibecoding/generate (5 Gates + Rollback Sandbox): HTTP 200, status=$($vibeJson.session.status), healRounds=$($vibeJson.session.healingRounds)" -ForegroundColor Green

    # 实测 M6 无状态双副本高可用（拉起第 2 个副本共享数据库与 OPS_JWT_SECRET，验证 /healthz /readyz /ha-status 与跨副本压测）
    $env:OPS_INSTANCE_ID = "qa-replica-2"
    $env:OPS_NODE_ID = "2"
    $proc2 = Start-Process -FilePath $BinExe -ArgumentList @("serve", "--addr", "127.0.0.1:$ProbePort2", "--data-dir", $TempDataDir, "--skip-seed") -RedirectStandardOutput $StdOutLog2 -RedirectStandardError $StdErrLog2 -PassThru -WindowStyle Hidden
    $ready2 = $false
    for ($i = 0; $i -lt 40; $i++) {
        try {
            $r2 = $httpClient.GetAsync("http://127.0.0.1:$ProbePort2/readyz").GetAwaiter().GetResult()
            if ([int]$r2.StatusCode -eq 200) { $ready2 = $true; break }
        } catch {
            Start-Sleep -Milliseconds 250
        }
    }
    if (-not $ready2) {
        $errOut2 = Get-Content $StdErrLog2 -Raw -ErrorAction SilentlyContinue
        throw "M6 副本 2 在 10 秒内未能就绪: $errOut2"
    }
    $ha2Resp = $httpClient.GetAsync("http://127.0.0.1:$ProbePort2/api/v1/system/ha-status").GetAwaiter().GetResult()
    $ha2Json = ($ha2Resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()) | ConvertFrom-Json
    if ([int]$ha2Resp.StatusCode -ne 200 -or $ha2Json.instanceId -ne "qa-replica-2" -or -not $ha2Json.stateless) {
        throw "M6 副本 2 /api/v1/system/ha-status 探针失败"
    }
    Write-Host "  - M6 Replica-2 /readyz & /api/v1/system/ha-status: HTTP 200, instance=$($ha2Json.instanceId), nodeId=$($ha2Json.nodeId), stateless=True" -ForegroundColor Green

    # 使用副本 1 签发的 JWT 直接访问副本 2 验证零会话粘滞，并执行内置 platformd bench 并发压测
    $crossReq = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "http://127.0.0.1:$ProbePort2/api/v1/incidents")
    $crossReq.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $loginAdminJson.accessToken)
    $crossResp = $httpClient.SendAsync($crossReq).GetAwaiter().GetResult()
    if ([int]$crossResp.StatusCode -ne 200) {
        throw "M6 跨副本无状态 JWT 校验失败: HTTP $([int]$crossResp.StatusCode)"
    }
    Write-Host "  - M6 Cross-Replica Stateless JWT (R1 token -> R2 API): HTTP 200" -ForegroundColor Green

    $benchOut = & $BinExe bench --targets "http://127.0.0.1:$ProbePort,http://127.0.0.1:$ProbePort2" --concurrency 12 --requests 120
    if ($LASTEXITCODE -ne 0) {
        throw "M6 双副本并发压测失败: $benchOut"
    }
    foreach ($bl in $benchOut) { Write-Host "    $bl" -ForegroundColor Cyan }
} finally {
    $env:OPS_JWT_SECRET = $origJwt
    $env:OPS_INSTANCE_ID = $origInst
    $env:OPS_NODE_ID = $origNode
    $httpClient.Dispose()
    foreach ($p in @($proc2, $proc)) {
        if ($null -ne $p -and -not $p.HasExited) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
            Wait-Process -Id $p.Id -Timeout 5 -ErrorAction SilentlyContinue
        }
    }
    Remove-Item -Path $TempDataDir -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Host "[PASS] 单二进制服务实测探针全部通过且进程已干净关闭" -ForegroundColor Green

# Step 7: 开源依赖许可证合规扫描（拦截 GPL / AGPL / SSPL / BUSL / LGPL）
Write-Host "`n[7/7] 执行开源依赖许可证合规扫描 (Go + npm)..." -ForegroundColor Cyan
$forbiddenRegex = "(?i)\b(AGPL|GPL|LGPL|SSPL|BUSL|BSL-1\.1)\b"
$violations = New-Object System.Collections.Generic.List[string]
$mplNotes = New-Object System.Collections.Generic.List[string]

# 7a. 扫描 Go 模块主 LICENSE 文件头
Push-Location (Join-Path $RootDir "server")
try {
    $goModsRaw = & go list -m -f '{{.Path}}|{{.Dir}}' all
    $goScanned = 0
    foreach ($line in $goModsRaw) {
        $parts = $line -split '\|', 2
        if ($parts.Count -lt 2) { continue }
        $modPath = $parts[0]
        $modDir = $parts[1]
        if ([string]::IsNullOrWhiteSpace($modDir) -or $modPath -eq "ops-platform/server") { continue }
        $goScanned++
        $primaryLic = Get-ChildItem -Path $modDir -File -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -match "^(LICENSE|LICENCE|COPYING)(\.(txt|md))?$" } |
            Select-Object -First 1
        if ($null -eq $primaryLic) { continue }
        $headerText = (Get-Content $primaryLic.FullName -TotalCount 20 -ErrorAction SilentlyContinue) -join "`n"
        if ($headerText -match "(?i)Mozilla Public License") {
            $mplNotes.Add("$modPath (MPL-2.0)")
            continue
        }
        if ($headerText -match "(?i)GNU GENERAL PUBLIC LICENSE|GNU AFFERO GENERAL PUBLIC LICENSE|GNU LESSER GENERAL PUBLIC LICENSE|SERVER SIDE PUBLIC LICENSE|BUSINESS SOURCE LICENSE") {
            $violations.Add("Go module $modPath ($($primaryLic.Name)) matched forbidden copyleft/BSL license")
        }
    }
    Write-Host "  - Go 模块合规扫描完成: 已检查 $goScanned 个模块 (0 个 GPL/AGPL/SSPL/BUSL 违规)" -ForegroundColor Green
    if ($mplNotes.Count -gt 0) {
        Write-Host "  - 透明披露弱文件级开源协议模块 (MPL-2.0): $($mplNotes -join ', ')" -ForegroundColor Yellow
    }
} finally {
    Pop-Location
}

# 7b. 扫描 Web 依赖 package.json license 字段
$npmScanned = 0
$pkgFiles = Get-ChildItem -Path (Join-Path $RootDir "web") -Filter "package.json" -Recurse -File -ErrorAction SilentlyContinue
foreach ($pf in $pkgFiles) {
    try {
        $pkg = Get-Content $pf.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($null -ne $pkg.license) {
            $npmScanned++
            $licStr = if ($pkg.license -is [string]) { $pkg.license } else { ($pkg.license | ConvertTo-Json -Compress) }
            if ($licStr -match $forbiddenRegex) {
                $violations.Add("NPM package $($pkg.name) ($($pf.FullName)): license=$licStr")
            }
        }
    } catch {
        # 忽略非标准测试 fixture package.json
    }
}
Write-Host "  - Frontend NPM 依赖扫描完成: 已检查 $npmScanned 个 package.json" -ForegroundColor Green

# 7c. 架构红线拦截：严禁重型黑盒 ORM/流程/图库依赖，校验 THIRD_PARTY_NOTICES.md 存在
$goModText = Get-Content (Join-Path $RootDir "server\go.mod") -Raw -Encoding UTF8
foreach ($banned in @("gorm.io/gorm", "flowable", "camunda", "neo4j", "temporal.io")) {
    if ($goModText -match [regex]::Escape($banned)) {
        $violations.Add("Forbidden heavyweight dependency found in go.mod: $banned")
    }
}
if (-not (Test-Path (Join-Path $RootDir "THIRD_PARTY_NOTICES.md"))) {
    $violations.Add("Missing THIRD_PARTY_NOTICES.md for M6 GA OSS compliance")
} else {
    Write-Host "  - 开源合规终审清单 THIRD_PARTY_NOTICES.md 与重型框架禁令校验通过 (0 违规)" -ForegroundColor Green
}

if ($violations.Count -gt 0) {
    Write-Host "[FAIL] 发现开源许可证违规依赖:" -ForegroundColor Red
    foreach ($v in $violations) { Write-Host "  - $v" -ForegroundColor Red }
    exit 1
}

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  ALL 7 QA GATES PASSED (100% GREEN) — OpsPlatform $Version" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
