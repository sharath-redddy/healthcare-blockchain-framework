# Run from a clean copy of the enhancement branch. No MetaMask or personal keys.
param([ValidateSet('prepare','run','recover')][string]$Step = 'prepare')
$ErrorActionPreference = 'Stop'
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw "Windows DPAPI is required." }
$dir = Join-Path $env:LOCALAPPDATA 'HealthcareSyntheticPhase9'
New-Item -ItemType Directory -Path $dir -Force | Out-Null
$key = Join-Path $dir 'test-only.dpapi'
if (!(Test-Path $key)) {
    if ($Step -ne 'prepare' -or (Test-Path (Join-Path $dir 'journal.json'))) { throw 'Original Windows test state required.' }
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    $protected = ConvertTo-SecureString ([Convert]::ToBase64String($bytes)) -AsPlainText -Force
    [IO.File]::WriteAllText($key, ($protected | ConvertFrom-SecureString))
}
$secret = ConvertTo-SecureString ([IO.File]::ReadAllText($key))
$code = ''
if ($Step -eq 'run') {
    Write-Host 'Four fictional accounts, two encrypted synthetic uploads and public testnet transactions.'
    Write-Host 'Only free Arbitrum Sepolia ETH. Never send real ETH. No MetaMask connection.'
    if ((Read-Host 'Type TESTNET to authorize this test') -cne 'TESTNET') { return }
    $code = [Net.NetworkCredential]::new('', (Read-Host 'Render REGISTRATION_CODE (hidden)' -AsSecureString)).Password
}
try {
    $payload = @{seed=[Net.NetworkCredential]::new('', $secret).Password;invite=$code} | ConvertTo-Json -Compress
    $payload | node (Join-Path $PSScriptRoot 'phase9.cjs') $Step $dir
    if ($LASTEXITCODE -ne 0) { throw 'Stopped. Keep the original test folder and journal.' }
} finally { $payload = $null; $code = $null; $secret.Dispose() }
