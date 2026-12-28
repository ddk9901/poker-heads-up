import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative asset paths, so the build works in a subfolder such as GitHub Pages.
  base: "./",
  test: {
    environment: "node",
  },
});
