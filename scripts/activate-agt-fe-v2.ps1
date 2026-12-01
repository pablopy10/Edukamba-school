# Activa AGT FE v2.0 no Supabase (migration + secrets + deploy).
# Pré-requisito: supabase login com conta Owner/Admin/Developer do projecto Edukamba.
# Uso (na raiz do repo):
#   .\scripts\activate-agt-fe-v2.ps1
# Opcional (credenciais AGT do Portal):
#   $env:AGT_API_USER="..."; $env:AGT_API_PASS="..."; $env:AGT_SOFTWARE_VALIDATION_NUMBER="..."
#   .\scripts\activate-agt-fe-v2.ps1

$ErrorActionPreference = "Stop"
$ProjectRef = "mrjftwvygqoimexwgclm"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$KeysDir = Join-Path $Root ".tmp-agt-keys"
$PrivPath = Join-Path $KeysDir "agt_software_private_4096.pem"
$PubPath = Join-Path $KeysDir "agt_software_public_4096.pem"
$SchoolSecretPath = Join-Path $KeysDir "agt_school_key_secret.txt"

if (-not (Test-Path $PrivPath) -or -not (Test-Path $SchoolSecretPath)) {
  Write-Host "A gerar chaves RSA-4096 + AGT_SCHOOL_KEY_SECRET..."
  New-Item -ItemType Directory -Force -Path $KeysDir | Out-Null
  node (Join-Path $Root "scripts\generate-agt-software-keys-4096.cjs") | Out-Null
  if (-not (Test-Path $PrivPath)) {
    # O script imprime no stdout; regenerar ficheiros se necessário
    node -e @"
const {generateKeyPairSync,randomBytes}=require('crypto');const fs=require('fs');const path=require('path');
const dir=path.join('.tmp-agt-keys');fs.mkdirSync(dir,{recursive:true});
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:4096,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs1',format:'pem'}});
fs.writeFileSync(path.join(dir,'agt_software_private_4096.pem'),privateKey,{mode:0o600});
fs.writeFileSync(path.join(dir,'agt_software_public_4096.pem'),publicKey);
fs.writeFileSync(path.join(dir,'agt_school_key_secret.txt'),randomBytes(32).toString('hex'),{mode:0o600});
console.log('keys ok');
"@
  }
  if (-not (Test-Path $SchoolSecretPath)) {
    $secret = -join ((1..64) | ForEach-Object { "{0:x}" -f (Get-Random -Max 16) })
    Set-Content -Path $SchoolSecretPath -Value $secret -NoNewline
  }
}

Write-Host "==> supabase link $ProjectRef"
supabase link --project-ref $ProjectRef

Write-Host "==> db push"
supabase db push --yes

$privateKey = (Get-Content -Raw $PrivPath).Trim()
$schoolSecret = (Get-Content -Raw $SchoolSecretPath).Trim()
$validation = if ($env:AGT_SOFTWARE_VALIDATION_NUMBER) { $env:AGT_SOFTWARE_VALIDATION_NUMBER } else { "0" }
$apiUser = $env:AGT_API_USER
$apiPass = $env:AGT_API_PASS

Write-Host "==> secrets set"
# PEM com \n literais para o secret store
$pemOneLine = ($privateKey -replace "`r", "" -replace "`n", "\n")

supabase secrets set --project-ref $ProjectRef `
  "AGT_SOFTWARE_PRIVATE_KEY=$pemOneLine" `
  "AGT_SOFTWARE_VALIDATION_NUMBER=$validation" `
  "AGT_SCHOOL_KEY_SECRET=$schoolSecret" `
  "AGT_FE_ENVIRONMENT=homologation"

if ($apiUser -and $apiPass) {
  supabase secrets set --project-ref $ProjectRef `
    "AGT_API_USER=$apiUser" `
    "AGT_API_PASS=$apiPass"
} else {
  Write-Host "AVISO: AGT_API_USER / AGT_API_PASS não definidos — define no Portal/Dashboard antes de chamar a API AGT."
}

Write-Host "==> functions deploy"
supabase functions deploy agt-electronic-billing --project-ref $ProjectRef
supabase functions deploy agt-fe-v2-poll-status --project-ref $ProjectRef
supabase functions deploy issue-fiscal-document --project-ref $ProjectRef

Write-Host ""
Write-Host "OK. Próximos passos manuais:"
Write-Host "1) Submeter a chave pública no Portal do Parceiro AGT:"
Write-Host "   $PubPath"
Write-Host "2) Em Finanças → SAF-T: carregar chave da escola e Solicitar séries AGT"
Write-Host "3) Apagar .tmp-agt-keys após copiar a pública para o Portal"
