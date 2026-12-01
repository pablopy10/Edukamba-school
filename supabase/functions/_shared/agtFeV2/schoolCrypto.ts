import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { normalizePrivateKeyPem } from "./jws.ts";

function masterKey(): Buffer {
  const secret = Deno.env.get("AGT_SCHOOL_KEY_SECRET")?.trim();
  if (!secret) {
    throw new Error("Secret AGT_SCHOOL_KEY_SECRET em falta para encriptar chaves das escolas.");
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

/** Encripta PEM → "iv_b64:tag_b64:cipher_b64" */
export function encryptPrivateKeyPem(pem: string): { blob: string; iv: string } {
  const plain = normalizePrivateKeyPem(pem);
  if (!plain || !/PRIVATE KEY/.test(plain)) {
    throw new Error("PEM de chave privada da escola inválida.");
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const blob = `${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
  return { blob, iv: iv.toString("base64") };
}

export function decryptPrivateKeyPem(blob: string): string {
  const parts = blob.split(":");
  if (parts.length !== 3) throw new Error("Blob de chave encriptada inválido.");
  const [ivB64, tagB64, cipherB64] = parts;
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(ivB64!, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64!, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(cipherB64!, "base64")),
    decipher.final(),
  ]);
  return plain.toString("utf8");
}
