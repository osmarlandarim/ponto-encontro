# Gera o APK de teste neste computador (sem a cota do EAS Build) e, com
# -Publicar, envia para o bucket "apk" do Supabase e registra em app_releases,
# para o app avisar quem está na versão antiga (migration 016).
#
# Pré-requisitos (uma vez):
#   - Android Studio instalado (usa o JDK dele e o SDK em %LOCALAPPDATA%\Android\Sdk);
#   - google-services.json nesta pasta (app/);
#   - .env.local com SENTRY_AUTH_TOKEN, SENTRY_ORG e SENTRY_PROJECT (fora do git):
#     com eles os erros no Sentry mostram arquivo e linha. Sem eles o APK sai igual.
#   - credentials.json + credentials/android/keystore.jks baixados da Expo:
#       npx eas-cli@latest credentials -p android
#       -> credentials.json: Upload/Download... -> Download credentials from EAS to credentials.json
#     Ficam fora do git (.gitignore). Sem eles o APK sai com outra assinatura e
#     não instala por cima do app atual (use -SemChave só para testar o build).
#
# Uso (na pasta app/):
#   powershell -File scripts\apk-local.ps1                       # só gera
#   powershell -File scripts\apk-local.ps1 -Publicar -Notas "o que mudou"
#   powershell -File scripts\apk-local.ps1 -Publicar -Obrigatoria -Notas "..."
param(
  [int]$VersionCode = 0,
  [string]$Notas = '',
  [switch]$Publicar,
  [switch]$Obrigatoria,
  [switch]$SemChave
)
$ErrorActionPreference = 'Stop'
$appReal = Split-Path -Parent $PSScriptRoot
$raiz = Split-Path -Parent $appReal

