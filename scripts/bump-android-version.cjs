/**
 * Before each build: sync Android versionName from package.json `iosMarketingVersion`
 * (shared store marketing version) and bump versionCode in android/app/build.gradle.
 * Invoked via the "prebuild" npm hook alongside the iOS bump script.
 */

const fs = require("fs");
const path = require("path");

const GRADLE = path.join(__dirname, "..", "android", "app", "build.gradle");
const PACKAGE_JSON = path.join(__dirname, "..", "package.json");

if (!fs.existsSync(GRADLE)) {
  console.log("[bump-android-version] android/app/build.gradle not found — skipping.");
  process.exit(0);
}

let content = fs.readFileSync(GRADLE, "utf8");

let marketingVersion = null;
if (fs.existsSync(PACKAGE_JSON)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, "utf8"));
    if (typeof pkg.iosMarketingVersion === "string" && pkg.iosMarketingVersion.trim()) {
      marketingVersion = pkg.iosMarketingVersion.trim();
    }
  } catch {
    // ignore malformed package.json
  }
}

if (marketingVersion) {
  content = content.replace(/versionName\s+"[^"]*"/, `versionName "${marketingVersion}"`);
  console.log(`[bump-android-version] versionName set to ${marketingVersion}`);
}

// Play Store versionCode must always increase. Same timestamp formula as iOS CFBundleVersion
// (Unix seconds + offset) — stays under Android's 2_100_000_000 limit for decades.
const OFFSET = 12_000_000;
const next = Math.floor(Date.now() / 1000) + OFFSET;
content = content.replace(/versionCode\s+\d+/, `versionCode ${next}`);
fs.writeFileSync(GRADLE, content, "utf8");

console.log(`[bump-android-version] versionCode set to ${next} (timestamp-based)`);
