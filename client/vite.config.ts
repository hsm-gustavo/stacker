import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const backendTarget = process.env.BACKEND_URL ?? "http://localhost:8080";

const config = defineConfig({
	resolve: { tsconfigPaths: true },
	server: {
		port: 3000,
		proxy: {
			"/api": {
				target: backendTarget,
				changeOrigin: true,
			},
			"/ws": {
				target: backendTarget,
				ws: true,
				changeOrigin: true,
			},
		},
	},
	plugins: [
		devtools(),
		tailwindcss(),
		tanstackRouter({ target: "react", autoCodeSplitting: true }),
		viteReact(),
	],
});

export default config;
