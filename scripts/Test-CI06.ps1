# CI-06 acceptance harness. Windows PowerShell 5.1 / PowerShell 7.
# No production entry point is executed. All remote/build operations are mocked.
[CmdletBinding()]
param([string]$Source = '')
$ErrorActionPreference='Stop'
if ([string]::IsNullOrWhiteSpace($Source)) {
    $here=$PSScriptRoot
    if ([string]::IsNullOrWhiteSpace($here)) { $here=Split-Path -Parent $MyInvocation.MyCommand.Path }
    $Source=Join-Path (Split-Path -Parent $here) 'iScribe-Update-Build.ps1'
}
if (-not (Test-Path -LiteralPath $Source -PathType Leaf)) { throw 'CI harness source script not found.' }
$script:Pass=0
$script:Fail=0
function Check([string]$Name,[scriptblock]$Body) {
    try { & $Body; $script:Pass++; Write-Host "PASS $Name" -ForegroundColor Green }
    catch { $script:Fail++; Write-Host "FAIL $Name : $($_.Exception.Message)" -ForegroundColor Red }
}
function Equal($Actual,$Expected) {
    if ($Actual -cne $Expected) { throw "Expected [$Expected], got [$Actual]" }
}
function Throws([scriptblock]$Body,[string]$ExpectedPrefix='') {
    $caught=$false
    try { $null=& $Body } catch {
        if ($ExpectedPrefix -and -not $_.Exception.Message.StartsWith($ExpectedPrefix,[StringComparison]::Ordinal)) { throw }
        $caught=$true
    }
    if (-not $caught) { throw 'Expected an exception' }
}
$tokens=$null; $errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile($Source,[ref]$tokens,[ref]$errors)
if ($errors.Count -ne 0) {
    Write-Host ("PowerShell parser failed: "+$errors.Count+" errors")
    $errors | Select-Object -First 10 | ForEach-Object {
        Write-Host ("Parser error "+$_.ErrorId+" at iScribe-Update-Build.ps1:"+$_.Extent.StartLineNumber+":"+$_.Extent.StartColumnNumber)
    }
    exit 1
}
Write-Host 'PASS PowerShell parser'
$script:Pass++
$wanted=@('Format-SyncText','Format-SyncCommit','Show-SyncPlan','Show-AutoRoute','Assert-AutoPR','Get-AutoQueueReason','Test-AutoPRBlocked','Invoke-AutoQueue','Get-VerifiedInstalledRevision','Get-LocalHeads','Get-QueuedHead','Select-LocalRelease','Get-PrimaryCheckout','Publish-LocalCandidate','Add-DiagnosticEvent','Get-DiagnosticCode','Get-DiagnosticCommand','ConvertTo-SafeLogLine','Get-SafeLogExcerpt','Get-ApiFailureKind','Invoke-GhApiRead','Gh-Json','Get-GitBlobSha','Get-DiagnosticRemoteState','Get-VerifiedDiagnosticRepo','Upload-DiagnosticJournal','Save-DiagnosticJournal','Get-SafeSha','Start-CloudCI','Get-CIState','Wait-CI','Run-LocalCI','Build-Only','Assert-CurrentCandidate','Assert-PRIdentity','Get-ReleaseManifest','Test-ReadyRelease','Assert-ManifestStages','Resolve-IntegrationRoute','Assert-IntegrationAuthorization','Find-Candidate')
# Load only named top-level function definitions, never the main script.
foreach ($name in $wanted) {
    $nodes=@($ast.EndBlock.Statements | Where-Object { $_ -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $_.Name -ceq $name })
    if ($nodes.Count -ne 1) { throw "Missing or ambiguous function: $name" }
    . ([scriptblock]::Create($nodes[0].Extent.Text))
}
$rules=@($ast.EndBlock.Statements | Where-Object { $_ -is [System.Management.Automation.Language.AssignmentStatementAst] -and $_.Left.Extent.Text -ceq '$script:SafeDiagnosticRules' })
if ($rules.Count -ne 1) { throw 'Diagnostic rules assignment missing' }
. ([scriptblock]::Create($rules[0].Extent.Text))
$script:DiagnosticEvents=[System.Collections.Generic.List[object]]::new()
$script:DiagnosticOmitted=0
$script:DiagnosticStage='self-test'
$script:DiagnosticRoute='diagnostics-check'
$script:Revision='unknown'
$script:PinnedSha='a'*40
$script:BaseSha='b'*40
$script:SelectedPR=99
$script:RemoteChanged=$false
$script:CiRequestId=$null
$script:CiRunId=$null
$script:CiBranch=$null
$script:Repository='AlmazovAN/iScribe'
$script:DiagnosticsRepo='AlmazovAN/iScribe-diagnostics'
$script:UploadDiagnostics=$true
$script:NoUploadDiagnostics=$false
$script:IntegrationBranch=$null
$script:ExpectedHeadSha=$null
$script:CiTimeoutMinutes=1
$script:Calls=[System.Collections.Generic.List[string]]::new()
$script:Queue=[System.Collections.Generic.Queue[object]]::new()
$script:FailCommand=''
function Log([string]$Message) {}
function Step([string]$Name) {}
function Assert-CleanTracked {}
function Run([string]$Exe,[string[]]$Arguments) {
    $call=$Exe+' '+($Arguments -join ' ')
    $script:Calls.Add($call)
    if ($script:FailCommand -and $call -like $script:FailCommand) { throw 'synthetic command failure' }
}
function Git-Text([string[]]$GitArgs) { return ('c'*40) }
function Wait-ApiRetry([int]$Attempt) { $script:Calls.Add("retry $Attempt") }
function Start-Sleep { param([int]$Seconds) } # no real waits in mocked tests
function Invoke-GhApiOnce([string[]]$CliArgs) {
    $script:Calls.Add(($CliArgs -join ' '))
    if ($script:Queue.Count -eq 0) { throw 'Unexpected API call' }
    return $script:Queue.Dequeue()
}
function Response([string]$Kind,[string]$Text='') {
    return @{Kind=$Kind;Text=$Text;ExitCode=$(if ($Kind -eq 'success') {0} else {1})}
}
Check 'API classification' {
    Equal (Get-ApiFailureKind 'gh: Not Found (HTTP 404)') 'not-found'
    Equal (Get-ApiFailureKind 'gh: HTTP 503') 'transient'
    Equal (Get-ApiFailureKind 'gh: HTTP 401') 'permanent'
    Equal (Get-ApiFailureKind 'gh: HTTP 403 rate limit') 'rate-limited'
    Equal (Get-ApiFailureKind 'dial tcp: connection reset') 'transient'
}
Check 'GET retry succeeds on third attempt' {
    $script:Calls.Clear(); $script:Queue.Clear()
    $script:Queue.Enqueue((Response transient)); $script:Queue.Enqueue((Response transient)); $script:Queue.Enqueue((Response success '{}'))
    Equal (Invoke-GhApiRead 'repos/example').Kind 'success'
    Equal @($script:Calls | Where-Object {$_ -like 'api -X GET *'}).Count 3
    Equal @($script:Calls | Where-Object {$_ -like 'retry *'}).Count 2
}
Check 'GET permanent and unknown failure do not retry' {
    foreach ($kind in @('permanent','unknown','not-found','rate-limited')) {
        $script:Calls.Clear(); $script:Queue.Clear()
        $script:Queue.Enqueue((Response $kind))
        Equal (Invoke-GhApiRead 'repos/example').Kind $kind
        Equal $script:Calls.Count 1
    }
}
Check 'GET retry limit' {
    $script:Calls.Clear(); $script:Queue.Clear()
    1..3 | ForEach-Object { $script:Queue.Enqueue((Response transient)) }
    Equal (Invoke-GhApiRead 'repos/example').Kind 'transient'
    Equal @($script:Calls | Where-Object {$_ -like 'api -X GET *'}).Count 3
}
Check 'Git blob hash known vector' {
    Equal (Get-GitBlobSha ([Text.Encoding]::ASCII.GetBytes("hello" + [char]10))) 'ce013625030ba8dba906f756967f9e9ca394464a'
}
Check 'privacy filter allowed technical fields' {
    Equal (ConvertTo-SafeLogLine 'C:\Users\Example\private.ts(12,3): error TS2322: private text') 'TypeScript TS2322; line 12, column 3'
    Equal (ConvertTo-SafeLogLine 'npm error code ERESOLVE') 'npm error code ERESOLVE'
    Equal (ConvertTo-SafeLogLine '42 passed (12.2s)') 'Tests: 42 passed'
    Equal (ConvertTo-SafeLogLine 'HTTP 404 at https://private.invalid/a') 'HTTP 404'
}
Check 'privacy filter rejects secret and arbitrary lines' {
    foreach ($line in @('Authorization: Bearer synthetic-only-0000 HTTP 403','password=synthetic HTTP 404','github_pat_FAKEEXAMPLE HTTP 404','sk-proj-FAKEEXAMPLE HTTP 404','person@example.invalid HTTP 404','+ git.exe fetch https://user:pass@private.invalid','unknown private text','C:\Users\Example\private.txt')) {
        Equal (ConvertTo-SafeLogLine $line) $null
    }
}
$temp=Join-Path ([IO.Path]::GetTempPath()) ('iscribe-ci06-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
try {
    $raw=Join-Path $temp 'fixture.log'
    [IO.File]::WriteAllLines($raw,[string[]]@('HTTP 404','-----BEGIN PRIVATE KEY-----','HTTP 500','-----END PRIVATE KEY-----','example.ts(12,3): error TS2322: secret text','unknown private line'),[Text.UTF8Encoding]::new($false))
    Check 'multiline secret block and original unchanged' {
        $before=[Convert]::ToBase64String([IO.File]::ReadAllBytes($raw))
        $result=Get-SafeLogExcerpt $raw
        Equal $result.lines.Count 2
        Equal $result.lines[0].message 'HTTP 404'
        Equal $result.lines[1].message 'TypeScript TS2322; line 12, column 3'
        $after=[Convert]::ToBase64String([IO.File]::ReadAllBytes($raw))
        Equal ($after -ceq $before) $true
    }
    $journal=[IO.Path]::ChangeExtension($raw,'.diagnostic.json')
    Check 'synthetic journal contains no arbitrary source text' {
        $null=Save-DiagnosticJournal $raw -SelfTest
        $text=[IO.File]::ReadAllText($journal)
        $report=$text | ConvertFrom-Json
        Equal $report.outcome 'self-test'
        Equal $report.text_excerpt.lines.Count 2
        Equal ($text -match 'unknown private line|example\.ts|secret text|BEGIN PRIVATE KEY') $false
    }
    Check 'read-back matched, absent, conflict and unknown' {
        $script:Queue.Clear()
        $sha='d'*40
        $script:Queue.Enqueue((Response success ('{"type":"file","sha":"'+$sha+'"}')))
        $script:Queue.Enqueue((Response not-found))
        $script:Queue.Enqueue((Response success '{"type":"file","sha":"different"}'))
        $script:Queue.Enqueue((Response unknown))
        Equal (Get-DiagnosticRemoteState 'repos/example/contents/a' 'main' $sha) 'matched'
        Equal (Get-DiagnosticRemoteState 'repos/example/contents/a' 'main' $sha) 'absent'
        Equal (Get-DiagnosticRemoteState 'repos/example/contents/a' 'main' $sha) 'conflict'
        Equal (Get-DiagnosticRemoteState 'repos/example/contents/a' 'main' $sha) 'unknown'
    }
    Check 'private repository gate rejects public repo' {
        $script:Queue.Clear()
        $script:Queue.Enqueue((Response success '{"full_name":"AlmazovAN/iScribe-diagnostics","private":false,"visibility":"public","permissions":{"push":true},"default_branch":"main"}'))
        Equal (Get-VerifiedDiagnosticRepo) $null
    }
    Check 'private repository gate accepts private writable repo' {
        $script:Queue.Clear()
        $script:Queue.Enqueue((Response success '{"full_name":"AlmazovAN/iScribe-diagnostics","private":true,"visibility":"private","permissions":{"push":true},"default_branch":"main"}'))
        Equal (Get-VerifiedDiagnosticRepo).default_branch 'main'
    }
    # Override only the external dependencies for upload. No gh executable is invoked.
    function Get-Command { param([string]$Name,$ErrorAction); if ($Name -eq 'gh.exe') { return 'mock-gh' }; throw 'Unexpected command discovery' }
    function Get-VerifiedDiagnosticRepo { return @{default_branch='main'} }
    $script:States=[System.Collections.Generic.Queue[string]]::new()
    function Get-DiagnosticRemoteState([string]$Path,[string]$Branch,[string]$ExpectedSha) {
        $script:Calls.Add('state '+$Path)
        return $script:States.Dequeue()
    }
    Check 'upload success requires read-back' {
        $script:Calls.Clear(); $script:Queue.Clear(); $script:States.Clear()
        $script:States.Enqueue('absent'); $script:States.Enqueue('matched')
        $script:Queue.Enqueue((Response success '{}'))
        Equal (Upload-DiagnosticJournal $journal) $true
        Equal @($script:Calls | Where-Object {$_ -like 'api -X PUT *'}).Count 1
        Equal @($script:Calls | Where-Object {$_ -like 'state *'}).Count 2
    }
    Check 'ambiguous PUT already committed is not repeated' {
        $script:Calls.Clear(); $script:Queue.Clear(); $script:States.Clear()
        $script:States.Enqueue('absent'); $script:States.Enqueue('matched')
        $script:Queue.Enqueue((Response transient))
        Equal (Upload-DiagnosticJournal $journal) $true
        Equal @($script:Calls | Where-Object {$_ -like 'api -X PUT *'}).Count 1
    }
    Check 'transient PUT confirmed absent retries same path' {
        $script:Calls.Clear(); $script:Queue.Clear(); $script:States.Clear()
        @('absent','absent','absent','matched') | ForEach-Object { $script:States.Enqueue($_) }
        $script:Queue.Enqueue((Response transient)); $script:Queue.Enqueue((Response success '{}'))
        Equal (Upload-DiagnosticJournal $journal) $true
        $puts=@($script:Calls | Where-Object {$_ -like 'api -X PUT *'})
        Equal $puts.Count 2
        Equal $puts[0] $puts[1]
    }
    Check 'unknown read-back stops upload' {
        $script:Calls.Clear(); $script:Queue.Clear(); $script:States.Clear()
        $script:States.Enqueue('absent'); $script:States.Enqueue('unknown')
        $script:Queue.Enqueue((Response transient))
        Equal (Upload-DiagnosticJournal $journal) $false
        Equal @($script:Calls | Where-Object {$_ -like 'api -X PUT *'}).Count 1
    }
    Check 'existing conflicting file is never overwritten' {
        $script:Calls.Clear(); $script:Queue.Clear(); $script:States.Clear()
        $script:States.Enqueue('conflict')
        Equal (Upload-DiagnosticJournal $journal) $false
        Equal @($script:Calls | Where-Object {$_ -like 'api -X PUT *'}).Count 0
    }
    Check 'upload disabled performs no API calls' {
        $script:Calls.Clear()
        $script:NoUploadDiagnostics=$true
        try { Equal (Upload-DiagnosticJournal $journal) $false } finally { $script:NoUploadDiagnostics=$false }
        Equal $script:Calls.Count 0
    }
    Remove-Item Function:\Get-Command
} finally { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue }
$script:Root=Join-Path ([IO.Path]::GetTempPath()) ('iscribe-ci-cache-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path (Join-Path $script:Root '.git'),(Join-Path $script:Root 'dist') -Force | Out-Null
Check 'verified HTML cache requires exact hash and valid revision' {
    $html=Join-Path $script:Root 'dist/iScribe.html'
    $stamp=Join-Path $script:Root '.git/iscribe-verified-html.json'
    Equal (Get-VerifiedInstalledRevision) $null
    Set-Content -LiteralPath $html -Value 'fixture'
    @{schema=1;revision=('a'*40);hash=(Get-FileHash -LiteralPath $html -Algorithm SHA256).Hash} | ConvertTo-Json | Set-Content -LiteralPath $stamp
    Equal (Get-VerifiedInstalledRevision) ('a'*40)
    Add-Content -LiteralPath $html -Value 'changed'
    Equal (Get-VerifiedInstalledRevision) $null
}
Check 'local route invokes 12 expected commands, zero Actions' {
    $script:Calls.Clear()
    $old=$env:CI
    Run-LocalCI
    Equal $script:Calls.Count 12
    Equal @($script:Calls | Where-Object {$_ -like 'gh.exe *'}).Count 0
    Equal $env:CI $old
}
Check 'local failure stops remaining tests' {
    $script:Calls.Clear(); $script:FailCommand='npm.cmd run lint'
    try { Throws { Run-LocalCI } } finally { $script:FailCommand='' }
    Equal $script:Calls.Count 3
}
Remove-Item -LiteralPath $script:Root -Recurse -Force
$script:Root=$null
Check 'cloud dispatch once and duplicate blocked' {
    $script:Calls.Clear(); $script:CiRequestId=$null
    Start-CloudCI @{head=@{ref='codex/synthetic-release-candidate'}}
    Equal @($script:Calls | Where-Object {$_ -like 'gh.exe workflow run ci.yml*'}).Count 1
    Throws { Start-CloudCI @{head=@{ref='codex/synthetic-release-candidate'}} }
    Equal $script:Calls.Count 1
}
# Mock only API response objects for the production CI state function.
$script:FakeRun=@{name='CI';event='workflow_dispatch';display_title=('CI / '+$script:CiRequestId);head_branch=$script:CiBranch;head_sha=$script:PinnedSha;id=123;run_attempt=1;status='completed';conclusion='success';html_url='https://example.invalid/run'}
$script:FakeJobs=@('verify','browser-acceptance','build') | ForEach-Object { @{name=$_;status='completed';conclusion='success'} }
function Gh-Json([string[]]$CliArgs) {
    $endpoint=$CliArgs[1]
    # Match the literal query separator, not PowerShell's '?' wildcard.
    if ($endpoint -match '/actions/runs/123/attempts/1/jobs\?per_page=100$') { return @{jobs=$script:FakeJobs} }
    if ($endpoint -match '/actions/workflows/ci\.yml/runs\?event=workflow_dispatch&branch=') { return @{workflow_runs=@($script:FakeRun)} }
    if ($endpoint -match '/actions/runs/123$') { return $script:FakeRun }
    throw "Unexpected mock endpoint: $endpoint"
}
Check 'cloud all required jobs pass for exact SHA' {
    $script:CiRunId=$null
    Equal (Get-CIState).Status 'passed'
    Equal (Get-CIState).Status 'passed'
}
Check 'cloud wrong SHA rejected' {
    $script:FakeRun.head_sha='e'*40
    try { Throws { Get-CIState } 'Запуск CI не соответствует точному кандидату.' } finally { $script:FakeRun.head_sha=$script:PinnedSha }
    Equal (Get-CIState).Status 'passed'
}
Check 'cloud failed or missing job blocks success' {
    $script:FakeJobs[0].conclusion='failure'
    try { Equal (Get-CIState).Status 'failed' } finally { $script:FakeJobs[0].conclusion='success' }
    $savedJobs=$script:FakeJobs
    try {
        $script:FakeJobs=@($savedJobs | Where-Object { $_.name -ne 'build' })
        Equal (Get-CIState).Status 'failed'
    } finally { $script:FakeJobs=$savedJobs }
    Equal (Get-CIState).Status 'passed'
}
Check 'cloud rerun rejected' {
    $script:FakeRun.run_attempt=2
    try { Throws { Get-CIState } 'Обнаружен повторный запуск CI.' } finally { $script:FakeRun.run_attempt=1 }
    Equal (Get-CIState).Status 'passed'
}
$script:FakePR=@{number=99;state='open';draft=$false;head=@{ref='codex/synthetic-release-candidate';sha=$script:PinnedSha;repo=@{full_name=$Repository}};base=@{ref='main';sha=$script:BaseSha;repo=@{full_name=$Repository}}}
$script:RemoteMain=$script:BaseSha
function Get-PR([int]$Number) { return $script:FakePR }
function Fetch-Main { return $script:RemoteMain }
Check 'candidate unchanged passes' { Equal (Assert-CurrentCandidate $true).number 99 }
Check 'main changed blocks integration' {
    $script:RemoteMain='f'*40
    try { Throws { Assert-CurrentCandidate $true } } finally { $script:RemoteMain=$script:BaseSha }
}
Check 'draft rejected when readiness required' {
    $script:FakePR.draft=$true
    try { Throws { Assert-CurrentCandidate $true } } finally { $script:FakePR.draft=$false }
}

$script:SelectedManifest=$null
$manifestBody='<!-- iscribe-release: {"schema":1,"release_id":"TEST-001","base_sha":"'+$script:BaseSha+'","head_sha":"'+$script:PinnedSha+'","stages":[{"id":"TEST-01","pr":99,"sha":"'+$script:PinnedSha+'"}]} -->'
$script:FakePR.body=$manifestBody
$script:FakePR.labels=@()
Check 'manifest parses and binds exact base and head' {
    Equal (Get-ReleaseManifest $script:FakePR).Data.release_id 'TEST-001'
    Equal (Get-ReleaseManifest $script:FakePR).Data.stages[0].pr 99
}
Check 'stale manifest and duplicate manifest rejected' {
    $script:FakePR.body=$manifestBody.Replace($script:PinnedSha,('f'*40))
    try { Throws { Get-ReleaseManifest $script:FakePR } } finally { $script:FakePR.body=$manifestBody }
    $script:FakePR.body=$manifestBody+[char]10+$manifestBody
    try { Throws { Get-ReleaseManifest $script:FakePR } } finally { $script:FakePR.body=$manifestBody }
}
Check 'experimental and draft candidates excluded' {
    Equal (Test-ReadyRelease $script:FakePR) $true
    $script:FakePR.labels=@(@{name='experimental'})
    try { Equal (Test-ReadyRelease $script:FakePR) $false } finally { $script:FakePR.labels=@() }
    $script:FakePR.draft=$true
    try { Equal (Test-ReadyRelease $script:FakePR) $false } finally { $script:FakePR.draft=$false }
}
function Test-Ancestor([string]$Ancestor,[string]$Descendant) { return $script:FakeAncestor }
$script:FakeAncestor=$true
Check 'stage history must be included' {
    $m=Get-ReleaseManifest $script:FakePR
    Assert-ManifestStages $m
    $script:FakeAncestor=$false
    try { Throws { Assert-ManifestStages $m } 'Manifest stage not in candidate history' } finally { $script:FakeAncestor=$true }
}
Check 'changed manifest blocks publish' {
    $script:SelectedManifest=Get-ReleaseManifest $script:FakePR
    $script:FakePR.body=$manifestBody.Replace('TEST-001','TEST-002')
    try { Throws { Assert-CurrentCandidate $true } 'Release manifest changed' } finally { $script:FakePR.body=$manifestBody; $script:SelectedManifest=$null }
}

Check 'diagnostics reconstruct known test source without local path' {
    Equal (Get-DiagnosticCode "Split-Path : Cannot bind argument to parameter 'Path' because it is an empty string.") 'EMPTY_PATH'
    Equal (ConvertTo-SafeLogLine "Split-Path : Cannot bind argument to parameter 'Path' because it is an empty string.") 'PowerShell: Path is empty'
    Equal (ConvertTo-SafeLogLine 'At C:\Users\Example\Temp\scripts\Test-CI06.ps1:4 char:56') 'Source: scripts/Test-CI06.ps1:4:56'
    Equal (ConvertTo-SafeLogLine 'FAIL  scripts/local-pipeline.test.mjs > PowerShell local pipeline regression suite') 'Failed test: scripts/local-pipeline.test.mjs / PowerShell local pipeline regression suite'
    Equal (ConvertTo-SafeLogLine 'Tests  1 failed | 220 passed (221)') 'Tests: 1 failed, 220 passed (221 total)'
    Equal (ConvertTo-SafeLogLine 'At C:\Users\Example\Temp\scripts\private.ps1:4 char:56') $null
}

Check 'CI-08 retains only known DEC-FRAME identity and closed diagnostic fields' {
    Equal (ConvertTo-SafeLogLine '  1) tests\e2e\ffmpeg-core.spec.mjs:105:1 › DEC-FRAME bounded recovery of a damaged synthetic MP3 preserves PCM duration') 'Failed test: tests/e2e/ffmpeg-core.spec.mjs:105:1 / DEC-FRAME'
    Equal (ConvertTo-SafeLogLine 'at C:\Users\Example\Temp\tests\e2e\ffmpeg-core.spec.mjs:66:17') 'Source: tests/e2e/ffmpeg-core.spec.mjs:66:17'
    Equal (ConvertTo-SafeLogLine 'Error: expect(received).toMatchObject(expected)') 'Test assertion: toMatchObject'
    $marker='ISCRIBE_DEC_FRAME_V1 eligible=1 failure=recovery-rejected exit=na expected=31104 actual=29952 finite=na errorLines=2 detailMask=288'
    Equal (ConvertTo-SafeLogLine $marker) 'DEC-FRAME eligible=1 failure=recovery-rejected exit=na expected=31104 actual=29952 finite=na errorLines=2 detailMask=288'
    Equal (ConvertTo-SafeLogLine ($marker+' PRIVATE')) $null
    Equal (ConvertTo-SafeLogLine ($marker.Replace('recovery-rejected','PRIVATE'))) $null
    Equal (ConvertTo-SafeLogLine 'tests\e2e\ffmpeg-core.spec.mjs:105:1 › arbitrary private test title') $null
    Equal (ConvertTo-SafeLogLine 'ISCRIBE_DEC_FRAME_V1 eligible=1 failure=decode exit=1 expected=31104 actual=na finite=na errorLines=2 detailMask=32 token=SECRET') $null
    $raw=Join-Path ([IO.Path]::GetTempPath()) ('iscribe-ci08-'+[guid]::NewGuid().ToString('N')+'.log')
    try {
        [IO.File]::WriteAllLines($raw,@($marker,'PRIVATE RAW STDERR','  1) tests\e2e\ffmpeg-core.spec.mjs:105:1 › DEC-FRAME bounded recovery of a damaged synthetic MP3 preserves PCM duration'),[Text.UTF8Encoding]::new($false))
        $report=Get-SafeLogExcerpt $raw
        Equal $report.lines.Count 2
        Equal $report.lines[0].message 'DEC-FRAME eligible=1 failure=recovery-rejected exit=na expected=31104 actual=29952 finite=na errorLines=2 detailMask=288'
        if (($report|ConvertTo-Json -Depth 6) -match 'PRIVATE RAW STDERR') { throw 'Private line leaked' }
    } finally { Remove-Item -LiteralPath $raw -Force -ErrorAction SilentlyContinue }
}


# CI-09: normal launch is Local and needs no YES; only manifest-ready PRs.
$script:Mode='Auto'
$script:PullRequest=0
$script:Integrate=$false
$script:ExpectedHeadSha=$null
$script:SelectedManifest=Get-ReleaseManifest $script:FakePR
function Read-Host { throw 'Unexpected interactive prompt' }
Check 'CI-09 ordinary mode is always local; cloud requires explicit mode' {
    Equal (Resolve-IntegrationRoute 'Auto') 'Local'
    Equal (Resolve-IntegrationRoute 'Local') 'Local'
    Equal (Resolve-IntegrationRoute 'Online') 'Online'
    Throws { Resolve-IntegrationRoute 'MainOnly' } 'Invalid integration route.'
}
Check 'CI-09 manifest-backed launch authorizes local CI without a prompt' {
    Assert-IntegrationAuthorization 'Local'
    $saved=$script:SelectedManifest
    $script:SelectedManifest=$null
    try { Throws { Assert-IntegrationAuthorization 'Local' } 'Unattended integration requires a manifest.' }
    finally { $script:SelectedManifest=$saved }
}
Check 'CI-09 pinned unattended mode retains explicit PR and SHA requirement' {
    $script:Integrate=$true
    try {
        Throws { Assert-IntegrationAuthorization 'Local' }
        $script:PullRequest=99
        $script:ExpectedHeadSha=$script:PinnedSha
        Assert-IntegrationAuthorization 'Local'
    } finally { $script:Integrate=$false; $script:PullRequest=0; $script:ExpectedHeadSha=$null }
}
$legacy=@{number=98;state='open';draft=$false;head=@{ref='codex/legacy-release-candidate';sha=('d'*40);repo=@{full_name=$Repository}};base=@{ref='main';sha=$script:BaseSha;repo=@{full_name=$Repository}};body='no manifest';labels=@()}
$script:Inventory=@($script:FakePR,$legacy)
function Gh-Json([string[]]$CliArgs) { return $script:Inventory }
Check 'CI-09 one ready manifest is selected automatically even with legacy PRs' {
    Equal (Find-Candidate).number 99
    Equal $script:SelectedManifest.Data.release_id 'TEST-001'
}
Check 'CI-09 only legacy PRs never integrate automatically' {
    $saved=$script:Inventory
    try { $script:Inventory=@($legacy); Equal (Find-Candidate) $null }
    finally { $script:Inventory=$saved }
}


Check 'CI-09 synthetic decoder evidence uses only bounded known tokens' {
    Equal (ConvertTo-SafeLogLine 'ISCRIBE_DEC_SYNTHETIC_V1 index=1 message=error while decoding audio frame') 'DEC synthetic stderr 1: error while decoding audio frame'
    Equal (ConvertTo-SafeLogLine '··ISCRIBE_DEC_SYNTHETIC_V1 index=4 message=unknownword invalid data found') 'DEC synthetic stderr 4: unknownword invalid data found'
    Equal (ConvertTo-SafeLogLine 'ISCRIBE_DEC_SYNTHETIC_V1 index=4 message=private raw filename') $null
    Equal (ConvertTo-SafeLogLine 'ISCRIBE_DEC_SYNTHETIC_V1 index=4 message=error token=secret') $null
    Equal (ConvertTo-SafeLogLine ('ISCRIBE_DEC_SYNTHETIC_V1 index=1 message='+('error '*48)+'error')) $null
}

Check 'linked checkout resolves the common primary directory' {
    function Git-Text { return (Join-Path $PSScriptRoot '../.git') }
    Equal (Get-PrimaryCheckout 'secondary') ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')))
}
Check 'unmerged heads preserve exact branch identities' {
    function Git-Text { return (('a'*40)+' codex/local'+[Environment]::NewLine+('b'*40)+' other') }
    $heads=@(Get-LocalHeads ('c'*40))
    Equal $heads.Count 2
    Equal $heads[0].Name 'codex/local'
    Equal $heads[1].Sha ('b'*40)
}
Check 'merged local release is ignored and divergent release refused' {
    function Test-Ancestor { return $true }
    Equal (Get-QueuedHead ('b'*40)) $null
    function Test-Ancestor { return $false }
    Throws { Get-QueuedHead ('b'*40) }
}
Check 'local choice pins only the explicitly selected SHA' {
    function Test-Ancestor { return $true }
    function Git-Text { return '' }
    function Read-Host { return ('a'*12) }
    $heads=@([pscustomobject]@{Name='codex/local';Sha=('a'*40)})
    $script:Calls.Clear()
    Equal (Select-LocalRelease ('b'*40) $heads @(('a'*40))) $null
    Equal $script:Calls.Count 0
    Equal (Select-LocalRelease ('b'*40) $heads @()) ('a'*40)
    Equal $script:Calls.Count 1
    Equal $script:Calls[0] ('git.exe update-ref refs/iscribe/ready '+('a'*40)+' '+('0'*40))
    function Read-Host { return 'wrong' }
    Throws { Select-LocalRelease ('b'*40) $heads @() }
    Equal $script:Calls.Count 1
}
Check 'changed local pin prevents any remote write' {
    function Assert-LocalPin { throw 'stale' }
    $script:Calls.Clear()
    Throws { Publish-LocalCandidate ('a'*40) ('b'*40) } 'stale'
    Equal $script:Calls.Count 0
}
Check 'Auto filters drafts, labels, stacked PRs and forks' {
    $pr=@{head=@{repo=@{full_name=$Repository}};base=@{ref='main'};labels=@();draft=$false}
    Equal (Get-AutoQueueReason $pr) 'ready'
    $pr.draft=$true
    Equal (Get-AutoQueueReason $pr) 'draft / label'
    $pr.draft=$false
    $pr.labels=@(@{name='on-hold'})
    Equal (Get-AutoQueueReason $pr) 'draft / label'
    $pr.base.ref='stage'
    Equal (Get-AutoQueueReason $pr) 'base != main'
    $pr.head.repo.full_name='fork/repo'
    Equal (Get-AutoQueueReason $pr) 'fork'
}
Check 'Auto accepts a stale ancestor only with matching live main and PR refs' {
    $old='a'*40
    $main='b'*40
    $tip='c'*40
    $pr=@{number=134;state='open';head=@{sha=$tip;repo=@{full_name=$Repository}};base=@{ref='main';sha=$old};labels=@()}
    function Log {}
    function Test-Ancestor($a,$b) { return ($a -ceq $old -and $b -ceq $main) }
    function Git-Text($argv) {
        Equal ($argv -join ' ') 'ls-remote origin refs/heads/main refs/pull/134/head'
        return $response
    }
    $response="$main`trefs/heads/main`n$tip`trefs/pull/134/head"
    Assert-AutoPR $pr $tip $main
    $pr.base.sha='d'*40
    Throws { Assert-AutoPR $pr $tip $main } 'Unexpected PR base'
    $pr.base.sha=$old
    $response="$old`trefs/heads/main`n$tip`trefs/pull/134/head"
    Throws { Assert-AutoPR $pr $tip $main } 'Remote main changed'
    $response="$main`trefs/heads/main`n$old`trefs/pull/134/head"
    Throws { Assert-AutoPR $pr $tip $main } 'PR head changed'
    $response="$main`trefs/heads/main"
    Throws { Assert-AutoPR $pr $tip $main } 'PR head changed'
}
Check 'Sync summary handles mixed sources and excludes duplicate PR steps' {
    function Git-Text($argv) {
        if ($argv[0] -eq 'rev-list') { return "2`t3" }
        return "2026-12-25T10:00:00+03:00`tTitle`nsecond"
    }
    $local='a'*40
    $base='b'*40
    $pr=@{number=139;title='Change';head=@{ref='feature';repo=@{full_name=$Repository}};base=@{ref='main'};labels=@()}
    $queue=@(@{IsLocal=$true;Name='work';Sha=$local;PR=0},@{IsLocal=$false;Name='feature';Sha=$base;PR=139})
    $lines=Show-SyncPlan $local $base $queue @($pr) 6>&1 | Out-String
    Equal ($lines.Contains('Title second')) $true
    $route=Show-AutoRoute $queue @($pr) @() $base $false 6>&1 | Out-String
    Equal ($route.Contains('GitHub | Change')) $true
    Equal ([regex]::Matches($route,'Merge').Count) 3
    Equal ($route.IndexOf('aaaaaaaa') -lt $route.IndexOf('139')) $true
    Equal ($lines.Contains('-> main')) $true
    Equal ([regex]::Matches($lines,'139').Count) 1
    $empty=Show-SyncPlan $base $base @() @() 6>&1 | Out-String
    Equal ($empty.Contains('-> main')) $false
    Equal (Format-SyncText ("one"+[char]27+"two")) 'one two'
}
Check 'Main route shows separate counters, cyan heading and green steps' {
    $script:outputRows=@()
    function Write-Host($Object,$ForegroundColor) {
        $script:outputRows+=@{text=[string]$Object;color=$ForegroundColor}
    }
    Show-AutoRoute @() @() @() ('a'*40) $false
    $rows=$script:outputRows
    Equal ($rows[1].text.EndsWith(' 0')) $true
    Equal ($rows[2].text.EndsWith('CI: 1')) $true
    Equal ($rows[3].text.EndsWith('CD: 1')) $true
    Equal $rows[5].text ''
    Equal $rows[6].color 'Cyan'
    Equal $rows[7].text ''
    Equal $rows[8].color 'Green'
    Equal ($rows[8].text -match '\[main aaaaaaaa\].*\[ CI \].*\[ CD \]') $true
}
Check 'Main alone needs CI and CD once, completed work stays visible' {
    $base='a'*40
    $lines=Show-AutoRoute @() @() @() $base $false 6>&1 | Out-String
    Equal ($lines.Contains('main aaaaaaaa')) $true
    $lines=Show-AutoRoute @() @() @('PR #15') $base $true 6>&1 | Out-String
    Equal ($lines.Contains('PR #15')) $true
    Equal ($lines.Contains('main aaaaaaaa')) $false
}
Check 'One integration route lists verified stage titles without extra cycles' {
    function Test-Ancestor { return $true }
    function Get-PR($n) {
        @{title="stage-$n";state='open';head=@{sha='b'*40;repo=@{full_name=$Repository}};base=@{repo=@{full_name=$Repository}}}
    }
    $base='a'*40
    $tip='c'*40
    $data=@{schema=1;release_id='bundle';base_sha=$base;head_sha=$tip;stages=@(@{id='one';pr=41;sha='b'*40},@{id='two';pr=42;sha='b'*40})}
    $pr=@{number=43;title='bundle';base=@{sha=$base};head=@{sha=$tip};body='<!-- iscribe-release: '+($data|ConvertTo-Json -Compress -Depth 5)+' -->'}
    $lines=Show-AutoRoute @(@{PR=43;Sha=$tip}) @($pr) @() $base $false 6>&1 | Out-String
    Equal ($lines.Contains('stage-41')) $true
    Equal ($lines.Contains('stage-42')) $true
    Equal ([regex]::Matches($lines,'Merge').Count) 2
}
Check 'Auto installs each tested merge once and drains two PRs' {
    $script:Root=(Get-Location).Path
    $script:Worktree=$script:Root
    $script:ciCount=0
    $script:installedCount=0
    $script:remote='a'*40
    function Log {}
    function Step {}
    function Capture { @{ExitCode=0} }
    function Assert-CleanTracked {}
    function Get-LocalHeads {}
    function Fetch-Main { $script:remote }
    function Sync-Main { $script:remote }
    function Run($exe,$argv) { if ($argv[0] -eq 'push') { $script:remote=$script:merged } }
    function Get-PR($n) {
        @{number=$n;head=@{ref="feature$n";sha=("$n"*40);repo=@{full_name=$Repository}};base=@{ref='main';sha=$script:remote};labels=@();state='open';created_at="2026-01-0$n"}
    }
    function Get-VerifiedInstalledRevision { return $null }
    function Get-AutoPulls { foreach ($n in 1,2) { if ($n -gt $script:installedCount) { Get-PR $n } } }
    function Git-Text($argv) {
        if ($argv[0] -eq 'ls-remote') {
            $n=$argv[3].Split('/')[2]
            return "$script:remote`trefs/heads/main`n$($n*40)`t$($argv[3])"
        }
        if ($argv[0] -eq 'rev-parse') {
            if ($argv[1] -eq 'FETCH_HEAD') { return "$($p.number)"*40 }
            if ($argv[1] -eq 'HEAD') { return $script:merged }
            return $script:remote
        }
    }
    function Test-Ancestor($a,$b) { return ($b -eq $script:merged -and ($a -eq $script:remote -or $a.Substring(1) -eq $b.Substring(1))) }
    function Save-AutoBackup {}
    function New-Worktree { $script:Worktree=$script:Root }
    function Merge-AutoCandidate($sha) { $script:merged='f'+$sha.Substring(1) }
    function Run-LocalCI { $script:ciCount++ }
    function Assert-Html {}
    function Install-Html($path,$sha) { Equal $sha $script:remote; $script:installedCount++ }
    Invoke-AutoQueue
    Equal $script:ciCount 2
    Equal $script:installedCount 2
}
Write-Host "CI-06 OFFLINE: $script:Pass passed, $script:Fail failed"
if ($script:Fail -ne 0) { exit 1 }
exit 0
