import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Link2,
  Loader2,
  Power,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  deleteDocumentRecord,
  extractDriveIdFromInput,
  formatBytes,
  linkExternalGoogleSheet,
  readFileAsBase64WithProgress,
  syncExternalGoogleSheet,
  toggleDocumentActiveStatus,
  uploadDocumentToGas,
} from '../services/gasApi';
import type {
  AppTab,
  ConnectionConfig,
  DashboardPayload,
  DocumentRecord,
  UploadProgressState,
} from '../types';

interface DocumentsTabProps {
  connection: ConnectionConfig;
  dashboard: DashboardPayload | null;
  loading: boolean;
  onRefresh: () => void;
  onDashboardUpdate: (data: DashboardPayload) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string, message?: string) => void;
  onNavigate: (tab: AppTab) => void;
}

const ACCEPTED_EXTENSIONS = '.pdf,.docx,.doc,.xlsx,.xls,.csv,.pptx,.ppt,.jpg,.jpeg,.png,.webp,.txt';
const MAX_UPLOAD_MB = 18;

function safeHttpsUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function DocumentsTab({
  connection,
  dashboard,
  loading,
  onRefresh,
  onDashboardUpdate,
  onNotify,
  onNavigate,
}: DocumentsTabProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploadedBy, setUploadedBy] = useState('Admin DUWD');
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState>({
    active: false,
    fileName: '',
    percent: 0,
    stageLabel: '',
    detail: '',
  });

  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [sheetTitleInput, setSheetTitleInput] = useState('');
  const [sheetNotesInput, setSheetNotesInput] = useState('');
  const [linkingSheet, setLinkingSheet] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const documents = dashboard?.documents ?? [];
  const driveFolderId = dashboard?.summary.driveFolderId || '';
  const driveFolderLink = safeHttpsUrl(dashboard?.summary.driveFolderUrl);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (statusFilter !== 'ALL' && doc.status !== statusFilter) return false;
      if (!q) return true;
      return (
        doc.file_name.toLowerCase().includes(q) ||
        doc.file_type.toLowerCase().includes(q) ||
        (doc.notes || '').toLowerCase().includes(q) ||
        doc.doc_id.toLowerCase().includes(q)
      );
    });
  }, [documents, searchQuery, statusFilter]);

  function handleFilePicked(file: File | null) {
    if (!file) return;
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      onNotify(
        'error',
        'Ukuran berkas terlalu besar',
        `Batas aman unggahan langsung ke Apps Script adalah ${MAX_UPLOAD_MB} MB per berkas.`
      );
      return;
    }
    setSelectedFile(file);
  }

  async function handleUploadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!connection.connected) {
      onNotify('info', 'Backend belum terhubung', 'Hubungkan URL Web App GAS terlebih dahulu.');
      onNavigate('settings');
      return;
    }
    if (!selectedFile) {
      onNotify('info', 'Pilih berkas terlebih dahulu');
      return;
    }
    if (!driveFolderId) {
      onNotify(
        'error',
        'Folder Google Drive belum diatur',
        'Atur Tautan atau ID Folder Google Drive pada menu Pengaturan & Deploy terlebih dahulu.'
      );
      onNavigate('settings');
      return;
    }

    let progressTimer: number | null = null;
    try {
      setUploadProgress({
        active: true,
        fileName: selectedFile.name,
        percent: 8,
        stageLabel: 'Membaca berkas dari perangkat...',
        detail: `${formatBytes(selectedFile.size)}`,
      });

      const base64Data = await readFileAsBase64WithProgress(selectedFile, (readPct) => {
        setUploadProgress((prev) => ({
          ...prev,
          percent: Math.max(10, Math.round(readPct * 0.35)),
          stageLabel: 'Menyiapkan data berkas...',
        }));
      });

      setUploadProgress({
        active: true,
        fileName: selectedFile.name,
        percent: 42,
        stageLabel: 'Mengunggah ke Google Drive & mengekstrak teks...',
        detail: 'Menyimpan berkas asli ke folder Drive lalu mengindeks halaman/slide/sheet ke Google Sheets.',
      });

      // Animasi progress realistis selama server GAS memproses ekstraksi/OCR
      progressTimer = window.setInterval(() => {
        setUploadProgress((prev) => {
          if (!prev.active || prev.percent >= 92) return prev;
          const next = Math.min(92, prev.percent + 4);
          return {
            ...prev,
            percent: next,
            stageLabel:
              next < 68
                ? 'Menyimpan berkas asli di Google Drive...'
                : 'Mengekstrak & mengindeks potongan ke DocumentsIndex...',
          };
        });
      }, 900);

      const { record, dashboard: updatedDashboard } = await uploadDocumentToGas(
        connection.webAppUrl,
        connection.adminToken,
        {
          fileName: selectedFile.name,
          mimeType: selectedFile.type || 'application/octet-stream',
          base64Data,
          folderId: driveFolderId,
          notes: uploadNotes.trim(),
          uploadedBy: uploadedBy.trim() || 'Admin DUWD',
        }
      );

      if (progressTimer) window.clearInterval(progressTimer);
      setUploadProgress({
        active: true,
        fileName: selectedFile.name,
        percent: 100,
        stageLabel: 'Selesai diunggah & terindeks!',
        detail: `${record.total_chunks} bagian tersimpan ke Google Sheets dan berkas asli ada di Drive.`,
      });

      onDashboardUpdate(updatedDashboard);
      onNotify(
        'success',
        'Dokumen berhasil diindeks',
        `${record.file_name} (${record.total_chunks} bagian) kini aktif untuk duwd-tanya.`
      );
      setSelectedFile(null);
      setUploadNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';

      window.setTimeout(() => {
        setUploadProgress({ active: false, fileName: '', percent: 0, stageLabel: '', detail: '' });
      }, 2400);
    } catch (err) {
      if (progressTimer) window.clearInterval(progressTimer);
      setUploadProgress({ active: false, fileName: '', percent: 0, stageLabel: '', detail: '' });
      onNotify(
        'error',
        'Gagal mengunggah dokumen',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menghubungi Apps Script.'
      );
    }
  }

  async function handleLinkSheetSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!connection.connected) {
      onNotify('info', 'Backend belum terhubung', 'Hubungkan URL Web App GAS terlebih dahulu.');
      onNavigate('settings');
      return;
    }
    const parsedId = extractDriveIdFromInput(sheetUrlInput);
    if (!parsedId) {
      onNotify(
        'error',
        'Tautan atau ID Google Sheets tidak valid',
        'Tempel URL lengkap Google Sheets (https://docs.google.com/spreadsheets/d/...) atau ID-nya.'
      );
      return;
    }

    setLinkingSheet(true);
    try {
      const { record, dashboard: updatedDashboard } = await linkExternalGoogleSheet(
        connection.webAppUrl,
        connection.adminToken,
        {
          sheetUrlOrId: sheetUrlInput.trim(),
          title: sheetTitleInput.trim(),
          notes: sheetNotesInput.trim(),
          uploadedBy: uploadedBy.trim() || 'Admin DUWD',
        }
      );
      onDashboardUpdate(updatedDashboard);
      onNotify(
        'success',
        'Google Sheets berhasil ditautkan',
        `${record.file_name} (${record.total_chunks} bagian) telah diindeks.`
      );
      setSheetUrlInput('');
      setSheetTitleInput('');
      setSheetNotesInput('');
    } catch (err) {
      onNotify(
        'error',
        'Gagal menautkan Google Sheets',
        err instanceof Error ? err.message : 'Pastikan akun GAS memiliki izin baca ke Spreadsheet tersebut.'
      );
    } finally {
      setLinkingSheet(false);
    }
  }

  async function handleToggleStatus(doc: DocumentRecord) {
    setBusyDocId(doc.doc_id);
    try {
      const nextStatus = doc.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      const updated = await toggleDocumentActiveStatus(
        connection.webAppUrl,
        connection.adminToken,
        doc.doc_id,
        nextStatus
      );
      onDashboardUpdate(updated);
      onNotify(
        'success',
        nextStatus === 'ACTIVE' ? 'Dokumen diaktifkan' : 'Dokumen dinonaktifkan',
        `${doc.file_name} kini berstatus ${nextStatus === 'ACTIVE' ? 'Aktif' : 'Nonaktif'}.`
      );
    } catch (err) {
      onNotify('error', 'Gagal mengubah status', err instanceof Error ? err.message : '');
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleSyncSheet(doc: DocumentRecord) {
    setBusyDocId(doc.doc_id);
    try {
      const updated = await syncExternalGoogleSheet(
        connection.webAppUrl,
        connection.adminToken,
        doc.doc_id
      );
      onDashboardUpdate(updated);
      onNotify('success', 'Indeks Google Sheets diperbarui', `${doc.file_name} berhasil diperbarui.`);
    } catch (err) {
      onNotify('error', 'Gagal memperbarui Sheet', err instanceof Error ? err.message : '');
    } finally {
      setBusyDocId(null);
    }
  }

  async function handleConfirmDelete(doc: DocumentRecord, trashDriveFile: boolean) {
    setBusyDocId(doc.doc_id);
    try {
      const updated = await deleteDocumentRecord(
        connection.webAppUrl,
        connection.adminToken,
        doc.doc_id,
        trashDriveFile
      );
      onDashboardUpdate(updated);
      setConfirmDeleteId(null);
      onNotify(
        'success',
        'Dokumen dihapus dari indeks',
        trashDriveFile
          ? `${doc.file_name} dihapus dari indeks dan dipindahkan ke sampah Drive.`
          : `${doc.file_name} dihapus dari indeks (berkas asli tetap tersimpan di Drive).`
      );
    } catch (err) {
      onNotify('error', 'Gagal menghapus dokumen', err instanceof Error ? err.message : '');
    } finally {
      setBusyDocId(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header & Target Drive Notice */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Dokumen Sumber &amp; Indeks Pengetahuan
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Berkas asli disimpan ke folder Google Drive DUWD, sedangkan ekstraksi teks terstruktur
            diindeks per halaman/slide/sheet ke Google Sheets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {driveFolderId ? (
            driveFolderLink && (
              <a
                href={driveFolderLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0071E3] hover:underline whitespace-nowrap"
              >
                <FolderOpen className="w-4 h-4" />
                Folder Drive ({driveFolderId.slice(0, 10)}...)
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 hover:underline whitespace-nowrap cursor-pointer"
            >
              <FolderOpen className="w-4 h-4" />
              Atur Folder Google Drive
            </button>
          )}

          {connection.connected && (
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/90 text-xs font-semibold text-slate-800 hover:bg-white disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {loading ? 'Memuat...' : 'Perbarui'}
            </button>
          )}
        </div>
      </div>

      {/* Upload & Link Sheet Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Upload File Form */}
        <form
          onSubmit={handleUploadSubmit}
          className="lg:col-span-7 ios-surface rounded-3xl p-6 sm:p-7 flex flex-col justify-between space-y-5"
        >
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Unggah Dokumen ke Google Drive
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Mendukung PDF, Word (DOCX/DOC), Excel (XLSX/XLS), CSV, PowerPoint (PPTX/PPT), dan
                gambar JPG/PNG (OCR otomatis).
              </p>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const dropped = e.dataTransfer.files?.[0] || null;
                handleFilePicked(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`rounded-2xl border border-dashed px-5 py-8 text-center transition-colors cursor-pointer ${
                dragOver
                  ? 'border-[#0071E3] bg-sky-50/70'
                  : 'border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_EXTENSIONS}
                className="hidden"
                onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
              />
              <UploadCloud className="w-8 h-8 text-[#0071E3] mx-auto" />
              {selectedFile ? (
                <div className="mt-3 space-y-1">
                  <p className="text-sm font-semibold text-slate-900 break-all">
                    {selectedFile.name}
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {formatBytes(selectedFile.size)} · Klik untuk mengganti berkas
                  </p>
                </div>
              ) : (
                <div className="mt-3 space-y-1">
                  <p className="text-sm font-semibold text-slate-800">
                    Seret berkas ke sini atau klik untuk memilih
                  </p>
                  <p className="text-xs text-slate-500">
                    PDF, DOCX, XLSX, CSV, PPTX, JPG, PNG · Maksimal {MAX_UPLOAD_MB} MB
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Catatan / Klasifikasi Dokumen (Opsional)
                </label>
                <input
                  type="text"
                  value={uploadNotes}
                  onChange={(e) => setUploadNotes(e.target.value)}
                  placeholder="Contoh: Pedoman Pembinaan Wilayah 2026"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/90 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nama Pengunggah
                </label>
                <input
                  type="text"
                  value={uploadedBy}
                  onChange={(e) => setUploadedBy(e.target.value)}
                  placeholder="Admin DUWD"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/90 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>
            </div>

            {/* Progress Bar Indikator Upload & Ekstraksi */}
            {uploadProgress.active && (
              <div className="pt-2 space-y-2" role="status" aria-live="polite">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800 truncate">
                    {uploadProgress.stageLabel}
                  </span>
                  <span className="font-mono font-semibold text-[#0071E3] tabular-nums shrink-0">
                    {uploadProgress.percent}%
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0071E3] transition-all duration-300 ease-out"
                    style={{ width: `${uploadProgress.percent}%` }}
                  />
                </div>
                {uploadProgress.detail && (
                  <p className="text-xs text-slate-500">{uploadProgress.detail}</p>
                )}
              </div>
            )}
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              {connection.connected
                ? 'Tersimpan otomatis ke folder Drive & tab DocumentsIndex'
                : 'Hubungkan backend Apps Script untuk mulai mengunggah'}
            </span>
            <button
              type="submit"
              disabled={!selectedFile || uploadProgress.active}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {uploadProgress.active ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UploadCloud className="w-4 h-4" />
              )}
              {uploadProgress.active ? 'Memproses...' : 'Unggah & Indeks Sekarang'}
            </button>
          </div>
        </form>

        {/* Link External Google Sheets Form */}
        <form
          onSubmit={handleLinkSheetSubmit}
          className="lg:col-span-5 ios-surface rounded-3xl p-6 sm:p-7 flex flex-col justify-between space-y-5"
        >
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Hubungkan Google Sheets Sumber
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Daftarkan tautan atau ID Google Sheets yang sudah ada (misal daftar program,
                anggaran, atau direktori wilayah) agar bisa diperbarui kapan saja.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Tautan atau ID Google Sheets
              </label>
              <input
                type="text"
                value={sheetUrlInput}
                onChange={(e) => setSheetUrlInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/90 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Judul Dokumen Sitasi (Opsional)
              </label>
              <input
                type="text"
                value={sheetTitleInput}
                onChange={(e) => setSheetTitleInput(e.target.value)}
                placeholder="Kosongkan untuk memakai nama asli Spreadsheet"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/90 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Catatan Sumber (Opsional)
              </label>
              <input
                type="text"
                value={sheetNotesInput}
                onChange={(e) => setSheetNotesInput(e.target.value)}
                placeholder="Contoh: Matriks Rekomendasi Program Daerah"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/90 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={!sheetUrlInput.trim() || linkingSheet}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
          >
            {linkingSheet ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Link2 className="w-4 h-4" />
            )}
            {linkingSheet ? 'Membaca & Mengindeks...' : 'Daftarkan & Indeks Sheet'}
          </button>
        </form>
      </section>

      {/* Document Inventory Table */}
      <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Daftar Dokumen Terindeks
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Menampilkan {filteredDocs.length} dari {documents.length} dokumen sumber
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau catatan..."
                className="w-full sm:w-64 min-h-[40px] pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 bg-white/90 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
            </div>

            {/* Interactive Segmented Status Filter */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/90 self-start">
              {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st === 'ALL' ? 'Semua' : st === 'ACTIVE' ? 'Aktif' : 'Nonaktif'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {!connection.connected ? (
          <div className="py-12 text-center space-y-3 border-t border-slate-200/70">
            <FileText className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">
              Hubungkan Google Apps Script untuk Melihat Dokumen
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Daftar dokumen dibaca langsung dari tab Documents pada Google Sheets Anda tanpa data
              tiruan.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="mt-2 inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] cursor-pointer"
            >
              Buka Pengaturan Koneksi
            </button>
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="py-12 text-center space-y-2 border-t border-slate-200/70">
            <FileText className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">Belum ada dokumen yang cocok</p>
            <p className="text-xs text-slate-500">
              Unggah dokumen pertama Anda di formulir atas atau ubah kata kunci pencarian.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/75 border-t border-slate-200/75">
            {filteredDocs.map((doc) => {
              const isBusy = busyDocId === doc.doc_id;
              const isConfirmingDelete = confirmDeleteId === doc.doc_id;
              const safeUrl = safeHttpsUrl(doc.drive_url);

              return (
                <div
                  key={doc.doc_id}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex items-start gap-3.5">
                    {doc.source_mode === 'google_sheet_link' ? (
                      <FileSpreadsheet className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
                    ) : (
                      <FileText className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <p className="text-sm font-semibold text-slate-900 break-words">
                          {doc.file_name}
                        </p>
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#0071E3] hover:underline whitespace-nowrap"
                          >
                            Buka di Drive
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      {/* Clean Unboxed Metadata (Zero-Pill Discipline) */}
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            doc.status === 'ACTIVE' ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {doc.status === 'ACTIVE' ? 'Aktif' : 'Nonaktif'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{doc.file_type}</span>
                        <span aria-hidden="true">·</span>
                        <span>{doc.total_chunks} bagian terindeks</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{doc.uploaded_at_wita}</span>
                        {doc.uploaded_by && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{doc.uploaded_by}</span>
                          </>
                        )}
                      </div>
                      {doc.notes && (
                        <p className="mt-1 text-xs text-slate-600">{doc.notes}</p>
                      )}
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {doc.source_mode === 'google_sheet_link' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSyncSheet(doc)}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        Perbarui Indeks
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleStatus(doc)}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                      ) : (
                        <Power className="w-3.5 h-3.5" />
                      )}
                      {doc.status === 'ACTIVE' ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>

                    {!isConfirmingDelete ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(doc.doc_id)}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-rose-200 bg-white text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Hapus
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleConfirmDelete(doc, false)}
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Hapus Indeks Saja
                        </button>
                        {doc.source_mode === 'drive_upload' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleConfirmDelete(doc, true)}
                            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-800 text-white text-xs font-semibold hover:bg-rose-900 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            + Sampah Drive
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
