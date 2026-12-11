# Roda as migrations e os testes num Postgres 17 descartável (Docker).
# Uso:  powershell -File supabase\tests-local\rodar.ps1
# Requer o Docker Desktop rodando. Apaga o container no final.

# Sem 'Stop': no PowerShell 5.1, stderr de programas externos viraria erro fatal.
# As falhas são detectadas pelo código de saída ($LASTEXITCODE).
$testes     = $PSScriptRoot
$migrations = Join-Path (Split-Path $PSScriptRoot -Parent) 'migrations'
$container  = 'ponto-pgtest'
$falhou     = $false

docker info --format '{{.ServerVersion}}' 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Host 'O Docker não está rodando. Abra o Docker Desktop e tente de novo.' -ForegroundColor Red
  exit 1
}

function Start-Banco {
  docker rm -f $container 2>$null | Out-Null
  docker run -d --name $container -e POSTGRES_PASSWORD=x `
    -v "${testes}:/t:ro" -v "${migrations}:/m:ro" postgres:17 | Out-Null
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep 2
    # Por TCP: o servidor temporário da inicialização da imagem só escuta no socket
    docker exec $container psql -h 127.0.0.1 -U postgres -q -c 'select 1' 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { break }
  }
  docker exec $container psql -U postgres -q -c 'create database t' | Out-Null
}

function Invoke-Arquivo([string]$arquivo) {
  $saida = docker exec $container psql -U postgres -d t -v ON_ERROR_STOP=1 -q -1 -f $arquivo 2>&1
  if ($LASTEXITCODE -ne 0) {
    $saida | Select-String 'ERROR|CONTEXT' | ForEach-Object { Write-Host $_ -ForegroundColor Red }
    throw "Falhou: $arquivo"
  }
}

$arquivosMigration = Get-ChildItem $migrations -Filter '*.sql' | Sort-Object Name | ForEach-Object { "/m/$($_.Name)" }

try {
  # 1) Banco novo: migrations + testes de comportamento
  Write-Host '== Banco novo: migrations e testes' -ForegroundColor Cyan
  Start-Banco
  Invoke-Arquivo '/t/00_stub_supabase.sql'
  foreach ($m in $arquivosMigration) { Invoke-Arquivo $m }
  $saida = docker exec $container psql -U postgres -d t -q -f /t/10_testes.sql 2>&1
  $codigo = $LASTEXITCODE
  $ok = ($saida | Select-String 'NOTICE:  OK').Count
  $saida | Select-String 'ERROR|CONTEXT|esperava|FALHOU' | ForEach-Object { Write-Host $_ -ForegroundColor Red }
  if ($codigo -ne 0) { $falhou = $true; Write-Host "Testes FALHARAM ($ok verificações passaram antes do erro)" -ForegroundColor Red }
  else { Write-Host "$ok verificações OK" -ForegroundColor Green }

  # 2) Banco com dados da 001/002: confere a conversão feita pela 003
  Write-Host '== Dados antigos: conversão pela 003' -ForegroundColor Cyan
  Start-Banco
  Invoke-Arquivo '/t/00_stub_supabase.sql'
  $antes  = $arquivosMigration | Where-Object { $_ -lt '/m/003' }
  $depois = $arquivosMigration | Where-Object { $_ -ge '/m/003' }
  foreach ($m in $antes)  { Invoke-Arquivo $m }
  Invoke-Arquivo '/t/05_dados_antigos.sql'
  foreach ($m in $depois) { Invoke-Arquivo $m }
  docker exec $container psql -U postgres -d t -c @"
select e.title, e.status, e.cancelled_at is not null as cancelado, e.finished_at is not null as encerrado,
       e.ends_at - e.starts_at as duracao, length(e.invite_code) as codigo,
       p.rsvp, p.readiness, p.joined_via, p.distance_km,
       (select string_agg(kind || ':' || state, ',' order by kind) from event_jobs j where j.event_id = e.id) as jobs
  from events e left join event_participants p on p.event_id = e.id
 order by e.title, p.joined_via
"@
}
catch {
  $falhou = $true
  Write-Host $_ -ForegroundColor Red
}
finally {
  docker rm -f $container 2>$null | Out-Null
}

if ($falhou) { exit 1 }
