import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: { host: "0.0.0.0" },
  build: { target: "es2022" },
  define: {
    "import.meta.env.VITE_ACCOUNT_SERVICE_URL": JSON.stringify(
      mode === "acceptance"
        ? "https://account.example"
        : process.env.VITE_ACCOUNT_SERVICE_URL ?? "",
    ),
  },
}));
