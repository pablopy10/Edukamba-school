const sharp = require("sharp");
const fs = require("fs");
const path = require("path");

const src = path.join(
  process.env.USERPROFILE || "",
  ".cursor/projects/c-Users-PauloBarroso-cursor-edukamba-school-harmony-hub/assets/image53-de4177e5-a827-4719-943a-cd76f2be0284.png",
);

(async () => {
  const meta = await sharp(src).metadata();
  const w = meta.width;
  const h = meta.height;
  const cw = Math.round(w * 0.36);
  const ch = Math.round(h * 0.18);
  const left = Math.round((w - cw) / 2);
  const top = Math.max(0, Math.round((h - ch) / 2) - 2);

  const extracted = await sharp(src)
    .extract({ left, top, width: cw, height: ch })
    .resize({ width: 320, height: 160, fit: "contain", background: "#ffffff" })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();

  const padded = await sharp(extracted)
    .extend({ top: 10, bottom: 10, left: 12, right: 12, background: "#ffffff" })
    .png()
    .toBuffer();

  fs.writeFileSync(path.join("public", "agt-logo-qr.png"), padded);

  const b64 = padded.toString("base64");
  const ts =
    "/** Auto-generated AGT logo data URL for QR overlay — do not edit by hand. */\n" +
    "export const AGT_LOGO_QR_DATA_URL =\n" +
    `  "data:image/png;base64,${b64}";\n`;
  fs.writeFileSync(path.join("src", "lib", "fiscal", "qr", "agtLogoDataUrl.ts"), ts);

  const preview = path.join("public", "agt-logo-qr-preview.png");
  if (fs.existsSync(preview)) fs.unlinkSync(preview);

  console.log("OK logo bytes", padded.length);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
