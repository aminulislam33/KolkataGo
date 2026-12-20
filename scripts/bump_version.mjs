#!/usr/bin/env node
/**
 * Bumps Kolkata Go's app version across VERSION, frontend/package.json,
 * backend/Cargo.toml, and frontend/src/config/site.ts in one command.
 *
 * Usage:
 *   node scripts/bump_version.mjs patch
 *   node scripts/bump_version.mjs minor
 *   node scripts/bump_version.mjs major
 *   node scripts/bump_version.mjs 1.3.0
 */
import fs from "fs";

const arg = (process.argv[2] || "").trim();
if (!arg) {
  console.error("Usage: node scripts/bump_version.mjs <patch|minor|major|X.Y.Z>");
  process.exit(1);
}

const current = fs.readFileSync("VERSION", "utf8").trim();
const match = current.match(/^(\d+)\.(\d+)\.(\d+)$/);
if (!match) {
  console.error(`Invalid current VERSION: "${current}"`);
  process.exit(1);
}

let [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])];
let next;
if (arg === "patch") next = `${major}.${minor}.${patch + 1}`;
else if (arg === "minor") next = `${major}.${minor + 1}.0`;
else if (arg === "major") next = `${major + 1}.0.0`;
else if (/^\d+\.\d+\.\d+$/.test(arg)) next = arg;
else {
  console.error(`Invalid argument "${arg}". Use patch, minor, major, or X.Y.Z.`);
  process.exit(1);
}

// 1. VERSION
fs.writeFileSync("VERSION", `${next}\n`);

// 2. frontend/package.json
const pkgPath = "frontend/package.json";
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.version = next;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

// 3. backend/Cargo.toml (first version = "..." under [package])
const cargoPath = "backend/Cargo.toml";
const cargo = fs.readFileSync(cargoPath, "utf8");
const updatedCargo = cargo.replace(/^version\s*=\s*"[^"]+"/m, `version = "${next}"`);
fs.writeFileSync(cargoPath, updatedCargo);

// 4. frontend/src/config/site.ts
const sitePath = "frontend/src/config/site.ts";
const site = fs.readFileSync(sitePath, "utf8");
const updatedSite = site.replace(/appVersion:\s*'[^']+'/, `appVersion: '${next}'`);
fs.writeFileSync(sitePath, updatedSite);

console.log(`Bumped Kolkata Go version: v${current} -> v${next}`);
console.log("Updated: VERSION, frontend/package.json, backend/Cargo.toml, frontend/src/config/site.ts");
console.log(`Next steps: update CHANGELOG.md, then run:\n  git add VERSION CHANGELOG.md frontend/package.json backend/Cargo.toml frontend/src/config/site.ts\n  git commit -m "chore: release v${next}"\n  git tag v${next}\n  git push origin main --tags`);
