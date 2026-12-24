<#
  XCLIPS installer for Windows (PowerShell)
  Usage:  irm https://raw.githubusercontent.com/Taidoe/XCLIPS/main/scripts/install.ps1 | iex
          powershell -ExecutionPolicy Bypass -File install.ps1 [-Launch] [-Dir <folder>]
  Downloads the latest XCLIPS release and extracts it to %USERPROFILE%\XCLIPS (safe to re-run to update).
#>
param(
  [switch]$Launch,
  [string]$Dir = (Join-Path $env:USERPROFILE 'XCLIPS')
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Repo = 'Taidoe/XCLIPS'

Write-Host 'XCLIPS installer'
Write-Host "  Install folder: $Dir"

# 1. Find the extension zip on the latest GitHub release (fall back to the main branch zip).
$url = $null
try {
  $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ 'User-Agent' = 'XCLIPS-installer' }
  $asset = $rel.assets | Where-Object { $_.name -like '*.zip' } | Select-Object -First 1
  if ($asset) { $url = $asset.browser_download_url }
} catch { }
if (-not $url) { $url = "https://github.com/$Repo/archive/refs/heads/main.zip" }
Write-Host "  Downloading: $url"

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("xclips-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  $zip = Join-Path $tmp 'xclips.zip'
  Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
  $x = Join-Path $tmp 'x'
  Expand-Archive -Path $zip -DestinationPath $x -Force

  # The zip may hold the files at its root or inside one folder.
  $manifest = Get-ChildItem -Path $x -Filter manifest.json -Recurse -Depth 3 | Select-Object -First 1
  if (-not $manifest) { throw 'Downloaded archive does not contain manifest.json' }
  $src = $manifest.Directory.FullName

  # 2. Install / update (replace old extension files, keep the folder).
  New-Item -ItemType Directory -Path $Dir -Force | Out-Null
  foreach ($sub in 'src', 'icons') {
    $p = Join-Path $Dir $sub
    if (Test-Path $p) { Remove-Item -Path $p -Recurse -Force }
  }
  Copy-Item -Path (Join-Path $src '*') -Destination $Dir -Recurse -Force
  $m = Get-Content (Join-Path $Dir 'manifest.json') -Raw | ConvertFrom-Json
  $ver = if ($m.version_name) { $m.version_name } else { $m.version }
  Write-Host "  Installed XCLIPS $ver"
} finally {
  Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

# 3. Copy the folder path to the clipboard.
try { Set-Clipboard -Value $Dir; Write-Host '  Folder path copied to clipboard' } catch { }

# 4. Detect an installed Chromium browser.
$candidates = @(
  @{ Name = 'Google Chrome';  Exe = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" },
  @{ Name = 'Google Chrome';  Exe = "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe" },
  @{ Name = 'Google Chrome';  Exe = "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe" },
  @{ Name = 'Comet';          Exe = "$env:LOCALAPPDATA\Perplexity\Comet\Application\comet.exe" },
  @{ Name = 'Comet';          Exe = "$env:ProgramFiles\Perplexity\Comet\Application\comet.exe" },
  @{ Name = 'Microsoft Edge'; Exe = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe" },
  @{ Name = 'Microsoft Edge'; Exe = "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe" },
  @{ Name = 'Brave';          Exe = "$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe" },
  @{ Name = 'Brave';          Exe = "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\Application\brave.exe" },
  @{ Name = 'Vivaldi';        Exe = "$env:LOCALAPPDATA\Vivaldi\Application\vivaldi.exe" },
  @{ Name = 'Chromium';       Exe = "$env:LOCALAPPDATA\Chromium\Application\chrome.exe" }
)
$browser = $candidates | Where-Object { $_.Exe -and (Test-Path $_.Exe) } | Select-Object -First 1

if ($Launch -and $browser) {
  Write-Host "  Launching $($browser.Name) with XCLIPS loaded..."
  Start-Process -FilePath $browser.Exe -ArgumentList "--load-extension=`"$Dir`"", 'https://x.com'
  Write-Host '  Note: recent Google Chrome versions ignore --load-extension; if XCLIPS does not appear, use the steps below.'
} elseif ($browser) {
  try { Start-Process -FilePath $browser.Exe -ArgumentList 'chrome://extensions' } catch { }
}

Write-Host ''
Write-Host 'Next steps (once per browser):'
if ($browser) { Write-Host "  1. Open chrome://extensions in $($browser.Name)" } else { Write-Host '  1. Open chrome://extensions in your browser' }
Write-Host '  2. Turn on Developer mode (top right)'
Write-Host "  3. Click 'Load unpacked' and choose: $Dir"
Write-Host '  4. Open https://x.com and click the XCLIPS icon on any post with a video'
