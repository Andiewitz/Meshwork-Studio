import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

// Client tests run in a browser-like environment and take no database env.
// They live next to the source they test (client/src/**/*.test.ts[x]) so a
// move can be checked by running the file that sits beside it.
export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: "happy-dom",
    include: ["client/src/**/*.test.ts", "client/src/**/*.test.tsx"],
    exclude: ["node_modules", "dist"],
    testTimeout: 10000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./client/src"),
      "@shared": path.resolve(__dirname, "./server/shared"),
      "@services": path.resolve(__dirname, "./server/services"),
      "@server": path.resolve(__dirname, "./server"),
    },
  },
});
