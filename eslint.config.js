import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import noRelativeImportPaths from "eslint-plugin-no-relative-import-paths";

export default tseslint.config(
  { ignores: ["dist", ".trigger", ".worktrees", "scripts"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
      "no-relative-import-paths": noRelativeImportPaths,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
      "no-relative-import-paths/no-relative-import-paths": [
        "error",
        { allowSameFolder: false, rootDir: "src", prefix: "@" },
      ],
    },
  },
  {
    // Vercel functions are bundled without the "@" alias, so they must use relative imports.
    files: ["api/**/*.ts"],
    rules: { "no-relative-import-paths/no-relative-import-paths": "off" },
  },
  {
    // Playwright tests: outside src, and fixtures call a function named "use" that isn't a React hook.
    files: ["tests/**/*.ts", "playwright.config.ts"],
    rules: { "no-relative-import-paths/no-relative-import-paths": "off", "react-hooks/rules-of-hooks": "off" },
  },
);
