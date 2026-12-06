import { useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  Download,
  FileCode2,
  FolderArchive,
  Search,
  Square,
} from 'lucide-react';
import {
  FEATURE_BLUEPRINTS,
  type BlueprintCategory,
  type FeatureBlueprintItem,
} from '../data/featureBlueprints';
import type { ToastNotice } from '../types';

interface BlueprintsTabProps {
  onNotify: (kind: ToastNotice['kind'], title: string, message?: string) => void;
}

const CATEGORIES: ('Semua' | BlueprintCategory)[] = [
  'Semua',
  'Fondasi',
  'WhatsApp & Grup',
  'AI & Otomasi',
  'Kuota & Monitoring',
  'Master',
];

function triggerTextFileDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BlueprintsTab({ onNotify }: BlueprintsTabProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'Semua' | BlueprintCategory>('Semua');
  const [selectedId, setSelectedId] = useState<string>(FEATURE_BLUEPRINTS[0]?.id || '');
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return FEATURE_BLUEPRINTS.filter((item) => {
      if (category !== 'Semua' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.filename.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  const activeItem: FeatureBlueprintItem | undefined = useMemo(() => {
    return (
      filtered.find((item) => item.id === selectedId) ||
      FEATURE_BLUEPRINTS.find((item) => item.id === selectedId) ||
      filtered[0]
    );
  }, [filtered, selectedId]);

  const totalSizeKb = useMemo(() => {
    const sum = FEATURE_BLUEPRINTS.reduce((acc, item) => acc + parseFloat(item.sizeKb), 0);
    return sum.toFixed(1);
  }, []);

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllFiltered = () => {
    const filteredIds = filtered.map((item) => item.id);
    const allChecked =
      filteredIds.length > 0 && filteredIds.every((id) => checkedIds.includes(id));
    if (allChecked) {
      setCheckedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setCheckedIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const handleDownloadSingle = (item: FeatureBlueprintItem) => {
    triggerTextFileDownload(item.filename, item.content);
    onNotify('success', 'File .txt berhasil diunduh', item.filename);
  };

  const handleCopyContent = async (item: FeatureBlueprintItem) => {
    try {
      await navigator.clipboard.writeText(item.content);
      setCopiedId(item.id);
      onNotify('success', 'Isi blueprint disalin', `${item.filename} siap ditempel ke proyek baru.`);
      window.setTimeout(() => setCopiedId((curr) => (curr === item.id ? null : curr)), 2000);
    } catch {
      onNotify('error', 'Gagal menyalin ke clipboard', 'Silakan gunakan tombol Unduh .txt.');
    }
  };

  const handleDownloadBundle = (items: FeatureBlueprintItem[], bundleName: string) => {
    if (items.length === 0) return;
    const header =
      `BUNDEL BLUEPRINT FITUR DUWD - WA BOT (${items.length} MODUL)\n` +
      `Folder GitHub: feature-blueprints/\n` +
      `Cara Pakai   : Unggah file .txt ini ke proyek aplikasi baru Anda agar fitur yang dipilih diterapkan dengan standar yang sama.\n` +
      `Daftar Modul : ${items.map((i) => i.filename).join(', ')}\n\n`;
    const body = items.map((item) => item.content.trim()).join('\n\n\n');
    triggerTextFileDownload(bundleName, header + body + '\n');
    onNotify(
      'success',
      `Bundel ${items.length} modul berhasil diunduh`,
      `Tersimpan sebagai ${bundleName}`
    );
  };

  const checkedItems = useMemo(
    () => FEATURE_BLUEPRINTS.filter((item) => checkedIds.includes(item.id)),
    [checkedIds]
  );

  const allFilteredChecked =
    filtered.length > 0 && filtered.every((item) => checkedIds.includes(item.id));

  return (
    <div className="space-y-6">
      {/* Header Section */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Pustaka Modul Fitur (.TXT)
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-3xl">
            Seluruh spesifikasi arsitektur &amp; fitur aplikasi ini tersimpan otomatis di folder
            GitHub <code className="font-mono text-xs text-slate-800">feature-blueprints/</code>.
            Unduh satu per satu atau gabungkan beberapa modul untuk diunggah ke proyek aplikasi
            baru Anda.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {checkedItems.length > 0 && (
            <button
              type="button"
              onClick={() =>
                handleDownloadBundle(
                  checkedItems,
                  `duwd-modul-terpilih-${checkedItems.length}-fitur.txt`
                )
              }
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl border border-[#0071E3] bg-[#0071E3]/10 text-[#0071E3] text-xs sm:text-sm font-semibold hover:bg-[#0071E3]/15 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Unduh Terpilih ({checkedItems.length})
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              handleDownloadBundle(
                FEATURE_BLUEPRINTS,
                'duwd-semua-modul-fitur-lengkap.txt'
              )
            }
            className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062C4] active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
          >
            <FolderArchive className="w-4 h-4" />
            Unduh Semua ({FEATURE_BLUEPRINTS.length} Modul)
          </button>
        </div>
      </div>

      {/* Metadata Strip (Zero-Pill Clean Typography) */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500 border-b border-slate-200/80 pb-4 tabular-nums">
        <span>
          Total <strong className="font-semibold text-slate-800">{FEATURE_BLUEPRINTS.length}</strong>{' '}
          file .txt
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Folder GitHub:{' '}
          <strong className="font-mono font-semibold text-slate-800">/feature-blueprints/</strong>
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Total ukuran <strong className="font-semibold text-slate-800">{totalSizeKb} KB</strong>
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Terpilih untuk bundel:{' '}
          <strong className="font-semibold text-slate-800">{checkedItems.length} modul</strong>
        </span>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/60 rounded-xl overflow-x-auto">
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama fitur, endpoint, atau isi..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/25 focus:border-[#0071E3]"
            />
          </div>
          <button
            type="button"
            onClick={toggleSelectAllFiltered}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {allFilteredChecked ? (
              <CheckSquare className="w-4 h-4 text-[#0071E3]" />
            ) : (
              <Square className="w-4 h-4 text-slate-400" />
            )}
            {allFilteredChecked ? 'Batal Pilih' : 'Pilih Semua'}
          </button>
        </div>
      </div>

      {/* Main Split Grid: Left List + Right Live Preview Reader */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left List (5 cols on xl) */}
        <div className="xl:col-span-5 ios-surface rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/80 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Daftar File Blueprint ({filtered.length})
            </span>
            <span className="text-[11px] text-slate-500">Klik untuk pratinjau isi</span>
          </div>

          {filtered.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                Tidak ada modul yang cocok dengan pencarian.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategory('Semua');
                }}
                className="mt-3 text-xs font-semibold text-[#0071E3] hover:underline cursor-pointer"
              >
                Reset filter
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/70 max-h-[68vh] overflow-y-auto">
              {filtered.map((item) => {
                const isSelected = activeItem?.id === item.id;
                const isChecked = checkedIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className={`p-3.5 transition-colors flex items-start gap-3 ${
                      isSelected ? 'bg-[#0071E3]/[0.06]' : 'hover:bg-slate-50/90'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleCheck(item.id)}
                      aria-label={`Pilih ${item.title}`}
                      className="mt-0.5 text-slate-400 hover:text-[#0071E3] shrink-0 cursor-pointer"
                    >
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-[#0071E3]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <p
                          className={`text-sm font-semibold leading-snug ${
                            isSelected ? 'text-[#0071E3]' : 'text-slate-900'
                          }`}
                        >
                          {item.order}. {item.title}
                        </p>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {item.summary}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                        <span className="font-mono truncate max-w-[210px]">{item.filename}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.sizeKb} KB</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownloadSingle(item)}
                      title={`Unduh ${item.filename}`}
                      className="min-w-[34px] min-h-[34px] rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-[#0071E3] hover:border-[#0071E3]/40 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Live Reader Pane (7 cols on xl) */}
        <div className="xl:col-span-7 ios-surface rounded-2xl overflow-hidden flex flex-col">
          {activeItem ? (
            <>
              <div className="px-5 py-4 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                    <FileCode2 className="w-4 h-4 text-[#0071E3] shrink-0" />
                    <span className="font-mono truncate">{activeItem.repoPath}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{activeItem.lineCount} baris</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{activeItem.sizeKb} KB</span>
                  </div>
                  <h2 className="mt-1 text-base font-bold text-slate-900">
                    {activeItem.order}. {activeItem.title}
                  </h2>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyContent(activeItem)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {copiedId === activeItem.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Salin Isi
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadSingle(activeItem)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh .txt
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-5 bg-slate-950/[0.02] max-h-[65vh] overflow-auto">
                <pre className="font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap break-words">
                  {activeItem.content}
                </pre>
              </div>
            </>
          ) : (
            <div className="p-10 text-center text-sm text-slate-500">
              Pilih salah satu modul di sebelah kiri untuk membaca dan mengunduh file .txt.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
