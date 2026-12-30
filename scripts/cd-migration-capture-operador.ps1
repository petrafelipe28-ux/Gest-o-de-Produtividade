param(
    [Parameter(Mandatory=$true)][string] $OutputPath,
    [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{40}$')][string] $ExpectedCommit,
    [switch] $VerifiedAllWritersPaused
)
$ErrorActionPreference = 'Stop'
if (-not $VerifiedAllWritersPaused) { throw 'Comprove a pausa de todos os escritores e integrações antes de executar.' }
if (-not [IO.Path]::IsPathRooted($OutputPath)) { throw 'Informe caminho absoluto para um arquivo novo protegido.' }
if (Test-Path -LiteralPath $OutputPath) { throw 'O arquivo já existe; nenhum arquivo será substituído.' }
$node = Join-Path $env:LOCALAPPDATA 'Codex\tools\node-v24.24.0-win-x64\node.exe'
if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Node local não encontrado.' }
$redisBinary=(Get-Command redis-server.exe -ErrorAction Stop).Source
$names=@('CD_MIGRATION_PAUSED','CD_MIGRATION_REST_URL','CD_MIGRATION_READ_ONLY_TOKEN','CD_MIGRATION_ARCHIVE_PASSWORD','CD_MIGRATION_EXPECTED_COMMIT','CD_MIGRATION_ARCHIVE_OUTPUT')
foreach ($name in $names) { if ([Environment]::GetEnvironmentVariable($name,'Process')) { throw "Remova a variável de processo $name antes de continuar." } }
$tokenSecure=$null; $passwordSecure=$null; $tokenPointer=[IntPtr]::Zero; $passwordPointer=[IntPtr]::Zero; $locationPushed=$false
try {
    Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot); $locationPushed=$true
    $tokenSecure=Read-Host 'Token Redis REST somente leitura (entrada oculta)' -AsSecureString
    $passwordSecure=Read-Host 'Nova senha exclusiva para este backup (entrada oculta, mínimo 24 caracteres)' -AsSecureString
    if ($tokenSecure.Length -lt 1 -or $passwordSecure.Length -lt 24) { throw 'Credencial ausente ou senha curta.' }
    $tokenPointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($tokenSecure)
    $passwordPointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($passwordSecure)
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_READ_ONLY_TOKEN',[Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer),'Process')
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_ARCHIVE_PASSWORD',[Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer),'Process')
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_PAUSED','yes','Process')
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_REST_URL','https://sensible-drake-283529.upstash.io','Process')
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_EXPECTED_COMMIT',$ExpectedCommit,'Process')
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_ARCHIVE_OUTPUT',$OutputPath,'Process')
    & $node (Join-Path $PSScriptRoot 'cd-migration-window-runner.mjs') $OutputPath $redisBinary
    if ($LASTEXITCODE -ne 0) { throw 'Janela interrompida; preserve qualquer arquivo criado e investigue antes de repetir.' }
} finally {
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name,$null,'Process') }
    if ($tokenPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
    if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
    if ($null -ne $tokenSecure) { $tokenSecure.Dispose() }
    if ($null -ne $passwordSecure) { $passwordSecure.Dispose() }
    if ($locationPushed) { Pop-Location }
}
