/**
 * Gera par RSA-4096 (AGT FE v2.0 / JWS RS256) para o produtor Edukamba.
 *
 * Uso: node scripts/generate-agt-software-keys-4096.cjs
 *
 * 1) Submete a CHAVE PÚBLICA no Portal do Parceiro AGT
 * 2) Guarda a CHAVE PRIVADA no Secret Supabase: AGT_SOFTWARE_PRIVATE_KEY
 * 3) Apaga as cópias locais em .tmp-agt-keys/
 */
const { generateKeyPairSync, createSign, createVerify } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 4096,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
});

// Smoke-test JWS-like RSA-SHA256
const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
const payload = Buffer.from(
  JSON.stringify({
    productId: "Edukamba",
    productVersion: "1.0.0",
    softwareValidationNumber: "0",
  }),
).toString("base64url");
const signingInput = `${header}.${payload}`;
const signer = createSign("RSA-SHA256");
signer.update(signingInput, "utf8");
signer.end();
const sig = signer.sign(privateKey);
const sigB64url = Buffer.from(sig).toString("base64url");
const jws = `${signingInput}.${sigB64url}`;

const verifier = createVerify("RSA-SHA256");
verifier.update(signingInput, "utf8");
verifier.end();
const ok = verifier.verify(publicKey, sig);

const outDir = path.join(__dirname, "..", ".tmp-agt-keys");
fs.mkdirSync(outDir, { recursive: true });
const privPath = path.join(outDir, "agt_software_private_4096.pem");
const pubPath = path.join(outDir, "agt_software_public_4096.pem");
fs.writeFileSync(privPath, privateKey, { encoding: "utf8", mode: 0o600 });
fs.writeFileSync(pubPath, publicKey, { encoding: "utf8", mode: 0o644 });

console.log("=".repeat(72));
console.log("PAR RSA-4096 (JWS RS256) — PRODUTOR EDUKAMBA / AGT FE v2.0");
console.log("=".repeat(72));
console.log("");
console.log("--- CHAVE PÚBLICA (SPKI) — Portal do Parceiro AGT ---");
console.log(publicKey.trim());
console.log("");
console.log("--- CHAVE PRIVADA (PKCS#1) — Secret: AGT_SOFTWARE_PRIVATE_KEY ---");
console.log("(Dashboard → Edge Functions → Secrets; use \\n para quebras de linha)");
console.log(privateKey.trim());
console.log("");
console.log("--- VERIFICAÇÃO LOCAL ---");
console.log(`RSA-SHA256 self-check: ${ok ? "OK" : "FALHOU"}`);
console.log(`JWS amostra (60 chars): ${jws.slice(0, 60)}...`);
console.log("");
console.log("Cópias locais (APAGAR após copiar para o Portal/Secrets):");
console.log(`  ${privPath}`);
console.log(`  ${pubPath}`);
console.log("");
console.log("Secrets adicionais necessários:");
console.log("  AGT_API_USER / AGT_API_PASS");
console.log("  AGT_SOFTWARE_VALIDATION_NUMBER");
console.log("  AGT_SCHOOL_KEY_SECRET");
console.log("  AGT_FE_ENVIRONMENT=homologation|production");
console.log("=".repeat(72));
