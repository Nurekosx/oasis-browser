[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

Write-Output "=== 1. Download official Russian Trusted CA certificates ==="
$certDir = Join-Path $projectRoot 'resources\certs'
New-Item -ItemType Directory -Force -Path $certDir | Out-Null

$certs = @(
  @{
    Url  = 'https://gu-st.ru/content/lending/russian_trusted_root_ca_pem.crt'
    Path = Join-Path $certDir 'Russian_Trusted_Root_CA.pem'
  },
  @{
    Url  = 'https://gu-st.ru/content/lending/russian_trusted_sub_ca_pem.crt'
    Path = Join-Path $certDir 'Russian_Trusted_Sub_CA.pem'
  }
)

foreach ($c in $certs) {
  Write-Output "Downloading $($c.Url) -> $($c.Path)"
  Invoke-WebRequest -Uri $c.Url -OutFile $c.Path -UseBasicParsing -TimeoutSec 20
}

Write-Output "=== 2. Verify PEM certificates via Node crypto.X509Certificate ==="
node -e "
const fs = require('node:fs');
const crypto = require('node:crypto');
const files = [
  'resources/certs/Russian_Trusted_Root_CA.pem',
  'resources/certs/Russian_Trusted_Sub_CA.pem',
];
for (const f of files) {
  const pem = fs.readFileSync(f, 'utf8');
  const cert = new crypto.X509Certificate(pem);
  if (!cert.ca) {
    throw new Error(f + ' is not a CA certificate');
  }
  console.log('OK', f);
  console.log('  subject:', cert.subject.replace(/\n/g, ', '));
  console.log('  validTo:', cert.validTo);
  console.log('  fingerprint256:', cert.fingerprint256);
}
"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Output "=== 3. Install npm dependencies ==="
npm install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Output "=== 4. Ensure Electron binary exists ==="
$electronExe = Join-Path $projectRoot 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $electronExe)) {
  Write-Output "electron.exe missing, running node_modules\electron\install.js..."
  node (Join-Path $projectRoot 'node_modules\electron\install.js')
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
if (-not (Test-Path $electronExe)) {
  throw "electron.exe was not found after installation: $electronExe"
}
Write-Output "OK electron.exe found: $electronExe ($((Get-Item $electronExe).Length) bytes)"

Write-Output "=== 5. Run typecheck ==="
npm run typecheck
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Output "=== 6. Run unit tests ==="
npm test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Output "ALL_READY_FOR_TOMORROW"
