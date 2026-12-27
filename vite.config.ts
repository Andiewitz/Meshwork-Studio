import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "server", "shared"),
      "@services": path.resolve(import.meta.dirname, "server", "services"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    cssCodeSplit: true,
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/[\/]node_modules[\/](react|react-dom)[\/]/.test(id))
            return "vendor-react";
          if (id.includes("/node_modules/framer-motion/"))
            return "vendor-motion";
          if (id.includes("/node_modules/@tanstack/react-query/"))
            return "vendor-query";
          if (id.includes("/node_modules/@heroicons/react/"))
            return "vendor-icons";
        },
      },
    },
  },
  server: {
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
