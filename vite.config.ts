import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

// The text recognition for photos loads these files at runtime. By default it
// takes them from a CDN. The browser needs only one of the three core files.
const OCR_FILES = [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'tesseract.js-core/LICENSE',
  '@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz',
].map((file) => path.resolve(__dirname, 'node_modules', file));

/** Serves the files above from ocr/, in development and in the build. */
function localOcrFiles(): Plugin {
  return {
    name: 'local-ocr-files',
    configureServer(server) {
      server.middlewares.use('/ocr', (req, res, next) => {
        const name = req.url?.replace(/^\/|\?.*$/g, '');
        const file = OCR_FILES.find((f) => path.basename(f) === name);
        if (!file) {
          next();
          return;
        }
        if (file.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript');
        fs.createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const file of OCR_FILES) {
        this.emitFile({
          type: 'asset',
          fileName: `ocr/${path.basename(file)}`,
          source: fs.readFileSync(file),
        });
      }
    },
  };
}

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      localOcrFiles(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
