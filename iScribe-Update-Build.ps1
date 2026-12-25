# iScribe Update & Build v7.10 auto queue — guarded updater conflict resolution — Windows PowerShell 5.1 / PowerShell 7
# Auto: preserve tracked local work, integrate local heads then open PRs without publishing orphan remote branches.
# Only an updater-only conflict on a local candidate may select the local candidate's file.
# Online remains an explicit command-line mode; ordinary BAT never selects it.
# Local: test exact merge commit, then normal push; no Actions dispatch.
# Online: dispatch CI once for the pinned candidate, wait, then ordinary PR merge.
# MainOnly: sync and build only.
# DiagnosticsSetup: explicitly provision the private diagnostics repo and run a smoke check.
# DiagnosticsCheck: run the smoke check only; no build, PR, push or Actions.
# No force-push, hard reset, arbitrary PR merge, or publishing to Pages.
[CmdletBinding()]
param(
    [string]$ProjectDirectory = '',
    [ValidatePattern('^[0-9a-f]{40}$')][string]$VerifyOnlySha,
    [ValidateSet('Auto','Local','Online','MainOnly','DiagnosticsSetup','DiagnosticsCheck')][string]$Mode = 'Auto',
    [ValidateRange(0,2147483647)][int]$PullRequest = 0,
    [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._/-]*$')][string]$IntegrationBranch,
    [ValidatePattern('^[0-9a-fA-F]{40}$')][string]$ExpectedHeadSha,
    [switch]$Integrate,
    [ValidateRange(1,120)][int]$CiTimeoutMinutes = 30,
    [switch]$UploadDiagnostics = $true,
    [switch]$NoUploadDiagnostics,
    [string]$DiagnosticsRepo = 'AlmazovAN/iScribe-diagnostics'
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Repository = 'AlmazovAN/iScribe'
$StepName = 'Подготовка'
$Revision = 'unknown'
$PinnedSha = $null
$BaseSha = $null
$SelectedPR = 0
$SelectedManifest = $null
$CiRequestId = $null
$CiRunId = $null
$CiBranch = $null
$Worktree = $null
$WorktreeRegistered = $false
$TempHtml = $null
$LogWriter = $null
$ExitCode = 1
$RemoteChanged = $false
$DiagnosticEvents = [System.Collections.Generic.List[object]]::new()
$DiagnosticOmitted = 0
$DiagnosticStage = 'initialization'
$DiagnosticRoute = 'not-selected'
$InitialLocation = (Get-Location).Path
$PriorGpuProfile = $env:VITE_GPU_PROFILE
$Root = $null
$LogRoot = Join-Path $env:LOCALAPPDATA 'iScribe\BuildDiagnostics'
$FullLog = Join-Path $env:TEMP ('iscribe-build-' + [guid]::NewGuid().ToString('N') + '.log')

# CI-03: create a structured, allowlisted diagnostic journal. Never serialize
# raw stdout/stderr, exception messages, paths, environment or command arguments.
# CI-04 adds reconstructed technical excerpts; unknown messages remain local.
function Add-DiagnosticEvent([string]$Kind,[string]$Code,[int]$Exit=-1) {
    if ($script:DiagnosticEvents.Count -ge 2000) { $script:DiagnosticOmitted++; return }
    $script:DiagnosticEvents.Add([ordered]@{
        utc=[DateTime]::UtcNow.ToString('o')
        stage=$script:DiagnosticStage; kind=$Kind; code=$Code; exit_code=$Exit
    })
}
function Get-DiagnosticCode([string]$Message) {
    switch -Regex ($Message) {
        'Cannot bind argument to parameter .LiteralPath. because it is an empty string' { return 'EMPTY_LITERAL_PATH' }
        'Cannot bind argument to parameter .Path. because it is an empty string|ParameterArgumentValidationErrorEmptyStringNotAllowed' { return 'EMPTY_PATH' }
        'Cannot find path|PathNotFound|ItemNotFound' { return 'PATH_NOT_FOUND' }
        'ENOSPC|not enough space|disk full' { return 'DISK_FULL' }
        'out of memory|ENOMEM|heap limit' { return 'OUT_OF_MEMORY' }
        'HTTP 404|404 Not Found' { return 'HTTP_404' }
        'HTTP 403|403 Forbidden|Permission denied|Access is denied' { return 'ACCESS_DENIED' }
        'HTTP 401|authentication failed|не авторизован' { return 'AUTH_FAILED' }
        'ETIMEDOUT|ECONNRESET|ENOTFOUND|Could not resolve host|connection timed out' { return 'NETWORK_ERROR' }
        '(?i)\bTS([0-9]{4,5})\s*:' { return ('TYPESCRIPT_TS'+$Matches[1]) }
        'npm (ERR!|error)' { return 'NPM_ERROR' }
        'AssertionError|expect\(.*\)' { return 'ASSERTION_ERROR' }
        'merge conflict|CONFLICT \(' { return 'MERGE_CONFLICT' }
        'non-fast-forward|fetch first' { return 'NON_FAST_FORWARD' }
        'protected branch|GH006|GH013' { return 'BRANCH_PROTECTION' }
        'CI не пройден' { return 'CLOUD_CI_FAILED' }
        'Время ожидания CI истекло' { return 'CLOUD_CI_TIMEOUT' }
        'Конфигурация CI кандидата отличается' { return 'WORKFLOW_MISMATCH' }
        'Кандидат не содержит актуальный main|origin/main изменился|PR или main изменился' { return 'STALE_CANDIDATE' }
        'Не найдена встроенная точка входа|Повреждён встроенный блок|не обнаружена ревизия сборки' { return 'HTML_VALIDATION' }
        'Не установлена программа' { return 'TOOL_MISSING' }
        'Не найден локальный репозиторий' { return 'PROJECT_NOT_FOUND' }
        'Есть изменения отслеживаемых файлов' { return 'DIRTY_WORKTREE' }
        default { return 'UNCLASSIFIED' }
    }
}
function Get-DiagnosticCommand([string]$Exe,[string[]]$Arguments) {
    if ($Exe -eq 'git.exe' -and $Arguments[0] -in @('fetch','switch','merge','worktree','push','rev-parse','status','merge-base')) { return ('git '+$Arguments[0]) }
    if ($Exe -eq 'npm.cmd') {
        if ($Arguments[0] -in @('ci','install','test')) { return ('npm '+$Arguments[0]) }
        if ($Arguments[0] -eq 'run' -and $Arguments[1] -in @('typecheck','lint','build','build:web','release:check','release:check:web')) { return ('npm run '+$Arguments[1]) }
    }
    if ($Exe -eq 'npx.cmd' -and $Arguments[0] -eq 'playwright' -and $Arguments[1] -in @('install','test')) { return ('playwright '+$Arguments[1]) }
    if ($Exe -eq 'gh.exe' -and $Arguments[0] -eq 'workflow' -and $Arguments[1] -eq 'run') { return 'gh workflow run' }
    if ($Exe -eq 'gh.exe' -and $Arguments[0] -eq 'pr' -and $Arguments[1] -in @('ready','merge')) { return ('gh pr '+$Arguments[1]) }
    return 'other'
}

function Log([string]$Message,[switch]$JournalOnly) {
    if (!$JournalOnly) { Write-Host $Message }
    if ($script:LogWriter) { $script:LogWriter.WriteLine($Message); $script:LogWriter.Flush() }
}
function Step([string]$Name) {
    $script:StepName = $Name
    $script:DiagnosticStage = switch ($Name) {
        '1. Подготовка и синхронизация исходного main' { 'sync-main' }
        '2. Маршрут синхронизации и сборки' { 'find-pr' }
        '2. Поиск интеграционного PR' { 'find-pr' }
        '3. Локальный кандидат слияния в изолированном worktree' { 'local-merge' }
        'Локальный CI: зависимости, типы, линтер, Vitest' { 'local-unit' }
        'Локальный CI: браузерные испытания Playwright' { 'local-browser' }
        '4. Отправка точного проверенного merge commit в GitHub main' { 'local-push' }
        '3. GitHub Actions и слияние PR' { 'cloud-ci' }
        '3. Только синхронизация и сборка main' { 'main-only' }
        'Сборка проверяемой ревизии main' { 'build' }
        'Синхронизация main и замена HTML' { 'install-html' }
        default { 'other' }
    }
    Add-DiagnosticEvent 'stage' 'begin'
    Log ("`n=== " + $Name + ' ===')
}
function Run([string]$Exe,[string[]]$Arguments) {
    $quietGit=$Exe -eq 'git.exe' -and $Arguments[0] -in @('fetch','switch','merge','worktree','branch','push','add','commit')
    $details=[Collections.Generic.List[string]]::new()
    Log ('+ ' + $Exe + ' ' + ($Arguments -join ' ')) -JournalOnly:$quietGit
    $command=Get-DiagnosticCommand $Exe $Arguments
    Add-DiagnosticEvent 'command-start' $command
    $prior = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & $Exe @Arguments 2>&1 | ForEach-Object {
            $line=[string]$_
            $hide=$quietGit -and $line -notmatch '(?i)warning:|error:|fatal:|conflict|предупреждение|ошибка|конфликт'
            Log $line -JournalOnly:$hide
            if ($hide) { $details.Add($line) }
            $diagnosticCode=Get-DiagnosticCode $line
            if ($diagnosticCode -ne 'UNCLASSIFIED') { Add-DiagnosticEvent 'output-class' $diagnosticCode }
        }
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $prior }
    Add-DiagnosticEvent 'command-end' $command $code
    if ($code -ne 0) {
        foreach ($detail in $details) { Write-Host $detail }
        throw ('Код ' + $code + ': ' + $Exe + ' ' + ($Arguments -join ' '))
    }
}
function Capture([string]$Exe,[string[]]$Arguments) {
    $prior = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $output = & $Exe @Arguments 2>$null
        $code = $LASTEXITCODE
        return @{ ExitCode=$code; Text=(($output | Out-String).Trim()) }
    } finally { $ErrorActionPreference = $prior }
}
function Git-Text([string[]]$GitArgs) {
    $r = Capture 'git.exe' $GitArgs
    if ($r.ExitCode -ne 0) { throw ('git: ' + ($GitArgs -join ' ')) }
    return $r.Text
}
# CI-05: retry only safe GETs and reconciled diagnostic writes. Never
# automatically retry workflow dispatch, git push, PR merge or test commands.
function Get-ApiFailureKind([string]$ErrorText) {
    if ($ErrorText -match '(?i)\bHTTP\s*[: ]?\s*([1-5][0-9]{2})\b') {
        $status=[int]$Matches[1]
        if ($status -eq 404) { return 'not-found' }
        if ($status -in @(408,429,500,502,503,504)) { return 'transient' }
        if ($status -eq 403 -and $ErrorText -match '(?i)rate limit') { return 'rate-limited' }
        if ($status -in @(409,422)) { return 'conflict' }
        return 'permanent'
    }
    if ($ErrorText -match '(?i)\b(ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|i/o timeout|TLS handshake timeout|connection reset|connection refused|connection timed out|no such host|temporary failure in name resolution|unexpected EOF|network is unreachable)\b') { return 'transient' }
    return 'unknown'
}
function Invoke-GhApiOnce([string[]]$CliArgs) {
    $errFile=Join-Path $env:TEMP ('iscribe-gh-error-'+[guid]::NewGuid().ToString('N')+'.txt')
    $prior=$ErrorActionPreference
    try {
        $ErrorActionPreference='Continue'
        $encoding=[Console]::OutputEncoding
        try {
            [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
            $output=& gh.exe @CliArgs 2> $errFile
            $code=$LASTEXITCODE
        } finally { [Console]::OutputEncoding=$encoding }
        $err=''
        if (Test-Path -LiteralPath $errFile -PathType Leaf) { $err=[IO.File]::ReadAllText($errFile) }
        $kind='success'
        if ($code -ne 0) { $kind=Get-ApiFailureKind $err }
        # Never log or serialize raw stderr or response bodies.
        return @{ExitCode=$code; Text=(($output | Out-String).Trim()); Kind=$kind}
    } finally {
        $ErrorActionPreference=$prior
        Remove-Item -LiteralPath $errFile -Force -ErrorAction SilentlyContinue
    }
}
function Wait-ApiRetry([int]$Attempt) {
    $seconds=@(2,5)[$Attempt-1]
    Write-Host "Временная ошибка GitHub API. Повтор через $seconds с."
    Start-Sleep -Seconds $seconds
}
function Invoke-GhApiRead([string]$Endpoint) {
    # Explicit method, so this helper cannot accidentally dispatch or mutate.
    for ($attempt=1; $attempt -le 3; $attempt++) {
        $r=Invoke-GhApiOnce @('api','-X','GET',$Endpoint)
        if ($r.Kind -ne 'transient' -or $attempt -eq 3) { return $r }
        Add-DiagnosticEvent 'api-retry' 'read-transient' $r.ExitCode
        Wait-ApiRetry $attempt
    }
}
function Gh-Json([string[]]$CliArgs) {
    if ($CliArgs.Count -ne 2 -or $CliArgs[0] -ne 'api') { throw 'Gh-Json accepts only read-only API endpoints.' }
    $r=Invoke-GhApiRead $CliArgs[1]
    if ($r.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($r.Text)) {
        throw ('GitHub API read failed: '+$r.Kind+'. Проверьте gh auth status и доступ.')
    }
    return ($r.Text | ConvertFrom-Json)
}
function Assert-Tools([bool]$NeedGh) {
    $list = @('git.exe','node.exe','npm.cmd','npx.cmd')
    if ($NeedGh) { $list += 'gh.exe' }
    foreach ($exe in $list) { if (-not (Get-Command $exe -ErrorAction SilentlyContinue)) { throw "Не установлена программа $exe" } }
    if ($NeedGh -and (Capture 'gh.exe' @('auth','status','--hostname','github.com')).ExitCode -ne 0) {
        throw 'GitHub CLI не авторизован. Выполните gh auth login или используйте -Mode MainOnly.'
    }
}
function Resolve-Project {
    $choices = @()
    if (-not [string]::IsNullOrWhiteSpace($ProjectDirectory)) { $choices += $ProjectDirectory }
    else {
        if (-not [string]::IsNullOrWhiteSpace($PSScriptRoot)) { $choices += $PSScriptRoot }
        $choices += $InitialLocation
    }
    foreach ($dir in $choices) {
        if (-not (Test-Path -LiteralPath $dir -PathType Container)) { continue }
        $probe = Capture 'git.exe' @('-C',$dir,'rev-parse','--show-toplevel')
        if ($probe.ExitCode -eq 0 -and $probe.Text -and (Test-Path -LiteralPath (Join-Path $probe.Text 'package.json') -PathType Leaf)) {
            $remote = Capture 'git.exe' @('-C',$probe.Text,'remote','get-url','origin')
            if ($remote.ExitCode -eq 0 -and $remote.Text -match '^(https://github\.com/AlmazovAN/iScribe(?:\.git)?/?|git@github\.com:AlmazovAN/iScribe(?:\.git)?|ssh://git@github\.com/AlmazovAN/iScribe(?:\.git)?)$') { return [IO.Path]::GetFullPath($probe.Text) }
        }
    }
    throw 'Не найден локальный репозиторий AlmazovAN/iScribe. Укажите -ProjectDirectory с путём к корню проекта.'
}
# The main checkout owns the one installed HTML, even when launched from a linked worktree.
function Get-PrimaryCheckout([string]$Path) {
    $common=Git-Text @('-C',$Path,'rev-parse','--path-format=absolute','--git-common-dir')
    if ((Split-Path -Leaf $common) -ne '.git') { throw 'Ожидался обычный основной репозиторий iScribe.' }
    $primary=Split-Path -Parent $common
    if (-not (Test-Path -LiteralPath (Join-Path $primary 'package.json') -PathType Leaf)) { throw 'Не найдена основная папка iScribe.' }
    return [IO.Path]::GetFullPath($primary)
}
function Get-LocalHeads([string]$Base) {
    $lines=Git-Text @('for-each-ref',('--no-merged='+$Base),'--format=%(objectname) %(refname:short)','refs/heads/')
    foreach ($line in ($lines -split '\r?\n')) {
        if ($line -match '^([0-9a-f]{40}) (.+)$') {
            if ($Matches[2] -like 'iscribe-backup/*') { continue }
            [pscustomobject]@{Sha=$Matches[1];Name=$Matches[2]}
        }
    }
}
function Get-QueuedHead([string]$Base) {
    $sha=Git-Text @('for-each-ref','--format=%(objectname)','refs/iscribe/ready')
    if (!$sha) { return }
    if ($sha -cnotmatch '^[0-9a-f]{40}$') { throw 'Invalid local release reference.' }
    if (Test-Ancestor $sha $Base) { return }
    if (-not (Test-Ancestor $Base $sha)) { throw 'Локальный кандидат отстал от main. Объедините изменения и заново отметьте проверенную ревизию.' }
    return $sha
}
function Select-LocalRelease([string]$Base,[object[]]$Heads,[object[]]$Open) {
    $eligible=@($Heads | Where-Object { $_.Sha -notin $Open -and (Test-Ancestor $Base $_.Sha) })
    if (!$eligible.Count) { return }
    Log 'Найдены локальные коммиты без PR. Выберите только готовый к публикации выпуск.'
    foreach ($item in $eligible) {
        Log ($item.Name+' '+$item.Sha.Substring(0,12))
        Write-Host (Git-Text @('diff','--stat',$Base,$item.Sha))
    }
    $answer=Read-Host 'Для CI и отправки через PR в GitHub main введите 12 символов SHA. Enter = только main, 0 = отмена'
    if (!$answer) { return }
    if ($answer -eq '0') { $script:ExitCode=2; throw 'Integration cancelled.' }
    $picked=@($eligible | Where-Object { $_.Sha.Substring(0,12) -ceq $answer } | Select-Object -ExpandProperty Sha -Unique)
    if ($picked.Count -ne 1) { throw 'Не удалось однозначно определить локальный выпуск.' }
    $prior=Git-Text @('for-each-ref','--format=%(objectname)','refs/iscribe/ready')
    if ($prior -and !(Test-Ancestor $prior $Base)) { throw 'Очередь уже изменилась.' }
    if (!$prior) { $prior='0'*40 }
    Run 'git.exe' @('update-ref','refs/iscribe/ready',$picked[0],$prior)
    return $picked[0]
}
function Assert-LocalPin([string]$Base,[string]$Head) {
    if ((Fetch-Main) -cne $Base -or (Get-QueuedHead $Base) -cne $Head) { throw 'main или локальный кандидат изменился. Повторите проверку.' }
    Assert-CleanTracked
    if (Git-Text @('-C',$script:Root,'status','--porcelain','--untracked-files=no')) { throw 'Есть изменения отслеживаемых файлов в основной папке.' }
    $mainNow=Git-Text @('rev-parse','refs/heads/main')
    if (!(Test-Ancestor $mainNow $Head)) { throw 'Локальный main изменился во время проверки.' }
}
function Publish-LocalCandidate([string]$Base,[string]$Head) {
    Assert-LocalPin $Base $Head
    $id='local-'+$Head.Substring(0,12)
    $branch='codex/'+$id+'-release-candidate'
    $ref='refs/heads/'+$branch
    $existing=Git-Text @('ls-remote','--heads','origin',$ref)
    if ($existing -and ($existing -split '\s+')[0] -cne $Head) { throw 'Ветка выпуска занята другой ревизией.' }
    if (!$existing) { Run 'git.exe' @('push','origin',($Head+':'+$ref)) }
    $created=Capture 'gh.exe' @('api',('repos/'+$Repository+'/pulls'),'-X','POST','-f',('head='+$branch),'-f','base=main','-f',('title=iScribe '+$id))
    if ($created.ExitCode -ne 0) { throw 'Не удалось создать интеграционный PR. Проверьте ветку выпуска на GitHub.' }
    $pr=$created.Text | ConvertFrom-Json
    if (!(Test-ReadyRelease $pr) -or $pr.head.sha -cne $Head -or $pr.base.sha -cne $Base -or $pr.head.ref -cne $branch) { throw 'Созданный PR не соответствует проверенной ревизии.' }
    $manifest=@{schema=1;release_id=$id;base_sha=$Base;head_sha=$Head;stages=@(@{id=$id;pr=[int]$pr.number;sha=$Head})} | ConvertTo-Json -Compress -Depth 5
    $bodyFile=Join-Path $script:Worktree ('node_modules/release-'+[guid]::NewGuid().ToString('N')+'.txt')
    [IO.File]::WriteAllText($bodyFile,('<!-- iscribe-release: '+$manifest+' -->'),[Text.UTF8Encoding]::new($false))
    $updated=Capture 'gh.exe' @('api',('repos/'+$Repository+'/pulls/'+$pr.number),'-X','PATCH','-F',('body=@'+$bodyFile))
    if ($updated.ExitCode -ne 0) { throw 'Не удалось записать манифест PR. Main не обновлён.' }
    $script:SelectedPR=[int]$pr.number
    $script:SelectedManifest=Get-ReleaseManifest ($updated.Text | ConvertFrom-Json)
    if (!$script:SelectedManifest) { throw 'Не подтверждён манифест локальной сборки.' }
}
function Assert-CleanTracked {
    if (Git-Text @('status','--porcelain','--untracked-files=no')) { throw 'Есть изменения отслеживаемых файлов. Сначала сохраните их (commit или stash). Скрипт не сбрасывает изменения.' }
}
function Test-Ancestor([string]$Ancestor,[string]$Descendant) {
    $r = Capture 'git.exe' @('merge-base','--is-ancestor',$Ancestor,$Descendant)
    if ($r.ExitCode -eq 0) { return $true }
    if ($r.ExitCode -eq 1) { return $false }
    throw 'Не удалось проверить историю Git.'
}
function Fetch-Main {
    Run 'git.exe' @('fetch','origin','refs/heads/main:refs/remotes/origin/main')
    return (Git-Text @('rev-parse','refs/remotes/origin/main'))
}
function Sync-Main {
    Set-Location -LiteralPath $script:Root
    Assert-CleanTracked
    $remote = Fetch-Main
    $local = Git-Text @('rev-parse','refs/heads/main')
    if ($Mode -eq 'Auto' -and $local -ne $remote -and (Test-Ancestor $remote $local)) {
        $pin=Get-QueuedHead $remote
        if (!$pin) { $pin=Select-LocalRelease $remote @([pscustomobject]@{Name='main';Sha=$local}) @() }
        if (!$pin -or !(Test-Ancestor $local $pin)) { throw 'Локальные коммиты main сохранены. Для выпуска выберите включающую их ревизию.' }
        Run 'git.exe' @('switch','main')
        Log 'Локальный main впереди GitHub. Проверяем его коммиты перед синхронизацией.'
        return $remote
    }
    if (-not (Test-Ancestor $local $remote)) { throw 'Локальный main содержит собственные коммиты или расходится с origin/main. Требуется ручная проверка.' }
    Run 'git.exe' @('switch','main')
    Run 'git.exe' @('merge','--ff-only','refs/remotes/origin/main')
    if ((Git-Text @('rev-parse','HEAD')) -ne $remote) { throw 'Локальный main не совпадает с полученным origin/main.' }
    return $remote
}
function Get-PR([int]$Number) { return (Gh-Json @('api',('repos/' + $Repository + '/pulls/' + $Number))) }
function Assert-PRIdentity($Pr) {
    if ($Pr.base.ref -ne 'main' -or $Pr.base.repo.full_name -ne $Repository -or $Pr.head.repo.full_name -ne $Repository) { throw 'PR должен быть из того же репозитория в main.' }
    if ($IntegrationBranch -and $Pr.head.ref -ne $IntegrationBranch) { throw 'PR не соответствует явно указанной ветке.' }
    if ($ExpectedHeadSha -and $Pr.head.sha -ne $ExpectedHeadSha) { throw 'PR не соответствует явно указанному SHA.' }
}
# Manifest is stored in the integration PR description, not in its own commit.
# Exact format: <!-- iscribe-release: {"schema":1,"release_id":"...","base_sha":"...","head_sha":"...","stages":[{"id":"...","pr":123,"sha":"..."}]} -->
function Get-ReleaseManifest($Pr) {
    $body=[string]$Pr.body
    $manifestMatches=[regex]::Matches($body,'(?m)^<!-- iscribe-release: (\{[^\r\n]*\}) -->\s*$')
    if ($manifestMatches.Count -eq 0) { return $null }
    if ($manifestMatches.Count -ne 1 -or $manifestMatches[0].Groups[1].Value.Length -gt 30000) { throw 'Invalid or duplicate release manifest.' }
    $m=$manifestMatches[0].Groups[1].Value | ConvertFrom-Json
    if ($m.schema -ne 1 -or [string]$m.release_id -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$' -or
        [string]$m.base_sha -cnotmatch '^[0-9a-f]{40}$' -or [string]$m.head_sha -cnotmatch '^[0-9a-f]{40}$' -or
        $m.base_sha -cne $Pr.base.sha -or $m.head_sha -cne $Pr.head.sha) { throw 'Release manifest identity or SHA is stale.' }
    $stages=@($m.stages)
    if ($stages.Count -lt 1 -or $stages.Count -gt 100) { throw 'Invalid manifest stage count.' }
    $ids=@{}; $numbers=@{}
    foreach ($stage in $stages) {
        if ([string]$stage.id -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$' -or
            [string]$stage.pr -notmatch '^[1-9][0-9]{0,8}$' -or [string]$stage.sha -cnotmatch '^[0-9a-f]{40}$' -or
            $ids.ContainsKey([string]$stage.id) -or $numbers.ContainsKey([string]$stage.pr)) { throw 'Invalid or duplicate manifest stage.' }
        $ids[[string]$stage.id]=$true; $numbers[[string]$stage.pr]=$true
    }
    return @{Data=$m;Raw=$manifestMatches[0].Groups[1].Value}
}
function Test-ReadyRelease($Pr) {
    if ($Pr.state -ne 'open' -or $Pr.draft -or $Pr.base.ref -ne 'main' -or
        $Pr.base.repo.full_name -ne $Repository -or $Pr.head.repo.full_name -ne $Repository -or
        $Pr.head.ref -notmatch '^codex/.+-release-candidate$') { return $false }
    $labels=@($Pr.labels | ForEach-Object {$_.name})
    if (@($labels | Where-Object {$_ -in @('experimental','on-hold','abandoned','development','local-ci-failed')}).Count -gt 0) { return $false }
    return $true
}
function Find-Candidate {
    if ($PullRequest -gt 0) {
        $p=Get-PR $PullRequest; Assert-PRIdentity $p
        if ($p.state -eq 'open' -and -not (Test-ReadyRelease $p)) { throw 'Explicit PR is not a ready integration candidate.' }
        $script:SelectedManifest=Get-ReleaseManifest $p
        if (-not $script:SelectedManifest -and $p.state -eq 'open') { throw 'Unattended integration requires a manifest.' }
        return $p
    }
    $all=@()
    for ($page=1;$page -le 20;$page++) {
        $batch=@(Gh-Json @('api',('repos/'+$Repository+'/pulls?state=open&per_page=100&page='+$page)) | Where-Object {$_ -ne $null})
        $all+= $batch
        if ($batch.Count -lt 100) { break }
        if ($page -eq 20) { throw 'PR inventory exceeds safe pagination limit.' }
    }
    $script:OpenHeads=@($all | ForEach-Object { $_.head.sha })
    $ready=@(); $legacy=@()
    foreach ($p in $all) {
        if (-not (Test-ReadyRelease $p) -or ($IntegrationBranch -and $p.head.ref -ne $IntegrationBranch)) { continue }
        try {
            $manifest=Get-ReleaseManifest $p
            if ($manifest) { $ready+= $p }
            else { $legacy+= $p }
        } catch { Log ('Excluded invalid/stale manifest on PR #'+$p.number) }
    }
    Log ('Open PRs: '+$all.Count+'; manifest-ready: '+$ready.Count+'; legacy candidates: '+$legacy.Count+'; ignored: '+($all.Count-$ready.Count-$legacy.Count))
    # A legacy PR cannot be integrated without a manifest, even if selected.
    $choices=@($ready)
    if ($choices.Count -eq 0) {
        if ($IntegrationBranch -or $ExpectedHeadSha -or $Mode -in @('Local','Online')) { throw 'No ready integration candidate.' }
        return $null
    }
    if ($ready.Count -eq 1) { $p=$ready[0] }
    else {
        foreach ($p in $choices) {
            $m=Get-ReleaseManifest $p
            if ($m) { Log ('#'+$p.number+' '+$m.Data.release_id+' / '+@($m.Data.stages).Count+' stages') }
        }
        $answer=Read-Host 'Enter one PR number (0 = cancel)'
        if ($answer -eq '0') { $script:ExitCode=2; throw 'Integration cancelled.' }
        $picked=@($choices | Where-Object {[string]$_.number -ceq $answer})
        if ($picked.Count -ne 1) { throw 'Select exactly one listed integration PR.' }
        $p=$picked[0]
    }
    $p=Get-PR ([int]$p.number)
    Assert-PRIdentity $p
    if (-not (Test-ReadyRelease $p)) { throw 'Candidate readiness changed.' }
    $script:SelectedManifest=Get-ReleaseManifest $p
    if (-not $script:SelectedManifest) { throw 'Unattended integration requires a manifest.' }
    return $p
}
function Assert-ManifestStages($Manifest,[string]$Candidate=$script:PinnedSha,[switch]$ShowTitles) {
    if (-not $Manifest) { return }
    foreach ($stage in @($Manifest.Data.stages)) {
        $p=Get-PR ([int]$stage.pr)
        if ($p.head.repo.full_name -ne $Repository -or $p.base.repo.full_name -ne $Repository -or
            $p.head.sha -cne $stage.sha -or $p.draft -or ($p.state -ne 'open' -and -not $p.merged)) {
            throw ('Manifest stage PR identity/state changed: #'+$stage.pr)
        }
        if (-not (Test-Ancestor $stage.sha $Candidate)) { throw ('Manifest stage not in candidate history: #'+$stage.pr) }
        if ($ShowTitles) { 'PR №'+$stage.pr+' — '+(Format-SyncText $p.title) }
    }
}
function Assert-CurrentCandidate([bool]$RequireReady=$false) {
    $p=Get-PR $script:SelectedPR
    Assert-PRIdentity $p
    if ($p.state -ne 'open' -or $p.head.sha -ne $script:PinnedSha -or $p.base.sha -ne $script:BaseSha) { throw 'PR или main изменился. Повторите запуск с новой ревизией.' }
    if ($RequireReady -and $p.draft) { throw 'PR всё ещё является Draft.' }
    if ($script:SelectedManifest) {
        if (-not (Test-ReadyRelease $p)) { throw 'Candidate readiness changed.' }
        $now=Get-ReleaseManifest $p
        if (-not $now -or $now.Raw -cne $script:SelectedManifest.Raw) { throw 'Release manifest changed during testing.' }
        Assert-ManifestStages $now
    }
    $remote=Fetch-Main
    if ($remote -ne $script:BaseSha) { throw 'origin/main изменился. Проверка устарела; повторите запуск.' }
    return $p
}
function Start-CloudCI($Pr) {
    if ($script:CiRequestId) { throw 'CI уже запрошен в этом запуске скрипта. Повторный запуск запрещён.' }
    # The candidate must contain the same CI definition as the current main.
    # An intentional workflow change must be reviewed/integrated separately.
    $baseWorkflow=Git-Text @('rev-parse',($script:BaseSha+':.github/workflows/ci.yml'))
    $headWorkflow=Git-Text @('rev-parse',($script:PinnedSha+':.github/workflows/ci.yml'))
    if ($baseWorkflow -ne $headWorkflow) { throw 'Конфигурация CI кандидата отличается от main. Сначала согласуйте конфигурацию CI.' }
    $script:CiBranch=[string]$Pr.head.ref
    $script:CiRequestId=[guid]::NewGuid().ToString('N')
    Log "Запуск GitHub Actions по запросу: CI / $script:CiRequestId; head=$script:PinnedSha; base=$script:BaseSha"
    # Dispatch exactly once. A network failure can be ambiguous: do not retry
    # automatically, as GitHub might already have accepted the request.
    Run 'gh.exe' @('workflow','run','ci.yml','--repo',$Repository,'--ref',$script:CiBranch,'-f',('request_id='+$script:CiRequestId))
}
function Get-CIState {
    if (-not $script:CiRequestId) { throw 'Облачный CI не был запрошен этим запуском скрипта.' }
    $runTitle='CI / '+$script:CiRequestId
    if (-not $script:CiRunId) {
        $branch=[uri]::EscapeDataString($script:CiBranch)
        $path='repos/'+$Repository+'/actions/workflows/ci.yml/runs?event=workflow_dispatch&branch='+$branch+'&per_page=100'
        $data=Gh-Json @('api',$path)
        $matches=@($data.workflow_runs | Where-Object { $_.display_title -ceq $runTitle })
        if ($matches.Count -eq 0) { return @{Status='missing';Url=''} }
        if ($matches.Count -ne 1) { throw 'Найдено несколько CI с одним request_id. Интеграция запрещена.' }
        $r=$matches[0]
        if ([string]$r.id -notmatch '^[0-9]+$') { throw 'Некорректный ID запуска CI.' }
        $script:CiRunId=[string]$r.id
    } else {
        $r=Gh-Json @('api',('repos/'+$Repository+'/actions/runs/'+$script:CiRunId))
    }
    # A manual dispatch does not populate PR metadata reliably. Instead bind
    # to the unique request ID, exact pinned branch and SHA; base is checked
    # independently by Assert-CurrentCandidate before dispatch and merge.
    if ($r.name -cne 'CI' -or $r.event -cne 'workflow_dispatch' -or
        $r.display_title -cne $runTitle -or $r.head_branch -cne $script:CiBranch -or
        $r.head_sha -ne $script:PinnedSha -or [string]$r.id -ne $script:CiRunId) {
        throw 'Запуск CI не соответствует точному кандидату. Интеграция запрещена.'
    }
    if ([int]$r.run_attempt -ne 1) { throw 'Обнаружен повторный запуск CI. Требуется новый явный запрос скрипта.' }
    if ($r.status -ne 'completed') { return @{Status='pending';Url=$r.html_url} }
    if ($r.conclusion -ne 'success') { return @{Status='failed';Url=$r.html_url} }
    $jobs=Gh-Json @('api',('repos/'+$Repository+'/actions/runs/'+$script:CiRunId+'/attempts/1/jobs?per_page=100'))
    foreach ($name in @('verify','browser-acceptance','build')) {
        if (@($jobs.jobs | Where-Object { $_.name -ceq $name -and $_.status -eq 'completed' -and $_.conclusion -eq 'success' }).Count -ne 1) { return @{Status='failed';Url=$r.html_url} }
    }
    return @{Status='passed';Url=$r.html_url}
}
function Wait-CI {
    $deadline=(Get-Date).AddMinutes($CiTimeoutMinutes)
    $last=''
    do {
        $c=Get-CIState
        if ($c.Status -ne $last) { Log ('GitHub CI: '+$c.Status+' '+$c.Url); $last=$c.Status }
        if ($c.Status -eq 'passed') { return $c }
        if ($c.Status -eq 'failed') { throw ('GitHub CI не пройден: '+$c.Url+'. Исправьте ошибки; автоматическое слияние запрещено.') }
        Start-Sleep -Seconds 10
    } while ((Get-Date) -lt $deadline)
    throw 'Время ожидания CI истекло. Проверьте Actions по request_id из журнала. Скрипт не запускает повторные испытания и не объединяет PR при неизвестном результате.'
}
# Auto queue: preserve local tracked edits before touching main.
# Auto queue helpers. Reserve refs are local branches, never queue candidates.
function Save-AutoBackup([string]$Sha,[string]$Kind) {
    $name='iscribe-backup/'+$Kind+'-'+$Sha
    $existing=Capture 'git.exe' @('rev-parse','--verify',('refs/heads/'+$name))
    if ($existing.ExitCode -eq 0) {
        if ($existing.Text -cne $Sha) { throw 'Backup ref points to another revision.' }
    } else { Run 'git.exe' @('branch',$name,$Sha) }
}
function Get-AutoPulls([string]$State) {
    for ($page=1;$page -le 100;$page++) {
        $batch=@(Gh-Json @('api',('repos/'+$Repository+'/pulls?state='+$State+'&per_page=100&page='+$page)) | Where-Object {$_ -ne $null})
        foreach ($p in $batch) { $p }
        if ($batch.Count -lt 100) { return }
    }
    throw 'PR inventory exceeds safe pagination limit.'
}
function Test-AutoPRBlocked($Pr) {
    $labels=@($Pr.labels | ForEach-Object {$_.name})
    return ($Pr.draft -or @($labels | Where-Object {$_ -in @('experimental','on-hold','abandoned','development','local-ci-failed')}).Count -gt 0)
}
function Test-AutoHistorical([string]$Head,[string]$Base,[object[]]$Closed) {
    if (Test-Ancestor $Head $Base) { return $true }
    # Closed PR heads and their ancestors are historical, including squash-merged
    # and abandoned candidates. A currently open PR is handled separately.
    foreach ($p in $Closed) {
        $old=[string]$p.head.sha
        if ($old -notmatch '^[0-9a-f]{40}$') { continue }
        if ($old -ceq $Head) { return $true }
        $probe=Capture 'git.exe' @('cat-file','-t',$old)
        if ($probe.ExitCode -eq 0 -and $probe.Text -eq 'commit' -and (Test-Ancestor $Head $old)) { return $true }
    }
    # git cherry detects equivalent patches from rebases/cherry-picks. Do not
    # infer equivalence for merge-only histories (they can contain resolutions).
    $merges=Git-Text @('rev-list','--merges',($Base+'..'+$Head))
    if (!$merges) {
        $patches=Git-Text @('cherry',$Base,$Head)
        if ($patches -and @($patches -split '\r?\n' | Where-Object {$_ -match '^\+'}).Count -eq 0) { return $true }
    }
    return $false
}
function Merge-AutoCandidate([string]$Head,[bool]$IsLocal) {
    # Detached verification worktree only. Never resolve conflicts in the
    # primary checkout or use a blanket -X theirs strategy.
    try { Run 'git.exe' @('merge','--no-ff','--no-edit',$Head); return }
    catch {
        $failure=$_
        $unmerged=@((Git-Text @('diff','--name-only','--diff-filter=U','--')) -split '\r?\n' | Where-Object {$_})
        $path='iScribe-Update-Build.ps1'
        if (!$IsLocal -or $unmerged.Count -ne 1 -or $unmerged[0] -cne $path) {
            if ($unmerged.Count) { Log ('Конфликт требует ручного решения: '+($unmerged -join ', ')) }
            throw $failure
        }
        $mergeHead=Git-Text @('rev-parse','--verify','MERGE_HEAD')
        if ($mergeHead -cne $Head) { throw 'Не подтверждён локальный кандидат конфликта.' }
        $stages=Git-Text @('ls-files','-u','--',$path)
        if ($stages -notmatch '(?m)^100(?:644|755) [0-9a-f]{40} 3\t') { throw 'Локальная редакция PS1 отсутствует или не является обычным файлом.' }
        Log 'Единственный конфликт — обновляющий PS1. Принимаем редакцию локального кандидата.'
        Run 'git.exe' @('checkout','--theirs','--',$path)
        Run 'git.exe' @('add','--',$path)
        if (Git-Text @('diff','--name-only','--diff-filter=U','--')) { throw 'Остались неразрешённые конфликты.' }
        if ((Git-Text @('rev-parse',(':'+$path))) -cne (Git-Text @('rev-parse',($Head+':'+$path)))) { throw 'Выбранный PS1 не совпадает с локальной редакцией.' }
        Run 'git.exe' @('commit','--no-edit')
    }
}
function Get-AutoQueueReason($Pr) {
    if ($Pr.head.repo.full_name -ne $Repository) { return 'fork' }
    if ($Pr.base.ref -ne 'main') { return 'base != main' }
    if (Test-AutoPRBlocked $Pr) { return 'draft / label' }
    return 'ready'
}
function Assert-AutoPR($Pr,[string]$Head,[string]$Base) {
    if ($Pr.state -ne 'open' -or (Test-AutoPRBlocked $Pr) -or $Pr.base.ref -cne 'main' -or $Pr.head.repo.full_name -ne $Repository) {
        throw ('PR #'+$Pr.number+': изменились статус, метки, репозиторий или целевая ветка.')
    }
    if ($Pr.head.sha -cne $Head) { throw ('PR #'+$Pr.number+': изменился HEAD. Проверен '+$Head+', API: '+$Pr.head.sha) }
    # The PR resource can still report an older base. Check both live refs together.
    $pullRef='refs/pull/'+[int]$Pr.number+'/head'
    $refs=Git-Text @('ls-remote','origin','refs/heads/main',$pullRef)
    $live=@{}
    foreach ($line in ($refs -split '\r?\n')) {
        if ($line -cmatch '^([0-9a-f]{40})\s+(refs/\S+)$') { $live[$Matches[2]]=$Matches[1] }
    }
    if ($live['refs/heads/main'] -cne $Base) { throw ('Remote main changed or missing. Expected '+$Base+', Git: '+$live['refs/heads/main']) }
    if ($live[$pullRef] -cne $Head) { throw ('PR head changed or missing. Expected '+$Head+', Git: '+$live[$pullRef]) }
    if ($Pr.base.sha -cne $Base) {
        if ($Pr.base.sha -cnotmatch '^[0-9a-f]{40}$' -or !(Test-Ancestor $Pr.base.sha $Base)) { throw 'Unexpected PR base history.' }
        Log ('PR #'+$Pr.number+': API указывает старую базу '+$Pr.base.sha+'. Git подтвердил проверенный main '+$Base)
    }
}
function Format-SyncText([string]$Value) {
    $line=($Value -replace '[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]',' ').Trim()
    if ($line.Length -gt 140) { return $line.Substring(0,137)+'...' }
    return $line
}
function Format-SyncCommit([string]$Sha) {
    $short=$Sha.Substring(0,8)
    try {
        $info=Git-Text @('show','-s','--no-show-signature',('--encoding='+[Console]::OutputEncoding.WebName),'--format=%cI%x09%s',$Sha)
        $date,$subject=$info -split "`t",2
        if ($subject -match "^Merge commit '[0-9a-f]{40}' into HEAD$") {
            $merged=Git-Text @('show','-s','--no-show-signature',('--encoding='+[Console]::OutputEncoding.WebName),'--format=%s',($Sha+'^2'))
            $subject='Слияние: '+$merged
        }
        $local=[datetimeoffset]::Parse($date).ToLocalTime().ToString('dd.MM.yyyy HH:mm:ss')
        return ($short+'  '+$local+'  «'+(Format-SyncText $subject)+'»')
    } catch { return $short }
}
function Show-SyncPlan([string]$Local,[string]$Base,[object[]]$Queue,[object[]]$Open) {
    # Human-readable subjects stay on the console, outside diagnostic journals.
    Write-Host "`nСравнение версий main" -ForegroundColor Cyan
    $localInfo=Format-SyncCommit $Local
    Write-Host ('  На компьютере: '+$localInfo)
    if ($Local -ceq $Base) {
        Write-Host ('  На GitHub:     '+($localInfo -split '  «',2)[0])
        if (!$Queue.Count -and !$Open.Count) {
            Write-Host "`nИТОГ: Обе ветки main совпадают. Всё синхронизировано." -ForegroundColor Green
        } else {
            Write-Host "`nИТОГ: Обе ветки main совпадают." -ForegroundColor Green
        }
    } else {
        Write-Host ('  На GitHub:     '+(Format-SyncCommit $Base))
        $counts=Git-Text @('rev-list','--left-right','--count',($Local+'...'+$Base))
        $ahead,$behind=$counts -split '\s+'
        Write-Host ("  Коммитов только в локальном main: $ahead. Только в main на GitHub: $behind.")
        foreach ($side in @('local','online')) {
            if ($side -eq 'local') { $range=$Base+'..'+$Local; $count=$ahead; $name='на компьютере' }
            else { $range=$Local+'..'+$Base; $count=$behind; $name='на GitHub' }
            if ([int]$count -eq 0) { continue }
            Write-Host ('  Последние коммиты только '+$name+' (до пяти):')
            $hashes=Git-Text @('rev-list','--max-count=5',$range)
            foreach ($hash in ($hashes -split '\r?\n')) {
                if ($hash -cmatch '^[0-9a-f]{40}$') { Write-Host ('    '+(Format-SyncCommit $hash)) }
            }
        }
        if ($ahead -eq '0') { Write-Host '  Изменения из main на GitHub будут получены при синхронизации.' }
    }
    Write-Host ''
    Write-Host ('Открытых PR на GitHub: '+$Open.Count)
    $localPRs=@($Queue | Where-Object { $_.IsLocal -and $_.PR } | Select-Object -ExpandProperty PR -Unique)
    Write-Host ('Открытых PR на ПК: '+$localPRs.Count)
    foreach ($pr in $Open) {
        $reason=switch (Get-AutoQueueReason $pr) {
            'ready' { 'допущен к проверке' }
            'fork' { 'пропуск: другой репозиторий' }
            'base != main' { 'пропуск: цель не main' }
            default { 'пропуск: черновик или блокирующая метка' }
        }
        Write-Host ('  PR №'+$pr.number+' «'+(Format-SyncText $pr.title)+'»  '+$pr.head.ref+' -> '+$pr.base.ref+' | '+$reason)
    }
    if (!$Queue.Count) { Write-Host 'Нет новых доработок для слияния.' }
}
function Show-AutoRoute([object[]]$Queue,[object[]]$Open,[string[]]$Done,[string]$Base,[bool]$AlreadyInstalled) {
    Step '2. Маршрут синхронизации и сборки'
    $total=$Done.Count+$Queue.Count
    $buildMain=!$Queue.Count -and !$AlreadyInstalled
    $cycles=$Queue.Count+[int]$buildMain
    $kind=if (!$total) { 'не требуется' } elseif ($total -gt 1) { 'последовательное' } else { 'одиночное' }
    $rows=@()
    foreach ($entry in $Queue) {
        $pr=$Open | Where-Object { $_.number -eq $entry.PR } | Select-Object -First 1
        $label='Коммит '+$entry.Sha.Substring(0,8)+' (PR после проверки)'
        $title=Format-SyncText $entry.Name
        $stages=@()
        if ($pr) {
            $label='PR №'+$pr.number
            $title=Format-SyncText $pr.title
            try {
                $manifest=Get-ReleaseManifest $pr
                if ($manifest -and $manifest.Data.stages.Count -gt 1) {
                    $stages=@(Assert-ManifestStages $manifest $entry.Sha -ShowTitles)
                    $label='Интеграционный '+$label
                    if ($total -eq 1) { $kind='пакетное' }
                }
            } catch { $stages=@('Состав пакета не подтверждён.') }
        } else { $title=Format-SyncCommit $entry.Sha }
        $rows+=[pscustomobject]@{Label=$label;Title=$title;Stages=$stages;Local=$entry.IsLocal}
    }
    Write-Host ('Слияние: '+$kind)
    Write-Host ('Доработок: '+$total)
    Write-Host ('Проверок и сборок CI: '+$cycles)
    Write-Host ('Установка CD: '+$cycles)
    Write-Host 'CI — проверка и сборка на ПК. Merge — публикация проекта в main. CD — установка dist\iScribe.html на ПК.'
    Write-Host ''
    Write-Host 'Маршрут выполнения (на этом компьютере):' -ForegroundColor Cyan
    Write-Host ''
    foreach ($line in $Done) { Write-Host ('  [Готово] '+$line) -ForegroundColor Green }
    if ($buildMain) {
        Write-Host ('  [main '+$Base.Substring(0,8)+'] → [ CI ] → [ CD ]') -ForegroundColor Green
    }
    for ($i=0;$i -lt $rows.Count;$i++) {
        $row=$rows[$i]
        $state=if ($i -eq 0) { '[Сейчас]' } else { '[В очереди]' }
        $source=if ($row.Local) { 'ПК' } else { 'GitHub' }
        $color=if ($i -eq 0) { 'Green' } else { 'Gray' }
        Write-Host ('  '+$state+' '+$row.Label+' → [ CI ] → [ Merge ] → [ CD ] | '+$source+' | '+$row.Title) -ForegroundColor $color
        foreach ($stage in $row.Stages) { Write-Host ('      '+$stage) }
    }
    if ($rows.Count) { Write-Host ('Текущий этап: '+($Done.Count+1)+' из '+$total+' — '+$rows[0].Label) -ForegroundColor Cyan }
}
function Get-VerifiedInstalledRevision {
    try {
        $stamp=Join-Path $script:Root '.git/iscribe-verified-html.json'
        $html=Join-Path $script:Root 'dist/iScribe.html'
        if (!(Test-Path -LiteralPath $stamp -PathType Leaf) -or !(Test-Path -LiteralPath $html -PathType Leaf)) { return $null }
        $record=Get-Content -LiteralPath $stamp -Raw | ConvertFrom-Json
        if ($record.schema -ne 1 -or $record.revision -cnotmatch '^[0-9a-f]{40}
    $completed=@()
    $installed=$null
    Set-Location -LiteralPath $script:Root
    $installed=Get-VerifiedInstalledRevision
    $base=Fetch-Main
    $script:DiagnosticRoute='Local'
    if (Git-Text @('ls-files','-u')) { throw 'В основной папке есть незавершённое слияние. Изменения сохранены; интеграция остановлена.' }
    if (Git-Text @('status','--porcelain','--untracked-files=no')) {
        $branch='codex/local-snapshot-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,8)
        Run 'git.exe' @('switch','-c',$branch)
        Run 'git.exe' @('add','-u')
        Run 'git.exe' @('commit','-m','Preserve local tracked development before integration')
        Log ('Локальные изменения сохранены: '+$branch)
    }
    if ((Capture 'git.exe' @('symbolic-ref','-q','HEAD')).ExitCode -ne 0) {
        $detached=Git-Text @('rev-parse','HEAD')
        if (!(Test-Ancestor $detached $base)) {
            $branch='codex/local-snapshot-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,8)
            Run 'git.exe' @('switch','-c',$branch)
            Log ('Локальный detached HEAD сохранён: '+$branch)
        }
    }
    $untracked=Git-Text @('ls-files','--others','--exclude-standard')
    if ($untracked) { Log 'Внимание: новые неотслеживаемые файлы не публикуются автоматически. Для включения нового файла используйте git add -- путь.' -JournalOnly }
    for ($iteration=0;$iteration -lt 200;$iteration++) {
        Set-Location -LiteralPath $script:Root
        Assert-CleanTracked
        Log 'Сверяем ветки и заявки на слияние с GitHub...' -JournalOnly
        $script:SelectedPR=0
        $base=Fetch-Main
        $script:BaseSha=$base
        Run 'git.exe' @('fetch','--prune','origin')
        $open=@(Get-AutoPulls 'open')
        $all=@($open | Where-Object {$_.head.repo.full_name -eq $Repository})
        $closed=@()
        $current=Git-Text @('branch','--show-current')
        $ready=Git-Text @('for-each-ref','--format=%(objectname)','refs/iscribe/ready')
        $localHeads=@(Get-LocalHeads $base | Where-Object {
            $include=$_.Name -in @('main',$current) -or $_.Name -like 'codex/local-snapshot-*' -or $_.Sha -ceq $ready -or $_.Sha -in @($all | ForEach-Object {$_.head.sha})
            if (!$include) { Log ('Вне очереди: '+$_.Name+' (неактивная локальная ветка без PR)') }
            $include
        })
        if ($localHeads.Count) {
            $closed=@(Get-AutoPulls 'closed' | Where-Object {$_.base.ref -eq 'main' -and $_.head.repo.full_name -eq $Repository})
        }
        $items=@()
        $excluded=@($all | Where-Object {(Get-AutoQueueReason $_) -ne 'ready'})
        $localHeads=@($localHeads | Where-Object {
            $h=$_
            $blocked=@($excluded | Where-Object {
                $_.head.ref -eq $h.Name -or $_.head.sha -ceq $h.Sha -or
                ((Capture 'git.exe' @('cat-file','-t',[string]$_.head.sha)).ExitCode -eq 0 -and (Test-Ancestor ([string]$_.head.sha) $h.Sha))
            })
            if ($blocked.Count) { Log ('Пропуск локальной ветки '+$h.Name+' из-за PR #'+$blocked[0].number) }
            !$blocked.Count
        })
        # A newer local snapshot includes the previous interrupted snapshot.
        # Integrate only the maximal local heads, rather than replaying parents.
        foreach ($h in $localHeads) {
            if (@($localHeads | Where-Object {$_.Sha -cne $h.Sha -and (Test-Ancestor $h.Sha $_.Sha)}).Count) { continue }
            $matching=@($all | Where-Object {$_.head.sha -ceq $h.Sha -and $_.base.ref -eq 'main'} | Sort-Object created_at,number)
            if (!$matching.Count -and (Test-AutoHistorical $h.Sha $base $closed)) {
                if ($h.Name -eq 'main') { throw 'Локальный main расходится с GitHub, но относится к исторической разработке. Автоматический сброс запрещён.' }
                Log ('Пропуск исторической локальной ветки: '+$h.Name)
                continue
            }
            $date=Git-Text @('show','-s','--format=%cI',$h.Sha)
            $prNumber=0
            if ($matching.Count) { $prNumber=[int]$matching[0].number }
            $items+= [pscustomobject]@{Sha=$h.Sha;Name=$h.Name;Priority=0;Date=[datetime]$date;PR=$prNumber;IsLocal=$true}
        }
        foreach ($p in $all) {
            if ((Get-AutoQueueReason $p) -ne 'ready') { continue }
            Run 'git.exe' @('fetch','origin',('refs/pull/'+$p.number+'/head'))
            if ((Git-Text @('rev-parse','FETCH_HEAD')) -cne $p.head.sha) { throw 'PR head changed during fetch.' }
            if (!(Test-Ancestor $p.head.sha $base) -and $p.head.sha -notin @($items | ForEach-Object {$_.Sha})) {
                $items+= [pscustomobject]@{Sha=[string]$p.head.sha;Name=[string]$p.head.ref;Priority=1;Date=[datetime]$p.created_at;PR=[int]$p.number;IsLocal=$false}
            }
        }
        $plan=@($items | Sort-Object Priority,Date,Sha)
        try { Show-SyncPlan (Git-Text @('rev-parse','refs/heads/main')) $base $plan $open }
        catch { Log 'Подробная сводка недоступна. Проверки Git и GitHub продолжатся.' }
        try { Show-AutoRoute $plan $open $completed $base ($installed -ceq $base) }
        catch { Log 'Маршрут недоступен. Проверки продолжатся.' }
        if (!$items.Count) {
            $script:Revision=Sync-Main
            if ($installed -ceq $script:Revision -and (Git-Text @('rev-parse','HEAD')) -ceq $installed) {
                Log 'Очередь завершена. Проверенный HTML уже установлен для текущего main.'
                return
            }
            New-Worktree $script:Revision
            Run-LocalCI
            $source=Join-Path $script:Worktree 'dist/iScribe.html'
            Assert-Html $source $script:Revision
            Install-Html $source $script:Revision
            Write-Host '  [Готово] main → CI → CD' -ForegroundColor Green
            return
        }
        $item=$plan[0]
        $head=$item.Sha
        $script:PinnedSha=$head
        $script:SelectedPR=$item.PR
        # A local copy or descendant of a blocked PR must not bypass readiness.
        foreach ($p in $all) {
            if ((Test-AutoPRBlocked $p) -and (Capture 'git.exe' @('cat-file','-t',[string]$p.head.sha)).ExitCode -eq 0 -and (Test-Ancestor ([string]$p.head.sha) $head)) {
                throw ('PR #'+$p.number+' не готов к интеграции (draft или блокирующая метка).')
            }
        }
        Step '3. Локальный кандидат слияния в изолированном worktree'
        Log ('Проверяем объединённую версию во временной папке: '+$head.Substring(0,8))
        Save-AutoBackup $base 'main'
        Save-AutoBackup $head 'candidate'
        New-Worktree $base
        Merge-AutoCandidate $head $item.IsLocal
        $merge=Git-Text @('rev-parse','HEAD')
        $script:Revision=$merge
        if (!(Test-Ancestor $head $merge) -or !(Test-Ancestor $base $merge)) { throw 'Candidate or base missing from merge.' }
        # Compare actual merged workflows to base, not an outdated branch tree.
        if (Git-Text @('diff','--name-only',$base,$merge,'--','.github/workflows')) { throw 'Workflow changes require a separate reviewed integration.' }
        Save-AutoBackup $merge 'merge'
        Run-LocalCI
        Assert-Html (Join-Path $script:Worktree 'dist/iScribe.html') $merge
        Step '4. Отправка точного проверенного merge commit в GitHub main'
        if ((Fetch-Main) -cne $base) { throw 'Remote main changed during CI; retry.' }
        if ($item.IsLocal -and (Git-Text @('rev-parse',('refs/heads/'+$item.Name))) -cne $head) { throw 'Локальная ветка изменилась во время CI.' }
        if ($item.PR) {
            $fresh=Get-PR $item.PR
            Assert-AutoPR $fresh $head $base
        } else {
            if (!$item.IsLocal) { throw 'Для удалённой ветки требуется открытый PR.' }
            # Re-read open PRs before creating. POST must not use the GET helper.
            $latest=@(Get-AutoPulls 'open' | Where-Object {$_.head.repo.full_name -eq $Repository})
            foreach ($p in $latest) {
                if ((Get-AutoQueueReason $p) -ne 'ready' -and ($p.head.sha -ceq $head -or $p.head.ref -eq $item.Name)) { throw ('PR #'+$p.number+' не готов к интеграции.') }
            }
            $existing=@($latest | Where-Object {$_.head.sha -ceq $head -and $_.base.ref -eq 'main' -and $_.head.repo.full_name -eq $Repository} | Sort-Object created_at,number)
            if ($existing.Count) { $pr=$existing[0] }
            else {
                $branch='codex/auto-'+$head.Substring(0,16)
                $ref='refs/heads/'+$branch
                $remote=Git-Text @('ls-remote','--heads','origin',$ref)
                if ($remote -and ($remote -split '\s+')[0] -cne $head) { throw 'Автоматическая ветка уже занята другой ревизией.' }
                if (!$remote) { Run 'git.exe' @('push','origin',($head+':'+$ref)) }
                $created=Invoke-GhApiOnce @('api',('repos/'+$Repository+'/pulls'),'-X','POST','-f',('head='+$branch),'-f','base=main','-f',('title=iScribe auto '+$head.Substring(0,12)))
                if ($created.ExitCode -ne 0) { throw ('Не удалось подтвердить создание PR: '+$created.Kind+'. Повторный запуск проверит открытые PR.') }
                $pr=$created.Text | ConvertFrom-Json
            }
            Assert-AutoPR $pr $head $base
            $script:SelectedPR=[int]$pr.number
        }
        Set-Location -LiteralPath $script:Root
        Assert-CleanTracked
        if ((Fetch-Main) -cne $base) { throw 'Remote main changed before push.' }
        $fresh=Get-PR $script:SelectedPR
        Assert-AutoPR $fresh $head $base
        Run 'git.exe' @('push','origin',($merge+':refs/heads/main'))
        $script:RemoteChanged=$true
        if ((Fetch-Main) -cne $merge) { throw 'Remote main differs from tested merge.' }
        if (Test-Ancestor (Git-Text @('rev-parse','refs/heads/main')) $merge) {
            Install-Html (Join-Path $script:Worktree 'dist/iScribe.html') $merge
            $installed=$merge
            $script:InstalledRevision=$merge
        }
        Run 'git.exe' @('worktree','remove','--force',$script:Worktree)
        $script:WorktreeRegistered=$false
        $script:Worktree=$null
        $result=if ($installed -ceq $merge) { 'CI → Merge → CD' } else { 'CI → Merge (установка HTML отложена)' }
        $completed+=('PR №'+$script:SelectedPR+' → '+$result)
        Log ('Интегрировано: '+$merge)
    }
    throw 'Auto queue exceeded 200 integrations; retry to continue.'
}

function New-Worktree([string]$Commit) {
    Set-Location -LiteralPath $script:Root
    $script:Worktree=Join-Path $env:TEMP ('iscribe-verify-'+[guid]::NewGuid().ToString('N'))
    Run 'git.exe' @('worktree','add','--detach',$script:Worktree,$Commit)
    $script:WorktreeRegistered=$true
    Set-Location -LiteralPath $script:Worktree
}
function Run-LocalCI {
    $script:VerifiedCiRevision=$null
    Remove-Item -LiteralPath (Join-Path $script:Root '.git/iscribe-verified-html.json') -Force -ErrorAction SilentlyContinue
    Step 'Локальный CI: зависимости, типы, линтер, Vitest'
    Write-Host 'Проверяем зависимости, TypeScript, линтер и модульные тесты.'
    Run 'npm.cmd' @('ci')
    Run 'npm.cmd' @('run','typecheck')
    Run 'npm.cmd' @('run','lint')
    Run 'npm.cmd' @('test')
    Step 'Локальный CI: браузерные испытания Playwright'
    Write-Host 'Модульные проверки пройдены. Далее: браузерные тесты, сборки и проверка релиза.' -ForegroundColor Cyan
    Run 'node.exe' @('node_modules/@playwright/test/cli.js','--version')
    Run 'npx.cmd' @('playwright','install','chromium')
    $priorCI=$env:CI
    try {
        # Do not let Playwright reuse a server from another checkout.
        $env:CI='true'
        Run 'npx.cmd' @('playwright','test')
        Run 'npm.cmd' @('run','build')
        Run 'npm.cmd' @('run','build:web')
        Run 'npm.cmd' @('run','release:check:web')
        Run 'npx.cmd' @('playwright','test','--config','playwright.offline.config.mjs')
        Run 'npm.cmd' @('run','release:check')
    } finally { $env:CI=$priorCI }
    Assert-CleanTracked
    $script:VerifiedCiRevision=Git-Text @('rev-parse','HEAD')
    Log 'LOCAL CI PASS (проверки текущего CI на Windows; не аппаратная приёмка).'
}
function Build-Only {
    Step 'Сборка проверяемой ревизии main'
    Write-Host 'Устанавливаем зависимости, собираем HTML и проверяем релиз.'
    Run 'npm.cmd' @('ci')
    Run 'npm.cmd' @('run','build')
    Run 'npm.cmd' @('run','release:check')
    Assert-CleanTracked
}
function Assert-Html([string]$Html,[string]$Revision) {
    if (-not (Test-Path -LiteralPath $Html -PathType Leaf)) { throw 'Не найден новый dist\iScribe.html' }
    if ((Get-Item -LiteralPath $Html).Length -le 0) { throw 'Собранный HTML пуст.' }
    if ((Git-Text @('rev-parse','HEAD')) -ne $Revision) { throw 'HEAD изменился во время сборки.' }
    $shortRevision = $Revision.Substring(0,7)
    # Standalone Vite packs the application JS into a Base64 payload.
    # Search the decoded entry only (not the HTML, Worker or WASM payloads).
    $htmlText = [IO.File]::ReadAllText($Html, [Text.Encoding]::UTF8)
    $entryPrefix = 'await import(blobUrl([decode("'
    $entrySuffix = '")],"text/javascript"));'
    $entryStart = $htmlText.IndexOf($entryPrefix, [StringComparison]::Ordinal)
    if ($entryStart -lt 0) { throw 'Не найдена встроенная точка входа JavaScript в standalone HTML.' }
    $entryStart += $entryPrefix.Length
    $entryEnd = $htmlText.IndexOf($entrySuffix, $entryStart, [StringComparison]::Ordinal)
    if ($entryEnd -le $entryStart) { throw 'Повреждён встроенный блок JavaScript в standalone HTML.' }
    $encodedEntry = $htmlText.Substring($entryStart, $entryEnd - $entryStart)
    $entryCode = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encodedEntry))
    # Vite defines the full SHA; a minifier may fold .slice(0,7) to a short
    # quoted literal. Prefer exact full SHA, allow the actual UI revision.
    $fullMatch = $entryCode.Contains(('"' + $Revision + '"')) -or $entryCode.Contains(("'" + $Revision + "'"))
    $shortMatch = $entryCode.Contains(('"' + $shortRevision + '"')) -or $entryCode.Contains(("'" + $shortRevision + "'"))
    if (-not ($fullMatch -or $shortMatch)) { throw "Во встроенном JavaScript не обнаружена ревизия сборки $shortRevision." }
    if ($fullMatch) { Log "Проверена полная ревизия во встроенном JavaScript: $Revision" }
    else { Log "Проверена короткая ревизия во встроенном JavaScript: $shortRevision" }
}
function Resolve-IntegrationRoute([string]$RequestedMode) {
    if ($RequestedMode -in @('Auto','Local')) { return 'Local' }
    if ($RequestedMode -eq 'Online') { return 'Online' }
    throw 'Invalid integration route.'
}
function Assert-IntegrationAuthorization([string]$Route) {
    if ($Route -notin @('Local','Online')) { throw 'Invalid integration route.' }
    if (-not $script:SelectedManifest) { throw 'Unattended integration requires a manifest.' }
    if ($Integrate -and (-not $ExpectedHeadSha -or $PullRequest -le 0)) { throw 'Для запуска с -Integrate укажите -PullRequest и -ExpectedHeadSha.' }
    Log "PR #$script:SelectedPR; head=$script:PinnedSha; base=$script:BaseSha; маршрут=$Route"
    Log 'Запуск скрипта подтверждает проверку кандидата. Слияние только после всех обязательных проверок.'
}
function Install-Html([string]$Source,[string]$Commit) {
    Step 'Синхронизация main и замена HTML'
    Write-Host 'Сверяем ревизию и SHA256; заменяем HTML только после успешных проверок.'
    Set-Location -LiteralPath $script:Root
    if ((Fetch-Main) -ne $Commit) { throw 'origin/main изменился после проверки. Старый HTML сохранён.' }
    $actual=Sync-Main
    if ($actual -ne $Commit) { throw 'main изменился после проверки или сборки. Старый HTML оставлен. Повторите запуск.' }
    $folder=Join-Path $script:Root 'dist'
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    $destination=Join-Path $folder 'iScribe.html'
    $script:TempHtml=Join-Path $folder ('.iscribe-new-'+[guid]::NewGuid().ToString('N')+'.html')
    Copy-Item -LiteralPath $Source -Destination $script:TempHtml
    $hash=(Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash
    if ((Get-FileHash -LiteralPath $script:TempHtml -Algorithm SHA256).Hash -ne $hash) { throw 'Копия HTML не совпадает с проверенным файлом.' }
    if ((Fetch-Main) -ne $Commit) { throw 'origin/main изменился перед заменой HTML. Повторите запуск.' }
    if (Test-Path -LiteralPath $destination -PathType Leaf) {
        $backup=Join-Path $folder ('.iscribe-previous-'+[guid]::NewGuid().ToString('N')+'.html')
        # Replace on the same volume; old file remains available on failure.
        [IO.File]::Replace($script:TempHtml,$destination,$backup)
        Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
    } else { [IO.File]::Move($script:TempHtml,$destination) }
    $script:TempHtml=$null
    $stamp=Join-Path $script:Root '.git/iscribe-verified-html.json'
    Remove-Item -LiteralPath $stamp -Force -ErrorAction SilentlyContinue
    if ($script:VerifiedCiRevision -ceq $Commit) {
        @{schema=1;revision=$Commit;hash=$hash} | ConvertTo-Json -Compress | Set-Content -LiteralPath $stamp -Encoding UTF8
    }
    Log "BUILD OK: $destination"
    Log "main=$Commit; HTML SHA256=$hash; bytes=$((Get-Item -LiteralPath $destination).Length)"
    Log 'Аппаратная приёмка Whisper/WebGPU и публикация сайта не выполнялись.'
    Write-Host 'ИТОГ ЭТАПА: проверенный HTML установлен в dist; локальный main синхронизирован.' -ForegroundColor Green
}
function Get-SafeSha([string]$Value) {
    if ($Value -cmatch '^[0-9a-f]{40}$') { return $Value }
    return $null
}
# Reconstruct known technical messages; never return the input line or
# arbitrary captures. Only fixed templates and constrained numeric/enum
# captures are allowed. Unknown text is omitted, not merely masked.
$script:SafeDiagnosticRules = @(
        @{ pattern='^\s*[·.×F]*\s*ISCRIBE_DEC_SYNTHETIC_V1 index=([0-9]{1,2}) message=((?:a|audio|abort|aborted|actually|allocation|already|argument|at|backstep|bad|bit|bitrate|bits|block|buffer|called|cannot|channel|channels|code|codec|coded|compressed|conceal|concealment|conversion|corrupt|corrupted|count|data|decoder|decoding|detected|discarded|discontinuity|done|eof|error|errors|exit|failed|fatal|file|filter|frame|frames|found|header|huffman|illegal|incomplete|index|input|invalid|last|layer|length|limit|low|main|memory|message|missing|native|new|no|non|not|number|of|old|on|option|out|output|overread|packet|packets|padding|parsing|pcm|processing|rate|read|reading|received|repeated|reservoir|resample|resampler|return|sample|samples|side|size|skip|skipped|small|stream|streams|submitting|sync|task|terminating|thread|time|timestamp|too|type|unexpected|unknown|unknownword|unsupported|values|while|with|writing|wrong|[0-9]{1,6})(?: (?:a|audio|abort|aborted|actually|allocation|already|argument|at|backstep|bad|bit|bitrate|bits|block|buffer|called|cannot|channel|channels|code|codec|coded|compressed|conceal|concealment|conversion|corrupt|corrupted|count|data|decoder|decoding|detected|discarded|discontinuity|done|eof|error|errors|exit|failed|fatal|file|filter|frame|frames|found|header|huffman|illegal|incomplete|index|input|invalid|last|layer|length|limit|low|main|memory|message|missing|native|new|no|non|not|number|of|old|on|option|out|output|overread|packet|packets|padding|parsing|pcm|processing|rate|read|reading|received|repeated|reservoir|resample|resampler|return|sample|samples|side|size|skip|skipped|small|stream|streams|submitting|sync|task|terminating|thread|time|timestamp|too|type|unexpected|unknown|unknownword|unsupported|values|while|with|writing|wrong|[0-9]{1,6})){0,47})\s*$'; template='DEC synthetic stderr $1: $2' }

        # CI-08: reconstruct a known synthetic browser test and structured
        # decoder fields, never copy test titles, raw stderr, paths or source.
        @{ pattern='(?i)^\s*(?:[0-9]{1,6}\)\s*)?tests[\\/]e2e[\\/]ffmpeg-core\.spec\.mjs:([0-9]{1,6}):([0-9]{1,6})\s+›\s+DEC-FRAME bounded recovery of a damaged synthetic MP3 preserves PCM duration\s*$'; template='Failed test: tests/e2e/ffmpeg-core.spec.mjs:$1:$2 / DEC-FRAME' }
        @{ pattern='(?i)^\s*at\s+[^ \r\n].*[\\/]tests[\\/]e2e[\\/]ffmpeg-core\.spec\.mjs:([0-9]{1,6}):([0-9]{1,6})\s*$'; template='Source: tests/e2e/ffmpeg-core.spec.mjs:$1:$2' }
        @{ pattern='^\s*[·.×F]*\s*ISCRIBE_DEC_FRAME_V1 eligible=([01]) failure=(none|unknown|runtime|asset|initialize|worker|timeout|decode|coverage|length|workerfs|probe|probe-exit|probe-json|probe-metadata|timeline|duration|window|protocol|recovery-rejected) exit=(na|-?[0-9]{1,3}) expected=([0-9]{1,8}) actual=(na|[0-9]{1,8}) finite=(na|[01]) errorLines=(na|[0-9]{1,5}) detailMask=(na|[0-9]{1,3})\s*$'; template='DEC-FRAME eligible=$1 failure=$2 exit=$3 expected=$4 actual=$5 finite=$6 errorLines=$7 detailMask=$8' }
        @{ pattern='^\s*Error:\s*expect\(received\)\.(toMatchObject|toEqual|toBe|toBeTruthy|toBeFalsy|toContain|toHaveLength|toBeGreaterThan|toBeLessThan)\(expected\)\s*$'; template='Test assertion: $1' }

        @{ pattern='(?i)Cannot bind argument to parameter .Path. because it is an empty string'; template='PowerShell: Path is empty' }
        @{ pattern='(?i)\bParameterArgumentValidationErrorEmptyStringNotAllowed\b'; template='PowerShell: ParameterArgumentValidationErrorEmptyStringNotAllowed' }
        @{ pattern='(?i)^\s*At\s+[^\r\n]*[\\/]scripts[\\/]Test-CI06\.ps1:\s*([0-9]{1,6})\s+char:\s*([0-9]{1,6})'; template='Source: scripts/Test-CI06.ps1:$1:$2' }
        @{ pattern='(?i)^\s*At\s+[^\r\n]*[\\/]iScribe-Update-Build\.ps1:\s*([0-9]{1,6})\s+char:\s*([0-9]{1,6})'; template='Source: iScribe-Update-Build.ps1:$1:$2' }
        @{ pattern='(?i)^\s*At\s+[^\r\n]*[\\/]scripts[\\/]Test-CI06\.ps1:\s*$'; template='Source: scripts/Test-CI06.ps1' }
        @{ pattern='(?i)^\s*([0-9]{1,6})\s+char:\s*([0-9]{1,6})\s*$'; template='PowerShell location: line $1, column $2' }
        @{ pattern='(?i)^\s*FAIL\s+scripts/local-pipeline\.test\.mjs\s+>\s+PowerShell local pipeline regression suite\s*$'; template='Failed test: scripts/local-pipeline.test.mjs / PowerShell local pipeline regression suite' }
        @{ pattern='(?i)^\s*(Test Files|Tests)\s+([0-9]{1,6})\s+failed\s*\|\s*([0-9]{1,6})\s+passed\s*\(([0-9]{1,6})\)\s*$'; template='$1: $2 failed, $3 passed ($4 total)' }
        @{ pattern='(?i)^\s*Unexpected token .* in expression or statement\.\s*$'; template='PowerShell parser: unexpected token' }
        @{ pattern='(?i)\bTS([0-9]{4,5})\s*:'; template='TypeScript TS$1' }
        @{ pattern='(?i)\bnpm\s+(?:ERR!|error)\s+code\s+(EACCES|EPERM|ENOENT|ENOSPC|ENOMEM|ERESOLVE|EINTEGRITY|ECONNRESET|ETIMEDOUT|ENOTFOUND|E401|E403|E404|ELIFECYCLE)\b'; template='npm error code $1' }
        @{ pattern='(?i)^\s*(?:Test Files|Tests)\s+([0-9]{1,6})\s+(passed|failed)\s+\(([0-9]{1,6})\)\s*$'; template='Tests: $1 $2 ($3 total)' }
        @{ pattern='(?i)^\s*([0-9]{1,6})\s+(passed|failed|skipped)\s*(?:\([0-9.]+(?:ms|s|m)\))?\s*$'; template='Tests: $1 $2' }
        @{ pattern='(?i)\bHTTP\s+(400|401|403|404|408|409|422|429|500|502|503|504)\b'; template='HTTP $1' }
        @{ pattern='(?i)^\s*Node:\s*v([0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3})\s+\(CI использует Node 22\)\s*$'; template='Node v$1' }
        @{ pattern='(?i)^\s*\+\s*(npm\.cmd|git\.exe|npx\.cmd|gh\.exe)\s+'; template='Command: $1 (arguments omitted)' }
        @{ pattern='(?i)\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENOSPC|ENOMEM|EACCES|EPERM|ENOENT|ERESOLVE|EINTEGRITY)\b'; template='System error: $1' }
        @{ pattern='(?i)Cannot bind argument to parameter .LiteralPath. because it is an empty string'; template='PowerShell: LiteralPath is empty' }
        @{ pattern='(?i)Cannot find path|PathNotFound|ItemNotFound'; template='PowerShell: path not found' }
        @{ pattern='(?i)JavaScript heap out of memory|out of memory|heap limit'; template='Memory exhausted' }
        @{ pattern='(?i)Permission denied|Access is denied'; template='Access denied' }
        @{ pattern='(?i)authentication failed|не авторизован'; template='Authentication failed' }
        @{ pattern='(?i)Could not resolve host|connection timed out'; template='Network resolution or timeout failure' }
        @{ pattern='(?i)non-fast-forward|fetch first'; template='Git: non-fast-forward' }
        @{ pattern='(?i)protected branch|GH006|GH013'; template='Git: branch protection rejected operation' }
        @{ pattern='(?i)merge conflict|CONFLICT \('; template='Git: merge conflict' }
        @{ pattern='(?i)AssertionError|expect\(.*\)'; template='Test assertion failed' }
        @{ pattern='(?i)CI не пройден'; template='Cloud CI failed' }
        @{ pattern='(?i)Время ожидания CI истекло'; template='Cloud CI timed out' }
        @{ pattern='(?i)Конфигурация CI кандидата отличается'; template='CI workflow differs from base' }
        @{ pattern='(?i)Кандидат не содержит актуальный main|origin/main изменился|PR или main изменился'; template='Candidate or main changed' }
        @{ pattern='(?i)Не найдена встроенная точка входа|Повреждён встроенный блок|не обнаружена ревизия сборки'; template='HTML validation failed' }
        @{ pattern='(?i)Не установлена программа'; template='Required tool not installed' }
        @{ pattern='(?i)Не найден локальный репозиторий'; template='Local project not found' }
        @{ pattern='(?i)Есть изменения отслеживаемых файлов'; template='Tracked working tree is dirty' }
)
function ConvertTo-SafeLogLine([string]$Line) {
    $Line=[regex]::Replace($Line,([string][char]27+'\[[0-9;]*m'),'')
    if ([string]::IsNullOrWhiteSpace($Line) -or $Line.Length -gt 8192) { return $null }
    if ($Line -match '(?i)-----\s*(BEGIN|END)\s+[^-]*PRIVATE KEY|authorization\s*[:=]|(?:bearer|basic)\s+[A-Za-z0-9+/=_-]{8,}|(?:token|secret|password|passwd|api[_-]?key|credential|cookie|set-cookie|client[_-]?secret)\s*["'']?\s*[:=]|(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[A-Za-z0-9_-]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(?:^|\s)(?:env:|export\s+|set\s+)[A-Za-z_][A-Za-z0-9_]*\s*=|https?://[^/\s]+@') { return $null }
    foreach ($rule in $script:SafeDiagnosticRules) {
        $m=[regex]::Match($Line,$rule.pattern,[Text.RegularExpressions.RegexOptions]::CultureInvariant,[TimeSpan]::FromMilliseconds(100))
        if ($m.Success) {
            $safe=$m.Result($rule.template)
            if ($safe -match '^TypeScript TS[0-9]{4,5}$') {
                $location=[regex]::Match($Line,'\(([0-9]{1,6}),([0-9]{1,6})\)\s*:\s*(?:error\s+)?TS[0-9]{4,5}\s*:',[Text.RegularExpressions.RegexOptions]::IgnoreCase,[TimeSpan]::FromMilliseconds(100))
                if ($location.Success) { $safe += ('; line '+$location.Groups[1].Value+', column '+$location.Groups[2].Value) }
            }
            return $safe
        }
    }
    return $null
}
function Get-SafeLogExcerpt([string]$LocalLog) {
    $items=[System.Collections.Generic.Queue[object]]::new()
    $read=0
    $matched=0
    $privateBlock=$false
    if (-not (Test-Path -LiteralPath $LocalLog -PathType Leaf)) { return @{status='unavailable';lines=@();read_lines=0;omitted_lines=0;truncated_matches=0} }
    if ((Get-Item -LiteralPath $LocalLog).Length -gt 16777216) { return @{status='size-limit';lines=@();read_lines=0;omitted_lines=0;truncated_matches=0} }
    $reader=[IO.StreamReader]::new($LocalLog,[Text.Encoding]::UTF8,$true)
    try {
        while ($null -ne ($line=$reader.ReadLine())) {
            $read++
            if ($line -match '(?i)-----\s*BEGIN\s+[^-]*PRIVATE KEY') { $privateBlock=$true }
            if ($privateBlock) {
                if ($line -match '(?i)-----\s*END\s+[^-]*PRIVATE KEY') { $privateBlock=$false }
                continue
            }
            $safe=ConvertTo-SafeLogLine $line
            if ($null -ne $safe) {
                $matched++
                if ($items.Count -ge 500) { $null=$items.Dequeue() }
                $items.Enqueue([ordered]@{log_line=$read;message=$safe})
            }
        }
    } finally { $reader.Dispose() }
    return @{status='reconstructed';lines=$items.ToArray();read_lines=$read;omitted_lines=($read-$matched);truncated_matches=($matched-$items.Count)}
}

# Local convenience only: keep the existing diagnostic upload and CI unchanged.
function Publish-LocalFailureReport([string]$LocalLog) {
    try {
        $excerpt=Get-SafeLogExcerpt $LocalLog
        $failureEvents=@($script:DiagnosticEvents | Where-Object { $_.kind -eq 'failure' -or ($_.kind -eq 'command-end' -and $_.exit_code -ne 0) })
        $summary=@('iScribe Update & Build - ошибка',('Этап: '+$script:StepName),('Ревизия: '+(Get-SafeSha $script:Revision)),('PR: '+$script:SelectedPR))
        foreach ($event in ($failureEvents | Select-Object -Last 8)) {
            $summary+=('Код: '+$event.code+'; exit: '+$event.exit_code)
        }
        foreach ($item in ($excerpt.lines | Select-Object -Last 25)) { $summary+=$item.message }
        $summary+='Полный локальный журнал содержит необработанный вывод; проверьте его перед отправкой.'
        $report=$summary -join [Environment]::NewLine
        Write-Host $report -ForegroundColor Yellow
        try {
            Set-Clipboard -Value $report -ErrorAction Stop
            Write-Host 'Краткая диагностика скопирована. Вставьте в чат Ctrl+V.' -ForegroundColor Green
        } catch { Write-Warning 'Буфер обмена недоступен. Скопируйте диагностику из окна.' }
    } catch { Write-Warning 'Не удалось подготовить краткую диагностику.' }
    try {
        $downloads=$null
        $shellKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders'
        $folders=Get-ItemProperty -LiteralPath $shellKey -ErrorAction SilentlyContinue
        if ($folders) { $downloads=$folders.'{374DE290-123F-4565-9164-39C4925E467B}' }
        if ($downloads) { $downloads=[Environment]::ExpandEnvironmentVariables($downloads) }
        else { $downloads=Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads' }
        New-Item -ItemType Directory -Path $downloads -Force | Out-Null
        $destination=Join-Path $downloads ('iScribe_Error_'+[IO.Path]::GetFileNameWithoutExtension($LocalLog)+'.txt')
        Copy-Item -LiteralPath $LocalLog -Destination $destination -ErrorAction Stop
        Write-Host "Полный журнал в Загрузках: $destination" -ForegroundColor Green
        Write-Host 'Перед отправкой полного журнала проверьте наличие конфиденциальных данных.'
    } catch { Write-Warning 'Не удалось скопировать журнал в Загрузки. Исходный журнал сохранён.' }
}

function Save-DiagnosticJournal([string]$LocalLog,[switch]$SelfTest) {
    $journalPath=[IO.Path]::ChangeExtension($LocalLog,'.diagnostic.json')
    try { $excerpt=Get-SafeLogExcerpt $LocalLog }
    catch { $excerpt=@{status='filter-error';lines=@();read_lines=0;omitted_lines=0;truncated_matches=0} }
    $report=[ordered]@{
        schema='iscribe-build-diagnostics/v2'
        script_version='7.1'
        utc=[DateTime]::UtcNow.ToString('o')
        route=$script:DiagnosticRoute
        revision=(Get-SafeSha $script:Revision)
        candidate_sha=(Get-SafeSha $script:PinnedSha)
        base_sha=(Get-SafeSha $script:BaseSha)
        pull_request=$script:SelectedPR
        remote_changed=$script:RemoteChanged
        ci_request_id=$(if ($script:CiRequestId -cmatch '^[0-9a-f]{32}$') { $script:CiRequestId } else { $null })
        ci_run_id=$(if ($script:CiRunId -match '^[0-9]+$') { $script:CiRunId } else { $null })
        outcome=$(if ($SelfTest) { 'self-test' } else { 'failed' })
        detail='allowlisted events and reconstructed technical excerpt only; full original retained locally'
        text_excerpt=$excerpt
        events=$script:DiagnosticEvents.ToArray()
        omitted_events=$script:DiagnosticOmitted
    }
    [IO.File]::WriteAllText($journalPath,($report | ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))
    return $journalPath
}
function Get-VerifiedDiagnosticRepo {
    $repoInfo=Invoke-GhApiRead ('repos/'+$DiagnosticsRepo)
    if ($repoInfo.ExitCode -ne 0 -or -not $repoInfo.Text) {
        Write-Warning ('Диагностический репозиторий недоступен: '+$repoInfo.Kind+'. Проверьте существование и права gh.')
        return $null
    }
    $info=$repoInfo.Text | ConvertFrom-Json
    if ($info.full_name -ne $DiagnosticsRepo -or $info.private -ne $true -or $info.visibility -ne 'private' -or $info.permissions.push -ne $true -or $info.archived -eq $true -or -not $info.default_branch) {
        Write-Warning 'Не подтверждены приватность, активность и права записи репозитория. Ничего не отправлено.'
        return $null
    }
    return $info
}
function Get-GitBlobSha([byte[]]$Bytes) {
    # GitHub contents API uses Git blob SHA-1, not SHA-1 of raw file bytes.
    $header=[Text.Encoding]::ASCII.GetBytes(('blob '+$Bytes.Length+[char]0))
    $buffer=[byte[]]::new($header.Length+$Bytes.Length)
    [Buffer]::BlockCopy($header,0,$buffer,0,$header.Length)
    [Buffer]::BlockCopy($Bytes,0,$buffer,$header.Length,$Bytes.Length)
    $sha=[Security.Cryptography.SHA1]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($buffer))).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose() }
}
function Get-DiagnosticRemoteState([string]$Path,[string]$Branch,[string]$ExpectedSha) {
    $r=Invoke-GhApiRead ($Path+'?ref='+[uri]::EscapeDataString($Branch))
    if ($r.ExitCode -ne 0) {
        if ($r.Kind -eq 'not-found') { return 'absent' }
        return 'unknown'
    }
    try {
        $file=$r.Text | ConvertFrom-Json
        if ($file.type -ceq 'file' -and $file.sha -ceq $ExpectedSha) { return 'matched' }
        return 'conflict'
    } catch { return 'unknown' }
}
function Upload-DiagnosticJournal([string]$JournalPath) {
    if ($NoUploadDiagnostics -or -not $UploadDiagnostics) { Write-Host 'Отправка диагностики отключена.'; return $false }
    if (-not (Get-Command 'gh.exe' -ErrorAction SilentlyContinue)) { Write-Warning 'gh.exe недоступен; диагностический журнал сохранён локально.'; return $false }
    if ($DiagnosticsRepo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$' -or $DiagnosticsRepo -eq $Repository) { Write-Warning 'Требуется отдельный приватный репозиторий диагностики.'; return $false }
    $info=Get-VerifiedDiagnosticRepo
    if (-not $info) { return $false }
    $bytes=[IO.File]::ReadAllBytes($JournalPath)
    if ($bytes.Length -gt 2097152) { Write-Warning 'Диагностический журнал превышает лимит 2 МБ; отправка отменена.'; return $false }
    $expected=Get-GitBlobSha $bytes
    $branch=[string]$info.default_branch
    # Stable filename for these exact bytes: all retries use the same path.
    $report=$null
    try { $report=[Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json } catch { throw 'Некорректный диагностический JSON.' }
    $utc=[DateTimeOffset]::Parse([string]$report.utc,[Globalization.CultureInfo]::InvariantCulture).UtcDateTime
    $prefix='failures'
    $label='failure'
    if ($report.outcome -ceq 'self-test') { $prefix='checks'; $label='check' }
    elseif ($report.outcome -cne 'failed') { throw 'Неизвестный тип диагностического отчёта.' }
    $remotePath=$prefix+'/'+$utc.ToString('yyyy-MM')+'/'+$label+'-'+$utc.ToString('yyyyMMdd-HHmmss')+'-'+$expected+'.json'
    $path='repos/'+$DiagnosticsRepo+'/contents/'+$remotePath
    $url='https://github.com/'+$DiagnosticsRepo+'/blob/'+$branch+'/'+$remotePath
    $payload=@{message='Add structured build failure diagnostic [skip ci]';content=[Convert]::ToBase64String($bytes);branch=$branch}
    $json=Join-Path $env:TEMP ('iscribe-gh-'+[guid]::NewGuid().ToString('N')+'.json')
    try {
        [IO.File]::WriteAllText($json,($payload|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
        for ($attempt=1; $attempt -le 3; $attempt++) {
            # Recheck the privacy and access gate before every write.
            $current=Get-VerifiedDiagnosticRepo
            if (-not $current -or $current.default_branch -cne $branch) { Write-Warning 'Репозиторий или ветка изменились. Отправка остановлена.'; return $false }
            $before=Get-DiagnosticRemoteState $path $branch $expected
            if ($before -eq 'matched') { Write-Host "Диагностический журнал GitHub: $url (уже записан)"; return $true }
            if ($before -ne 'absent') { Write-Warning 'Не подтверждено отсутствие файла или обнаружен конфликт. Запись запрещена.'; return $false }
            # Create only: no sha field, no overwriting an existing file.
            $result=Invoke-GhApiOnce @('api','-X','PUT',$path,'--input',$json)
            # Always confirm read-back of exact contents, even if PUT reported success.
            # A timeout can mean the server already committed the file.
            # Reconcile by exact path and blob hash before allowing retry.
            $after=Get-DiagnosticRemoteState $path $branch $expected
            if ($after -eq 'matched') { Write-Host "Диагностический журнал GitHub: $url (запись подтверждена)"; return $true }
            if ($after -ne 'absent' -or $result.Kind -ne 'transient' -or $attempt -eq 3) {
                Write-Warning 'Отправка не подтверждена или повтор небезопасен. Локальная копия сохранена.'
                return $false
            }
            Add-DiagnosticEvent 'api-retry' 'upload-transient' $result.ExitCode
            Wait-ApiRetry $attempt
        }
    } finally { Remove-Item -LiteralPath $json -Force -ErrorAction SilentlyContinue }
    return $false
}

function Invoke-DiagnosticsCheck([bool]$Provision) {
    if ($NoUploadDiagnostics -or -not $UploadDiagnostics) { throw 'Для проверки отправки диагностика должна быть включена.' }
    if ($PullRequest -gt 0 -or $IntegrationBranch -or $ExpectedHeadSha -or $Integrate) { throw 'Режим диагностики не принимает параметры интеграции.' }
    if ($DiagnosticsRepo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$' -or $DiagnosticsRepo -eq $Repository) { throw 'Требуется отдельный приватный репозиторий.' }
    if (-not (Get-Command 'gh.exe' -ErrorAction SilentlyContinue)) { throw 'Не установлен GitHub CLI (gh.exe).' }
    if ((Capture 'gh.exe' @('auth','status','--hostname','github.com')).ExitCode -ne 0) { throw 'GitHub CLI не авторизован. Выполните gh auth login.' }
    if ($Provision) {
        if ($DiagnosticsRepo -cne 'AlmazovAN/iScribe-diagnostics') { throw 'DiagnosticsSetup разрешён только для штатного диагностического репозитория.' }
        $probe=Invoke-GhApiRead ('repos/'+$DiagnosticsRepo)
        if ($probe.Kind -eq 'not-found') {
            # 404 may mean missing repository or insufficient access. The create
            # request is explicit, private, and never modifies an existing repo.
            Write-Host "Создание приватного репозитория $DiagnosticsRepo (одна попытка)"
            $creation=Capture 'gh.exe' @('repo','create',$DiagnosticsRepo,'--private','--add-readme')
            if ($creation.ExitCode -ne 0) { Write-Warning 'Создание не подтверждено; проверяем фактическое состояние без повторного создания.' }
        } elseif ($probe.ExitCode -ne 0) {
            throw ('Не удалось проверить существование репозитория: '+$probe.Kind)
        }
    }
    $info=Get-VerifiedDiagnosticRepo
    if (-not $info) { throw 'Приватный диагностический репозиторий с правами записи не подтверждён.' }
    $script:DiagnosticRoute='diagnostics-check'
    $script:DiagnosticStage='self-test'
    Add-DiagnosticEvent 'self-test' 'synthetic-only'
    $sample=Join-Path $env:TEMP ('iscribe-diag-check-'+[guid]::NewGuid().ToString('N')+'.log')
    $journal=[IO.Path]::ChangeExtension($sample,'.diagnostic.json')
    try {
        # Synthetic fixture only, no local source paths, personal data or real credentials.
        [IO.File]::WriteAllLines($sample,[string[]]@(
            'HTTP 404',
            'example.ts(12,3): error TS2322: synthetic message',
            'Authorization: Bearer synthetic-only-0000',
            'UNRECOGNIZED_SYNTHETIC_TEXT'
        ),[Text.UTF8Encoding]::new($false))
        $journal=Save-DiagnosticJournal $sample -SelfTest
        $data=[IO.File]::ReadAllText($journal)
        $report=$data | ConvertFrom-Json
        $messages=@($report.text_excerpt.lines | ForEach-Object { $_.message })
        if ($report.outcome -cne 'self-test' -or $report.text_excerpt.status -cne 'reconstructed' -or
            $messages.Count -ne 2 -or $messages[0] -cne 'HTTP 404' -or
            $messages[1] -cne 'TypeScript TS2322; line 12, column 3' -or
            $data.Contains('synthetic-only-0000') -or $data.Contains('UNRECOGNIZED_SYNTHETIC_TEXT') -or $data.Contains('example.ts')) {
            throw 'Проверка фильтрации не пройдена. Отправка запрещена.'
        }
        if (-not (Upload-DiagnosticJournal $journal)) { throw 'Тестовая запись или обратное чтение не подтверждены.' }
        Write-Host 'DIAGNOSTICS CHECK PASS: приватность, фильтрация, запись и SHA при обратном чтении подтверждены.' -ForegroundColor Green
    } finally {
        Remove-Item -LiteralPath $sample,$journal -Force -ErrorAction SilentlyContinue
    }
}
if ($VerifyOnlySha) { $NoUploadDiagnostics=$true }
if ($Mode -in @('DiagnosticsSetup','DiagnosticsCheck')) {
    try {
        Invoke-DiagnosticsCheck ($Mode -eq 'DiagnosticsSetup')
        exit 0
    } catch {
        Write-Warning ('DIAGNOSTICS CHECK FAIL: '+$_.Exception.Message)
        exit 1
    }
}

try {
    $LogWriter=[IO.StreamWriter]::new($FullLog,$false,[Text.UTF8Encoding]::new($false))
    Write-Host 'iScribe Update & Build v7.11 | Обновление, проверка и сборка' -ForegroundColor Cyan
    Write-Host ("Запрошенный режим: $Mode. Auto пропускает CI и сборку для уже проверенного main с неизменённым HTML.")
    Step '1. Подготовка и синхронизация исходного main'
    if ($Mode -eq 'MainOnly' -and ($PullRequest -gt 0 -or $IntegrationBranch -or $ExpectedHeadSha -or $Integrate)) { throw 'MainOnly не принимает параметры интеграции.' }
    Assert-Tools ($Mode -ne 'MainOnly' -and !$VerifyOnlySha)
    # Standard build must not inherit an opt-in profiling build flag.
    Remove-Item Env:VITE_GPU_PROFILE -ErrorAction SilentlyContinue
    $Root=Get-PrimaryCheckout (Resolve-Project)
    Set-Location -LiteralPath $Root
    Write-Host ''
    Log "Репозиторий на ПК: $Root"
    Log ('Постоянный HTML на ПК: '+(Join-Path $Root 'dist/iScribe.html'))
    Log ('Репозиторий на GitHub: https://github.com/'+$Repository)
    Log 'Постоянный HTML на GitHub: не предусмотрен.'
    if ($Mode -eq 'Auto') {
        Write-Host 'Commit — сохранённая версия изменений.'
        Write-Host 'PR — заявка на слияние ветки с основной веткой main. В одном PR может быть несколько коммитов.'
    }
    $lockPath=Join-Path $Root '.git/iscribe-update.lock'
    $deadline=[DateTime]::UtcNow.AddMinutes(10)
    $script:BuildLock=$null
    while ($null -eq $script:BuildLock) {
        try { $script:BuildLock=[IO.File]::Open($lockPath,'OpenOrCreate','ReadWrite','None') }
        catch {
            $cause=$_.Exception.GetBaseException()
            if ($cause -isnot [IO.IOException] -or ($cause.HResult -band 65535) -notin @(32,33) -or [DateTime]::UtcNow -ge $deadline) { throw }
            Start-Sleep -Seconds 2
        }
    }
    Log 'Включена блокировка от нескольких окон bat/ps1.'
    if ($VerifyOnlySha) {
        if ((Git-Text @('rev-parse','--verify',($VerifyOnlySha+'^{commit}'))) -cne $VerifyOnlySha) { throw 'Не найден проверяемый коммит.' }
        New-Worktree $VerifyOnlySha
        Run-LocalCI
        Assert-Html (Join-Path $Worktree 'dist/iScribe.html') $VerifyOnlySha
        $ExitCode=0
        Log 'PASS: локальная проверка завершена. GitHub и рабочий HTML не изменялись.'
        exit 0
    }
    if ($Mode -eq 'Auto' -and !$PullRequest -and !$IntegrationBranch -and !$ExpectedHeadSha -and !$Integrate) {
        Invoke-AutoQueue
        $ExitCode=0
        Write-Host 'PASS: HTML обновлён. Обновите вкладку браузера (F5).' -ForegroundColor Green
        exit 0
    }
    $Revision=Sync-Main
    $BaseSha=$Revision
    $queued=$null
    if ($Mode -eq 'Auto') {
        $queued=Get-QueuedHead $BaseSha
        $localHeads=@(Get-LocalHeads $BaseSha)
        foreach ($head in $localHeads) {
            Log ('Локально вне main: '+$head.Name+' '+$head.Sha.Substring(0,12))
        }
    }
    Log "Исходный main: $BaseSha"
    if ((Git-Text @('rev-parse','HEAD')) -eq $BaseSha) { Write-Host 'ИТОГ ЭТАПА: локальный main синхронизирован с GitHub.' -ForegroundColor Green }
    $node=Capture 'node.exe' @('--version'); Log ('Node: '+$node.Text+' (CI использует Node 22)')
    $pr=$null
    if ($Mode -ne 'MainOnly') { Step '2. Поиск интеграционного PR'; $pr=Find-Candidate }
    $route=if ($Mode -in @('Auto','Local')) { 'LocalMain' } else { 'MainOnly' }
    if ($Mode -eq 'Auto' -and !$queued -and !$pr -and $localHeads.Count) {
        $queued=Select-LocalRelease $BaseSha $localHeads $script:OpenHeads
    }
    if ($queued -and $pr -and $pr.head.sha -cne $queued) { throw 'Локальный выпуск и готовый PR различаются. Выберите один выпуск явно.' }
    if ($queued -and !$pr) {
        if ($script:OpenHeads -contains $queued) { throw 'У локальной ревизии уже есть PR без готового манифеста. Проверьте его статус.' }
        $PinnedSha=$queued
        $route='Local'
        Log ('Локальный выпуск '+$PinnedSha+' будет отправлен через PR только после полного CI.')
    } elseif ($pr) {
        $SelectedPR=[int]$pr.number
        $PinnedSha=[string]$pr.head.sha
        if ($PinnedSha -notmatch '^[0-9a-f]{40}$') { throw 'GitHub не вернул корректный SHA кандидата.' }
        if ($pr.merged -eq $true -or $pr.state -eq 'closed') {
            if ($pr.merged -ne $true -or -not (Test-Ancestor $PinnedSha $BaseSha)) { throw 'PR закрыт без подтверждённого включения его head в main.' }
            Log 'Кандидат уже в main. Повторное слияние не требуется.'
        } else {
            if ($pr.state -ne 'open' -or $pr.base.sha -ne $BaseSha) { throw 'PR не соответствует актуальному main.' }
            Run 'git.exe' @('fetch','origin',('refs/heads/'+$pr.head.ref+':refs/remotes/origin/'+$pr.head.ref))
            if ((Git-Text @('rev-parse',('refs/remotes/origin/'+$pr.head.ref))) -ne $PinnedSha) { throw 'Ветка изменилась во время получения. Повторите запуск.' }
            if (-not (Test-Ancestor $BaseSha $PinnedSha)) { throw 'Кандидат не содержит актуальный main. Сначала нужна новая интеграционная ветка.' }
            Assert-ManifestStages $SelectedManifest
            if (Test-Ancestor $PinnedSha $BaseSha) { Log 'Кандидат уже в main.' }
            else {
                Log "PR #${SelectedPR}: $($pr.html_url)"
                $route=Resolve-IntegrationRoute $Mode
                if ($route -eq 'Local') { Log 'Автоматически выбран локальный CI. GitHub Actions не запускается и не проверяется.' }
                else { Log 'Явно задан -Mode Online. Будет запрошен один новый запуск облачного CI.' }
                Assert-IntegrationAuthorization $route
            }
        }
    } elseif ($route -eq 'LocalMain') { Log 'Готовых PR для слияния нет. Выполняем полный локальный CI на актуальном main.' }
    $DiagnosticRoute=$route
    Write-Host ("ИТОГ ВЫБОРА: маршрут $route; PR: $SelectedPR (0 — без кандидата).") -ForegroundColor Cyan
    Write-Host 'Local — локальный CI кандидата слияния; LocalMain — локальный CI main; Online — облачный CI; MainOnly — сборка main.'
    if ($route -eq 'Local') {
        Step '3. Локальный кандидат слияния в изолированном worktree'
        if ((Git-Text @('rev-parse',($BaseSha+':.github/workflows'))) -ne (Git-Text @('rev-parse',($PinnedSha+':.github/workflows')))) { throw 'Workflow changes require a separate reviewed integration; local push blocked.' }
        New-Worktree $BaseSha
        Run 'git.exe' @('merge','--no-ff','--no-edit',$PinnedSha)
        $Revision=Git-Text @('rev-parse','HEAD')
        if (-not (Test-Ancestor $PinnedSha $Revision)) { throw 'Кандидат отсутствует в локальном merge commit.' }
        if ((Git-Text @('rev-parse',($Revision+'^{tree}'))) -ne (Git-Text @('rev-parse',($PinnedSha+'^{tree}')))) { throw 'Дерево слияния отличается от кандидата.' }
        Write-Host 'ИТОГ ЭТАПА: кандидат объединён без конфликтов; дерево коммита проверено. Переходим к локальному CI.' -ForegroundColor Green
        Run-LocalCI
        Write-Host 'ИТОГ ЭТАПА: обязательные локальные проверки завершены; проверяем итоговый HTML.' -ForegroundColor Green
        $source=Join-Path $Worktree 'dist\iScribe.html'
        Assert-Html $source $Revision
        Step '4. Отправка точного проверенного merge commit в GitHub main'
        if ($queued -and !$pr) { Publish-LocalCandidate $BaseSha $PinnedSha }
        $null=Assert-CurrentCandidate $true
        Assert-CleanTracked
        if ($queued) { Assert-LocalPin $BaseSha $PinnedSha }
        # Normal fast-forward push only. GitHub protection rules are respected.
        # Do NOT use --force, --admin, or bypass required checks.
        Run 'git.exe' @('push','origin',($Revision+':refs/heads/main'))
        $RemoteChanged=$true
        if ((Fetch-Main) -ne $Revision) { throw 'Удалённый main отличается от проверенного merge commit.' }
        Log 'Проверенный локальный merge commit находится в GitHub main.'
        Write-Host 'ИТОГ ЭТАПА: проверенный коммит опубликован; SHA GitHub подтверждён.' -ForegroundColor Green
    } elseif ($route -eq 'Online') {
        Step '3. GitHub Actions и слияние PR'
        $fresh=Assert-CurrentCandidate
        if ($fresh.draft) { Run 'gh.exe' @('pr','ready',[string]$SelectedPR,'--repo',$Repository) }
        $fresh=Assert-CurrentCandidate $true
        Start-CloudCI $fresh
        $null=Wait-CI
        Write-Host 'ИТОГ ЭТАПА: облачный CI завершён успешно; далее повторная проверка кандидата.' -ForegroundColor Green
        $null=Assert-CurrentCandidate $true
        Run 'gh.exe' @('pr','merge',[string]$SelectedPR,'--repo',$Repository,'--merge','--match-head-commit',$PinnedSha)
        $RemoteChanged=$true
        $Revision=Sync-Main
        if (-not (Test-Ancestor $PinnedSha $Revision)) { throw 'GitHub не подтвердил включение точного кандидата в main.' }
        if ((Git-Text @('rev-parse',($Revision+'^{tree}'))) -ne (Git-Text @('rev-parse',($PinnedSha+'^{tree}')))) { throw 'Дерево main после слияния отличается от проверенного кандидата. Сборка остановлена до проверки.' }
        New-Worktree $Revision
        Build-Only
        $source=Join-Path $Worktree 'dist\iScribe.html'
        Assert-Html $source $Revision
    } else {
        if ($route -eq 'LocalMain') { Step '3. Синхронизация и полный локальный CI на main' }
        else { Step '3. Синхронизация и сборка main' }
        $Revision=Sync-Main
        New-Worktree $Revision
        if ($route -eq 'LocalMain') { Run-LocalCI }
        else { Build-Only }
        $source=Join-Path $Worktree 'dist\iScribe.html'
        Assert-Html $source $Revision
    }
    Install-Html $source $Revision
    if ($queued -and (Test-Ancestor $queued $Revision)) {
        $removed=Capture 'git.exe' @('update-ref','-d','refs/iscribe/ready',$queued)
        if ($removed.ExitCode -ne 0) { Log 'Очередь изменилась. Новый выпуск оставлен для следующего запуска.' }
    }
    $ExitCode=0
    Write-Host 'PASS: HTML обновлён. Обновите вкладку браузера (F5).' -ForegroundColor Green
} catch {
    Add-DiagnosticEvent 'failure' (Get-DiagnosticCode ([string]$_.Exception.Message))
    Log ("FAILED [$StepName]: "+$_.Exception.Message)
    Write-Host ("ОШИБКА ЭТАПА: $StepName. Диагностика будет выведена отдельно.") -ForegroundColor Red
    if ($RemoteChanged) { Log 'ВНИМАНИЕ: удалённый main уже изменён. Автоматический откат Git запрещён. После исправления повторите синхронизацию/сборку.' }
    else { Log 'Скрипт не подтвердил изменение удалённого main. При сетевой ошибке проверьте его фактический SHA.' }
    if ($SelectedPR) { Log ('Проверьте этап выше для PR #'+$SelectedPR+' https://github.com/'+$Repository+'/pull/'+$SelectedPR) }
    if ($script:InstalledRevision) { Log ('Последняя установленная сборка: '+$script:InstalledRevision) }
    else { Log 'Предыдущий HTML не считается новым релизом.' }
} finally {
    if ($TempHtml -and (Test-Path -LiteralPath $TempHtml)) { Remove-Item -LiteralPath $TempHtml -Force -ErrorAction SilentlyContinue }
    if ($WorktreeRegistered -and $Root) {
        try {
            Set-Location -LiteralPath $Root
            # Only the isolated worktree created by THIS invocation is removed.
            Run 'git.exe' @('worktree','remove','--force',$Worktree)
        } catch { Write-Warning "Не удалось убрать временный worktree: $Worktree. Основной проект не удалён." }
    }
    if ($script:BuildLock) { $script:BuildLock.Dispose() }
    $env:VITE_GPU_PROFILE=$PriorGpuProfile
    try { Set-Location -LiteralPath $InitialLocation } catch {}
    if ($LogWriter) { $LogWriter.Dispose(); $LogWriter=$null }
    if ($ExitCode -eq 0 -or $ExitCode -eq 2) { Remove-Item -LiteralPath $FullLog -Force -ErrorAction SilentlyContinue }
    else {
        try {
            New-Item -ItemType Directory -Path $LogRoot -Force | Out-Null
            $local=Join-Path $LogRoot ('failure-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,6)+'.log')
            Move-Item -LiteralPath $FullLog -Destination $local
            Write-Host "Локальный журнал ошибки: $local" -ForegroundColor Yellow
            Publish-LocalFailureReport $local
            try {
                $journal=Save-DiagnosticJournal $local
                Write-Host "Локальная диагностическая копия: $journal"
                $null=Upload-DiagnosticJournal $journal
            } catch { Write-Warning 'Не удалось создать или отправить диагностическую копию. Оригинальный журнал сохранён.' }
            Get-ChildItem -LiteralPath $LogRoot -Filter 'failure-*.log' -File | Sort-Object LastWriteTime -Descending | Select-Object -Skip 3 | Remove-Item -Force -ErrorAction SilentlyContinue
        } catch { Write-Warning "Журнал оставлен: $FullLog" }
    }
}
exit $ExitCode
) { return $null }
        if ($record.hash -cne (Get-FileHash -LiteralPath $html -Algorithm SHA256).Hash) { return $null }
        return [string]$record.revision
    } catch { return $null }
}
function Invoke-AutoQueue {
    $completed=@()
    $installed=$null
    Set-Location -LiteralPath $script:Root
    $base=Fetch-Main
    $script:DiagnosticRoute='Local'
    if (Git-Text @('ls-files','-u')) { throw 'В основной папке есть незавершённое слияние. Изменения сохранены; интеграция остановлена.' }
    if (Git-Text @('status','--porcelain','--untracked-files=no')) {
        $branch='codex/local-snapshot-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,8)
        Run 'git.exe' @('switch','-c',$branch)
        Run 'git.exe' @('add','-u')
        Run 'git.exe' @('commit','-m','Preserve local tracked development before integration')
        Log ('Локальные изменения сохранены: '+$branch)
    }
    if ((Capture 'git.exe' @('symbolic-ref','-q','HEAD')).ExitCode -ne 0) {
        $detached=Git-Text @('rev-parse','HEAD')
        if (!(Test-Ancestor $detached $base)) {
            $branch='codex/local-snapshot-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,8)
            Run 'git.exe' @('switch','-c',$branch)
            Log ('Локальный detached HEAD сохранён: '+$branch)
        }
    }
    $untracked=Git-Text @('ls-files','--others','--exclude-standard')
    if ($untracked) { Log 'Внимание: новые неотслеживаемые файлы не публикуются автоматически. Для включения нового файла используйте git add -- путь.' -JournalOnly }
    for ($iteration=0;$iteration -lt 200;$iteration++) {
        Set-Location -LiteralPath $script:Root
        Assert-CleanTracked
        Log 'Сверяем ветки и заявки на слияние с GitHub...' -JournalOnly
        $script:SelectedPR=0
        $base=Fetch-Main
        $script:BaseSha=$base
        Run 'git.exe' @('fetch','--prune','origin')
        $open=@(Get-AutoPulls 'open')
        $all=@($open | Where-Object {$_.head.repo.full_name -eq $Repository})
        $closed=@()
        $current=Git-Text @('branch','--show-current')
        $ready=Git-Text @('for-each-ref','--format=%(objectname)','refs/iscribe/ready')
        $localHeads=@(Get-LocalHeads $base | Where-Object {
            $include=$_.Name -in @('main',$current) -or $_.Name -like 'codex/local-snapshot-*' -or $_.Sha -ceq $ready -or $_.Sha -in @($all | ForEach-Object {$_.head.sha})
            if (!$include) { Log ('Вне очереди: '+$_.Name+' (неактивная локальная ветка без PR)') }
            $include
        })
        if ($localHeads.Count) {
            $closed=@(Get-AutoPulls 'closed' | Where-Object {$_.base.ref -eq 'main' -and $_.head.repo.full_name -eq $Repository})
        }
        $items=@()
        $excluded=@($all | Where-Object {(Get-AutoQueueReason $_) -ne 'ready'})
        $localHeads=@($localHeads | Where-Object {
            $h=$_
            $blocked=@($excluded | Where-Object {
                $_.head.ref -eq $h.Name -or $_.head.sha -ceq $h.Sha -or
                ((Capture 'git.exe' @('cat-file','-t',[string]$_.head.sha)).ExitCode -eq 0 -and (Test-Ancestor ([string]$_.head.sha) $h.Sha))
            })
            if ($blocked.Count) { Log ('Пропуск локальной ветки '+$h.Name+' из-за PR #'+$blocked[0].number) }
            !$blocked.Count
        })
        # A newer local snapshot includes the previous interrupted snapshot.
        # Integrate only the maximal local heads, rather than replaying parents.
        foreach ($h in $localHeads) {
            if (@($localHeads | Where-Object {$_.Sha -cne $h.Sha -and (Test-Ancestor $h.Sha $_.Sha)}).Count) { continue }
            $matching=@($all | Where-Object {$_.head.sha -ceq $h.Sha -and $_.base.ref -eq 'main'} | Sort-Object created_at,number)
            if (!$matching.Count -and (Test-AutoHistorical $h.Sha $base $closed)) {
                if ($h.Name -eq 'main') { throw 'Локальный main расходится с GitHub, но относится к исторической разработке. Автоматический сброс запрещён.' }
                Log ('Пропуск исторической локальной ветки: '+$h.Name)
                continue
            }
            $date=Git-Text @('show','-s','--format=%cI',$h.Sha)
            $prNumber=0
            if ($matching.Count) { $prNumber=[int]$matching[0].number }
            $items+= [pscustomobject]@{Sha=$h.Sha;Name=$h.Name;Priority=0;Date=[datetime]$date;PR=$prNumber;IsLocal=$true}
        }
        foreach ($p in $all) {
            if ((Get-AutoQueueReason $p) -ne 'ready') { continue }
            Run 'git.exe' @('fetch','origin',('refs/pull/'+$p.number+'/head'))
            if ((Git-Text @('rev-parse','FETCH_HEAD')) -cne $p.head.sha) { throw 'PR head changed during fetch.' }
            if (!(Test-Ancestor $p.head.sha $base) -and $p.head.sha -notin @($items | ForEach-Object {$_.Sha})) {
                $items+= [pscustomobject]@{Sha=[string]$p.head.sha;Name=[string]$p.head.ref;Priority=1;Date=[datetime]$p.created_at;PR=[int]$p.number;IsLocal=$false}
            }
        }
        $plan=@($items | Sort-Object Priority,Date,Sha)
        try { Show-SyncPlan (Git-Text @('rev-parse','refs/heads/main')) $base $plan $open }
        catch { Log 'Подробная сводка недоступна. Проверки Git и GitHub продолжатся.' }
        try { Show-AutoRoute $plan $open $completed $base ($installed -ceq $base) }
        catch { Log 'Маршрут недоступен. Проверки продолжатся.' }
        if (!$items.Count) {
            $script:Revision=Sync-Main
            if ($installed -ceq $script:Revision -and (Git-Text @('rev-parse','HEAD')) -ceq $installed) {
                Log 'Очередь завершена. Проверенный HTML уже установлен для текущего main.'
                return
            }
            New-Worktree $script:Revision
            Run-LocalCI
            $source=Join-Path $script:Worktree 'dist/iScribe.html'
            Assert-Html $source $script:Revision
            Install-Html $source $script:Revision
            Write-Host '  [Готово] main → CI → CD' -ForegroundColor Green
            return
        }
        $item=$plan[0]
        $head=$item.Sha
        $script:PinnedSha=$head
        $script:SelectedPR=$item.PR
        # A local copy or descendant of a blocked PR must not bypass readiness.
        foreach ($p in $all) {
            if ((Test-AutoPRBlocked $p) -and (Capture 'git.exe' @('cat-file','-t',[string]$p.head.sha)).ExitCode -eq 0 -and (Test-Ancestor ([string]$p.head.sha) $head)) {
                throw ('PR #'+$p.number+' не готов к интеграции (draft или блокирующая метка).')
            }
        }
        Step '3. Локальный кандидат слияния в изолированном worktree'
        Log ('Проверяем объединённую версию во временной папке: '+$head.Substring(0,8))
        Save-AutoBackup $base 'main'
        Save-AutoBackup $head 'candidate'
        New-Worktree $base
        Merge-AutoCandidate $head $item.IsLocal
        $merge=Git-Text @('rev-parse','HEAD')
        $script:Revision=$merge
        if (!(Test-Ancestor $head $merge) -or !(Test-Ancestor $base $merge)) { throw 'Candidate or base missing from merge.' }
        # Compare actual merged workflows to base, not an outdated branch tree.
        if (Git-Text @('diff','--name-only',$base,$merge,'--','.github/workflows')) { throw 'Workflow changes require a separate reviewed integration.' }
        Save-AutoBackup $merge 'merge'
        Run-LocalCI
        Assert-Html (Join-Path $script:Worktree 'dist/iScribe.html') $merge
        Step '4. Отправка точного проверенного merge commit в GitHub main'
        if ((Fetch-Main) -cne $base) { throw 'Remote main changed during CI; retry.' }
        if ($item.IsLocal -and (Git-Text @('rev-parse',('refs/heads/'+$item.Name))) -cne $head) { throw 'Локальная ветка изменилась во время CI.' }
        if ($item.PR) {
            $fresh=Get-PR $item.PR
            Assert-AutoPR $fresh $head $base
        } else {
            if (!$item.IsLocal) { throw 'Для удалённой ветки требуется открытый PR.' }
            # Re-read open PRs before creating. POST must not use the GET helper.
            $latest=@(Get-AutoPulls 'open' | Where-Object {$_.head.repo.full_name -eq $Repository})
            foreach ($p in $latest) {
                if ((Get-AutoQueueReason $p) -ne 'ready' -and ($p.head.sha -ceq $head -or $p.head.ref -eq $item.Name)) { throw ('PR #'+$p.number+' не готов к интеграции.') }
            }
            $existing=@($latest | Where-Object {$_.head.sha -ceq $head -and $_.base.ref -eq 'main' -and $_.head.repo.full_name -eq $Repository} | Sort-Object created_at,number)
            if ($existing.Count) { $pr=$existing[0] }
            else {
                $branch='codex/auto-'+$head.Substring(0,16)
                $ref='refs/heads/'+$branch
                $remote=Git-Text @('ls-remote','--heads','origin',$ref)
                if ($remote -and ($remote -split '\s+')[0] -cne $head) { throw 'Автоматическая ветка уже занята другой ревизией.' }
                if (!$remote) { Run 'git.exe' @('push','origin',($head+':'+$ref)) }
                $created=Invoke-GhApiOnce @('api',('repos/'+$Repository+'/pulls'),'-X','POST','-f',('head='+$branch),'-f','base=main','-f',('title=iScribe auto '+$head.Substring(0,12)))
                if ($created.ExitCode -ne 0) { throw ('Не удалось подтвердить создание PR: '+$created.Kind+'. Повторный запуск проверит открытые PR.') }
                $pr=$created.Text | ConvertFrom-Json
            }
            Assert-AutoPR $pr $head $base
            $script:SelectedPR=[int]$pr.number
        }
        Set-Location -LiteralPath $script:Root
        Assert-CleanTracked
        if ((Fetch-Main) -cne $base) { throw 'Remote main changed before push.' }
        $fresh=Get-PR $script:SelectedPR
        Assert-AutoPR $fresh $head $base
        Run 'git.exe' @('push','origin',($merge+':refs/heads/main'))
        $script:RemoteChanged=$true
        if ((Fetch-Main) -cne $merge) { throw 'Remote main differs from tested merge.' }
        if (Test-Ancestor (Git-Text @('rev-parse','refs/heads/main')) $merge) {
            Install-Html (Join-Path $script:Worktree 'dist/iScribe.html') $merge
            $installed=$merge
            $script:InstalledRevision=$merge
        }
        Run 'git.exe' @('worktree','remove','--force',$script:Worktree)
        $script:WorktreeRegistered=$false
        $script:Worktree=$null
        $result=if ($installed -ceq $merge) { 'CI → Merge → CD' } else { 'CI → Merge (установка HTML отложена)' }
        $completed+=('PR №'+$script:SelectedPR+' → '+$result)
        Log ('Интегрировано: '+$merge)
    }
    throw 'Auto queue exceeded 200 integrations; retry to continue.'
}

function New-Worktree([string]$Commit) {
    Set-Location -LiteralPath $script:Root
    $script:Worktree=Join-Path $env:TEMP ('iscribe-verify-'+[guid]::NewGuid().ToString('N'))
    Run 'git.exe' @('worktree','add','--detach',$script:Worktree,$Commit)
    $script:WorktreeRegistered=$true
    Set-Location -LiteralPath $script:Worktree
}
function Run-LocalCI {
    Step 'Локальный CI: зависимости, типы, линтер, Vitest'
    Write-Host 'Проверяем зависимости, TypeScript, линтер и модульные тесты.'
    Run 'npm.cmd' @('ci')
    Run 'npm.cmd' @('run','typecheck')
    Run 'npm.cmd' @('run','lint')
    Run 'npm.cmd' @('test')
    Step 'Локальный CI: браузерные испытания Playwright'
    Write-Host 'Модульные проверки пройдены. Далее: браузерные тесты, сборки и проверка релиза.' -ForegroundColor Cyan
    Run 'node.exe' @('node_modules/@playwright/test/cli.js','--version')
    Run 'npx.cmd' @('playwright','install','chromium')
    $priorCI=$env:CI
    try {
        # Do not let Playwright reuse a server from another checkout.
        $env:CI='true'
        Run 'npx.cmd' @('playwright','test')
        Run 'npm.cmd' @('run','build')
        Run 'npm.cmd' @('run','build:web')
        Run 'npm.cmd' @('run','release:check:web')
        Run 'npx.cmd' @('playwright','test','--config','playwright.offline.config.mjs')
        Run 'npm.cmd' @('run','release:check')
    } finally { $env:CI=$priorCI }
    Assert-CleanTracked
    Log 'LOCAL CI PASS (проверки текущего CI на Windows; не аппаратная приёмка).'
}
function Build-Only {
    Step 'Сборка проверяемой ревизии main'
    Write-Host 'Устанавливаем зависимости, собираем HTML и проверяем релиз.'
    Run 'npm.cmd' @('ci')
    Run 'npm.cmd' @('run','build')
    Run 'npm.cmd' @('run','release:check')
    Assert-CleanTracked
}
function Assert-Html([string]$Html,[string]$Revision) {
    if (-not (Test-Path -LiteralPath $Html -PathType Leaf)) { throw 'Не найден новый dist\iScribe.html' }
    if ((Get-Item -LiteralPath $Html).Length -le 0) { throw 'Собранный HTML пуст.' }
    if ((Git-Text @('rev-parse','HEAD')) -ne $Revision) { throw 'HEAD изменился во время сборки.' }
    $shortRevision = $Revision.Substring(0,7)
    # Standalone Vite packs the application JS into a Base64 payload.
    # Search the decoded entry only (not the HTML, Worker or WASM payloads).
    $htmlText = [IO.File]::ReadAllText($Html, [Text.Encoding]::UTF8)
    $entryPrefix = 'await import(blobUrl([decode("'
    $entrySuffix = '")],"text/javascript"));'
    $entryStart = $htmlText.IndexOf($entryPrefix, [StringComparison]::Ordinal)
    if ($entryStart -lt 0) { throw 'Не найдена встроенная точка входа JavaScript в standalone HTML.' }
    $entryStart += $entryPrefix.Length
    $entryEnd = $htmlText.IndexOf($entrySuffix, $entryStart, [StringComparison]::Ordinal)
    if ($entryEnd -le $entryStart) { throw 'Повреждён встроенный блок JavaScript в standalone HTML.' }
    $encodedEntry = $htmlText.Substring($entryStart, $entryEnd - $entryStart)
    $entryCode = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encodedEntry))
    # Vite defines the full SHA; a minifier may fold .slice(0,7) to a short
    # quoted literal. Prefer exact full SHA, allow the actual UI revision.
    $fullMatch = $entryCode.Contains(('"' + $Revision + '"')) -or $entryCode.Contains(("'" + $Revision + "'"))
    $shortMatch = $entryCode.Contains(('"' + $shortRevision + '"')) -or $entryCode.Contains(("'" + $shortRevision + "'"))
    if (-not ($fullMatch -or $shortMatch)) { throw "Во встроенном JavaScript не обнаружена ревизия сборки $shortRevision." }
    if ($fullMatch) { Log "Проверена полная ревизия во встроенном JavaScript: $Revision" }
    else { Log "Проверена короткая ревизия во встроенном JavaScript: $shortRevision" }
}
function Resolve-IntegrationRoute([string]$RequestedMode) {
    if ($RequestedMode -in @('Auto','Local')) { return 'Local' }
    if ($RequestedMode -eq 'Online') { return 'Online' }
    throw 'Invalid integration route.'
}
function Assert-IntegrationAuthorization([string]$Route) {
    if ($Route -notin @('Local','Online')) { throw 'Invalid integration route.' }
    if (-not $script:SelectedManifest) { throw 'Unattended integration requires a manifest.' }
    if ($Integrate -and (-not $ExpectedHeadSha -or $PullRequest -le 0)) { throw 'Для запуска с -Integrate укажите -PullRequest и -ExpectedHeadSha.' }
    Log "PR #$script:SelectedPR; head=$script:PinnedSha; base=$script:BaseSha; маршрут=$Route"
    Log 'Запуск скрипта подтверждает проверку кандидата. Слияние только после всех обязательных проверок.'
}
function Install-Html([string]$Source,[string]$Commit) {
    Step 'Синхронизация main и замена HTML'
    Write-Host 'Сверяем ревизию и SHA256; заменяем HTML только после успешных проверок.'
    Set-Location -LiteralPath $script:Root
    if ((Fetch-Main) -ne $Commit) { throw 'origin/main изменился после проверки. Старый HTML сохранён.' }
    $actual=Sync-Main
    if ($actual -ne $Commit) { throw 'main изменился после проверки или сборки. Старый HTML оставлен. Повторите запуск.' }
    $folder=Join-Path $script:Root 'dist'
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    $destination=Join-Path $folder 'iScribe.html'
    $script:TempHtml=Join-Path $folder ('.iscribe-new-'+[guid]::NewGuid().ToString('N')+'.html')
    Copy-Item -LiteralPath $Source -Destination $script:TempHtml
    $hash=(Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash
    if ((Get-FileHash -LiteralPath $script:TempHtml -Algorithm SHA256).Hash -ne $hash) { throw 'Копия HTML не совпадает с проверенным файлом.' }
    if ((Fetch-Main) -ne $Commit) { throw 'origin/main изменился перед заменой HTML. Повторите запуск.' }
    if (Test-Path -LiteralPath $destination -PathType Leaf) {
        $backup=Join-Path $folder ('.iscribe-previous-'+[guid]::NewGuid().ToString('N')+'.html')
        # Replace on the same volume; old file remains available on failure.
        [IO.File]::Replace($script:TempHtml,$destination,$backup)
        Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue
    } else { [IO.File]::Move($script:TempHtml,$destination) }
    $script:TempHtml=$null
    Log "BUILD OK: $destination"
    Log "main=$Commit; HTML SHA256=$hash; bytes=$((Get-Item -LiteralPath $destination).Length)"
    Log 'Аппаратная приёмка Whisper/WebGPU и публикация сайта не выполнялись.'
    Write-Host 'ИТОГ ЭТАПА: проверенный HTML установлен в dist; локальный main синхронизирован.' -ForegroundColor Green
}
function Get-SafeSha([string]$Value) {
    if ($Value -cmatch '^[0-9a-f]{40}$') { return $Value }
    return $null
}
# Reconstruct known technical messages; never return the input line or
# arbitrary captures. Only fixed templates and constrained numeric/enum
# captures are allowed. Unknown text is omitted, not merely masked.
$script:SafeDiagnosticRules = @(
        @{ pattern='^\s*[·.×F]*\s*ISCRIBE_DEC_SYNTHETIC_V1 index=([0-9]{1,2}) message=((?:a|audio|abort|aborted|actually|allocation|already|argument|at|backstep|bad|bit|bitrate|bits|block|buffer|called|cannot|channel|channels|code|codec|coded|compressed|conceal|concealment|conversion|corrupt|corrupted|count|data|decoder|decoding|detected|discarded|discontinuity|done|eof|error|errors|exit|failed|fatal|file|filter|frame|frames|found|header|huffman|illegal|incomplete|index|input|invalid|last|layer|length|limit|low|main|memory|message|missing|native|new|no|non|not|number|of|old|on|option|out|output|overread|packet|packets|padding|parsing|pcm|processing|rate|read|reading|received|repeated|reservoir|resample|resampler|return|sample|samples|side|size|skip|skipped|small|stream|streams|submitting|sync|task|terminating|thread|time|timestamp|too|type|unexpected|unknown|unknownword|unsupported|values|while|with|writing|wrong|[0-9]{1,6})(?: (?:a|audio|abort|aborted|actually|allocation|already|argument|at|backstep|bad|bit|bitrate|bits|block|buffer|called|cannot|channel|channels|code|codec|coded|compressed|conceal|concealment|conversion|corrupt|corrupted|count|data|decoder|decoding|detected|discarded|discontinuity|done|eof|error|errors|exit|failed|fatal|file|filter|frame|frames|found|header|huffman|illegal|incomplete|index|input|invalid|last|layer|length|limit|low|main|memory|message|missing|native|new|no|non|not|number|of|old|on|option|out|output|overread|packet|packets|padding|parsing|pcm|processing|rate|read|reading|received|repeated|reservoir|resample|resampler|return|sample|samples|side|size|skip|skipped|small|stream|streams|submitting|sync|task|terminating|thread|time|timestamp|too|type|unexpected|unknown|unknownword|unsupported|values|while|with|writing|wrong|[0-9]{1,6})){0,47})\s*$'; template='DEC synthetic stderr $1: $2' }

        # CI-08: reconstruct a known synthetic browser test and structured
        # decoder fields, never copy test titles, raw stderr, paths or source.
        @{ pattern='(?i)^\s*(?:[0-9]{1,6}\)\s*)?tests[\\/]e2e[\\/]ffmpeg-core\.spec\.mjs:([0-9]{1,6}):([0-9]{1,6})\s+›\s+DEC-FRAME bounded recovery of a damaged synthetic MP3 preserves PCM duration\s*$'; template='Failed test: tests/e2e/ffmpeg-core.spec.mjs:$1:$2 / DEC-FRAME' }
        @{ pattern='(?i)^\s*at\s+[^ \r\n].*[\\/]tests[\\/]e2e[\\/]ffmpeg-core\.spec\.mjs:([0-9]{1,6}):([0-9]{1,6})\s*$'; template='Source: tests/e2e/ffmpeg-core.spec.mjs:$1:$2' }
        @{ pattern='^\s*[·.×F]*\s*ISCRIBE_DEC_FRAME_V1 eligible=([01]) failure=(none|unknown|runtime|asset|initialize|worker|timeout|decode|coverage|length|workerfs|probe|probe-exit|probe-json|probe-metadata|timeline|duration|window|protocol|recovery-rejected) exit=(na|-?[0-9]{1,3}) expected=([0-9]{1,8}) actual=(na|[0-9]{1,8}) finite=(na|[01]) errorLines=(na|[0-9]{1,5}) detailMask=(na|[0-9]{1,3})\s*$'; template='DEC-FRAME eligible=$1 failure=$2 exit=$3 expected=$4 actual=$5 finite=$6 errorLines=$7 detailMask=$8' }
        @{ pattern='^\s*Error:\s*expect\(received\)\.(toMatchObject|toEqual|toBe|toBeTruthy|toBeFalsy|toContain|toHaveLength|toBeGreaterThan|toBeLessThan)\(expected\)\s*$'; template='Test assertion: $1' }

        @{ pattern='(?i)Cannot bind argument to parameter .Path. because it is an empty string'; template='PowerShell: Path is empty' }
        @{ pattern='(?i)\bParameterArgumentValidationErrorEmptyStringNotAllowed\b'; template='PowerShell: ParameterArgumentValidationErrorEmptyStringNotAllowed' }
        @{ pattern='(?i)^\s*At\s+[^\r\n]*[\\/]scripts[\\/]Test-CI06\.ps1:\s*([0-9]{1,6})\s+char:\s*([0-9]{1,6})'; template='Source: scripts/Test-CI06.ps1:$1:$2' }
        @{ pattern='(?i)^\s*At\s+[^\r\n]*[\\/]iScribe-Update-Build\.ps1:\s*([0-9]{1,6})\s+char:\s*([0-9]{1,6})'; template='Source: iScribe-Update-Build.ps1:$1:$2' }
        @{ pattern='(?i)^\s*At\s+[^\r\n]*[\\/]scripts[\\/]Test-CI06\.ps1:\s*$'; template='Source: scripts/Test-CI06.ps1' }
        @{ pattern='(?i)^\s*([0-9]{1,6})\s+char:\s*([0-9]{1,6})\s*$'; template='PowerShell location: line $1, column $2' }
        @{ pattern='(?i)^\s*FAIL\s+scripts/local-pipeline\.test\.mjs\s+>\s+PowerShell local pipeline regression suite\s*$'; template='Failed test: scripts/local-pipeline.test.mjs / PowerShell local pipeline regression suite' }
        @{ pattern='(?i)^\s*(Test Files|Tests)\s+([0-9]{1,6})\s+failed\s*\|\s*([0-9]{1,6})\s+passed\s*\(([0-9]{1,6})\)\s*$'; template='$1: $2 failed, $3 passed ($4 total)' }
        @{ pattern='(?i)^\s*Unexpected token .* in expression or statement\.\s*$'; template='PowerShell parser: unexpected token' }
        @{ pattern='(?i)\bTS([0-9]{4,5})\s*:'; template='TypeScript TS$1' }
        @{ pattern='(?i)\bnpm\s+(?:ERR!|error)\s+code\s+(EACCES|EPERM|ENOENT|ENOSPC|ENOMEM|ERESOLVE|EINTEGRITY|ECONNRESET|ETIMEDOUT|ENOTFOUND|E401|E403|E404|ELIFECYCLE)\b'; template='npm error code $1' }
        @{ pattern='(?i)^\s*(?:Test Files|Tests)\s+([0-9]{1,6})\s+(passed|failed)\s+\(([0-9]{1,6})\)\s*$'; template='Tests: $1 $2 ($3 total)' }
        @{ pattern='(?i)^\s*([0-9]{1,6})\s+(passed|failed|skipped)\s*(?:\([0-9.]+(?:ms|s|m)\))?\s*$'; template='Tests: $1 $2' }
        @{ pattern='(?i)\bHTTP\s+(400|401|403|404|408|409|422|429|500|502|503|504)\b'; template='HTTP $1' }
        @{ pattern='(?i)^\s*Node:\s*v([0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3})\s+\(CI использует Node 22\)\s*$'; template='Node v$1' }
        @{ pattern='(?i)^\s*\+\s*(npm\.cmd|git\.exe|npx\.cmd|gh\.exe)\s+'; template='Command: $1 (arguments omitted)' }
        @{ pattern='(?i)\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENOSPC|ENOMEM|EACCES|EPERM|ENOENT|ERESOLVE|EINTEGRITY)\b'; template='System error: $1' }
        @{ pattern='(?i)Cannot bind argument to parameter .LiteralPath. because it is an empty string'; template='PowerShell: LiteralPath is empty' }
        @{ pattern='(?i)Cannot find path|PathNotFound|ItemNotFound'; template='PowerShell: path not found' }
        @{ pattern='(?i)JavaScript heap out of memory|out of memory|heap limit'; template='Memory exhausted' }
        @{ pattern='(?i)Permission denied|Access is denied'; template='Access denied' }
        @{ pattern='(?i)authentication failed|не авторизован'; template='Authentication failed' }
        @{ pattern='(?i)Could not resolve host|connection timed out'; template='Network resolution or timeout failure' }
        @{ pattern='(?i)non-fast-forward|fetch first'; template='Git: non-fast-forward' }
        @{ pattern='(?i)protected branch|GH006|GH013'; template='Git: branch protection rejected operation' }
        @{ pattern='(?i)merge conflict|CONFLICT \('; template='Git: merge conflict' }
        @{ pattern='(?i)AssertionError|expect\(.*\)'; template='Test assertion failed' }
        @{ pattern='(?i)CI не пройден'; template='Cloud CI failed' }
        @{ pattern='(?i)Время ожидания CI истекло'; template='Cloud CI timed out' }
        @{ pattern='(?i)Конфигурация CI кандидата отличается'; template='CI workflow differs from base' }
        @{ pattern='(?i)Кандидат не содержит актуальный main|origin/main изменился|PR или main изменился'; template='Candidate or main changed' }
        @{ pattern='(?i)Не найдена встроенная точка входа|Повреждён встроенный блок|не обнаружена ревизия сборки'; template='HTML validation failed' }
        @{ pattern='(?i)Не установлена программа'; template='Required tool not installed' }
        @{ pattern='(?i)Не найден локальный репозиторий'; template='Local project not found' }
        @{ pattern='(?i)Есть изменения отслеживаемых файлов'; template='Tracked working tree is dirty' }
)
function ConvertTo-SafeLogLine([string]$Line) {
    $Line=[regex]::Replace($Line,([string][char]27+'\[[0-9;]*m'),'')
    if ([string]::IsNullOrWhiteSpace($Line) -or $Line.Length -gt 8192) { return $null }
    if ($Line -match '(?i)-----\s*(BEGIN|END)\s+[^-]*PRIVATE KEY|authorization\s*[:=]|(?:bearer|basic)\s+[A-Za-z0-9+/=_-]{8,}|(?:token|secret|password|passwd|api[_-]?key|credential|cookie|set-cookie|client[_-]?secret)\s*["'']?\s*[:=]|(?:gh[pousr]_|github_pat_|sk-(?:proj-)?)[A-Za-z0-9_-]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(?:^|\s)(?:env:|export\s+|set\s+)[A-Za-z_][A-Za-z0-9_]*\s*=|https?://[^/\s]+@') { return $null }
    foreach ($rule in $script:SafeDiagnosticRules) {
        $m=[regex]::Match($Line,$rule.pattern,[Text.RegularExpressions.RegexOptions]::CultureInvariant,[TimeSpan]::FromMilliseconds(100))
        if ($m.Success) {
            $safe=$m.Result($rule.template)
            if ($safe -match '^TypeScript TS[0-9]{4,5}$') {
                $location=[regex]::Match($Line,'\(([0-9]{1,6}),([0-9]{1,6})\)\s*:\s*(?:error\s+)?TS[0-9]{4,5}\s*:',[Text.RegularExpressions.RegexOptions]::IgnoreCase,[TimeSpan]::FromMilliseconds(100))
                if ($location.Success) { $safe += ('; line '+$location.Groups[1].Value+', column '+$location.Groups[2].Value) }
            }
            return $safe
        }
    }
    return $null
}
function Get-SafeLogExcerpt([string]$LocalLog) {
    $items=[System.Collections.Generic.Queue[object]]::new()
    $read=0
    $matched=0
    $privateBlock=$false
    if (-not (Test-Path -LiteralPath $LocalLog -PathType Leaf)) { return @{status='unavailable';lines=@();read_lines=0;omitted_lines=0;truncated_matches=0} }
    if ((Get-Item -LiteralPath $LocalLog).Length -gt 16777216) { return @{status='size-limit';lines=@();read_lines=0;omitted_lines=0;truncated_matches=0} }
    $reader=[IO.StreamReader]::new($LocalLog,[Text.Encoding]::UTF8,$true)
    try {
        while ($null -ne ($line=$reader.ReadLine())) {
            $read++
            if ($line -match '(?i)-----\s*BEGIN\s+[^-]*PRIVATE KEY') { $privateBlock=$true }
            if ($privateBlock) {
                if ($line -match '(?i)-----\s*END\s+[^-]*PRIVATE KEY') { $privateBlock=$false }
                continue
            }
            $safe=ConvertTo-SafeLogLine $line
            if ($null -ne $safe) {
                $matched++
                if ($items.Count -ge 500) { $null=$items.Dequeue() }
                $items.Enqueue([ordered]@{log_line=$read;message=$safe})
            }
        }
    } finally { $reader.Dispose() }
    return @{status='reconstructed';lines=$items.ToArray();read_lines=$read;omitted_lines=($read-$matched);truncated_matches=($matched-$items.Count)}
}

# Local convenience only: keep the existing diagnostic upload and CI unchanged.
function Publish-LocalFailureReport([string]$LocalLog) {
    try {
        $excerpt=Get-SafeLogExcerpt $LocalLog
        $failureEvents=@($script:DiagnosticEvents | Where-Object { $_.kind -eq 'failure' -or ($_.kind -eq 'command-end' -and $_.exit_code -ne 0) })
        $summary=@('iScribe Update & Build - ошибка',('Этап: '+$script:StepName),('Ревизия: '+(Get-SafeSha $script:Revision)),('PR: '+$script:SelectedPR))
        foreach ($event in ($failureEvents | Select-Object -Last 8)) {
            $summary+=('Код: '+$event.code+'; exit: '+$event.exit_code)
        }
        foreach ($item in ($excerpt.lines | Select-Object -Last 25)) { $summary+=$item.message }
        $summary+='Полный локальный журнал содержит необработанный вывод; проверьте его перед отправкой.'
        $report=$summary -join [Environment]::NewLine
        Write-Host $report -ForegroundColor Yellow
        try {
            Set-Clipboard -Value $report -ErrorAction Stop
            Write-Host 'Краткая диагностика скопирована. Вставьте в чат Ctrl+V.' -ForegroundColor Green
        } catch { Write-Warning 'Буфер обмена недоступен. Скопируйте диагностику из окна.' }
    } catch { Write-Warning 'Не удалось подготовить краткую диагностику.' }
    try {
        $downloads=$null
        $shellKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders'
        $folders=Get-ItemProperty -LiteralPath $shellKey -ErrorAction SilentlyContinue
        if ($folders) { $downloads=$folders.'{374DE290-123F-4565-9164-39C4925E467B}' }
        if ($downloads) { $downloads=[Environment]::ExpandEnvironmentVariables($downloads) }
        else { $downloads=Join-Path ([Environment]::GetFolderPath('UserProfile')) 'Downloads' }
        New-Item -ItemType Directory -Path $downloads -Force | Out-Null
        $destination=Join-Path $downloads ('iScribe_Error_'+[IO.Path]::GetFileNameWithoutExtension($LocalLog)+'.txt')
        Copy-Item -LiteralPath $LocalLog -Destination $destination -ErrorAction Stop
        Write-Host "Полный журнал в Загрузках: $destination" -ForegroundColor Green
        Write-Host 'Перед отправкой полного журнала проверьте наличие конфиденциальных данных.'
    } catch { Write-Warning 'Не удалось скопировать журнал в Загрузки. Исходный журнал сохранён.' }
}

function Save-DiagnosticJournal([string]$LocalLog,[switch]$SelfTest) {
    $journalPath=[IO.Path]::ChangeExtension($LocalLog,'.diagnostic.json')
    try { $excerpt=Get-SafeLogExcerpt $LocalLog }
    catch { $excerpt=@{status='filter-error';lines=@();read_lines=0;omitted_lines=0;truncated_matches=0} }
    $report=[ordered]@{
        schema='iscribe-build-diagnostics/v2'
        script_version='7.1'
        utc=[DateTime]::UtcNow.ToString('o')
        route=$script:DiagnosticRoute
        revision=(Get-SafeSha $script:Revision)
        candidate_sha=(Get-SafeSha $script:PinnedSha)
        base_sha=(Get-SafeSha $script:BaseSha)
        pull_request=$script:SelectedPR
        remote_changed=$script:RemoteChanged
        ci_request_id=$(if ($script:CiRequestId -cmatch '^[0-9a-f]{32}$') { $script:CiRequestId } else { $null })
        ci_run_id=$(if ($script:CiRunId -match '^[0-9]+$') { $script:CiRunId } else { $null })
        outcome=$(if ($SelfTest) { 'self-test' } else { 'failed' })
        detail='allowlisted events and reconstructed technical excerpt only; full original retained locally'
        text_excerpt=$excerpt
        events=$script:DiagnosticEvents.ToArray()
        omitted_events=$script:DiagnosticOmitted
    }
    [IO.File]::WriteAllText($journalPath,($report | ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))
    return $journalPath
}
function Get-VerifiedDiagnosticRepo {
    $repoInfo=Invoke-GhApiRead ('repos/'+$DiagnosticsRepo)
    if ($repoInfo.ExitCode -ne 0 -or -not $repoInfo.Text) {
        Write-Warning ('Диагностический репозиторий недоступен: '+$repoInfo.Kind+'. Проверьте существование и права gh.')
        return $null
    }
    $info=$repoInfo.Text | ConvertFrom-Json
    if ($info.full_name -ne $DiagnosticsRepo -or $info.private -ne $true -or $info.visibility -ne 'private' -or $info.permissions.push -ne $true -or $info.archived -eq $true -or -not $info.default_branch) {
        Write-Warning 'Не подтверждены приватность, активность и права записи репозитория. Ничего не отправлено.'
        return $null
    }
    return $info
}
function Get-GitBlobSha([byte[]]$Bytes) {
    # GitHub contents API uses Git blob SHA-1, not SHA-1 of raw file bytes.
    $header=[Text.Encoding]::ASCII.GetBytes(('blob '+$Bytes.Length+[char]0))
    $buffer=[byte[]]::new($header.Length+$Bytes.Length)
    [Buffer]::BlockCopy($header,0,$buffer,0,$header.Length)
    [Buffer]::BlockCopy($Bytes,0,$buffer,$header.Length,$Bytes.Length)
    $sha=[Security.Cryptography.SHA1]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($buffer))).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose() }
}
function Get-DiagnosticRemoteState([string]$Path,[string]$Branch,[string]$ExpectedSha) {
    $r=Invoke-GhApiRead ($Path+'?ref='+[uri]::EscapeDataString($Branch))
    if ($r.ExitCode -ne 0) {
        if ($r.Kind -eq 'not-found') { return 'absent' }
        return 'unknown'
    }
    try {
        $file=$r.Text | ConvertFrom-Json
        if ($file.type -ceq 'file' -and $file.sha -ceq $ExpectedSha) { return 'matched' }
        return 'conflict'
    } catch { return 'unknown' }
}
function Upload-DiagnosticJournal([string]$JournalPath) {
    if ($NoUploadDiagnostics -or -not $UploadDiagnostics) { Write-Host 'Отправка диагностики отключена.'; return $false }
    if (-not (Get-Command 'gh.exe' -ErrorAction SilentlyContinue)) { Write-Warning 'gh.exe недоступен; диагностический журнал сохранён локально.'; return $false }
    if ($DiagnosticsRepo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$' -or $DiagnosticsRepo -eq $Repository) { Write-Warning 'Требуется отдельный приватный репозиторий диагностики.'; return $false }
    $info=Get-VerifiedDiagnosticRepo
    if (-not $info) { return $false }
    $bytes=[IO.File]::ReadAllBytes($JournalPath)
    if ($bytes.Length -gt 2097152) { Write-Warning 'Диагностический журнал превышает лимит 2 МБ; отправка отменена.'; return $false }
    $expected=Get-GitBlobSha $bytes
    $branch=[string]$info.default_branch
    # Stable filename for these exact bytes: all retries use the same path.
    $report=$null
    try { $report=[Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json } catch { throw 'Некорректный диагностический JSON.' }
    $utc=[DateTimeOffset]::Parse([string]$report.utc,[Globalization.CultureInfo]::InvariantCulture).UtcDateTime
    $prefix='failures'
    $label='failure'
    if ($report.outcome -ceq 'self-test') { $prefix='checks'; $label='check' }
    elseif ($report.outcome -cne 'failed') { throw 'Неизвестный тип диагностического отчёта.' }
    $remotePath=$prefix+'/'+$utc.ToString('yyyy-MM')+'/'+$label+'-'+$utc.ToString('yyyyMMdd-HHmmss')+'-'+$expected+'.json'
    $path='repos/'+$DiagnosticsRepo+'/contents/'+$remotePath
    $url='https://github.com/'+$DiagnosticsRepo+'/blob/'+$branch+'/'+$remotePath
    $payload=@{message='Add structured build failure diagnostic [skip ci]';content=[Convert]::ToBase64String($bytes);branch=$branch}
    $json=Join-Path $env:TEMP ('iscribe-gh-'+[guid]::NewGuid().ToString('N')+'.json')
    try {
        [IO.File]::WriteAllText($json,($payload|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
        for ($attempt=1; $attempt -le 3; $attempt++) {
            # Recheck the privacy and access gate before every write.
            $current=Get-VerifiedDiagnosticRepo
            if (-not $current -or $current.default_branch -cne $branch) { Write-Warning 'Репозиторий или ветка изменились. Отправка остановлена.'; return $false }
            $before=Get-DiagnosticRemoteState $path $branch $expected
            if ($before -eq 'matched') { Write-Host "Диагностический журнал GitHub: $url (уже записан)"; return $true }
            if ($before -ne 'absent') { Write-Warning 'Не подтверждено отсутствие файла или обнаружен конфликт. Запись запрещена.'; return $false }
            # Create only: no sha field, no overwriting an existing file.
            $result=Invoke-GhApiOnce @('api','-X','PUT',$path,'--input',$json)
            # Always confirm read-back of exact contents, even if PUT reported success.
            # A timeout can mean the server already committed the file.
            # Reconcile by exact path and blob hash before allowing retry.
            $after=Get-DiagnosticRemoteState $path $branch $expected
            if ($after -eq 'matched') { Write-Host "Диагностический журнал GitHub: $url (запись подтверждена)"; return $true }
            if ($after -ne 'absent' -or $result.Kind -ne 'transient' -or $attempt -eq 3) {
                Write-Warning 'Отправка не подтверждена или повтор небезопасен. Локальная копия сохранена.'
                return $false
            }
            Add-DiagnosticEvent 'api-retry' 'upload-transient' $result.ExitCode
            Wait-ApiRetry $attempt
        }
    } finally { Remove-Item -LiteralPath $json -Force -ErrorAction SilentlyContinue }
    return $false
}

function Invoke-DiagnosticsCheck([bool]$Provision) {
    if ($NoUploadDiagnostics -or -not $UploadDiagnostics) { throw 'Для проверки отправки диагностика должна быть включена.' }
    if ($PullRequest -gt 0 -or $IntegrationBranch -or $ExpectedHeadSha -or $Integrate) { throw 'Режим диагностики не принимает параметры интеграции.' }
    if ($DiagnosticsRepo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$' -or $DiagnosticsRepo -eq $Repository) { throw 'Требуется отдельный приватный репозиторий.' }
    if (-not (Get-Command 'gh.exe' -ErrorAction SilentlyContinue)) { throw 'Не установлен GitHub CLI (gh.exe).' }
    if ((Capture 'gh.exe' @('auth','status','--hostname','github.com')).ExitCode -ne 0) { throw 'GitHub CLI не авторизован. Выполните gh auth login.' }
    if ($Provision) {
        if ($DiagnosticsRepo -cne 'AlmazovAN/iScribe-diagnostics') { throw 'DiagnosticsSetup разрешён только для штатного диагностического репозитория.' }
        $probe=Invoke-GhApiRead ('repos/'+$DiagnosticsRepo)
        if ($probe.Kind -eq 'not-found') {
            # 404 may mean missing repository or insufficient access. The create
            # request is explicit, private, and never modifies an existing repo.
            Write-Host "Создание приватного репозитория $DiagnosticsRepo (одна попытка)"
            $creation=Capture 'gh.exe' @('repo','create',$DiagnosticsRepo,'--private','--add-readme')
            if ($creation.ExitCode -ne 0) { Write-Warning 'Создание не подтверждено; проверяем фактическое состояние без повторного создания.' }
        } elseif ($probe.ExitCode -ne 0) {
            throw ('Не удалось проверить существование репозитория: '+$probe.Kind)
        }
    }
    $info=Get-VerifiedDiagnosticRepo
    if (-not $info) { throw 'Приватный диагностический репозиторий с правами записи не подтверждён.' }
    $script:DiagnosticRoute='diagnostics-check'
    $script:DiagnosticStage='self-test'
    Add-DiagnosticEvent 'self-test' 'synthetic-only'
    $sample=Join-Path $env:TEMP ('iscribe-diag-check-'+[guid]::NewGuid().ToString('N')+'.log')
    $journal=[IO.Path]::ChangeExtension($sample,'.diagnostic.json')
    try {
        # Synthetic fixture only, no local source paths, personal data or real credentials.
        [IO.File]::WriteAllLines($sample,[string[]]@(
            'HTTP 404',
            'example.ts(12,3): error TS2322: synthetic message',
            'Authorization: Bearer synthetic-only-0000',
            'UNRECOGNIZED_SYNTHETIC_TEXT'
        ),[Text.UTF8Encoding]::new($false))
        $journal=Save-DiagnosticJournal $sample -SelfTest
        $data=[IO.File]::ReadAllText($journal)
        $report=$data | ConvertFrom-Json
        $messages=@($report.text_excerpt.lines | ForEach-Object { $_.message })
        if ($report.outcome -cne 'self-test' -or $report.text_excerpt.status -cne 'reconstructed' -or
            $messages.Count -ne 2 -or $messages[0] -cne 'HTTP 404' -or
            $messages[1] -cne 'TypeScript TS2322; line 12, column 3' -or
            $data.Contains('synthetic-only-0000') -or $data.Contains('UNRECOGNIZED_SYNTHETIC_TEXT') -or $data.Contains('example.ts')) {
            throw 'Проверка фильтрации не пройдена. Отправка запрещена.'
        }
        if (-not (Upload-DiagnosticJournal $journal)) { throw 'Тестовая запись или обратное чтение не подтверждены.' }
        Write-Host 'DIAGNOSTICS CHECK PASS: приватность, фильтрация, запись и SHA при обратном чтении подтверждены.' -ForegroundColor Green
    } finally {
        Remove-Item -LiteralPath $sample,$journal -Force -ErrorAction SilentlyContinue
    }
}
if ($VerifyOnlySha) { $NoUploadDiagnostics=$true }
if ($Mode -in @('DiagnosticsSetup','DiagnosticsCheck')) {
    try {
        Invoke-DiagnosticsCheck ($Mode -eq 'DiagnosticsSetup')
        exit 0
    } catch {
        Write-Warning ('DIAGNOSTICS CHECK FAIL: '+$_.Exception.Message)
        exit 1
    }
}

try {
    $LogWriter=[IO.StreamWriter]::new($FullLog,$false,[Text.UTF8Encoding]::new($false))
    Write-Host 'iScribe Update & Build v7.10 | Обновление, проверка и сборка' -ForegroundColor Cyan
    Write-Host ("Запрошенный режим: $Mode. Auto всегда выполняет полный локальный CI.")
    Step '1. Подготовка и синхронизация исходного main'
    if ($Mode -eq 'MainOnly' -and ($PullRequest -gt 0 -or $IntegrationBranch -or $ExpectedHeadSha -or $Integrate)) { throw 'MainOnly не принимает параметры интеграции.' }
    Assert-Tools ($Mode -ne 'MainOnly' -and !$VerifyOnlySha)
    # Standard build must not inherit an opt-in profiling build flag.
    Remove-Item Env:VITE_GPU_PROFILE -ErrorAction SilentlyContinue
    $Root=Get-PrimaryCheckout (Resolve-Project)
    Set-Location -LiteralPath $Root
    Write-Host ''
    Log "Репозиторий на ПК: $Root"
    Log ('Постоянный HTML на ПК: '+(Join-Path $Root 'dist/iScribe.html'))
    Log ('Репозиторий на GitHub: https://github.com/'+$Repository)
    Log 'Постоянный HTML на GitHub: не предусмотрен.'
    if ($Mode -eq 'Auto') {
        Write-Host 'Commit — сохранённая версия изменений.'
        Write-Host 'PR — заявка на слияние ветки с основной веткой main. В одном PR может быть несколько коммитов.'
    }
    $lockPath=Join-Path $Root '.git/iscribe-update.lock'
    $deadline=[DateTime]::UtcNow.AddMinutes(10)
    $script:BuildLock=$null
    while ($null -eq $script:BuildLock) {
        try { $script:BuildLock=[IO.File]::Open($lockPath,'OpenOrCreate','ReadWrite','None') }
        catch {
            $cause=$_.Exception.GetBaseException()
            if ($cause -isnot [IO.IOException] -or ($cause.HResult -band 65535) -notin @(32,33) -or [DateTime]::UtcNow -ge $deadline) { throw }
            Start-Sleep -Seconds 2
        }
    }
    Log 'Включена блокировка от нескольких окон bat/ps1.'
    if ($VerifyOnlySha) {
        if ((Git-Text @('rev-parse','--verify',($VerifyOnlySha+'^{commit}'))) -cne $VerifyOnlySha) { throw 'Не найден проверяемый коммит.' }
        New-Worktree $VerifyOnlySha
        Run-LocalCI
        Assert-Html (Join-Path $Worktree 'dist/iScribe.html') $VerifyOnlySha
        $ExitCode=0
        Log 'PASS: локальная проверка завершена. GitHub и рабочий HTML не изменялись.'
        exit 0
    }
    if ($Mode -eq 'Auto' -and !$PullRequest -and !$IntegrationBranch -and !$ExpectedHeadSha -and !$Integrate) {
        Invoke-AutoQueue
        $ExitCode=0
        Write-Host 'PASS: HTML обновлён. Обновите вкладку браузера (F5).' -ForegroundColor Green
        exit 0
    }
    $Revision=Sync-Main
    $BaseSha=$Revision
    $queued=$null
    if ($Mode -eq 'Auto') {
        $queued=Get-QueuedHead $BaseSha
        $localHeads=@(Get-LocalHeads $BaseSha)
        foreach ($head in $localHeads) {
            Log ('Локально вне main: '+$head.Name+' '+$head.Sha.Substring(0,12))
        }
    }
    Log "Исходный main: $BaseSha"
    if ((Git-Text @('rev-parse','HEAD')) -eq $BaseSha) { Write-Host 'ИТОГ ЭТАПА: локальный main синхронизирован с GitHub.' -ForegroundColor Green }
    $node=Capture 'node.exe' @('--version'); Log ('Node: '+$node.Text+' (CI использует Node 22)')
    $pr=$null
    if ($Mode -ne 'MainOnly') { Step '2. Поиск интеграционного PR'; $pr=Find-Candidate }
    $route=if ($Mode -in @('Auto','Local')) { 'LocalMain' } else { 'MainOnly' }
    if ($Mode -eq 'Auto' -and !$queued -and !$pr -and $localHeads.Count) {
        $queued=Select-LocalRelease $BaseSha $localHeads $script:OpenHeads
    }
    if ($queued -and $pr -and $pr.head.sha -cne $queued) { throw 'Локальный выпуск и готовый PR различаются. Выберите один выпуск явно.' }
    if ($queued -and !$pr) {
        if ($script:OpenHeads -contains $queued) { throw 'У локальной ревизии уже есть PR без готового манифеста. Проверьте его статус.' }
        $PinnedSha=$queued
        $route='Local'
        Log ('Локальный выпуск '+$PinnedSha+' будет отправлен через PR только после полного CI.')
    } elseif ($pr) {
        $SelectedPR=[int]$pr.number
        $PinnedSha=[string]$pr.head.sha
        if ($PinnedSha -notmatch '^[0-9a-f]{40}$') { throw 'GitHub не вернул корректный SHA кандидата.' }
        if ($pr.merged -eq $true -or $pr.state -eq 'closed') {
            if ($pr.merged -ne $true -or -not (Test-Ancestor $PinnedSha $BaseSha)) { throw 'PR закрыт без подтверждённого включения его head в main.' }
            Log 'Кандидат уже в main. Повторное слияние не требуется.'
        } else {
            if ($pr.state -ne 'open' -or $pr.base.sha -ne $BaseSha) { throw 'PR не соответствует актуальному main.' }
            Run 'git.exe' @('fetch','origin',('refs/heads/'+$pr.head.ref+':refs/remotes/origin/'+$pr.head.ref))
            if ((Git-Text @('rev-parse',('refs/remotes/origin/'+$pr.head.ref))) -ne $PinnedSha) { throw 'Ветка изменилась во время получения. Повторите запуск.' }
            if (-not (Test-Ancestor $BaseSha $PinnedSha)) { throw 'Кандидат не содержит актуальный main. Сначала нужна новая интеграционная ветка.' }
            Assert-ManifestStages $SelectedManifest
            if (Test-Ancestor $PinnedSha $BaseSha) { Log 'Кандидат уже в main.' }
            else {
                Log "PR #${SelectedPR}: $($pr.html_url)"
                $route=Resolve-IntegrationRoute $Mode
                if ($route -eq 'Local') { Log 'Автоматически выбран локальный CI. GitHub Actions не запускается и не проверяется.' }
                else { Log 'Явно задан -Mode Online. Будет запрошен один новый запуск облачного CI.' }
                Assert-IntegrationAuthorization $route
            }
        }
    } elseif ($route -eq 'LocalMain') { Log 'Готовых PR для слияния нет. Выполняем полный локальный CI на актуальном main.' }
    $DiagnosticRoute=$route
    Write-Host ("ИТОГ ВЫБОРА: маршрут $route; PR: $SelectedPR (0 — без кандидата).") -ForegroundColor Cyan
    Write-Host 'Local — локальный CI кандидата слияния; LocalMain — локальный CI main; Online — облачный CI; MainOnly — сборка main.'
    if ($route -eq 'Local') {
        Step '3. Локальный кандидат слияния в изолированном worktree'
        if ((Git-Text @('rev-parse',($BaseSha+':.github/workflows'))) -ne (Git-Text @('rev-parse',($PinnedSha+':.github/workflows')))) { throw 'Workflow changes require a separate reviewed integration; local push blocked.' }
        New-Worktree $BaseSha
        Run 'git.exe' @('merge','--no-ff','--no-edit',$PinnedSha)
        $Revision=Git-Text @('rev-parse','HEAD')
        if (-not (Test-Ancestor $PinnedSha $Revision)) { throw 'Кандидат отсутствует в локальном merge commit.' }
        if ((Git-Text @('rev-parse',($Revision+'^{tree}'))) -ne (Git-Text @('rev-parse',($PinnedSha+'^{tree}')))) { throw 'Дерево слияния отличается от кандидата.' }
        Write-Host 'ИТОГ ЭТАПА: кандидат объединён без конфликтов; дерево коммита проверено. Переходим к локальному CI.' -ForegroundColor Green
        Run-LocalCI
        Write-Host 'ИТОГ ЭТАПА: обязательные локальные проверки завершены; проверяем итоговый HTML.' -ForegroundColor Green
        $source=Join-Path $Worktree 'dist\iScribe.html'
        Assert-Html $source $Revision
        Step '4. Отправка точного проверенного merge commit в GitHub main'
        if ($queued -and !$pr) { Publish-LocalCandidate $BaseSha $PinnedSha }
        $null=Assert-CurrentCandidate $true
        Assert-CleanTracked
        if ($queued) { Assert-LocalPin $BaseSha $PinnedSha }
        # Normal fast-forward push only. GitHub protection rules are respected.
        # Do NOT use --force, --admin, or bypass required checks.
        Run 'git.exe' @('push','origin',($Revision+':refs/heads/main'))
        $RemoteChanged=$true
        if ((Fetch-Main) -ne $Revision) { throw 'Удалённый main отличается от проверенного merge commit.' }
        Log 'Проверенный локальный merge commit находится в GitHub main.'
        Write-Host 'ИТОГ ЭТАПА: проверенный коммит опубликован; SHA GitHub подтверждён.' -ForegroundColor Green
    } elseif ($route -eq 'Online') {
        Step '3. GitHub Actions и слияние PR'
        $fresh=Assert-CurrentCandidate
        if ($fresh.draft) { Run 'gh.exe' @('pr','ready',[string]$SelectedPR,'--repo',$Repository) }
        $fresh=Assert-CurrentCandidate $true
        Start-CloudCI $fresh
        $null=Wait-CI
        Write-Host 'ИТОГ ЭТАПА: облачный CI завершён успешно; далее повторная проверка кандидата.' -ForegroundColor Green
        $null=Assert-CurrentCandidate $true
        Run 'gh.exe' @('pr','merge',[string]$SelectedPR,'--repo',$Repository,'--merge','--match-head-commit',$PinnedSha)
        $RemoteChanged=$true
        $Revision=Sync-Main
        if (-not (Test-Ancestor $PinnedSha $Revision)) { throw 'GitHub не подтвердил включение точного кандидата в main.' }
        if ((Git-Text @('rev-parse',($Revision+'^{tree}'))) -ne (Git-Text @('rev-parse',($PinnedSha+'^{tree}')))) { throw 'Дерево main после слияния отличается от проверенного кандидата. Сборка остановлена до проверки.' }
        New-Worktree $Revision
        Build-Only
        $source=Join-Path $Worktree 'dist\iScribe.html'
        Assert-Html $source $Revision
    } else {
        if ($route -eq 'LocalMain') { Step '3. Синхронизация и полный локальный CI на main' }
        else { Step '3. Синхронизация и сборка main' }
        $Revision=Sync-Main
        New-Worktree $Revision
        if ($route -eq 'LocalMain') { Run-LocalCI }
        else { Build-Only }
        $source=Join-Path $Worktree 'dist\iScribe.html'
        Assert-Html $source $Revision
    }
    Install-Html $source $Revision
    if ($queued -and (Test-Ancestor $queued $Revision)) {
        $removed=Capture 'git.exe' @('update-ref','-d','refs/iscribe/ready',$queued)
        if ($removed.ExitCode -ne 0) { Log 'Очередь изменилась. Новый выпуск оставлен для следующего запуска.' }
    }
    $ExitCode=0
    Write-Host 'PASS: HTML обновлён. Обновите вкладку браузера (F5).' -ForegroundColor Green
} catch {
    Add-DiagnosticEvent 'failure' (Get-DiagnosticCode ([string]$_.Exception.Message))
    Log ("FAILED [$StepName]: "+$_.Exception.Message)
    Write-Host ("ОШИБКА ЭТАПА: $StepName. Диагностика будет выведена отдельно.") -ForegroundColor Red
    if ($RemoteChanged) { Log 'ВНИМАНИЕ: удалённый main уже изменён. Автоматический откат Git запрещён. После исправления повторите синхронизацию/сборку.' }
    else { Log 'Скрипт не подтвердил изменение удалённого main. При сетевой ошибке проверьте его фактический SHA.' }
    if ($SelectedPR) { Log ('Проверьте этап выше для PR #'+$SelectedPR+' https://github.com/'+$Repository+'/pull/'+$SelectedPR) }
    if ($script:InstalledRevision) { Log ('Последняя установленная сборка: '+$script:InstalledRevision) }
    else { Log 'Предыдущий HTML не считается новым релизом.' }
} finally {
    if ($TempHtml -and (Test-Path -LiteralPath $TempHtml)) { Remove-Item -LiteralPath $TempHtml -Force -ErrorAction SilentlyContinue }
    if ($WorktreeRegistered -and $Root) {
        try {
            Set-Location -LiteralPath $Root
            # Only the isolated worktree created by THIS invocation is removed.
            Run 'git.exe' @('worktree','remove','--force',$Worktree)
        } catch { Write-Warning "Не удалось убрать временный worktree: $Worktree. Основной проект не удалён." }
    }
    if ($script:BuildLock) { $script:BuildLock.Dispose() }
    $env:VITE_GPU_PROFILE=$PriorGpuProfile
    try { Set-Location -LiteralPath $InitialLocation } catch {}
    if ($LogWriter) { $LogWriter.Dispose(); $LogWriter=$null }
    if ($ExitCode -eq 0 -or $ExitCode -eq 2) { Remove-Item -LiteralPath $FullLog -Force -ErrorAction SilentlyContinue }
    else {
        try {
            New-Item -ItemType Directory -Path $LogRoot -Force | Out-Null
            $local=Join-Path $LogRoot ('failure-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,6)+'.log')
            Move-Item -LiteralPath $FullLog -Destination $local
            Write-Host "Локальный журнал ошибки: $local" -ForegroundColor Yellow
            Publish-LocalFailureReport $local
            try {
                $journal=Save-DiagnosticJournal $local
                Write-Host "Локальная диагностическая копия: $journal"
                $null=Upload-DiagnosticJournal $journal
            } catch { Write-Warning 'Не удалось создать или отправить диагностическую копию. Оригинальный журнал сохранён.' }
            Get-ChildItem -LiteralPath $LogRoot -Filter 'failure-*.log' -File | Sort-Object LastWriteTime -Descending | Select-Object -Skip 3 | Remove-Item -Force -ErrorAction SilentlyContinue
        } catch { Write-Warning "Журнал оставлен: $FullLog" }
    }
}
exit $ExitCode
