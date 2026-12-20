import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".aws-sam/**", "node_modules/**", "hello-world/**", "coverage/**"] },
  ...tseslint.configs.recommended,
);
