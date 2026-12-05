param(
  [string]$OutDir = "",
  [string]$DistDir = ""
)

$ErrorActionPreference = "Stop"

$ScriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$RepoRoot = Split-Path -Parent $ScriptRoot
if (-not $OutDir) { $OutDir = Join-Path $RepoRoot "src\out\Lean" }
if (-not $DistDir) { $DistDir = Join-Path $RepoRoot "dist\echo-runtime" }

if (Test-Path $DistDir) {
  Remove-Item -Recurse -Force $DistDir
}
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null

$files = @(
  "echo_shell.exe",
  "echo_shell.pak",
  "icudtl.dat",
  "v8_context_snapshot.bin",
  "libEGL.dll",
  "libGLESv2.dll",
  "d3dcompiler_47.dll",
  "vk_swiftshader.dll",
  "vk_swiftshader_icd.json",
  "vulkan-1.dll"
)

$copied = @()
foreach ($f in $files) {
  $src = Join-Path $OutDir $f
  if (Test-Path $src) {
    Copy-Item $src (Join-Path $DistDir $f) -Force
    $item = Get-Item (Join-Path $DistDir $f)
    $copied += [PSCustomObject]@{
      File   = $f
      SizeMB = [Math]::Round($item.Length / 1MB, 2)
      Bytes  = $item.Length
    }
  }
}

$totalBytes = ($copied | Measure-Object -Property Bytes -Sum).Sum
$copied | Format-Table -AutoSize
Write-Output ("Uncompressed runtime total: {0:N2} MB" -f ($totalBytes / 1MB))

$lzmaDir = Join-Path $RepoRoot "src\third_party\lzma_sdk"
$sevenZObj = if (Test-Path $lzmaDir) {
  Get-ChildItem -Path $lzmaDir -Filter "7z*.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
} else { $null }
$sevenZ = if ($sevenZObj) { $sevenZObj.FullName } else { (Get-Command 7z -ErrorAction SilentlyContinue).Source }

$distParent = Split-Path -Parent $DistDir
if ($sevenZ -and (Test-Path $sevenZ)) {
  $archive7z = Join-Path $distParent "echo-runtime-win-x64.7z"
  if (Test-Path $archive7z) { Remove-Item -Force $archive7z }
  & $sevenZ a -t7z -mx=9 -myx=9 -ms=on $archive7z "$DistDir\*" | Out-Null
  $zItem = Get-Item $archive7z
  Write-Output ("Compressed 7z archive    : {0:N2} MB ({1})" -f ($zItem.Length / 1MB), $archive7z)
} else {
  $archiveZip = Join-Path $distParent "echo-runtime-win-x64.zip"
  if (Test-Path $archiveZip) { Remove-Item -Force $archiveZip }
  Compress-Archive -Path "$DistDir\*" -DestinationPath $archiveZip -CompressionLevel Optimal
  $zItem = Get-Item $archiveZip
  Write-Output ("Compressed zip archive   : {0:N2} MB ({1})" -f ($zItem.Length / 1MB), $archiveZip)
}
