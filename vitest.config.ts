import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  // Los componentes usan el JSX automático de Next: sin esto, renderlos desde una prueba pide `React` en alcance.
  esbuild: { jsx: "automatic" },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    // Los tests de sandbox importan el grafo completo del servidor con import()
    // dinamico: la primera carga tarda 10-17 s en una maquina de desarrollo.
    testTimeout: 30_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
});
