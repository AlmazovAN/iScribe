# MEM-01. Windows PowerShell 5.1 / PowerShell 7 on Windows.
# No admin, network access, browser automation, process command lines or audio.
[CmdletBinding()]
param(
 [string]$OutputPath = (Join-Path (Get-Location) ('iscribe_memory_system_' + [DateTime]::UtcNow.ToString('yyyyMMdd_HHmmss') + '.jsonl')),
 [ValidateRange(1,60)][int]$IntervalSeconds = 1,
 [ValidateRange(0,86400)][int]$DurationSeconds = 0,
 [switch]$IncludeSystemProcesses
)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Windows is required.' }
$path = [IO.Path]::GetFullPath($OutputPath)
if (Test-Path -LiteralPath $path) { throw 'Output file already exists.' }
$browserNames = @('chrome','msedge','opera','opera_gx','brave','vivaldi','firefox','chromium')
function Try-Cim([string]$Class) {
 try { Get-CimInstance -ClassName $Class -ErrorAction Stop } catch { $null }
}
function Sum-Property($Rows,[string]$Property) {
 $sum = [long]0
 $count = 0
 foreach ($row in $Rows) {
  if ($null -eq $row) { continue }
  $value = if ($row -is [Collections.IDictionary]) { $row[$Property] } else { $row.$Property }
  if ($null -ne $value) { $sum += [long]$value; $count++ }
 }
 if ($count -eq 0) { return $null }
 return $sum
}
function Number-OrNull($Value) {
 if ($null -eq $Value) { return $null }
 return [long]$Value
}
$os = Try-Cim 'Win32_OperatingSystem'
$total = if ($null -ne $os.TotalVisibleMemorySize) { [long]$os.TotalVisibleMemorySize * 1024 } else { $null }
$writer = [IO.StreamWriter]::new($path,$false,[Text.UTF8Encoding]::new($false))
$writer.AutoFlush = $true
$clock = [Diagnostics.Stopwatch]::StartNew()
$sequence = 0
Write-Host "MEM-01: $path"
Write-Host 'Start before opening the browser. Stop with Ctrl+C after exporting the application JSON and observing idle memory.'
try {
 while ($DurationSeconds -eq 0 -or $clock.Elapsed.TotalSeconds -lt $DurationSeconds) {
  $started = [DateTimeOffset]::UtcNow
  $sampleStartMs = $clock.ElapsedMilliseconds
  $memory = Try-Cim 'Win32_PerfFormattedData_PerfOS_Memory'
  $page = @(Try-Cim 'Win32_PageFileUsage' | Where-Object { $null -ne $_ })
  $gpu = @(Try-Cim 'Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory' | Where-Object { $null -ne $_ })
  $processes = @(Get-Process -Name $browserNames -ErrorAction SilentlyContinue)
  $pids = @($processes | ForEach-Object { $_.Id })
  $browserGpu = @($gpu | Where-Object { $_.Name -match '^pid_(\d+)_' -and $pids -contains [int]$Matches[1] })
  $available = Number-OrNull $memory.AvailableBytes
  $rows = @($processes | ForEach-Object {
   $p = $_
   $pg = @($browserGpu | Where-Object { $_.Name -match '^pid_(\d+)_' -and [int]$Matches[1] -eq $p.Id })
   try {
    [ordered]@{pid=$p.Id;name=$p.ProcessName;privateBytes=[long]$p.PrivateMemorySize64;workingSetBytes=[long]$p.WorkingSet64;gpuDedicatedBytes=(Sum-Property $pg 'DedicatedUsage');gpuSharedBytes=(Sum-Property $pg 'SharedUsage');gpuCommittedBytes=(Sum-Property $pg 'TotalCommitted')}
   } catch { } # Process may exit between enumeration and measurement.
  })
  $pageUsed = Sum-Property $page 'CurrentUsage'
  $sample = [ordered]@{
   schema='iscribe.memory.system.v1';sequence=$sequence;atMs=$started.ToUnixTimeMilliseconds();utc=$started.ToString('o')
   totalVisibleRamBytes=$total;availableRamBytes=$available
   usedRamBytes=$(if ($null -ne $available -and $null -ne $total -and $available -le $total) {$total-$available} else {$null})
   committedBytes=(Number-OrNull $memory.CommittedBytes);commitLimitBytes=(Number-OrNull $memory.CommitLimit)
   pagesInputPerSec=(Number-OrNull $memory.PagesInputPersec)
   pageFileUsedBytes=$(if ($null -ne $pageUsed) {$pageUsed*1048576} else {$null})
   browserProcessCount=$rows.Count;browserPrivateBytes=$(if ($rows.Count) {Sum-Property $rows 'privateBytes'} else {0})
   browserWorkingSetBytes=$(if ($rows.Count) {Sum-Property $rows 'workingSetBytes'} else {0})
   browserGpuDedicatedBytes=(Sum-Property $browserGpu 'DedicatedUsage')
   browserGpuSharedBytes=(Sum-Property $browserGpu 'SharedUsage')
   browserGpuCommittedBytes=(Sum-Property $browserGpu 'TotalCommitted')
   gpuCountersAvailable=($gpu.Count -gt 0);processes=$rows
   collectionMs=($clock.ElapsedMilliseconds-$sampleStartMs)
  }
  if ($IncludeSystemProcesses) {
   # Optional broader audit. No command lines, usernames, paths or window titles.
   $allPerf = @(Try-Cim 'Win32_PerfFormattedData_PerfProc_Process' | Where-Object { $_ -and $_.IDProcess -gt 0 })
   $cores = @(Try-Cim 'Win32_PerfFormattedData_PerfOS_Processor' | Where-Object { $_ })
   $sample['systemAudit'] = [ordered]@{
    processCountersAvailable=($allPerf.Count -gt 0)
    topProcesses=@($allPerf | Sort-Object -Property WorkingSetPrivate -Descending | Select-Object -First 20 | ForEach-Object {
     [ordered]@{pid=[int]$_.IDProcess;name=$_.Name;privateWorkingSetBytes=(Number-OrNull $_.WorkingSetPrivate);privateBytes=(Number-OrNull $_.PrivateBytes)}
    })
    totalProcessPrivateWorkingSetBytes=(Sum-Property $allPerf 'WorkingSetPrivate')
    poolPagedBytes=(Number-OrNull $memory.PoolPagedBytes);poolNonpagedBytes=(Number-OrNull $memory.PoolNonpagedBytes)
    standbyNormalBytes=(Number-OrNull $memory.StandbyCacheNormalPriorityBytes)
    standbyReserveBytes=(Number-OrNull $memory.StandbyCacheReserveBytes)
    standbyCoreBytes=(Number-OrNull $memory.StandbyCacheCoreBytes)
    cpu=@($cores | ForEach-Object { [ordered]@{core=$_.Name;busyPercent=(Number-OrNull $_.PercentProcessorTime)} })
    pageFileAllocatedBytes=$(if ($page.Count -gt 0) { $allocated=Sum-Property $page 'AllocatedBaseSize'; if ($null -ne $allocated) { $allocated*1048576 } else {$null} } else {$null})
   }
   $sample['collectionMs']=$clock.ElapsedMilliseconds-$sampleStartMs
  }
  $writer.WriteLine(($sample | ConvertTo-Json -Depth 8 -Compress))
  $sequence++
  $delay = [Math]::Max(0,($IntervalSeconds*1000)-($clock.ElapsedMilliseconds-$sampleStartMs))
  if ($delay -gt 0) { Start-Sleep -Milliseconds ([int]$delay) }
 }
} finally { $writer.Dispose() }
