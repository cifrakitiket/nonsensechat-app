param(
  [string]$Version = "",
  [string]$Notes = "Обновление NonsenseChat Desktop",
  [string]$AsarUrl = "",
  [string]$ZipUrl = ""
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$ed = Join-Path $root "electron-desktop"
$pkgPath = Join-Path $ed "package.json"
$pkg = Get-Content $pkgPath -Raw | ConvertFrom-Json

if ($Version) {
  $pkg.version = $Version
  ($pkg | ConvertTo-Json -Depth 10) | Set-Content -Path $pkgPath -Encoding UTF8
} else {
  $Version = $pkg.version
}

Write-Output "Building NonsenseChat Desktop v$Version..."
Push-Location (Join-Path $root "desktop-react")
D:\NodeJs\npm.cmd run build
if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
Pop-Location

$stg = Join-Path $ed "staging"
if (Test-Path $stg) { Remove-Item -Recurse -Force $stg }
New-Item -ItemType Directory -Path $stg | Out-Null
Copy-Item -Force (Join-Path $ed "main.js"), (Join-Path $ed "preload.js"), (Join-Path $ed "toast-preload.js"), (Join-Path $ed "updater.js"), $pkgPath $stg
Copy-Item -Recurse -Force (Join-Path $ed "public") (Join-Path $stg "public")
Copy-Item -Recurse -Force (Join-Path $ed "server") (Join-Path $stg "server")
Remove-Item -Force (Join-Path $stg "public\*.apk"), (Join-Path $stg "public\*.zip") -ErrorAction SilentlyContinue

$relDir = Join-Path $ed "dist\release"
if (-not (Test-Path $relDir)) { New-Item -ItemType Directory -Path $relDir | Out-Null }

$asarOut = Join-Path $relDir "NonsenseChat-$Version.asar"
$asarBin = Join-Path $ed "node_modules\.bin\asar.cmd"
& $asarBin pack $stg $asarOut
Remove-Item -Recurse -Force $stg

$asarHash = (Get-FileHash -Path $asarOut -Algorithm SHA256).Hash.ToLower()
$asarSize = (Get-Item $asarOut).Length

$zipOut = Join-Path $relDir "NonsenseChat-$Version-win32-x64.zip"
$distWin = Join-Path $ed "dist\Nonsense Chat-win32-x64"
$zipHash = ""
if (Test-Path $distWin) {
  Copy-Item -Force $asarOut (Join-Path $distWin "resources\app.asar") -ErrorAction SilentlyContinue
  if (Test-Path $zipOut) { Remove-Item -Force $zipOut }
  Compress-Archive -Path "$distWin\*" -DestinationPath $zipOut -CompressionLevel Optimal
  $zipHash = (Get-FileHash -Path $zipOut -Algorithm SHA256).Hash.ToLower()
}

$manifest = [ordered]@{
  version = $Version
  asarUrl = if ($AsarUrl) { $AsarUrl } else { "https://github.com/cifrakitiket/nonsensechat-app/releases/download/v$Version/NonsenseChat-$Version.asar" }
  asarSha256 = $asarHash
  zipUrl = if ($ZipUrl) { $ZipUrl } else { "https://github.com/cifrakitiket/nonsensechat-app/releases/download/v$Version/NonsenseChat-$Version-win32-x64.zip" }
  zipSha256 = $zipHash
  fileSize = $asarSize
  notes = $Notes
  publishedAt = (Get-Date).ToUniversalTime().ToString("o")
}

$manifestJson = $manifest | ConvertTo-Json -Depth 4
$manifestJson | Set-Content -Path (Join-Path $relDir "desktop-version.json") -Encoding UTF8
$manifestJson | Set-Content -Path (Join-Path $root "public\desktop-version.json") -Encoding UTF8

Write-Output "Release artifacts ready in ${relDir}:"
Write-Output "  ASAR: $asarOut ($asarSize bytes, sha256=$asarHash)"
if ($zipHash) { Write-Output "  ZIP:  $zipOut (sha256=$zipHash)" }
Write-Output "  JSON: public\desktop-version.json"
