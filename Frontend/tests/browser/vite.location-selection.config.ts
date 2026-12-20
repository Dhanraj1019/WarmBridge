import { defineConfig, mergeConfig } from "vite";
import { fileURLToPath } from "node:url";
import base from "./vite.locations.config";
export default mergeConfig(
  base,
  defineConfig({
    resolve: {
      alias: [
        {
          find: /^mapbox-gl$/,
          replacement: fileURLToPath(
            new URL("./mock-location-mapbox.ts", import.meta.url),
          ),
        },
      ],
    },
    define: {
      "import.meta.env.VITE_MAPBOX_ACCESS_TOKEN": JSON.stringify(
        "synthetic-browser-token",
      ),
    },
  }),
);
