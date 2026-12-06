/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    // The app is bundled for browsers (package.json "browser" field), which is the build that accepts
    // `arrayBuffer`. Point tests at the same build instead of the Node entry.
    alias: process.env.VITEST ? { mammoth: "mammoth/mammoth.browser.js" } : {},
  },
  build: {
    rolldownOptions: {
      output: {
        // Split third-party code by purpose: each chunk stays small and is cached across releases
        // (app code changes far more often than the libraries).
        codeSplitting: {
          groups: [
            // Core only: the per-language packages must stay out so language-data can load them on demand.
            { name: "vendor-codemirror-view", test: /node_modules[/\\]@codemirror[/\\]view[/\\]/, priority: 40 },
            { name: "vendor-codemirror", test: /node_modules[/\\](@codemirror[/\\](state|view|commands|language|search|lang-markdown|autocomplete)|@lezer[/\\](common|highlight|lr|markdown)|codemirror|crelt|style-mod|w3c-keyname|@marijn)[/\\]/, priority: 30 },
            { name: "vendor-react", test: /node_modules[/\\](react|react-dom|scheduler)[/\\]/, priority: 20 },
            { name: "vendor-markdown", test: /node_modules[/\\](markdown-it|dompurify|entities|linkify-it|mdurl|uc\.micro|punycode\.js)[/\\]/, priority: 10 },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/tests/setup.ts"],
    // Process CSS so `?raw` imports (used by the HTML exporter) are real, not stubbed to "".
    css: { include: /.+/ },
  },
});
