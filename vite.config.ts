// @ts-nocheck — ملف إعدادات بناء يعمل في Node
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// بعد البناء: نحقن قائمة ملفات dist الحقيقية (JS/CSS بأسمائها ذات البصمة)
// داخل sw.js ليخزّنها السيرفس ووركر مسبقًا — عمل كامل دون إنترنت بعد أول زيارة.
function offlinePrecache(): Plugin {
  return {
    name: 'offline-precache',
    apply: 'build',
    closeBundle() {
      const dist = join(process.cwd(), 'dist');
      const assets = readdirSync(join(dist, 'assets')).map((f) => `./assets/${f}`);
      // مقاطع صوت الأبيات: تُخزَّن مسبقًا ليشتغل السماع دون إنترنت
      try { assets.push(...readdirSync(join(dist, 'audio')).map((f) => `./audio/${f}`)); } catch {}
      const swPath = join(dist, 'sw.js');
      const sw = readFileSync(swPath, 'utf8').replace(
        '/*__PRECACHE_ASSETS__*/',
        assets.map((a) => `'${a}',`).join('\n  '),
      );
      writeFileSync(swPath, sw);
      // نسخة 404 لاستضافة GitHub Pages
      if (existsSync(join(dist, 'index.html'))) copyFileSync(join(dist, 'index.html'), join(dist, '404.html'));
      writeFileSync(join(dist, '.nojekyll'), '');
    },
  };
}

export default defineConfig({
  plugins: [react(), offlinePrecache()],
  base: '/huffaz_app/',
  build: { outDir: 'dist', sourcemap: false },
});