$app = $appReal
Set-Location $app
try {

$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"
if (-not (Test-Path "$env:JAVA_HOME\bin\java.exe")) { throw "JDK do Android Studio não encontrado em $env:JAVA_HOME" }
if (-not (Test-Path 'google-services.json')) { throw 'Falta o google-services.json nesta pasta.' }
if (-not $SemChave -and -not (Test-Path 'credentials.json')) {
  throw 'Falta o credentials.json (chave de assinatura). Veja o topo deste script.'
}

# Sentry: manda o mapa do código junto com o build. O gradle não lê o .env.local.
if (Test-Path '.env.local') {
  foreach ($l in Get-Content '.env.local') {
    if ($l -match '^\s*(SENTRY_[A-Z_]+)\s*=\s*"?([^"]*)"?\s*$') { Set-Item "env:$($Matches[1])" $Matches[2].Trim() }
  }
}
if (-not ($env:SENTRY_AUTH_TOKEN -and $env:SENTRY_ORG -and $env:SENTRY_PROJECT)) {
  Write-Host '== Sem SENTRY_* no .env.local: os erros deste APK vão aparecer sem arquivo e linha.' -ForegroundColor Yellow
  $env:SENTRY_DISABLE_AUTO_UPLOAD = 'true'
}

# Dados públicos do projeto (os mesmos do app)
$config = Get-Content 'src\config.ts' -Raw
$url = [regex]::Match($config, "SUPABASE_URL = '([^']+)'").Groups[1].Value
$chave = [regex]::Match($config, "SUPABASE_KEY = '([^']+)'").Groups[1].Value
$versao = (Get-Content 'app.json' -Raw | ConvertFrom-Json).expo.version

# Número da build: um acima do maior já registrado (o EAS usou até 1)
if ($VersionCode -le 0) {
  $h = @{ apikey = $chave; Authorization = "Bearer $chave" }
  $r = Invoke-RestMethod -Headers $h "$url/rest/v1/app_releases?platform=eq.android&select=version_code&order=version_code.desc&limit=1"
  $maior = 1
  if ($r -and $r.Count -gt 0) { $maior = [Math]::Max(1, [int]$r[0].version_code) }
  $VersionCode = $maior + 1
}
Write-Host "== Versão $versao, build $VersionCode"
$env:ANDROID_VERSION_CODE = "$VersionCode"

# Pasta android gerada do zero (CNG: não editar à mão; é descartável)
# O prebuild troca os scripts do package.json: guarda e devolve o original
$pacote = [IO.File]::ReadAllBytes((Join-Path $app 'package.json'))
npx expo prebuild --platform android --clean --no-install
$prebuild = $LASTEXITCODE
[IO.File]::WriteAllBytes((Join-Path $app 'package.json'), $pacote)
if ($prebuild -ne 0) { throw 'prebuild falhou' }

# Só arm64 (quase todos os celulares atuais): o APK cabe nos 50 MB do bucket
$props = 'android\gradle.properties'
(Get-Content $props) -replace '^reactNativeArchitectures=.*', 'reactNativeArchitectures=arm64-v8a' | Set-Content $props -Encoding utf8

# Assinatura com a chave da Expo: lida do credentials.json na hora do build
# (as senhas não são copiadas para nenhum arquivo)
if (-not $SemChave) {
  $cred = (Join-Path $app 'credentials.json') -replace '\\', '/'
  $base = $app -replace '\\', '/'
  Add-Content 'android\app\build.gradle' -Encoding utf8 @"

// Adicionado por scripts/apk-local.ps1: assina com a chave do EAS
def credPonto = new groovy.json.JsonSlurper().parse(new File('$cred')).android.keystore
android {
    signingConfigs {
        eas {
            storeFile new File('$base', credPonto.keystorePath)
            storePassword credPonto.keystorePassword
            keyAlias credPonto.keyAlias
            keyPassword credPonto.keyPassword
        }
    }
    buildTypes { release { signingConfig signingConfigs.eas } }
}
"@
}

# Windows: o C++ (reanimated, gesture handler) gera caminhos com mais de 260
# caracteres. Precisa de duas coisas:
#   1. caminhos longos ligados no Windows (LongPathsEnabled = 1, como admin);
#   2. ninja 1.12 ou mais novo (o do Android SDK é 1.10, sem suporte), em
#      C:\cx\ninja\ninja.exe (https://github.com/ninja-build/ninja/releases).
# A pasta temporária do CMake também vai para C:\cx, curta.
$longos = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' -Name LongPathsEnabled -ErrorAction SilentlyContinue).LongPathsEnabled
if ($longos -ne 1) { throw 'Ligue os caminhos longos do Windows (LongPathsEnabled = 1). Veja o comentário no script.' }
$ninja = 'C:\cx\ninja\ninja.exe'
if (-not (Test-Path $ninja)) { throw "Falta o ninja 1.12+ em $ninja. Veja o comentário no script." }
# Entra antes dos plugins da raiz: eles configuram o :app, e depois é tarde.
$ajuste = @'
// Adicionado por scripts/apk-local.ps1: limite de 260 caracteres do Windows
subprojects { p ->
    def curto = { ->
        p.android.externalNativeBuild.cmake.buildStagingDirectory = new File('C:/cx/' + Math.abs(p.name.hashCode() % 10000))
        p.android.defaultConfig.externalNativeBuild.cmake.arguments '-DCMAKE_MAKE_PROGRAM=C:/cx/ninja/ninja.exe'
    }
    p.plugins.withId('com.android.library', { curto() })
    p.plugins.withId('com.android.application', { curto() })
}

'@
$gradle = Join-Path $app 'android\build.gradle'
$texto = [IO.File]::ReadAllText($gradle)
$marca = 'apply plugin: "expo-root-project"'
if (-not $texto.Contains($marca)) { throw "android\build.gradle mudou: não achei '$marca'." }
[IO.File]::WriteAllText($gradle, $texto.Replace($marca, $ajuste + $marca))

Push-Location android
try {
  .\gradlew.bat assembleRelease --no-daemon
  if ($LASTEXITCODE -ne 0) { throw 'gradle falhou' }
} finally { Pop-Location }

# Pasta própria: o "eas update" apaga a dist
New-Item -ItemType Directory -Force apk | Out-Null
$nome = "ponto-$versao-$VersionCode.apk"
$apk = Join-Path $appReal "apk\$nome"
Copy-Item 'android\app\build\outputs\apk\release\app-release.apk' $apk -Force
$mb = [Math]::Round((Get-Item $apk).Length / 1MB, 1)
Write-Host "== APK: $apk ($mb MB)"

if (-not $Publicar) { return }
if ($SemChave) { throw 'Não publique um APK sem a chave da Expo.' }

Set-Location $raiz   # a CLI do Supabase usa o projeto ligado
npx supabase storage cp $apk "ss:///apk/$nome" --remote --experimental --content-type application/vnd.android.package-archive
if ($LASTEXITCODE -ne 0) { throw 'envio do APK falhou' }
$link = "$url/storage/v1/object/public/apk/$nome"
$n = $Notas -replace "'", "''"
$req = if ($Obrigatoria) { 'true' } else { 'false' }
npx supabase db query --remote --yes "insert into app_releases (platform, version_code, version_name, url, notes, required) values ('android', $VersionCode, '$versao', '$link', nullif('$n', ''), $req)"
if ($LASTEXITCODE -ne 0) { throw 'registro da versão falhou' }
Write-Host "== Publicado: $link"
} finally {
  Set-Location $appReal
}
