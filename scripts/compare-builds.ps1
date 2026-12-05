[CmdletBinding()]
param(
    [string]$BaselineDir = '',
    [string]$LeanDir = '',
    [switch]$IncludeOutDirSize,
    [string]$OutMarkdown = ''
)

$ErrorActionPreference = 'Stop'

$ScriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$RepoRoot = Split-Path -Parent $ScriptRoot
if (-not $BaselineDir) { $BaselineDir = Join-Path $RepoRoot 'src\out\Baseline' }
if (-not $LeanDir) { $LeanDir = Join-Path $RepoRoot 'src\out\Lean' }

$KeyFiles = @(
    'mini_installer.exe',
    'chrome.exe',
    'chrome.dll',
    'chrome_elf.dll',
    'resources.pak',
    'echo_shell.exe',
    'echo_shell.pak',
    'icudtl.dat',
    'v8_context_snapshot.bin',
    'vk_swiftshader.dll',
    'd3dcompiler_47.dll'
)

function Get-FileBytes([string]$Path) {
    if (Test-Path -LiteralPath $Path -PathType Leaf) {
        return (Get-Item -LiteralPath $Path).Length
    }
    return $null
}

function Format-MB($Bytes) {
    if ($null -eq $Bytes) { return 'N/A' }
    return ('{0:N2} MB' -f ($Bytes / 1MB))
}

function Format-Delta($BaseBytes, $LeanBytes) {
    if ($null -eq $BaseBytes -or $null -eq $LeanBytes) { return 'N/A' }
    $diff = $LeanBytes - $BaseBytes
    $pct = if ($BaseBytes -gt 0) { ($diff / $BaseBytes) * 100.0 } else { 0.0 }
    $sign = if ($diff -gt 0) { '+' } else { '' }
    return ('{0}{1:N2} MB ({0}{2:N2}%)' -f $sign, ($diff / 1MB), $pct)
}

function Get-DirBytes([string]$Dir) {
    if (!(Test-Path -LiteralPath $Dir -PathType Container)) { return $null }
    $sum = (Get-ChildItem -LiteralPath $Dir -Recurse -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
    if ($null -eq $sum) { return 0L }
    return [int64]$sum
}

Write-Host "Baseline : $BaselineDir"
Write-Host "Lean     : $LeanDir"
Write-Host ""

$rows = foreach ($name in $KeyFiles) {
    $b = Get-FileBytes (Join-Path $BaselineDir $name)
    $l = Get-FileBytes (Join-Path $LeanDir $name)
    [PSCustomObject]@{
        Artifact = $name
        Baseline = Format-MB $b
        Lean     = Format-MB $l
        Delta    = Format-Delta $b $l
    }
}

if ($IncludeOutDirSize) {
    $bDir = Get-DirBytes $BaselineDir
    $lDir = Get-DirBytes $LeanDir
    $rows += [PSCustomObject]@{
        Artifact = '[Total out/ dir]'
        Baseline = Format-MB $bDir
        Lean     = Format-MB $lDir
        Delta    = Format-Delta $bDir $lDir
    }
}

$rows | Format-Table Artifact, Baseline, Lean, Delta -AutoSize

if ($OutMarkdown) {
    $md = New-Object System.Collections.Generic.List[string]
    $md.Add('# Build Size Comparison')
    $md.Add('')
    $md.Add('| Artifact | Baseline | Lean | Delta |')
    $md.Add('|---|---:|---:|---:|')
    foreach ($r in $rows) {
        $md.Add(('| `{0}` | {1} | {2} | {3} |' -f $r.Artifact, $r.Baseline, $r.Lean, $r.Delta))
    }
    Set-Content -LiteralPath $OutMarkdown -Value $md -Encoding UTF8
    Write-Host "[DONE] Markdown report written to: $OutMarkdown"
}
