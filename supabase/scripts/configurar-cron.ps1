# Gera um segredo novo para o cron e grava nos dois lugares que precisam dele:
#   - segredo CRON_SECRET das Edge Functions (dispatch-jobs, push-receipts);
#   - Vault do banco (ponto_cron_secret), lido pelos crons da migration 006.
# Grava também ponto_project_url no Vault.
# O segredo não é mostrado na tela. Rodar de novo troca o segredo nos dois.
#
# Uso (na raiz do repositório, com `npx supabase login` feito):
#   powershell -File supabase\scripts\configurar-cron.ps1 -ProjectRef <ref>

param([Parameter(Mandatory = $true)][string]$ProjectRef)

if ($ProjectRef -notmatch '^[a-z0-9]{20}$') {
  Write-Host 'Project ref inválido (são 20 letras minúsculas e números).' -ForegroundColor Red
  exit 1
}

$repo = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$segredo = -join ($bytes | ForEach-Object { $_.ToString('x2') })
$url = "https://$ProjectRef.supabase.co"
$arquivoSql = Join-Path $env:TEMP "ponto-cron-$([guid]::NewGuid()).sql"
$arquivoEnv = Join-Path $env:TEMP "ponto-cron-$([guid]::NewGuid()).env"

Push-Location $repo
try {
  Write-Host '== Segredo CRON_SECRET nas Edge Functions' -ForegroundColor Cyan
  # Por arquivo, para o segredo não aparecer na linha de comando
  [IO.File]::WriteAllText($arquivoEnv, "CRON_SECRET=$segredo`n")
  npx supabase secrets set --env-file $arquivoEnv --remote=$ProjectRef --yes 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Falhou: supabase secrets set' }

  Write-Host '== Segredos no Vault' -ForegroundColor Cyan
  @"
do `$`$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'ponto_cron_secret';
  if v_id is null then perform vault.create_secret('$segredo', 'ponto_cron_secret', 'Ponto: segredo do cron');
  else perform vault.update_secret(v_id, '$segredo'); end if;

  select id into v_id from vault.secrets where name = 'ponto_project_url';
  if v_id is null then perform vault.create_secret('$url', 'ponto_project_url', 'Ponto: URL do projeto');
  else perform vault.update_secret(v_id, '$url'); end if;
end `$`$;
"@ | Set-Content -Path $arquivoSql -Encoding utf8

  npx supabase db query --remote=$ProjectRef --yes --file $arquivoSql 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Falhou: gravar no Vault' }

  Write-Host 'Pronto: CRON_SECRET e Vault com o mesmo segredo.' -ForegroundColor Green
}
catch {
  Write-Host $_ -ForegroundColor Red
  exit 1
}
finally {
  if (Test-Path $arquivoSql) { Remove-Item $arquivoSql -Force }
  if (Test-Path $arquivoEnv) { Remove-Item $arquivoEnv -Force }
  Pop-Location
}
