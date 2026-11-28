import { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  Link2,
  Loader2,
  Pencil,
  Power,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  deleteDocumentRecord,
  extractDriveIdFromInput,
  formatBytes,
  linkExternalSource,
  readFileAsBase64WithProgress,
  syncExternalGoogleSheet,
  toggleDocumentActiveStatus,
  updateDocumentRecord,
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

const ACCEPTED_EXTENSIONS = '.pdf,.docx,.doc,.xlsx,.xls,.csv,.pptx,.ppt,.jpg,.jpeg,.png,.webp,.txt,.md';
const MAX_UPLOAD_MB = 18;

function safeExternalUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function stripExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx <= 0) return name;
  return name.slice(0, idx);
}

function detectLinkPreviewLabel(raw: string): { valid: boolean; label: string } {
  const s = raw.trim();
  if (!s) return { valid: false, label: '' };
  if (/docs\.google\.com\/spreadsheets\/d\//i.test(s)) {
    return { valid: true, label: 'Terdeteksi: Google Sheets' };
  }
  if (/docs\.google\.com\/document\/d\//i.test(s)) {
    return { valid: true, label: 'Terdeteksi: Google Docs' };
  }
  if (/docs\.google\.com\/presentation\/d\//i.test(s)) {
    return { valid: true, label: 'Terdeteksi: Google Slides' };
  }
  if (/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(s)) {
    return { valid: true, label: 'Terdeteksi: Tautan Halaman Web' };
  }
  if (extractDriveIdFromInput(s)) {
    return { valid: true, label: 'Terdeteksi: ID Google Sheets' };
  }
  return {
    valid: false,
    label: 'Tempel tautan lengkap (https://...) Google Sheets, Google Docs, Google Slides, atau Web.',
  };
}

