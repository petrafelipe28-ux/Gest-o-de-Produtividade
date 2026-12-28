param([Parameter(Mandatory=$true)][string]$ArchivePath)
$ErrorActionPreference='Stop'
$expected='b2e9ea15f579073165cac5b89d9f1d38b1cc7c70e3acc645e1b49371a8dff723'
if (-not [IO.Path]::IsPathRooted($ArchivePath) -or -not (Test-Path -LiteralPath $ArchivePath -PathType Leaf)) { throw 'Informe o caminho absoluto do backup cifrado.' }
if ((Get-FileHash -LiteralPath $ArchivePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) { throw 'SHA-256 não corresponde ao backup informado; nenhuma decifragem foi tentada.' }
if ([Environment]::GetEnvironmentVariable('CD_MIGRATION_ARCHIVE_PASSWORD','Process') -or [Environment]::GetEnvironmentVariable('CD_MIGRATION_EXPECTED_ARCHIVE_SHA256','Process')) { throw 'Remova as variáveis de processo de senha e checksum antes de continuar.' }
$node=Join-Path $env:LOCALAPPDATA 'Codex\tools\node-v24.24.0-win-x64\node.exe'
if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Node local não encontrado.' }
$secure=$null; $pointer=[IntPtr]::Zero
try {
 $secure=Read-Host 'Senha do backup cifrado (entrada oculta)' -AsSecureString
 if ($secure.Length -lt 24) { throw 'Senha curta.' }
 $pointer=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
 [Environment]::SetEnvironmentVariable('CD_MIGRATION_ARCHIVE_PASSWORD',[Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer),'Process')
 [Environment]::SetEnvironmentVariable('CD_MIGRATION_EXPECTED_ARCHIVE_SHA256',$expected,'Process')
 & $node (Join-Path $PSScriptRoot 'cd-migration-audit.mjs') $ArchivePath
 if ($LASTEXITCODE -ne 0) { throw 'A auditoria não foi concluída; preserve o arquivo.' }
} finally {
 [Environment]::SetEnvironmentVariable('CD_MIGRATION_ARCHIVE_PASSWORD',$null,'Process')
 [Environment]::SetEnvironmentVariable('CD_MIGRATION_EXPECTED_ARCHIVE_SHA256',$null,'Process')
 if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
 if ($null -ne $secure) { $secure.Dispose() }
}
