// Sajikan dist/ di http://127.0.0.1:8765 untuk pratinjau lokal (font tidak termuat lewat file://).
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const PORT = Number(process.env.PORT ?? 8765);
const JENIS = {
    '.html': 'text/html; charset=utf-8', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
    '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
    '.woff2': 'font/woff2', '.mp4': 'video/mp4',
};

createServer((req, res) => {
    const jalur = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let berkas = join(dist, jalur);
    if (existsSync(berkas) && statSync(berkas).isDirectory()) berkas = join(berkas, 'index.html');
    if (!berkas.startsWith(dist) || !existsSync(berkas)) {
        res.writeHead(404).end('Tidak ditemukan');
        return;
    }
    res.writeHead(200, { 'Content-Type': JENIS[extname(berkas)] ?? 'application/octet-stream' });
    createReadStream(berkas).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`Pratinjau: http://127.0.0.1:${PORT}`));
