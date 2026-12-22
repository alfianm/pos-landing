// Ambil ulang tangkapan layar asli aplikasi POS untuk landing page.
//
// Pakai: POS_REPO=/jalur/ke/repo/pos node scripts/ambil-tangkapan-layar.mjs [folder-keluaran]
// Butuh repo POS dengan `npm run build` sudah dijalankan dan MySQL hidup. Memakai database e2e
// (pos_restoran_e2e) yang dikosongkan ulang, sama seperti `npm run test:e2e`; data dev tidak tersentuh.
// Hasilnya PNG 2x; ubah ke WebP untuk src/assets, misalnya:
//   cwebp -q 80 -resize 1600 0 kasir.png -o src/assets/kasir.webp   (layar tablet)
//   cwebp -q 80 -resize 720 0 tamu-menu.png -o src/assets/tamu-menu.webp   (layar HP)
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const REPO = process.env.POS_REPO ?? '/Users/fahrin/projects/pos';
const OUT = process.argv[2] ?? 'tangkapan';
mkdirSync(OUT, { recursive: true });

const require = createRequire(`${REPO}/package.json`);
const { chromium, devices } = require('@playwright/test');
const { env, BASE_URL } = await import(`${REPO}/playwright.config.js`);

if (!env.DB_DATABASE.includes('e2e')) {
    throw new Error('Hanya boleh memakai database e2e.');
}

const artisan = (...args) => execFileSync('php', ['artisan', ...args], { cwd: REPO, env, stdio: 'inherit' });

artisan('migrate:fresh', '--seed', '--seeder=E2eSeeder', '--force');
artisan('tinker', '--execute', `
    App\\Models\\Setting::query()->update(['outlet_name' => 'Kedai Contoh']);
    App\\Models\\User::where('email', 'kasir@uji')->update(['name' => 'Dina']);
    App\\Models\\User::where('email', 'dapur@uji')->update(['name' => 'Bayu']);
    App\\Models\\User::where('email', 'admin@uji')->update(['name' => 'Rina']);
`);

const server = spawn('php', ['-S', '127.0.0.1:8010', '../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php'], { cwd: `${REPO}/public`, env, stdio: 'ignore' });
const reverb = spawn('php', ['artisan', 'reverb:start', '--host=127.0.0.1', '--port=8091'], { cwd: REPO, env, stdio: 'ignore' });
const tunggu = (ms) => new Promise((r) => setTimeout(r, ms));

for (let i = 0; i < 60; i++) {
    try {
        if ((await fetch(`${BASE_URL}/up`)).ok) break;
    } catch {}
    await tunggu(500);
}

const browser = await chromium.launch();

async function masuk(peran, pilihan = {}) {
    const konteks = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'id-ID', timezoneId: 'Asia/Jakarta', ...pilihan });
    const halaman = await konteks.newPage();
    await halaman.goto('/login');
    await halaman.getByLabel('Email').fill(`${peran}@uji`);
    await halaman.getByLabel('Kata sandi').fill('password');
    await halaman.getByRole('button', { name: 'Masuk' }).click();
    await halaman.waitForURL(/\/(kasir|dapur)$/);

    return halaman;
}

