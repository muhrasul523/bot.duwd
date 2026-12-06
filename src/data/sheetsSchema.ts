export interface SheetColumnSpec {
  name: string;
  purpose: string;
  example: string;
}

export interface SheetTabSpec {
  tabName: string;
  summary: string;
  columns: SheetColumnSpec[];
}

export const GOOGLE_SHEETS_SCHEMA: SheetTabSpec[] = [
  {
    tabName: 'Documents',
    summary: 'Daftar master dokumen sumber dari unggahan Google Drive atau tautan Google Sheets, Google Docs, Google Slides, maupun Web.',
    columns: [
      { name: 'doc_id', purpose: 'ID unik dokumen', example: 'DOC-9A4F2C10' },
      { name: 'file_name', purpose: 'Nama dokumen / berkas tersimpan', example: 'RPKA DUWD 2027.pdf' },
      { name: 'citation_title', purpose: 'Judul sitasi / nama sumber yang ditampilkan bot di WA', example: 'RPKA DUWD 2027' },
      { name: 'file_type', purpose: 'Ekstensi atau tipe sumber', example: 'PDF / DOCX / XLSX / PPTX / GSHEET / GDOCS / WEB' },
      { name: 'source_mode', purpose: 'Asal sumber (file Drive atau tautan)', example: 'drive_upload / google_sheet_link / google_docs_link / web_link' },
      { name: 'drive_file_id', purpose: 'ID berkas asli di Google Drive', example: '1AbCdEfGhIjKlMnOpQrStUv' },
      { name: 'drive_url', purpose: 'Tautan langsung berkas atau halaman sumber', example: 'https://drive.google.com/file/d/...' },
      { name: 'folder_id', purpose: 'ID folder Drive tujuan penyimpanan', example: '1FolderIdTargetDuwd...' },
      { name: 'status', purpose: 'Status indeks (ACTIVE / INACTIVE)', example: 'ACTIVE' },
      { name: 'total_chunks', purpose: 'Jumlah halaman/slide/bagian terindeks', example: '14' },
      { name: 'uploaded_by', purpose: 'Nama pengunggah atau admin', example: 'Admin DUWD' },
      { name: 'uploaded_at_wita', purpose: 'Waktu unggah / pembaruan (WITA)', example: '2026-11-28 09:15:22 WITA' },
      { name: 'notes', purpose: 'Catatan singkat klasifikasi dokumen', example: 'Regulasi induk pembinaan daerah' },
    ],
  },
  {
    tabName: 'DocumentsIndex',
    summary: 'Indeks potongan teks terstruktur per halaman, slide, sheet, atau bagian untuk pencarian lintas dokumen & sitasi.',
    columns: [
      { name: 'chunk_id', purpose: 'ID unik potongan teks', example: 'DOC-9A4F2C10-C4' },
      { name: 'doc_id', purpose: 'Relasi ke doc_id pada tab Documents', example: 'DOC-9A4F2C10' },
      { name: 'file_name', purpose: 'Nama dokumen', example: 'RPKA DUWD 2027.pdf' },
      { name: 'citation_title', purpose: 'Judul sitasi resmi yang disebut bot di WA', example: 'RPKA DUWD 2027' },
      { name: 'location_label', purpose: 'Penanda lokasi potongan teks', example: 'Halaman 4 / Slide 7 / Bagian Web 1' },
      { name: 'chunk_order', purpose: 'Urutan potongan dalam dokumen', example: '4' },
      { name: 'content_text', purpose: 'Teks lengkap hasil ekstraksi / OCR', example: 'Pasal 12 ayat (1)...' },
      { name: 'keywords', purpose: 'Kata kunci utama terindeks otomatis', example: 'pasal, pembinaan, wilayah, program' },
      { name: 'status', purpose: 'Status ikut pencarian (ACTIVE / INACTIVE)', example: 'ACTIVE' },
      { name: 'updated_at_wita', purpose: 'Waktu pembaruan indeks (WITA)', example: '2026-11-28 09:15:22 WITA' },
    ],
  },
  {
    tabName: 'ChatLogs',
    summary: 'Riwayat seluruh pertanyaan duwd-tanya dari japri, grup WhatsApp, maupun uji web berwaktu WITA.',
    columns: [
      { name: 'log_id', purpose: 'ID unik log interaksi', example: 'LOG-71B3E821' },
      { name: 'timestamp_wita', purpose: 'Waktu kejadian (Asia/Makassar)', example: '2026-11-28 10:42:11 WITA' },
      { name: 'chat_type', purpose: 'Saluran pesan (private / group / web_test)', example: 'group' },
      { name: 'sender_id', purpose: 'Nomor WhatsApp pengirim', example: '6281234567890' },
      { name: 'sender_name', purpose: 'Nama profil pengirim', example: 'Koordinator Wilayah II' },
      { name: 'group_id', purpose: 'ID Grup WhatsApp (kosong bila japri)', example: '12036304219@g.us' },
      { name: 'group_name', purpose: 'Nama Grup WhatsApp', example: 'Koordinasi DUWD Pusat' },
      { name: 'question', purpose: 'Pertanyaan setelah kata kode duwd-tanya', example: 'Apa bunyi Pasal 12 dan program turunannya?' },
      { name: 'answer', purpose: 'Jawaban lengkap yang dikirim bot', example: 'Berdasarkan dokumen sumber...' },
      { name: 'citations', purpose: 'Daftar sumber dokumen & halaman yang dirujuk', example: 'Pedoman.pdf — Halaman 4; RKAT.xlsx — Sheet Program' },
      { name: 'status', purpose: 'SENT / RATE_LIMITED / NOT_FOUND / ERROR / TEST_OK', example: 'SENT' },
      { name: 'response_ms', purpose: 'Durasi pemrosesan dalam milidetik', example: '2840' },
      { name: 'error_detail', purpose: 'Rincian kendala jika terjadi error', example: '' },
    ],
  },
  {
    tabName: 'RateLimit',
    summary: 'Pelacak frekuensi permintaan per pengirim/grup untuk melindungi kuota API dan mencegah spam.',
    columns: [
      { name: 'actor_key', purpose: 'Kunci unik pengirim atau grup', example: 'group:12036304219@g.us / user:62812...' },
      { name: 'chat_type', purpose: 'Tipe ruang obrolan', example: 'group / private' },
      { name: 'window_start_ms', purpose: 'Awal jendela hitung (epoch ms)', example: '1764310000000' },
      { name: 'request_count', purpose: 'Jumlah request dalam jendela aktif', example: '3' },
      { name: 'last_request_ms', purpose: 'Waktu request terakhir (epoch ms)', example: '1764310120000' },
      { name: 'last_request_wita', purpose: 'Waktu request terakhir format WITA', example: '2026-11-28 10:42:11 WITA' },
      { name: 'blocked_count', purpose: 'Total penolakan karena melebihi batas', example: '1' },
    ],
  },
  {
    tabName: 'Settings',
    summary: 'Parameter kendali bot, Grup WA Admin, batas kuota harian, dan favicon yang dibaca dinamis oleh code.gs.',
    columns: [
      { name: 'setting_key', purpose: 'Nama kunci pengaturan', example: 'trigger_keyword / drive_folder_id / admin_group_id' },
      { name: 'setting_value', purpose: 'Nilai pengaturan aktif', example: 'duwd-tanya' },
      { name: 'description', purpose: 'Penjelasan fungsi pengaturan', example: 'Kata kode pemicu bot WhatsApp' },
      { name: 'updated_at_wita', purpose: 'Waktu perubahan terakhir (WITA)', example: '2026-11-28 08:30:00 WITA' },
    ],
  },
  {
    tabName: 'QuotaUsage',
    summary: 'Catatan harian (WITA) pemakaian request, token input/output Gemini, error 429, dan pesan WA keluar per model.',
    columns: [
      { name: 'date_wita', purpose: 'Tanggal pemakaian (WITA)', example: '2026-11-28' },
      { name: 'model_name', purpose: 'Nama model Gemini yang dipakai', example: 'gemini-2.5-flash' },
      { name: 'requests_total', purpose: 'Total permintaan ke Gemini API', example: '14' },
      { name: 'requests_success', purpose: 'Permintaan berhasil (HTTP 200)', example: '14' },
      { name: 'requests_429', purpose: 'Permintaan terkena batas kuota (HTTP 429)', example: '0' },
      { name: 'requests_error', purpose: 'Permintaan gagal lainnya', example: '0' },
      { name: 'input_tokens', purpose: 'Total token input (prompt + konteks dokumen)', example: '42150' },
      { name: 'output_tokens', purpose: 'Total token output (jawaban AI)', example: '6840' },
      { name: 'total_tokens', purpose: 'Total keseluruhan token harian', example: '48990' },
      { name: 'wa_messages_sent', purpose: 'Total pesan WhatsApp terkirim via MiPOS', example: '12' },
      { name: 'last_updated_wita', purpose: 'Waktu pembaruan terakhir (WITA)', example: '2026-11-28 16:45:10 WITA' },
    ],
  },
  {
    tabName: 'ApiKeys',
    summary: 'Daftar Multi-Key Pool Gemini (prioritas, status aktif/limit, & pemakaian harian). Nilai kunci rahasia asli disimpan aman di Script Properties, bukan di sel Sheet.',
    columns: [
      { name: 'key_id', purpose: 'ID unik slot API Key', example: 'KEY-A1B2C3D4' },
      { name: 'label', purpose: 'Nama label proyek / akun AI Studio', example: 'Utama - Project DUWD 1' },
      { name: 'key_masked', purpose: 'Potongan tersamarkan untuk tampilan aman', example: 'AIzaSy••••••x9K2' },
      { name: 'priority', purpose: 'Urutan prioritas rotasi (1 = utama)', example: '1' },
      { name: 'status', purpose: 'Status manual (ACTIVE / INACTIVE)', example: 'ACTIVE' },
      { name: 'health_state', purpose: 'Kondisi otomatis (READY / COOLDOWN / INVALID / DISABLED)', example: 'READY' },
      { name: 'cooldown_until_ms', purpose: 'Batas waktu jeda limit sementara (epoch ms)', example: '0' },
      { name: 'cooldown_until_wita', purpose: 'Waktu siap kembali format WITA', example: '' },
      { name: 'usage_today', purpose: 'Jumlah request hari ini pada kunci ini', example: '18' },
      { name: 'usage_date_wita', purpose: 'Tanggal WITA hitungan harian', example: '2026-11-28' },
      { name: 'total_requests', purpose: 'Total akumulasi request berhasil', example: '142' },
      { name: 'total_429', purpose: 'Jumlah kejadian limit 429 tercatat', example: '1' },
      { name: 'last_used_wita', purpose: 'Waktu terakhir kunci dipakai (WITA)', example: '2026-11-28 16:50:00 WITA' },
      { name: 'last_error', purpose: 'Catatan error/limit terakhir (tersanitasi)', example: '' },
      { name: 'notes', purpose: 'Catatan admin (misal akun Gmail proyek)', example: 'Akun Tim Wilayah 1' },
      { name: 'updated_at_wita', purpose: 'Waktu pembaruan baris (WITA)', example: '2026-11-28 16:50:00 WITA' },
    ],
  },
];

