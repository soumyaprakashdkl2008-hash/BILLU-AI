// Builds static frontend bundle for Vercel CDN while proxying backend API routes to Render.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'dist-vercel');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

// Clean previous build output safely
if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// 1. Copy public/ assets (HTML, CSS, JS, icons)
copyDir(path.join(root, 'public'), outDir);

// 2. Copy Three.js build files expected at /vendor/three/*
copyDir(path.join(root, 'node_modules', 'three', 'build'), path.join(outDir, 'vendor', 'three'));

// 3. Copy single-source-of-truth planet registry expected at /config/planets.js
const configOut = path.join(outDir, 'config');
fs.mkdirSync(configOut, { recursive: true });
fs.copyFileSync(path.join(root, 'config', 'planets.js'), path.join(configOut, 'planets.js'));

console.log(`Built Vercel frontend bundle in ${outDir}`);
