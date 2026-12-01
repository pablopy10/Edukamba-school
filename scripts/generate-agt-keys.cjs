/**
 * Gera par de chaves RSA-1024 (AGT Angola) e imprime PEM no terminal.
 * Público: SPKI  |  Privado: PKCS#1
 *
 * Uso: node scripts/generate-agt-keys.js
 * NÃO commitar ficheiros .pem (já cobertos por *.pem no .gitignore).
 */
const { generateKeyPairSync, createSign, createVerify } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 1024,
  publicKeyEncoding: {
    type: "spki",
    format: "pem",
  },
  privateKeyEncoding: {
    type: "pkcs1",
    format: "pem",
  },
});

// Smoke-test RSA-SHA1
const sample = "2026-12-01;2026-12-01T15:00:00;FR EDK/1;1000.00;";
const signer = createSign("RSA-SHA1");
signer.update(sample, "utf8");
signer.end();
const signatureB64 = signer.sign(privateKey, "base64");
const verifier = createVerify("RSA-SHA1");
verifier.update(sample, "utf8");
verifier.end();
const ok = verifier.verify(publicKey, signatureB64, "base64");
const hashControl = `${signatureB64[0]}${signatureB64[10]}${signatureB64[20]}${signatureB64[30]}`;

const outDir = path.join(__dirname, "..", ".tmp-agt-keys");
fs.mkdirSync(outDir, { recursive: true });
const privPath = path.join(outDir, "agt_private_key.pem");
const pubPath = path.join(outDir, "agt_public_key.pem");
fs.writeFileSync(privPath, privateKey, { encoding: "utf8", mode: 0o600 });
fs.writeFileSync(pubPath, publicKey, { encoding: "utf8", mode: 0o644 });

console.log("=".repeat(72));
console.log("PAR DE CHAVES RSA-1024 GERADO PARA CERTIFICAÇÃO AGT — EDUKAMBA");
console.log("=".repeat(72));
console.log("");
console.log("--- CHAVE PÚBLICA (SPKI) — submeter no Portal do Parceiro AGT ---");
console.log(publicKey.trim());
console.log("");
console.log("--- CHAVE PRIVADA (PKCS#1) — Secret Supabase: AGT_PRIVATE_KEY ---");
console.log("(no Dashboard → Edge Functions → Secrets; use \\n para quebras de linha)");
console.log(privateKey.trim());
console.log("");
console.log("--- VERIFICAÇÃO LOCAL ---");
console.log(`RSA-SHA1 self-check: ${ok ? "OK" : "FALHOU"}`);
console.log(`Assinatura amostra (base64, 40 chars): ${signatureB64.slice(0, 40)}...`);
console.log(`hash_control (posições 1/11/21/31): ${hashControl}`);
console.log("");
console.log(`Cópias locais (NÃO commitar):`);
console.log(`  ${privPath}`);
console.log(`  ${pubPath}`);
console.log("");
console.log("Depois de guardar as chaves, apague a pasta .tmp-agt-keys.");
console.log("=".repeat(72));
