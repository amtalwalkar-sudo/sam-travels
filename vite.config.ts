import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const accountServiceUrl = mode === "acceptance"
    ? "https://account.example"
    : process.env.VITE_ACCOUNT_SERVICE_URL ?? env.VITE_ACCOUNT_SERVICE_URL ?? "";

  return {
    plugins: [react()],
    server: { host: "0.0.0.0" },
    build: { target: "es2022" },
    define: {
      __ACCOUNT_SERVICE_URL__: JSON.stringify(accountServiceUrl),
    },
  };
});
