import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const PDFJS_SUBDIRS = ["wasm", "cmaps", "standard_fonts"] as const;

function mimeForPdfjsAsset(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".wasm":
      return "application/wasm";
    case ".js":
    case ".mjs":
      return "application/javascript; charset=utf-8";
    case ".bcmap":
      return "application/octet-stream";
    case ".ttf":
      return "font/ttf";
    case ".otf":
      return "font/otf";
    case ".pfb":
      return "application/octet-stream";
    default:
      return "application/octet-stream";
  }
}

function pdfjsAssetsPlugin(): Plugin {
  const rootDir = __dirname;
  const pdfjsRoot = path.resolve(rootDir, "node_modules/pdfjs-dist");

  return {
    name: "papirust-pdfjs-assets",
    configureServer(server) {
      server.middlewares.use("/pdfjs", (req, res, next) => {
        const rawUrl = (req.url ?? "").split("?")[0].replace(/^\/+/, "");
        const slashIdx = rawUrl.indexOf("/");
        if (slashIdx === -1) {
          next();
          return;
        }
        const subdir = rawUrl.slice(0, slashIdx);
        const relFile = rawUrl.slice(slashIdx + 1);
        if (
          !(PDFJS_SUBDIRS as readonly string[]).includes(subdir) ||
          !relFile ||
          relFile.includes("..") ||
          relFile.includes("\\")
        ) {
          next();
          return;
        }

        const baseDir = path.resolve(pdfjsRoot, subdir);
        const target = path.resolve(baseDir, relFile);
        if (!target.startsWith(baseDir + path.sep) || !fs.existsSync(target)) {
          next();
          return;
        }

        res.setHeader("Content-Type", mimeForPdfjsAsset(target));
        res.setHeader("Cache-Control", "public, max-age=86400");
        fs.createReadStream(target).pipe(res);
      });
    },
    closeBundle() {
      const distPdfjs = path.resolve(rootDir, "dist/pdfjs");
      for (const subdir of PDFJS_SUBDIRS) {
        const src = path.resolve(pdfjsRoot, subdir);
        const dest = path.resolve(distPdfjs, subdir);
        if (fs.existsSync(src)) {
          fs.cpSync(src, dest, { recursive: true });
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfjsAssetsPlugin()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
