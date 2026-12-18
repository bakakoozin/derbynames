import { defineConfig } from "@solidjs/start/config";
import tailwindcss from "@tailwindcss/vite";

const app = defineConfig({
  middleware: "./src/middleware.ts",
  vite: { plugins: [tailwindcss()] },
});

const hmrPort = Number(process.env.DERBY_DEV_HMR_PORT);
if (hmrPort > 0) {
  const client = app.config.routers.find((router) => router.name === "client");
  if (client) client.server = { hmr: { port: hmrPort, clientPort: hmrPort } };
}

export default app;