export interface ScriptPropertySpec {
  key: string;
  required: boolean;
  description: string;
  example: string;
}

export const SCRIPT_PROPERTIES_GUIDE: ScriptPropertySpec[] = [
  {
    key: 'GEMINI_API_KEY',
    required: true,
    description: 'API Key Gemini utama dari Google AI Studio (dapat ditambah Multi-Key lewat menu Pengaturan). Disimpan aman hanya di server Apps Script.',
    example: 'AIzaSy... (diambil dari aistudio.google.com)',
  },
  {
    key: 'WAPISENDER_API_KEY',
    required: true,
    description: 'API Key akun Wapisender (default gateway). Bisa diisi langsung dari Pengaturan → Bot & Gateway WA atau lewat Script Properties GAS.',
    example: 'wapi_live_xxxxxxxx',
  },
  {
    key: 'MIPOS_API_KEY',
    required: false,
    description: 'Opsional — hanya diperlukan jika penyedia gateway WA diganti ke ReChat / MiPOS (wa.mipos.id).',
    example: 'mipos_live_token_xxxx',
  },
  {
    key: 'WEBHOOK_SECRET',
    required: true,
    description: 'Kata sandi acak buatan admin yang ditempel pada URL Webhook (?secret=...) untuk memvalidasi request masuk dari Wapisender / ReChat.',
    example: 'duwd_wh_9821a7c4',
  },
  {
    key: 'ADMIN_TOKEN',
    required: true,
    description: 'Token rahasia buatan admin untuk mengautentikasi Portal Web Admin bot.duwd.web.id ke Apps Script.',
    example: 'duwd_admin_rahasia_2026',
  },
  {
    key: 'SPREADSHEET_ID',
    required: false,
    description: 'Opsional. Hanya diisi jika code.gs dibuat terpisah (standalone), tidak perlu diisi bila terikat langsung pada Spreadsheet.',
    example: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
  },
];