function isLinkSourceMode(mode: DocumentRecord['source_mode']): boolean {
  return (
    mode === 'google_sheet_link' ||
    mode === 'google_docs_link' ||
    mode === 'google_slides_link' ||
    mode === 'web_link'
  );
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

  // Pilih mode terlebih dahulu: Unggah Berkas atau Tautan / Link Sumber
  const [sourceInputMode, setSourceInputMode] = useState<'file' | 'link'>('file');

  // State Unggah Berkas
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileDocName, setFileDocName] = useState('');
  const [fileCitationTitle, setFileCitationTitle] = useState('');
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploadedBy, setUploadedBy] = useState('Admin DUWD');
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState>({
    active: false,
    fileName: '',
    percent: 0,
    stageLabel: '',
    detail: '',
  });

  // State Tautan / Link Sumber (Google Sheet, Google Docs, Google Slides, Link Web)
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkDocName, setLinkDocName] = useState('');
  const [linkCitationTitle, setLinkCitationTitle] = useState('');
  const [linkNotesInput, setLinkNotesInput] = useState('');
  const [linkingSource, setLinkingSource] = useState(false);

  // State Pencarian, Filter, Edit Per Dokumen, & Aksi Baris
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editDocName, setEditDocName] = useState('');
  const [editCitationTitle, setEditCitationTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const documents = dashboard?.documents ?? [];
  const driveFolderId = dashboard?.summary.driveFolderId || '';
  const driveFolderLink = safeExternalUrl(dashboard?.summary.driveFolderUrl);

  const linkDetection = useMemo(() => detectLinkPreviewLabel(linkUrlInput), [linkUrlInput]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (statusFilter !== 'ALL' && doc.status !== statusFilter) return false;
      if (!q) return true;
      return (
        doc.file_name.toLowerCase().includes(q) ||
        (doc.citation_title || '').toLowerCase().includes(q) ||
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
    const suggested = stripExtension(file.name).replace(/[_]+/g, ' ').trim();
    if (!fileDocName.trim()) {
      setFileDocName(suggested);
    }
    if (!fileCitationTitle.trim()) {
      setFileCitationTitle(suggested);
    }
  }

  async function handleUploadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!connection.connected) {
      onNotify('info', 'Koneksi belum aktif', 'Hubungkan URL Web App pada menu Pengaturan terlebih dahulu.');
      onNavigate('settings');
      return;
    }
    if (!selectedFile) {
      onNotify('info', 'Pilih berkas terlebih dahulu');
      return;
    }
    if (!fileDocName.trim() || !fileCitationTitle.trim()) {
      onNotify(
        'error',
        'Nama Dokumen & Judul Sitasi wajib diisi',
        'Isi kedua kolom tersebut agar berkas tersimpan rapi dan sumber jawaban WA jelas.'
      );
      return;
    }
    if (!driveFolderId) {
      onNotify(
        'error',
        'Folder Google Drive belum diatur',
        'Atur Tautan atau ID Folder Google Drive pada menu Pengaturan terlebih dahulu.'
      );
      onNavigate('settings');
      return;
    }

    let progressTimer: number | null = null;
    try {
      setUploadProgress({
        active: true,
        fileName: fileDocName.trim(),
        percent: 8,
        stageLabel: 'Membaca berkas dari perangkat...',
        detail: `${selectedFile.name} · ${formatBytes(selectedFile.size)}`,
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
        fileName: fileDocName.trim(),
        percent: 42,
        stageLabel: 'Menyimpan ke Google Drive & mengekstrak isi dokumen...',
        detail: 'Berkas akan disimpan sesuai Nama Dokumen lalu diindeks otomatis.',
      });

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
                : 'Mengekstrak & mengindeks bagian teks...',
          };
        });
      }, 900);

      const { record, dashboard: updatedDashboard } = await uploadDocumentToGas(
        connection.webAppUrl,
        connection.adminToken,
        {
          fileName: selectedFile.name,
          originalFileName: selectedFile.name,
          documentName: fileDocName.trim(),
          citationTitle: fileCitationTitle.trim(),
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
        fileName: record.file_name,
        percent: 100,
        stageLabel: 'Selesai diunggah & terindeks!',
        detail: `${record.total_chunks} bagian tersimpan. Sitasi WA: ${record.citation_title || record.file_name}`,
      });

      onDashboardUpdate(updatedDashboard);
      onNotify(
        'success',
        'Dokumen berhasil diunggah',
        `Tersimpan sebagai "${record.file_name}" (Sitasi: ${record.citation_title || record.file_name}).`
      );
      setSelectedFile(null);
      setFileDocName('');
      setFileCitationTitle('');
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
        err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses unggahan.'
      );
    }
  }

  async function handleLinkSourceSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!connection.connected) {
      onNotify('info', 'Koneksi belum aktif', 'Hubungkan URL Web App pada menu Pengaturan terlebih dahulu.');
      onNavigate('settings');
      return;
    }
    if (!linkUrlInput.trim() || !linkDetection.valid) {
      onNotify(
        'error',
        'Tautan sumber belum valid',
        'Tempel tautan Google Sheets, Google Docs, Google Slides, atau URL web (https://...).'
      );
      return;
    }
    if (!linkDocName.trim() || !linkCitationTitle.trim()) {
      onNotify(
        'error',
        'Nama Dokumen & Judul Sitasi wajib diisi',
        'Isi kedua kolom tersebut agar sumber tampil rapi pada jawaban WhatsApp.'
      );
      return;
    }

    setLinkingSource(true);
    try {
      const { record, dashboard: updatedDashboard } = await linkExternalSource(
        connection.webAppUrl,
        connection.adminToken,
        {
          sourceUrl: linkUrlInput.trim(),
          documentName: linkDocName.trim(),
          citationTitle: linkCitationTitle.trim(),
          notes: linkNotesInput.trim(),
          uploadedBy: uploadedBy.trim() || 'Admin DUWD',
        }
      );
      onDashboardUpdate(updatedDashboard);
      onNotify(
        'success',
        'Tautan sumber berhasil diindeks',
        `${record.file_name} (${record.total_chunks} bagian) · Sitasi: ${record.citation_title || record.file_name}`
      );
      setLinkUrlInput('');
      setLinkDocName('');
      setLinkCitationTitle('');
      setLinkNotesInput('');
    } catch (err) {
      onNotify(
        'error',
        'Gagal menautkan sumber',
        err instanceof Error
          ? err.message
          : 'Pastikan tautan dapat diakses oleh akun Google Apps Script Anda.'
      );
    } finally {
      setLinkingSource(false);
    }
  }

  function startEditDocument(doc: DocumentRecord) {
    setConfirmDeleteId(null);
    setEditingDocId(doc.doc_id);
    setEditDocName(
      doc.source_mode === 'drive_upload' ? stripExtension(doc.file_name) : doc.file_name
    );
    setEditCitationTitle(doc.citation_title || stripExtension(doc.file_name));
    setEditNotes(doc.notes || '');
  }

  async function handleSaveEditDocument(doc: DocumentRecord) {
    if (!editDocName.trim() || !editCitationTitle.trim()) {
      onNotify('error', 'Nama Dokumen dan Judul Sitasi wajib diisi');
      return;
    }
    setBusyDocId(doc.doc_id);
    try {
      const updated = await updateDocumentRecord(connection.webAppUrl, connection.adminToken, {
        doc_id: doc.doc_id,
        documentName: editDocName.trim(),
        citationTitle: editCitationTitle.trim(),
        notes: editNotes.trim(),
      });
      onDashboardUpdate(updated);
      setEditingDocId(null);
      onNotify(
        'success',
        'Data dokumen diperbarui',
        doc.source_mode === 'drive_upload'
          ? 'Nama berkas di Drive, daftar dokumen, dan judul sitasi WA telah diperbarui.'
          : 'Nama sumber dan judul sitasi WA telah diperbarui.'
      );
    } catch (err) {
      onNotify('error', 'Gagal memperbarui dokumen', err instanceof Error ? err.message : '');
    } finally {
      setBusyDocId(null);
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

  async function handleSyncSource(doc: DocumentRecord) {
    setBusyDocId(doc.doc_id);
    try {
      const updated = await syncExternalGoogleSheet(
        connection.webAppUrl,
        connection.adminToken,
        doc.doc_id
      );
      onDashboardUpdate(updated);
      onNotify('success', 'Isi sumber tautan diperbarui', `${doc.file_name} berhasil dibaca ulang.`);
    } catch (err) {
      onNotify('error', 'Gagal memperbarui tautan', err instanceof Error ? err.message : '');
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

  function renderSourceIcon(doc: DocumentRecord) {
    if (doc.source_mode === 'google_sheet_link') {
      return <FileSpreadsheet className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />;
    }
    if (doc.source_mode === 'web_link') {
      return <Globe className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />;
    }
    if (doc.source_mode === 'google_docs_link' || doc.source_mode === 'google_slides_link') {
      return <Link2 className="w-5 h-5 text-sky-600 mt-0.5 shrink-0" />;
    }
    return <FileText className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />;
  }

  function getExternalLinkLabel(doc: DocumentRecord): string {
    if (doc.source_mode === 'web_link') return 'Buka Halaman Web';
    if (doc.source_mode === 'google_sheet_link') return 'Buka Google Sheets';
    if (doc.source_mode === 'google_docs_link') return 'Buka Google Docs';
    if (doc.source_mode === 'google_slides_link') return 'Buka Google Slides';
    return 'Buka di Drive';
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
            Pilih jenis sumber (Unggah Berkas ke Drive atau Tautan Google Sheets / Docs / Web).
            Nama Dokumen dan Judul Sitasi wajib diisi agar sumber jawaban WA bersih dan akurat.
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

      {/* Unified Add Source Card (Choose File Upload vs Link Source First) */}
      <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/75 pb-5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Tambah Sumber Pengetahuan Baru
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pilih terlebih dahulu apakah ingin mengunggah berkas atau menautkan link sumber.
            </p>
          </div>

          <div
            className="inline-flex items-center p-1 rounded-2xl bg-slate-100/95 self-start sm:self-auto"
            role="tablist"
            aria-label="Pilih metode tambah sumber"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sourceInputMode === 'file'}
              onClick={() => setSourceInputMode('file')}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                sourceInputMode === 'file'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UploadCloud className="w-4 h-4" />
              Unggah Berkas (File)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceInputMode === 'link'}
              onClick={() => setSourceInputMode('link')}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                sourceInputMode === 'link'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Link2 className="w-4 h-4" />
              Tautan / Link Sumber
            </button>
          </div>
        </div>

        {sourceInputMode === 'file' ? (
          <form onSubmit={handleUploadSubmit} className="space-y-5">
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
              className={`rounded-2xl border border-dashed px-5 py-7 text-center transition-colors cursor-pointer ${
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
                    PDF, Word (DOCX/DOC), Excel (XLSX/XLS), CSV, PowerPoint (PPTX/PPT), TXT, JPG,
                    PNG · Maksimal {MAX_UPLOAD_MB} MB
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                  Nama Dokumen <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fileDocName}
                  onChange={(e) => setFileDocName(e.target.value)}
                  placeholder="Contoh: RPKA DUWD 2027"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Menjadi nama berkas yang disimpan di folder Google Drive (ekstensi asli tetap
                  dipertahankan).
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold text-slate-800">
                    Judul Sitasi / Nama Sumber di WA <span className="text-rose-600">*</span>
                  </label>
                  {fileDocName.trim() && fileCitationTitle.trim() !== fileDocName.trim() && (
                    <button
                      type="button"
                      onClick={() => setFileCitationTitle(fileDocName.trim())}
                      className="text-[11px] font-semibold text-[#0071E3] hover:underline cursor-pointer"
                    >
                      Samakan dengan Nama Dokumen
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={fileCitationTitle}
                  onChange={(e) => setFileCitationTitle(e.target.value)}
                  placeholder="Contoh: RPKA DUWD 2027"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Teks inilah yang disebut bot pada bagian <strong>*Sumber:*</strong> saat membalas
                  di WhatsApp.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  type="text"
                  value={uploadNotes}
                  onChange={(e) => setUploadNotes(e.target.value)}
                  placeholder="Contoh: Hasil Raker Wilayah Tahun 2027"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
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
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>
            </div>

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

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Berkas asli disimpan permanen ke folder Google Drive sesuai Nama Dokumen.
              </span>
              <button
                type="submit"
                disabled={
                  !selectedFile ||
                  !fileDocName.trim() ||
                  !fileCitationTitle.trim() ||
                  uploadProgress.active
                }
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {uploadProgress.active ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UploadCloud className="w-4 h-4" />
                )}
                {uploadProgress.active ? 'Mengunggah & Memproses...' : 'Unggah & Simpan Dokumen'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleLinkSourceSubmit} className="space-y-5">
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Tautan Sumber (Google Sheets, Google Docs, Google Slides, atau Link Web){' '}
                <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={linkUrlInput}
                onChange={(e) => setLinkUrlInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/... atau https://docs.google.com/document/d/... atau https://duwd.web.id/..."
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
              {linkDetection.label && (
                <p
                  className={`mt-1 text-[11px] font-medium ${
                    linkDetection.valid ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {linkDetection.label}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                  Nama Dokumen / Sumber <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={linkDocName}
                  onChange={(e) => setLinkDocName(e.target.value)}
                  placeholder="Contoh: Daftar Pengurus DUWD 2026"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold text-slate-800">
                    Judul Sitasi / Nama Sumber di WA <span className="text-rose-600">*</span>
                  </label>
                  {linkDocName.trim() && linkCitationTitle.trim() !== linkDocName.trim() && (
                    <button
                      type="button"
                      onClick={() => setLinkCitationTitle(linkDocName.trim())}
                      className="text-[11px] font-semibold text-[#0071E3] hover:underline cursor-pointer"
                    >
                      Samakan dengan Nama Dokumen
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={linkCitationTitle}
                  onChange={(e) => setLinkCitationTitle(e.target.value)}
                  placeholder="Contoh: Data Pengurus DUWD"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  type="text"
                  value={linkNotesInput}
                  onChange={(e) => setLinkNotesInput(e.target.value)}
                  placeholder="Contoh: Diperbarui setiap rapat bulanan"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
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
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Isi Google Sheets, Google Docs, Google Slides, atau halaman web bisa dibaca ulang
                kapan saja lewat tombol Perbarui Indeks.
              </span>
              <button
                type="submit"
                disabled={
                  !linkUrlInput.trim() ||
                  !linkDetection.valid ||
                  !linkDocName.trim() ||
                  !linkCitationTitle.trim() ||
                  linkingSource
                }
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {linkingSource ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Link2 className="w-4 h-4" />
                )}
                {linkingSource ? 'Membaca & Mengindeks...' : 'Daftarkan & Indeks Tautan'}
              </button>
            </div>
          </form>
        )}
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
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, sitasi, atau catatan..."
                className="w-full sm:w-64 min-h-[40px] pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 bg-white/90 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
            </div>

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
              Daftar dokumen dibaca langsung dari Google Sheets Anda tanpa data tiruan.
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
              const isEditing = editingDocId === doc.doc_id;
              const safeUrl = safeExternalUrl(doc.drive_url);

              return (
                <div key={doc.doc_id} className="py-4 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="min-w-0 flex items-start gap-3.5">
                      {renderSourceIcon(doc)}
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
                              {getExternalLinkLabel(doc)}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>

                        <p className="mt-0.5 text-xs text-slate-700">
                          Judul Sitasi WA:{' '}
                          <strong className="font-semibold text-slate-900">
                            {doc.citation_title || doc.file_name}
                          </strong>
                        </p>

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
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => (isEditing ? setEditingDocId(null) : startEditDocument(doc))}
                        className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                          isEditing
                            ? 'border-[#0071E3] bg-sky-50 text-[#0071E3]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        {isEditing ? 'Tutup Edit' : 'Edit'}
                      </button>

                      {isLinkSourceMode(doc.source_mode) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSyncSource(doc)}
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
                          onClick={() => {
                            setEditingDocId(null);
                            setConfirmDeleteId(doc.doc_id);
                          }}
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

                  {/* Inline Edit Form per Document */}
                  {isEditing && (
                    <div className="rounded-2xl border border-sky-200/80 bg-sky-50/40 p-4 space-y-3">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Nama Dokumen <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={editDocName}
                            onChange={(e) => setEditDocName(e.target.value)}
                            className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Judul Sitasi di WA <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={editCitationTitle}
                            onChange={(e) => setEditCitationTitle(e.target.value)}
                            className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-700 mb-1">
                            Catatan (Opsional)
                          </label>
                          <input
                            type="text"
                            value={editNotes}
                            onChange={(e) => setEditNotes(e.target.value)}
                            className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500">
                          {doc.source_mode === 'drive_upload'
                            ? 'Perubahan Nama Dokumen juga mengganti nama berkas asli di Google Drive.'
                            : 'Perubahan langsung memperbarui nama sumber & judul sitasi di seluruh indeks.'}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingDocId(null)}
                            className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 hover:bg-white cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || !editDocName.trim() || !editCitationTitle.trim()}
                            onClick={() => handleSaveEditDocument(doc)}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] disabled:opacity-50 cursor-pointer"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            Simpan Perubahan
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
