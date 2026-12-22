// Bangun landing page ke dist/: isi URL situs dan nomor demo, buat data terstruktur, sitemap, dan robots.txt.
//
// Pakai:
//   SITUS_URL=https://domain-anda.id WA_DEMO=628xxxxxxxxxx node scripts/bangun.mjs
//
// Tanpa SITUS_URL, hasilnya untuk pratinjau lokal: halaman diberi noindex dan robots.txt menolak semua,
// supaya alamat sementara tidak pernah terindeks. Tanpa WA_DEMO, tombol demo dinonaktifkan dengan keterangan.
// Data terstruktur (fitur, tanya jawab) dibaca dari HTML yang tampil, jadi isinya selalu sama dengan halaman.
import { cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const akar = fileURLToPath(new URL('..', import.meta.url));
const src = `${akar}src`;
const dist = `${akar}dist`;

/** Durasi video alur (Remotion PosVideo: 1050 frame pada 30 fps). */
const DURASI_VIDEO = 'PT35S';
const NAMA = 'POS Restoran';

const produksi = Boolean(process.env.SITUS_URL);
const situs = (process.env.SITUS_URL ?? 'http://127.0.0.1:8765').replace(/\/+$/, '');
const wa = (process.env.WA_DEMO ?? '').replace(/\D/g, '');

if (produksi && !/^https:\/\/[^/]+/.test(situs)) {
    throw new Error(`SITUS_URL harus diawali https:// (didapat: ${situs}).`);
}
if (wa && !/^62\d{8,13}$/.test(wa)) {
    throw new Error(`WA_DEMO harus berformat 62xxxxxxxxxx (didapat: ${wa}).`);
}

const html = readFileSync(`${src}/index.html`, 'utf8');

const teksPolos = (s) => s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const ambilSatu = (pola, label) => {
    const hasil = html.match(pola);
    if (!hasil) throw new Error(`Tidak menemukan ${label} di src/index.html.`);
    return teksPolos(hasil[1]);
};

const judul = ambilSatu(/<title>([\s\S]*?)<\/title>/, '<title>');
const deskripsi = ambilSatu(/<meta name="description" content="([^"]*)"/, 'meta description');

const tanyaJawab = [...html.matchAll(/<details class="tanya-butir">\s*<summary>([\s\S]*?)<\/summary>\s*<div>([\s\S]*?)<\/div>\s*<\/details>/g)]
    .map(([, tanya, jawab]) => ({ tanya: teksPolos(tanya), jawab: teksPolos(jawab) }));

const fitur = [...html.matchAll(/<tr><th scope="row">(F\d+)<\/th><td>([\s\S]*?)<\/td><td class="ket">([\s\S]*?)<\/td><td><span class="badge (siap|menyusul)">/g)]
    .filter(([, , , , status]) => status === 'siap')
    .map(([, , nama, ket]) => `${teksPolos(nama)}: ${teksPolos(ket)}`);

if (tanyaJawab.length === 0 || fitur.length === 0) {
    throw new Error('Tanya jawab atau tabel fitur tidak terbaca; periksa struktur HTML-nya.');
}

const tangkapan = ['kasir', 'dapur', 'meja', 'laporan', 'tamu-menu', 'tamu-keranjang', 'tamu-status']
    .map((nama) => `${situs}/assets/${nama}.webp`);

const waktuVideo = statSync(`${src}/assets/alur-order.mp4`).mtime;
const hariIni = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const tanggalWib = (d) => `${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d)}T00:00:00+07:00`;

const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
        { '@type': 'WebSite', '@id': `${situs}/#situs`, url: `${situs}/`, name: NAMA, inLanguage: 'id-ID' },
        {
            '@type': 'WebPage',
            '@id': `${situs}/#halaman`,
            url: `${situs}/`,
            name: judul,
            description: deskripsi,
            inLanguage: 'id-ID',
            isPartOf: { '@id': `${situs}/#situs` },
            about: { '@id': `${situs}/#aplikasi` },
            primaryImageOfPage: { '@type': 'ImageObject', url: `${situs}/assets/og-image.jpg`, width: 1200, height: 630 },
            dateModified: hariIni,
        },
        {
            '@type': 'SoftwareApplication',
            '@id': `${situs}/#aplikasi`,
            name: NAMA,
            applicationCategory: 'BusinessApplication',
            applicationSubCategory: 'Point of sale restoran',
            operatingSystem: 'Browser web (tablet, PC, HP)',
            description: deskripsi,
            inLanguage: 'id-ID',
            featureList: fitur,
            screenshot: tangkapan,
        },
        {
            '@type': 'VideoObject',
            '@id': `${situs}/#video`,
            name: 'Satu order berjalan: dari meja ke dapur',
            description: 'Animasi 35 detik tanpa suara: kasir, pesanan dari meja lewat QR, papan dapur, dan laporan di POS Restoran.',
            thumbnailUrl: `${situs}/assets/poster-video.webp`,
            contentUrl: `${situs}/assets/alur-order.mp4`,
            uploadDate: tanggalWib(waktuVideo),
            duration: DURASI_VIDEO,
            inLanguage: 'id-ID',
        },
        {
            '@type': 'FAQPage',
            '@id': `${situs}/#tanya`,
            mainEntity: tanyaJawab.map(({ tanya, jawab }) => ({
                '@type': 'Question',
                name: tanya,
                acceptedAnswer: { '@type': 'Answer', text: jawab },
            })),
        },
    ],
};

const skripJsonLd = `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`;

const hasil = html
    .replaceAll('{{SITUS_URL}}', situs)
    .replaceAll('{{ROBOTS}}', produksi ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1' : 'noindex, nofollow')
    .replaceAll('{{WA_DEMO}}', wa)
    .replace('{{JSON_LD}}', skripJsonLd);

const sisa = hasil.match(/\{\{[A-Z_]+\}\}/);
if (sisa) throw new Error(`Penanda ${sisa[0]} belum terisi.`);

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(`${src}/assets`, `${dist}/assets`, { recursive: true });
for (const berkas of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png']) {
    cpSync(`${src}/${berkas}`, `${dist}/${berkas}`);
}
writeFileSync(`${dist}/index.html`, hasil);

writeFileSync(`${dist}/robots.txt`, produksi
    ? `User-agent: *\nAllow: /\n\nSitemap: ${situs}/sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n');

const gambarSitemap = [`${situs}/assets/og-image.jpg`, ...tangkapan]
    .map((url) => `    <image:image><image:loc>${url}</image:loc></image:image>`)
    .join('\n');
writeFileSync(`${dist}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${situs}/</loc>
    <lastmod>${hariIni}</lastmod>
${gambarSitemap}
  </url>
</urlset>
`);

console.log(`dist/ siap untuk ${situs}${produksi ? '' : ' (pratinjau: noindex)'}; ${fitur.length} fitur, ${tanyaJawab.length} tanya jawab${wa ? '' : '; WA_DEMO kosong, tombol demo nonaktif'}.`);
