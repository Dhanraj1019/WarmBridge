import { defineConfig, mergeConfig } from "vite";
import base from "./vite.locations.config";
export default mergeConfig(base, defineConfig({ server: { port: 5181 } }));
