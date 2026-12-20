/**
 * Builds src/generated/catalog.json from Vorssaint's Swift source.
 *
 * Vorssaint has no automation API, so this extension drives it through the
 * global shortcuts it registers. Which shortcuts exist, where each is stored,
 * what it defaults to and which preference switches gate it all live in the
 * app's source. Reading them from there, instead of copying them by hand, keeps
 * the extension honest when Vorssaint changes: rerun `npm run catalog`.
 *
 * Usage: node scripts/generate-catalog.ts [path-to-vorssaint-utils]
 * Without a path it shallow-clones the public repo into .cache/.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildCatalog } from "./catalog-parser.ts";

const REPO_URL = "https://github.com/vorssaint/vorssaint-utils";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function sourceDir(argPath: string | undefined): string {
  if (argPath) {
    const dir = resolve(argPath);
    if (!existsSync(join(dir, "Sources/Vorssaint"))) {
      throw new Error(`${dir} is not a vorssaint-utils checkout (no Sources/Vorssaint).`);
    }
    return dir;
  }
  const cache = join(root, ".cache/vorssaint-utils");
  if (existsSync(join(cache, ".git"))) {
    execFileSync("git", ["-C", cache, "pull", "-q", "--ff-only"], { stdio: "inherit" });
  } else {
    mkdirSync(dirname(cache), { recursive: true });
    execFileSync("git", ["clone", "-q", "--depth", "1", REPO_URL, cache], { stdio: "inherit" });
  }
  return cache;
}

function main(): void {
  const dir = sourceDir(process.argv[2]);
  const read = (rel: string) => readFileSync(join(dir, rel), "utf8");
  const commit = execFileSync("git", ["-C", dir, "rev-parse", "--short", "HEAD"]).toString().trim();

  const catalog = buildCatalog({
    defaults: read("Sources/Vorssaint/Core/Defaults.swift"),
    globalShortcut: read("Sources/Vorssaint/Core/GlobalShortcut.swift"),
    featureCatalog: read("Sources/Vorssaint/Core/FeatureCatalog.swift"),
    windowLayout: read("Sources/Vorssaint/Services/WindowLayout/WindowLayoutSupport.swift"),
    infoPlist: read("Resources/Info.plist"),
    commandBarCatalog: read("Sources/Vorssaint/Services/CommandBar/CommandBarCatalog.swift"),
    sourceCommit: commit,
  });

  const out = join(root, "src/generated/catalog.json");
  writeFileSync(out, JSON.stringify(catalog, null, 2) + "\n");
  console.log(
    `catalog: Vorssaint ${catalog.appVersion} @ ${commit} — ${catalog.roles.length} shortcut roles, ` +
      `${catalog.windowActions.length} window actions, ${catalog.linkRows.length} link rows, ${catalog.features.length} features → ${out}`,
  );
}

main();
