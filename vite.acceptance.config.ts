import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { host: "0.0.0.0" },
  build: { target: "es2022" },
  define: {
    __ACCOUNT_SERVICE_URL__: JSON.stringify("https://account.example"),
  },
});