function api(halaman, method, path, body) {
    return halaman.evaluate(async ([method, path, body]) => {
        const xsrf = decodeURIComponent(document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? '');
        const r = await fetch(`/api/v1${path}`, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-XSRF-TOKEN': xsrf }, body: body === undefined ? undefined : JSON.stringify(body) });

        return { status: r.status, data: await r.json().catch(() => null) };
    }, [method, path, body]);
}

const cek = (label, r) => {
    if (r.status >= 300) console.log('GAGAL', label, r.status, JSON.stringify(r.data).slice(0, 300));
    return r.data?.data;
};

try {
    const admin = await masuk('admin');
    const kasir = await masuk('kasir');
    cek('buka kasir', await api(kasir, 'POST', '/cash-sessions', { opening_cash: 200_000 }));

    const produk = cek('produk', await api(kasir, 'GET', '/products?per_page=100'));
    const p = (nama) => produk.find((x) => x.name === nama);
    const opsi = (nama, grup, pilihan) => {
        const g = p(nama).option_groups?.find((x) => x.name === grup);
        return g ? [g.options.find((o) => o.name === pilihan).id] : [];
    };
    const item = (nama, qty, pilihan = [], note) => ({ product_id: p(nama).id, qty, option_ids: pilihan, note });

    // Order contoh untuk laporan: dibuat dulu, lalu disebar ke jam makan hari ini dan ditandai selesai.
    const isiLaporan = [[item('Kopi Tubruk', 2)], [item('Mie Ayam', 1), item('Air Mineral', 1)], [item('Latte', 2, opsi('Latte', 'Ukuran', 'Regular'))], [item('Roti Bakar', 1), item('Cokelat', 1)], [item('Nasi Goreng', 1, opsi('Nasi Goreng', 'Level pedas', 'Sedang')), item('Es Teh', 1, opsi('Es Teh', 'Gula', 'Normal'))], [item('Soto Ayam', 2), item('Nasi Putih', 2)], [item('Kopi Susu', 1, opsi('Kopi Susu', 'Ukuran', 'Regular')), item('Pisang Goreng', 1)], [item('Nasi Ayam Bakar', 1, opsi('Nasi Ayam Bakar', 'Level pedas', 'Pedas')), item('Teh Tarik', 1)]];
    for (let i = 0; i < 34; i++) {
        const o = cek('takeaway laporan', await api(kasir, 'POST', '/orders', { type: 'takeaway', items: isiLaporan[i % isiLaporan.length] }));
        cek('bayar', await api(kasir, 'POST', `/orders/${o.id}/payments/other`, { reference: 'CONTOH' }));
    }
    artisan('tinker', '--execute', `
        $jam = [10,11,11,12,12,12,12,12,12,13,13,13,13,13,14,14,15,16,16,17,17,18,18,18,18,19,19,19,19,19,19,20,20,21];
        foreach (App\\Models\\Order::query()->orderBy('created_at')->orderBy('id')->get()->values() as $i => $o) {
            $o->forceFill(['created_at' => now()->setTime($jam[$i % count($jam)], ($i * 7) % 60), 'status' => 'selesai'])->saveQuietly();
            $o->items()->update(['status' => 'disajikan']);
        }
    `);

    // Meja dengan kode yang sama seperti di video.
    const meja = {};
    for (const [kode, area] of [['A1', 'Indoor'], ['A2', 'Indoor'], ['A3', 'Indoor'], ['A4', 'Indoor'], ['B1', 'Teras'], ['B2', 'Teras']]) {
        meja[kode] = cek(`meja ${kode}`, await api(admin, 'POST', '/tables', { code: kode, area, capacity: 4 }));
    }

    const pesanDiDapur = async (kode, items) => {
        cek(`buka ${kode}`, await api(kasir, 'POST', `/tables/${meja[kode].id}/open`));
        const order = cek(`order ${kode}`, await api(kasir, 'POST', '/orders', { type: 'dine_in', table_id: meja[kode].id, items }));
        return cek(`konfirmasi ${kode}`, await api(kasir, 'POST', `/orders/${order.id}/confirm`)) ?? order;
    };

    const b1 = await pesanDiDapur('B1', [item('Mie Goreng', 2, opsi('Mie Goreng', 'Level pedas', 'Sedang')), item('Es Teh', 2, opsi('Es Teh', 'Gula', 'Sedikit'))]);
    await pesanDiDapur('A1', [item('Soto Ayam', 1), item('Nasi Putih', 1), item('Teh Tarik', 1)]);
    const a3 = await pesanDiDapur('A3', [item('Kopi Susu', 2, opsi('Kopi Susu', 'Ukuran', 'Large')), item('Nasi Goreng', 1, opsi('Nasi Goreng', 'Level pedas', 'Tidak pedas'), 'tanpa acar')]);
    const ta = cek('takeaway', await api(kasir, 'POST', '/orders', { type: 'takeaway', customer_name: 'Sari', items: [item('Pisang Goreng', 2, opsi('Pisang Goreng', 'Topping', 'Keju')), item('Americano', 1, opsi('Americano', 'Ukuran', 'Regular'))] }));
    cek('bayar TA', await api(kasir, 'POST', `/orders/${ta.id}/payments/other`, { reference: 'CONTOH' }));

    // Item B1 sudah dimasak (oleh akun dapur) supaya papan dapur menunjukkan tahap.
    const dapur = await masuk('dapur', { colorScheme: 'dark' });
    const detailB1 = cek('detail B1', await api(kasir, 'GET', `/orders/${b1.id}`));
    for (const it of detailB1.items) {
        cek('dimasak', await api(dapur, 'PATCH', `/orders/${b1.id}/items/${it.id}/status`, { status: 'dimasak' }));
    }

    // Kasir: keranjang takeaway dengan beberapa item.
    await kasir.goto('/kasir');
    for (const nama of ['Kopi Tubruk', 'Kopi Tubruk', 'Mie Ayam', 'Kentang Goreng']) {
        await kasir.getByRole('button', { name: new RegExp(`^${nama} Rp`) }).click();
        await tunggu(150);
    }
    await tunggu(800);
    await kasir.screenshot({ path: `${OUT}/kasir.png` });

    await kasir.goto('/meja');
    await tunggu(1200);
    await kasir.screenshot({ path: `${OUT}/meja.png` });

    await kasir.goto('/order-aktif');
    await tunggu(1000);
    await kasir.getByRole('button', { name: /^A3/ }).click().catch(() => {});
    await tunggu(1000);
    await kasir.screenshot({ path: `${OUT}/order-aktif.png` });

    await dapur.reload();
    await tunggu(1500);
    await dapur.screenshot({ path: `${OUT}/dapur.png` });

    await admin.goto('/laporan');
    await tunggu(2000);
    await admin.screenshot({ path: `${OUT}/laporan.png` });

    // Tamu di HP: menu meja Q1 lalu status setelah kirim pesanan.
    const hp = await browser.newContext({ ...devices['Pixel 7'], baseURL: BASE_URL, locale: 'id-ID', timezoneId: 'Asia/Jakarta' });
    const tamu = await hp.newPage();
    await tamu.goto(`/m/Q1?t=e2e-token-qr-meja-uji-0123456789abcdefghq1`);
    await tunggu(1500);
    await tamu.screenshot({ path: `${OUT}/tamu-menu.png` });
    await tamu.getByRole('button', { name: /^Teh Tarik, Rp/ }).click();
    await tunggu(500);
    await tamu.screenshot({ path: `${OUT}/tamu-detail.png` });
    await tamu.getByRole('dialog').getByRole('button', { name: /^Tambah Rp/ }).click();
    await tamu.getByRole('button', { name: /^Kopi Tubruk, Rp/ }).click();
    await tamu.getByRole('dialog').getByRole('button', { name: /^Tambah Rp/ }).click();
    await tamu.getByRole('button', { name: /^Keranjang/ }).click();
    await tunggu(5000);
    await tamu.screenshot({ path: `${OUT}/tamu-keranjang.png` });
    await tamu.getByRole('button', { name: /^Kirim pesanan/ }).click();
    await tamu.getByRole('button', { name: 'Ya, kirim' }).click();
    await tamu.getByText('Nomor pesanan').waitFor();
    await tunggu(6000);
    await tamu.screenshot({ path: `${OUT}/tamu-status.png` });

    await dapur.reload();
    await tunggu(1500);
    await dapur.screenshot({ path: `${OUT}/dapur-2.png` });
    console.log('SELESAI', a3?.order_no);
} finally {
    await browser.close();
    server.kill();
    reverb.kill();
}
