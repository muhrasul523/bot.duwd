import { useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'compact' | 'icon';
}

export function PWAInstallButton({ variant = 'sidebar' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Jika sudah dibuka langsung sebagai aplikasi HP (standalone), sembunyikan tombol pasang
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        await install();
      } finally {
        setInstalling(false);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'icon' ? (
        <button
          type="button"
          onClick={handleClick}
          disabled={installing}
          title="Pasang Aplikasi HP (DUWD Bot)"
          aria-label="Pasang Aplikasi HP"
          className="w-full min-h-[40px] rounded-xl border border-[#0071E3]/30 bg-[#0071E3]/[0.08] text-[#0071E3] hover:bg-[#0071E3]/15 flex items-center justify-center transition-colors cursor-pointer"
        >
          <Smartphone className="w-[18px] h-[18px]" />
        </button>
      ) : variant === 'compact' ? (
        <button
          type="button"
          onClick={handleClick}
          disabled={installing}
          className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl border border-[#0071E3]/30 bg-[#0071E3]/[0.08] text-[#0071E3] text-xs font-semibold hover:bg-[#0071E3]/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{installing ? 'Memasang...' : 'Install HP'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          disabled={installing}
          className="w-full min-h-[42px] px-3.5 py-2.5 rounded-xl border border-[#0071E3]/30 bg-[#0071E3]/[0.08] text-[#0071E3] hover:bg-[#0071E3]/15 flex items-center justify-center gap-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>{installing ? 'Memasang...' : 'Install Aplikasi HP'}</span>
        </button>
      )}

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-[#0071E3] text-white flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="pwa-guide-title" className="text-base font-bold text-slate-900">
                    Pasang DUWD Bot di HP
                  </h2>
                  <p className="text-xs text-slate-500">
                    Buka langsung seperti aplikasi tanpa browser bar
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Tutup panduan pasang"
                className="min-w-[34px] min-h-[34px] rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm text-slate-700">
              {isIOS ? (
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-slate-900">
                    Untuk iPhone / iPad (Safari):
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed text-slate-600">
                    <li>
                      Pastikan halaman ini dibuka di browser <strong>Safari</strong>.
                    </li>
                    <li>
                      Ketuk ikon <strong>Bagikan (Share)</strong>{' '}
                      <Share className="inline w-3.5 h-3.5 text-[#0071E3] -mt-0.5" /> di bagian bawah
                      layar.
                    </li>
                    <li>
                      Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama</strong> (Add to
                      Home Screen).
                    </li>
                    <li>
                      Ketuk <strong>Tambah</strong> di pojok kanan atas — ikon{' '}
                      <strong>DUWD Bot</strong> akan langsung muncul di layar utama HP Anda.
                    </li>
                  </ol>
                </div>
              ) : isAndroid ? (
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-slate-900">
                    Untuk HP Android (Google Chrome / Edge):
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed text-slate-600">
                    <li>
                      Ketuk ikon menu <strong>titik tiga</strong>{' '}
                      <MoreVertical className="inline w-3.5 h-3.5 text-slate-700 -mt-0.5" /> di
                      pojok kanan atas Chrome.
                    </li>
                    <li>
                      Pilih <strong>Tambahkan ke layar utama</strong> atau{' '}
                      <strong>Instal aplikasi</strong>.
                    </li>
                    <li>
                      Ketuk <strong>Instal</strong>, lalu buka langsung dari ikon{' '}
                      <strong>DUWD Bot</strong> di layar depan HP Anda.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                    <p className="text-xs font-semibold text-slate-900">Di HP Android (Chrome):</p>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      Buka <span className="font-mono text-slate-800">bot.duwd.web.id</span> di
                      Chrome → ketuk tombol <strong>Install HP</strong> atau menu titik tiga →{' '}
                      <strong>Instal aplikasi</strong>.
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                    <p className="text-xs font-semibold text-slate-900">Di iPhone / iPad (Safari):</p>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      Buka di Safari → ketuk tombol <strong>Bagikan (Share)</strong> → pilih{' '}
                      <strong>Tambahkan ke Layar Utama</strong>.
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                    <p className="text-xs font-semibold text-slate-900">Di Laptop (Chrome / Edge):</p>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      Klik ikon <strong>Install</strong> di ujung kanan address bar browser untuk
                      memasang sebagai aplikasi desktop.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[42px] rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-5 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Mode Offline — Periksa koneksi internet untuk menyinkronkan data.</span>
    </div>
  );
}
