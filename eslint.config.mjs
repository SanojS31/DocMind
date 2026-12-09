import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "**/.next/**", "evals/results/**"] },
  ...tseslint.configs.recommended,
);
