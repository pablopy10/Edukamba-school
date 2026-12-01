/**
 * JWS Compact Serialization RS256 (AGT FE v2.0)
 * Header: {"alg":"RS256","typ":"JWT"}
 * Payload: JSON canónico (sem espaços/quebras)
 * Base64URL sem padding (=)
 */
import { createSign, createPrivateKey, createDecipheriv, createHash } from "node:crypto";

export function base64UrlEncode(data: Uint8Array | Buffer | string): string {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

/** JSON canónico AGT: sem espaços, sem quebras, aspas duplas. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value);
}

export function normalizePrivateKeyPem(raw: string): string {
  let pem = (raw || "").trim();
  if (!pem) return "";
  if ((pem.startsWith('"') && pem.endsWith('"')) || (pem.startsWith("'") && pem.endsWith("'"))) {
    pem = pem.slice(1, -1).trim();
  }
  return pem.replace(/\\n/g, "\n").trim();
}

/**
 * Assina um objecto JSON com RS256 → JWS Compact (header.payload.signature).
 * Não adiciona `iat` nem claims extras — apenas o objecto fornecido.
 */
export function signJwsRs256(payloadObject: Record<string, unknown>, privateKeyPem: string): string {
  const pem = normalizePrivateKeyPem(privateKeyPem);
  if (!pem || !/PRIVATE KEY/.test(pem)) {
    throw new Error("Chave privada PEM inválida para JWS RS256.");
  }

  const header = { alg: "RS256", typ: "JWT" };
  const headerB64 = base64UrlEncode(canonicalJson(header));
  const payloadB64 = base64UrlEncode(canonicalJson(payloadObject));
  const signingInput = `${headerB64}.${payloadB64}`;

  const key = createPrivateKey(pem);
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput, "utf8");
  signer.end();
  const signature = signer.sign(key);
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

/** Extrai 4 caracteres de controlo (índices 0/10/20/30) da assinatura Base64URL do JWS. */
export function extractJwsHashControl(jws: string): string {
  const parts = jws.split(".");
  const sig = parts[2] || "";
  if (sig.length < 31) return (sig + "0000").slice(0, 4);
  return `${sig[0]}${sig[10]}${sig[20]}${sig[30]}`;
}

/** Deriva chave AES-256 a partir do secret master. */
export function deriveAesKey(secret: string): Buffer {
  return createHash("sha256").update(secret, "utf8").digest();
}

/** Desencripta chave privada da escola (AES-256-GCM: iv_b64:tag_b64:cipher_b64). */
export function decryptSchoolPrivateKey(encryptedBlob: string, masterSecret: string): string {
  const parts = encryptedBlob.split(":");
  if (parts.length !== 3) throw new Error("Formato agt_encrypted_private_key inválido.");
  const [ivB64, tagB64, cipherB64] = parts;
  const key = deriveAesKey(masterSecret);
  const iv = Buffer.from(ivB64!, "base64");
  const tag = Buffer.from(tagB64!, "base64");
  const cipher = Buffer.from(cipherB64!, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(cipher), decipher.final()]);
  return plain.toString("utf8");
}
