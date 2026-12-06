import bp00 from '../../feature-blueprints/00-setup-awal-github-pages-anti-blank-dan-mobile-pwa.txt?raw';
import bp01 from '../../feature-blueprints/01-arsitektur-gas-sheets-github-pages.txt?raw';
import bp02 from '../../feature-blueprints/02-gateway-wapisender-dan-rechat-dual-provider.txt?raw';
import bp03 from '../../feature-blueprints/03-fitur-ai-rag-dokumen-dan-cache-pintar.txt?raw';
import bp04 from '../../feature-blueprints/04-fitur-balas-otomatis-trigger-dan-akses-peran.txt?raw';
import bp05 from '../../feature-blueprints/05-fitur-manajemen-grup-wa-dan-buat-grup-antiban.txt?raw';
import bp06 from '../../feature-blueprints/06-fitur-cek-keaktifan-nomor-wa-massal.txt?raw';
import bp07 from '../../feature-blueprints/07-fitur-kuota-api-key-pool-dan-rotasi-otomatis.txt?raw';
import bp08 from '../../feature-blueprints/08-fitur-grup-admin-bot-dan-perintah-cek-kuota.txt?raw';
import bp09 from '../../feature-blueprints/09-fitur-uji-bot-simulasi-dan-riwayat-log.txt?raw';
import bp10 from '../../feature-blueprints/10-panduan-master-gabungan-semua-fitur.txt?raw';

export type BlueprintCategory =
  | 'Fondasi'
  | 'WhatsApp & Grup'
  | 'AI & Otomasi'
  | 'Kuota & Monitoring'
  | 'Master';

export interface FeatureBlueprintItem {
  id: string;
  order: string;
  filename: string;
  repoPath: string;
  title: string;
  category: BlueprintCategory;
  summary: string;
  content: string;
  lineCount: number;
  sizeKb: string;
}

function createItem(
  id: string,
  order: string,
  filename: string,
  title: string,
  category: BlueprintCategory,
  summary: string,
  rawContent: string
): FeatureBlueprintItem {
  const normalized = rawContent.replace(/\r\n/g, '\n').trim() + '\n';
  const lineCount = normalized.split('\n').length;
  const bytes = new TextEncoder().encode(normalized).length;
  return {
    id,
    order,
    filename,
    repoPath: `feature-blueprints/${filename}`,
    title,
    category,
    summary,
    content: normalized,
    lineCount,
    sizeKb: (bytes / 1024).toFixed(1),
  };
}

export const FEATURE_BLUEPRINTS: FeatureBlueprintItem[] = [
  createItem(
    'bp-00',
    '00',
    '00-setup-awal-github-pages-anti-blank-dan-mobile-pwa.txt',
    'Setup Awal GitHub Pages (Langsung Jalan) & Mobile App PWA',
    'Fondasi',
    'Panduan lengkap anti layar putih & anti 404 saat push pertama (base ./, npm --legacy-peer-deps, deploy.yml, 404.html, CNAME, ErrorBoundary) + opsi Mobile App PWA siap install di HP Android & iPhone.',
    bp00
  ),
  createItem(
    'bp-01',
    '01',
    '01-arsitektur-gas-sheets-github-pages.txt',
    'Arsitektur GAS, Sheets, Drive & GitHub Pages',
    'Fondasi',
    'Pemisahan Frontend-Backend, LockService, pemetaan kolom dinamis, anti layar putih, 404, favicon, dan OG WhatsApp.',
    bp01
  ),
  createItem(
    'bp-02',
    '02',
    '02-gateway-wapisender-dan-rechat-dual-provider.txt',
    'Dual Gateway WA (Wapisender + ReChat) & Reaksi Pintar',
    'WhatsApp & Grup',
    'Integrasi Wapisender default + ReChat fallback, anti-429 backoff, quote penanya, dan siklus reaksi ⏳ → ✅ → hapus otomatis 2 menit.',
    bp02
  ),
  createItem(
    'bp-03',
    '03',
    '03-fitur-ai-rag-dokumen-dan-cache-pintar.txt',
    'Fitur AI Berbasis Dokumen (RAG), Cache & Small-Talk',
    'AI & Otomasi',
    'Arsip multi-format Drive & Link, chunking + sitasi ketat sumber, sapaan sopan 0-token, answer cache, dan follow-up memory.',
    bp03
  ),
  createItem(
    'bp-04',
    '04',
    '04-fitur-balas-otomatis-trigger-dan-akses-peran.txt',
    'Balas Otomatis WA, Kata Kunci Pemicu & Hak Akses Peran',
    'AI & Otomasi',
    'Filter cepat tanpa buka Sheet, anti-duplikat atomik, antrean FIFO global, peran Super Admin / Admin / Publik, dan rate limiter.',
    bp04
  ),
  createItem(
    'bp-05',
    '05',
    '05-fitur-manajemen-grup-wa-dan-buat-grup-antiban.txt',
    'Manajemen Grup WA & Buat Grup Massal Anti-Ban',
    'WhatsApp & Grup',
    'Daftar grup & peserta (raw JID + Whatsmeow parser), buat grup & tambah peserta bertahap (saved/unsaved + invite link), tetap jalan saat pindah tab.',
    bp05
  ),
  createItem(
    'bp-06',
    '06',
    '06-fitur-cek-keaktifan-nomor-wa-massal.txt',
    'Cek Keaktifan Nomor WhatsApp Massal + Ekspor Excel',
    'WhatsApp & Grup',
    'Validasi batch array phones anti-500 dari Manual, Excel/CSV + template, Scrap Grup, dan Pengurus; filter aktif/tidak aktif & kirim ke Buat Grup.',
    bp06
  ),
  createItem(
    'bp-07',
    '07',
    '07-fitur-kuota-api-key-pool-dan-rotasi-otomatis.txt',
    'Monitoring Kuota & Pool Multi API Key Gemini',
    'Kuota & Monitoring',
    'Pelacakan request/token harian WITA, rotasi & cooldown otomatis banyak API Key saat HTTP 429, fallback model, dan pesan istirahat otomatis.',
    bp07
  ),
  createItem(
    'bp-08',
    '08',
    '08-fitur-grup-admin-bot-dan-perintah-cek-kuota.txt',
    'Grup Admin Bot Terpusat & Perintah Cek Kuota WA',
    'Kuota & Monitoring',
    'Pengaturan Grup Admin 1 pintu, perintah "cek kuota" format ringkas langsung dari grup WA, serta notifikasi kuota otomatis/kritis.',
    bp08
  ),
  createItem(
    'bp-09',
    '09',
    '09-fitur-uji-bot-simulasi-dan-riwayat-log.txt',
    'Tab Uji Bot Simulasi, Riwayat Log & Diagnostik Webhook',
    'Kuota & Monitoring',
    'Simulasi tanya AI + sitasi + latensi tanpa kirim WA, log percakapan terfilter, serta 3 jejak diagnostik webhook terpisah.',
    bp09
  ),
  createItem(
    'bp-10',
    '10',
    '10-panduan-master-gabungan-semua-fitur.txt',
    'Panduan Master Gabungan Semua Fitur',
    'Master',
    'Ringkasan arsitektur lengkap seluruh modul, sheet, script properties, dan tips memilih modul saat membangun aplikasi baru.',
    bp10
  ),
];
