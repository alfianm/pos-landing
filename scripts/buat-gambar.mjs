// Render gambar Open Graph (1200×630) dan ikon PNG dengan Chromium, supaya hasilnya sama dengan di browser.
//
// Pakai: POS_REPO=/jalur/ke/repo/pos node scripts/buat-gambar.mjs
// Playwright dipinjam dari repo POS supaya landing page tidak punya dependency sendiri.
// favicon.ico dibuat dari PNG 32 px dengan ImageMagick bila tersedia.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = process.env.POS_REPO ?? '/Users/fahrin/projects/pos';
const { chromium } = createRequire(`${REPO}/package.json`)('@playwright/test');
const akar = fileURLToPath(new URL('..', import.meta.url));

const browser = await chromium.launch();

const og = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await og.goto(`file://${akar}scripts/og.html`);
await og.evaluate(() => document.fonts.ready);
await og.waitForLoadState('networkidle');
await og.screenshot({ path: `${akar}src/assets/og-image.jpg`, type: 'jpeg', quality: 86 });

for (const [nama, ukuran] of [['apple-touch-icon.png', 180], ['favicon-32.png', 32]]) {
    const ikon = await browser.newPage({ viewport: { width: ukuran, height: ukuran } });
    const svg = readFileSync(`${akar}src/favicon.svg`, 'utf8').replace('<svg ', `<svg width="${ukuran}" height="${ukuran}" `);
    await ikon.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`);
    await ikon.screenshot({ path: `${akar}src/${nama}`, omitBackground: true });
}

await browser.close();

try {
    execFileSync('magick', [`${akar}src/favicon-32.png`, '-define', 'icon:auto-resize=32,16', `${akar}src/favicon.ico`]);
} catch {
    console.warn('ImageMagick tidak ada; favicon.ico tidak diperbarui.');
}
execFileSync('rm', ['-f', `${akar}src/favicon-32.png`]);
console.log('Selesai: src/assets/og-image.jpg, src/apple-touch-icon.png, src/favicon.ico');
