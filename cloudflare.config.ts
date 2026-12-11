import { bindings, defineConfig } from "cf/config";

export default defineConfig({
    worker: {
        name: "og",
        compatibilityDate: "2026-12-11",
        entrypoint: "src/index.ts",
        observability: {
            enabled: true,
        },
        domains: ["og.eallion.com"],
        env: {
            ASSETS: bindings.assets(),
        },
    },
});