export interface DeployStep {
  step: number;
  title: string;
  details: string[];
}

export const DEPLOY_STEPS: DeployStep[] = [
  {
    step: 1,
    title: 'Siapkan Folder Google Drive & Google Sheets Induk',
    details: [
      'Buat satu folder khusus di Google Drive (misal: "DUWD - WA BOT - Arsip Sumber"), lalu salin tautan atau Folder ID-nya.',
      'Buat satu file Google Sheets baru (misal: "Indeks DUWD - WA BOT"). Biarkan kosong; seluruh 7 tab dan header kolom akan dibuat otomatis oleh skrip.',
    ],
  },
  {
    step: 2,
    title: 'Salin code.gs ke Google Apps Script & Aktifkan Drive API',
    details: [
      'Dari Google Sheets tersebut, buka menu Extensions > Apps Script.',
      'Hapus isi default editor, lalu tempel seluruh isi file code.gs (bisa disalin dari bagian Kode & Deploy atau langsung dari repositori GitHub).',
      'Di panel kiri editor Apps Script, klik ikon "+" pada Services > pilih "Drive API" > klik Add (diperlukan untuk ekstraksi otomatis berkas PDF, Word, Excel, dan PowerPoint).',
      'Pilih fungsi setupSpreadsheet pada toolbar atas lalu klik Run (izinkan akses Google Sheets & Google Drive saat diminta). Otomatis 7 tab (Documents, DocumentsIndex, ChatLogs, RateLimit, Settings, QuotaUsage, ApiKeys) akan terbentuk.',
    ],
  },
  {
    step: 3,
    title: 'Atur Script Properties (Kunci Rahasia di Server GAS)',
    details: [
      'Di editor Apps Script, buka Project Settings (ikon gerigi di kiri) > gulir ke Script Properties > klik Add script property.',
      'Tambahkan properti wajib: GEMINI_API_KEY, WAPISENDER_API_KEY (default gateway — atau bisa disimpan langsung dari tab Pengaturan Web), WEBHOOK_SECRET, dan ADMIN_TOKEN. Jika tetap ingin menggunakan ReChat / MiPOS sebagai cadangan, pertahankan juga MIPOS_API_KEY.',
    ],
  },
  {
    step: 4,
    title: 'Deploy Google Apps Script sebagai Web App',
    details: [
      'Klik tombol Deploy > New deployment (atau Manage deployments > Edit > New version untuk pembaruan) > pilih tipe Web app.',
      'Setel "Execute as" menjadi Me (akun pemilik Spreadsheet/Drive) dan "Who has access" menjadi Anyone (agar Webhook Wapisender/ReChat dan Portal Admin bot.duwd.web.id dapat mengaksesnya).',
      'Klik Deploy, lalu salin URL Web App yang berakhiran /exec.',
    ],
  },
  {
    step: 5,
    title: 'Push Portal ke GitHub & Aktifkan GitHub Pages (bot.duwd.web.id)',
    details: [
      'Push proyek ini dari Google AI Studio ke repositori GitHub (file code.gs dan public/CNAME sudah tersedia di repositori).',
      'Di GitHub repository > Settings > Pages, pastikan sumber GitHub Actions aktif dan Custom Domain mengarah ke bot.duwd.web.id dengan HTTPS aktif.',
      'Buka bot.duwd.web.id, masuk ke tab Pengaturan, tempel URL Web App (/exec) dan ADMIN_TOKEN, klik Hubungkan, lalu simpan Device Key & API Key Wapisender (atau konfigurasi ReChat), Folder Google Drive, dan daftar nomor Super Admin / Pengurus DUWD.',
    ],
  },
  {
    step: 6,
    title: 'Hubungkan URL Webhook ke Wapisender (Default) atau ReChat / MiPOS',
    details: [
      'Untuk Wapisender (Default): buka dashboard wapisender.id > menu Devices > klik Edit/Pengaturan pada perangkat WA Anda > isi Webhook URL dengan format: <URL_WEB_APP_EXEC>?secret=<WEBHOOK_SECRET_ANDA>, lalu aktifkan event pesan masuk (message). Anda juga dapat mengujinya lewat menu Webhook Tester di Wapisender.',
      'Untuk ReChat / MiPOS (Opsional): pilih penyedia ReChat / MiPOS di tab Pengaturan > Bot & Gateway WA, lalu pastikan Webhook URL di dashboard wa.mipos.id memakai format URL yang sama (<URL_WEB_APP_EXEC>?secret=<WEBHOOK_SECRET_ANDA>).',
      'Uji dari HP Anda di japri atau grup WhatsApp dengan mengirim pesan: "duwd-tanya [pertanyaan terkait dokumen resmi]". Bot akan langsung merespons meski laptop dalam keadaan mati.',
    ],
  },
];
