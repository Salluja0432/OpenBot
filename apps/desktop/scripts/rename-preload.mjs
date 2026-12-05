import { rename } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = join(fileURLToPath(new URL(".", import.meta.url)), "..");
await rename(join(desktopRoot, "dist", "preload.js"), join(desktopRoot, "dist", "preload.cjs"));
