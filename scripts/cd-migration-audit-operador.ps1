param([switch] $SelfTest)
$ErrorActionPreference = 'Stop'
$node = Join-Path $env:LOCALAPPDATA 'Codex\tools\node-v24.24.0-win-x64\node.exe'
$audit = Join-Path $PSScriptRoot 'cd-migration-cli-readonly.cjs'
if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Node local não encontrado.' }
if (-not (Test-Path -LiteralPath $audit -PathType Leaf)) { throw 'Auditoria local não encontrada.' }
if ([Environment]::GetEnvironmentVariable('CD_MIGRATION_ARCHIVE_PASSWORD', 'Process')) { throw 'Remova CD_MIGRATION_ARCHIVE_PASSWORD do processo antes de continuar.' }
$secure = $null
$pointer = [IntPtr]::Zero
$locationPushed = $false
try {
    Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
    $locationPushed = $true
    if ($SelfTest) {
        $synthetic = [string]::Concat([char[]]@(65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,32,36,37,193,937,55357,56594,32,32))
        $secure = ConvertTo-SecureString -String $synthetic -AsPlainText -Force
        $synthetic = $null
    } else {
        $secure = Read-Host 'Senha do arquivo operacional (entrada oculta)' -AsSecureString
    }
    if ($secure.Length -lt 24) { throw 'A senha do arquivo precisa ter pelo menos 24 caracteres.' }
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_ARCHIVE_PASSWORD', $plain, 'Process')
    $plain = $null
    if ($SelfTest) {
        & $node (Join-Path $PSScriptRoot 'cd-migration-password-transport-selftest.cjs')
    } else {
        & $node $audit '--decrypt-archive'
    }
    if ($LASTEXITCODE -ne 0) { throw 'A auditoria não foi concluída; verifique a mensagem acima.' }
} finally {
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_ARCHIVE_PASSWORD', $null, 'Process')
    $plain = $null
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    if ($null -ne $secure) { $secure.Dispose() }
    if ($locationPushed) { Pop-Location }
}
