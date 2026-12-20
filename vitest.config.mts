import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/lib/shortcut.ts", "src/lib/resolve.ts", "src/lib/links.ts", "src/lib/presentation.ts", "src/lib/scratchpad.ts", "src/lib/uninstall/match.ts", "src/lib/uninstall/summary.ts", "src/lib/parsers.ts", "src/lib/appcast.ts", "src/lib/cleaner-policy.ts", "src/lib/format.ts", "scripts/catalog-parser.ts"],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
