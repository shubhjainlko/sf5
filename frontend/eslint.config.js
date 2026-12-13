import tseslint from "typescript-eslint";

export default [{
  files: ["src/**/*.{ts,tsx}"],
  languageOptions: { parser: tseslint.parser },
  rules: {
    "no-debugger": "error",
    "no-duplicate-imports": ["error", { allowSeparateTypeImports: true }],
    "no-unreachable": "error",
    "no-unsafe-finally": "error",
    "no-constant-condition": ["error", { checkLoops: false }],
  },
}];
