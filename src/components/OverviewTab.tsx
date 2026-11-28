import {
  ArrowRight,
  BookOpen,
  ExternalLink,
  FolderOpen,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  Table2,
  UploadCloud,
} from 'lucide-react';
import type { AppTab, ConnectionConfig, DashboardPayload } from '../types';

interface OverviewTabProps {
  connection: ConnectionConfig;
  dashboard: DashboardPayload | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigate: (tab: AppTab) => void;
}

function safeHttpsUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function OverviewTab({
  connection,
  dashboard,
  loading,
  onRefresh,
  onNavigate,
}: OverviewTabProps) {
  const summary = dashboard?.summary;
  const driveLink = safeHttpsUrl(summary?.driveFolderUrl);
  const sheetLink = safeHttpsUrl(summary?.spreadsheetUrl);

  return (
    <div className="space-y-8">
      {/* Hero Banner & Primary Entry */}
      <section className="ios-surface rounded-3xl p-6 sm:p-8 lg:p-10">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-medium tracking-wide text-slate-500">
              Departemen Urusan Wilayah dan Daerah · Portal Basis Pengetahuan
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900">
              Kendali Pengetahuan &amp; Layanan WhatsApp DUWD Tanya Bot
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Kelola dokumen sumber di Google Drive, indeks potongan lintas dokumen pada Google
              Sheets, dan pantau jawaban otomatis pemicu{' '}
              <span className="font-mono font-medium text-slate-900">
                {summary?.triggerKeyword || 'duwd-tanya'}
              </span>{' '}
              melalui Webhook MiPOS dengan sitasi ketat tanpa halusinasi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {connection.connected ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('documents')}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UploadCloud className="w-4 h-4" />
                  Unggah Dokumen Sumber
                </button>
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-100 text-slate-800 text-sm font-medium hover:bg-slate-200/80 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  Sinkronkan Data
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                Hubungkan Backend Apps Script
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Hairline Divider & Connection State Summary */}
        <div className="mt-7 pt-6 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="font-semibold text-slate-900">
              {connection.connected ? 'Terhubung ke Google Apps Script' : 'Belum terhubung ke Apps Script'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Status Bot:{' '}
              <strong className={summary?.botActive ? 'text-emerald-700' : 'text-slate-700'}>
                {connection.connected ? (summary?.botActive ? 'Aktif' : 'Nonaktif') : 'Menunggu koneksi'}
              </strong>
            </span>
            {summary?.geminiModel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{summary.geminiModel}</span>
              </>
            )}
            {summary?.serverTimeWita && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{summary.serverTimeWita}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {driveLink && (
              <a
                href={driveLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium text-[#0071E3] hover:underline whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Buka Folder Drive
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {sheetLink && (
              <a
                href={sheetLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium text-[#0071E3] hover:underline whitespace-nowrap"
              >
                <Table2 className="w-3.5 h-3.5" />
                Buka Google Sheets
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>
      </section>

      {/* 4-Column Metric Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="ios-surface rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Dokumen Sumber Aktif</p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {summary ? summary.activeDocuments : '—'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {summary
              ? `${summary.totalDocuments} total dokumen · ${summary.inactiveDocuments} nonaktif`
              : 'Hubungkan GAS untuk memuat'}
          </p>
        </div>

        <div className="ios-surface rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Potongan Indeks Aktif</p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {summary ? summary.activeChunks : '—'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {summary
              ? `Dari ${summary.totalChunks} halaman/slide/bagian`
              : 'Tersimpan di tab DocumentsIndex'}
          </p>
        </div>

        <div className="ios-surface rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Interaksi Tercatat (WITA)</p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {summary ? summary.totalChats : '—'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {summary
              ? `${summary.rateLimitedCount} dibatasi rate limiter`
              : 'Japri, grup WhatsApp & uji web'}
          </p>
        </div>

        <div className="ios-surface rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Kata Pemicu WhatsApp</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 truncate">
            {summary?.triggerKeyword || 'duwd-tanya'}
          </p>
          <p className="mt-2 text-xs text-slate-500">Berlaku di japri &amp; grup via MiPOS</p>
        </div>
      </section>

      {/* Two-Column Operational Split: Architecture Flow + Quick Action Shortcuts */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 ios-surface rounded-3xl p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              Alur Kerja Sistem Tanpa VPS
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Seluruh proses berjalan otomatis di infrastruktur Google (Apps Script, Drive, dan
              Sheets) sehingga bot tetap merespons dari HP meskipun laptop dalam keadaan mati.
            </p>

            <ol className="mt-6 space-y-5 divide-y divide-slate-200/70">
              <li className="pt-0 flex items-start gap-4">
                <span className="font-mono text-xs font-semibold text-[#0071E3] mt-0.5 tabular-nums">
                  01
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Pesan Masuk WhatsApp (Japri &amp; Grup) via MiPOS
                  </h3>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                    MiPOS (wa.mipos.id / ReChat) meneruskan webhook POST JSON ke endpoint Web App
                    Apps Script. Pesan tanpa kata kode{' '}
                    <span className="font-mono text-slate-800">duwd-tanya</span> langsung diabaikan
                    agar hemat kuota.
                  </p>
                </div>
              </li>

              <li className="pt-4 flex items-start gap-4">
                <span className="font-mono text-xs font-semibold text-[#0071E3] mt-0.5 tabular-nums">
                  02
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Verifikasi Keamanan &amp; Pembatas Request (Rate Limiter)
                  </h3>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                    <span className="font-mono text-slate-800">code.gs</span> memvalidasi{' '}
                    <span className="font-mono text-slate-800">WEBHOOK_SECRET</span> lalu mengecek
                    tab <span className="font-mono text-slate-800">RateLimit</span> dengan kunci
                    konkurensi. Jika terlalu cepat/sering, bot membalas pesan tunggu secara sopan.
                  </p>
                </div>
              </li>

              <li className="pt-4 flex items-start gap-4">
                <span className="font-mono text-xs font-semibold text-[#0071E3] mt-0.5 tabular-nums">
                  03
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Pencarian Lintas Dokumen &amp; Analisis Ketat Anti-Halusinasi
                  </h3>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Indeks <span className="font-mono text-slate-800">DocumentsIndex</span> memilih
                    potongan paling relevan secara seimbang dari beberapa dokumen berbeda untuk
                    analisis lintas dokumen maupun kutipan pasal spesifik, lalu mencantumkan sitasi
                    nama berkas dan halaman/slide/sheet.
                  </p>
                </div>
              </li>

              <li className="pt-4 flex items-start gap-4">
                <span className="font-mono text-xs font-semibold text-[#0071E3] mt-0.5 tabular-nums">
                  04
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Balasan Otomatis &amp; Pencatatan Log WITA
                  </h3>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Jawaban dikirim balik ke nomor pengirim atau grup tujuan melalui API MiPOS dan
                    dicatat rapi pada tab <span className="font-mono text-slate-800">ChatLogs</span>{' '}
                    dalam zona waktu WITA (Asia/Makassar).
                  </p>
                </div>
              </li>
            </ol>
          </div>
        </div>

        <div className="lg:col-span-5 ios-surface rounded-3xl p-6 sm:p-8 flex flex-col justify-between space-y-6">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">Akses Cepat Admin</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Kelola sumber pengetahuan, uji akurasi jawaban, atau salin skrip backend terbaru.
            </p>

            <div className="mt-6 divide-y divide-slate-200/75">
              <button
                type="button"
                onClick={() => onNavigate('documents')}
                className="w-full py-4 flex items-center justify-between gap-4 text-left group cursor-pointer"
              >
                <div className="flex items-start gap-3.5">
                  <UploadCloud className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 group-hover:text-[#0071E3] transition-colors">
                      Unggah Dokumen &amp; Tautkan Google Sheets
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      PDF, Word, Excel, CSV, PowerPoint, JPG/PNG ke folder Google Drive target
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0071E3] shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('tester')}
                className="w-full py-4 flex items-center justify-between gap-4 text-left group cursor-pointer"
              >
                <div className="flex items-start gap-3.5">
                  <MessageSquareText className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 group-hover:text-[#0071E3] transition-colors">
                      Uji Simulasi Tanya Bot
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tes narasi lintas dokumen &amp; cek kelengkapan sitasi langsung dari portal
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0071E3] shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('logs')}
                className="w-full py-4 flex items-center justify-between gap-4 text-left group cursor-pointer"
              >
                <div className="flex items-start gap-3.5">
                  <BookOpen className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 group-hover:text-[#0071E3] transition-colors">
                      Pantau Riwayat Chat &amp; Rate Limiter
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Filter japri/grup, lihat sitasi, unduh CSV, atau reset pembatas request
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0071E3] shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="w-full py-4 flex items-center justify-between gap-4 text-left group cursor-pointer"
              >
                <div className="flex items-start gap-3.5">
                  <ShieldCheck className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 group-hover:text-[#0071E3] transition-colors">
                      Kode code.gs, Struktur Sheet &amp; Panduan Deploy
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Salin backend Apps Script, atur folder Drive, dan konfigurasi Webhook MiPOS
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0071E3] shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200/80 text-xs text-slate-500 leading-relaxed">
            Kunci API Gemini, MiPOS API Key, dan Webhook Secret disimpan khusus di{' '}
            <span className="font-medium text-slate-700">Script Properties</span> Google Apps Script
            dan tidak pernah disimpan di kode antarmuka web.
          </div>
        </div>
      </section>
    </div>
  );
}
