$ErrorActionPreference='Stop'
if ([Environment]::GetEnvironmentVariable('CD_MIGRATION_READ_ONLY_TOKEN','Process')) { throw 'Remova CD_MIGRATION_READ_ONLY_TOKEN do processo antes de continuar.' }
$node=Join-Path $env:LOCALAPPDATA 'Codex\tools\node-v24.24.0-win-x64\node.exe'
if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Node local não encontrado.' }
$secure=$null; $pointer=[IntPtr]::Zero
try {
    $secure=Read-Host 'Token Redis REST destinado à captura (entrada oculta)' -AsSecureString
    if ($secure.Length -lt 1) { throw 'Token ausente.' }
    $pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $plain=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    if ([string]::IsNullOrWhiteSpace($plain) -or $plain.Trim() -match '^\*+$') { throw 'Entrada vazia ou composta somente por asteriscos; não houve conexão.' }
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_READ_ONLY_TOKEN',$plain,'Process')
    $plain=$null
    & $node (Join-Path $PSScriptRoot 'cd-migration-token-preflight.cjs')
    if ($LASTEXITCODE -ne 0) { throw 'Teste de leitura incompleto; não iniciar a captura.' }
} finally {
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_READ_ONLY_TOKEN',$null,'Process')
    $plain=$null
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    if ($null -ne $secure) { $secure.Dispose() }
}
