param(
    [Parameter(Mandatory=$true)][string] $ArchivePath,
    [switch] $RestoreIsolated
)
$ErrorActionPreference='Stop'
if (-not [IO.Path]::IsPathRooted($ArchivePath) -or -not (Test-Path -LiteralPath $ArchivePath -PathType Leaf)) { throw 'Informe o caminho absoluto do arquivo preservado.' }
if ([Environment]::GetEnvironmentVariable('CD_MIGRATION_ARCHIVE_PASSWORD','Process')) { throw 'Remova CD_MIGRATION_ARCHIVE_PASSWORD do processo antes de continuar.' }
$node=Join-Path $env:LOCALAPPDATA 'Codex\tools\node-v24.24.0-win-x64\node.exe'
if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Node local não encontrado.' }
$secure=$null; $pointer=[IntPtr]::Zero
try {
    $secure=Read-Host 'Senha da captura local (entrada oculta)' -AsSecureString
    if ($secure.Length -lt 24) { throw 'Senha curta.' }
    $pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_ARCHIVE_PASSWORD',[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer),'Process')
    & $node (Join-Path $PSScriptRoot 'cd-migration-audit.mjs') $ArchivePath
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível autenticar e auditar o arquivo; preserve-o.' }
    if ($RestoreIsolated) {
        $redisBinary=(Get-Command redis-server.exe -ErrorAction Stop).Source
        & $node (Join-Path $PSScriptRoot 'cd-migration-restore-isolated.mjs') $ArchivePath $redisBinary
        if ($LASTEXITCODE -ne 0) { throw 'A restauração isolada falhou; preserve o arquivo.' }
    }
} finally {
    [Environment]::SetEnvironmentVariable('CD_MIGRATION_ARCHIVE_PASSWORD',$null,'Process')
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    if ($null -ne $secure) { $secure.Dispose() }
}
