import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/target/**"] },
  },
  build: {
    target: "es2021",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/\/node_modules\/(react|scheduler|react-dom)\//.test(id))
            return "ui";
          if (/\/node_modules\/@(codemirror|lezer)\//.test(id)) {
            // HTML and CSS are used by the Vue parser.
            const syntax =
              /\/(?:lang-)?(vue|html|css|rust|python|xml|java|sql|legacy-modes)\//.exec(
                id,
              )?.[1];
            if (!syntax) return "editor";
            return (
              "syntax-" +
              (syntax === "html" || syntax === "css" ? "vue" : syntax)
            );
          }
        },
      },
    },
  },
});
