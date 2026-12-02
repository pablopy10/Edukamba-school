import { describe, expect, it } from "vitest";
import { createSign, generateKeyPairSync } from "node:crypto";
import {
  buildAgtFeV2CertificationFooter,
  buildAgtFeV2QrUrl,
} from "../lib/fiscal/agtFeV2/qrCodeV2";
import { buildAgtQrPayload } from "../lib/fiscal/qr/agtQrCode";

function base64Url(data: string | Buffer): string {
  return Buffer.from(data)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function signJwsRs256(payload: Record<string, unknown>, privateKeyPem: string): string {
  const header = { alg: "RS256", typ: "JWT" };
  const signingInput = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(payload))}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput, "utf8");
  signer.end();
  return `${signingInput}.${base64Url(signer.sign(privateKeyPem))}`;
}

describe("AGT FE v2.0", () => {
  it("QR oficial usa URL Quiosque com document encoded", () => {
    const url = buildAgtFeV2QrUrl("5001636863", "FR FR6326S2042N/1");
    expect(url).toContain("quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe");
    expect(url).toContain("emissor=5001636863");
    expect(url).toContain("document=FR%20FR6326S2042N%2F1");
    expect(buildAgtQrPayload({
      nifEmissor: "5001636863",
      nifCliente: "999999999",
      pais: "AO",
      tipoDoc: "FR",
      estado: "N",
      data: "2026-12-01",
      numDoc: "FR FR6326S2042N/1",
      hash4Chars: "Ab12",
      totalLiquido: 1,
      totalIva: 0,
      totalDocumento: 1,
      format: "url",
    })).toBe(url);
  });

  it("rodapé legal inclui hash_control e n.º certificação", () => {
    expect(buildAgtFeV2CertificationFooter("Tz7C", "031/AGT/2026")).toBe(
      "Tz7C - Processado por programa validado n.º 031/AGT/2026 Edukamba v1.0.0",
    );
  });

  it("JWS RS256 canónico assina softwareInfoDetail sem iat", () => {
    const { privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs1", format: "pem" },
    });
    const payload = {
      productId: "Edukamba",
      productVersion: "1.0.0",
      softwareValidationNumber: "0",
    };
    const jws = signJwsRs256(payload, privateKey);
    const [h, p, s] = jws.split(".");
    expect(h && p && s).toBeTruthy();
    const decoded = JSON.parse(Buffer.from(p!.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    expect(decoded).toEqual(payload);
    expect(decoded.iat).toBeUndefined();
  });
});
