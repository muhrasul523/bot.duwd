import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Database,
  Download,
  FolderOpen,
  ImagePlus,
  Link2,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import codeGsSource from '../../code.gs?raw';
import {
  DEPLOY_STEPS,
  GOOGLE_SHEETS_SCHEMA,
  SCRIPT_PROPERTIES_GUIDE,
} from '../data/sheetsSchema';
import {
  applyDocumentFavicon,
  extractDriveIdFromInput,
  initSpreadsheetStructure,
  loadSavedFavicon,
  rasterizeImageToFaviconPng,
  saveBotSettings,
  saveFaviconLocally,
  sendTestAdminGroupMessage,
} from '../services/gasApi';
import type { BotSettings, ConnectionConfig, DashboardPayload } from '../types';

interface SettingsDeployTabProps {
  connection: ConnectionConfig;
  dashboard: DashboardPayload | null;
  connecting: boolean;
  prefillAdminGroup?: { id: string; name?: string } | null;
  onClearPrefillAdminGroup?: () => void;
  onConnect: (webAppUrl: string, adminToken: string) => Promise<void>;
  onDisconnect: () => void;
  onDashboardUpdate: (data: DashboardPayload) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

type SubSection = 'config' | 'schema' | 'backend' | 'deploy';

const EMPTY_SETTINGS: BotSettings = {
  trigger_keyword: 'duwd-tanya',
  drive_folder_id: '',
  drive_folder_url: '',
  gemini_model: 'gemini-2.5-flash',
  rate_limit_max_requests: '5',
  rate_limit_window_minutes: '5',
  rate_limit_cooldown_seconds: '15',
  rate_limit_message:
    'Mohon maaf, permintaan Anda terlalu cepat atau melebihi batas sementara. Silakan tunggu beberapa menit sebelum bertanya kembali menggunakan duwd-tanya.',
  not_found_message:
    'Mohon maaf, informasi yang Anda tanyakan tidak ditemukan dalam dokumen sumber resmi DUWD yang aktif saat ini.',
  max_context_chunks: '18',
  bot_active: 'true',
  mipos_send_endpoint: 'https://wa.mipos.id/api/send-message',
  mipos_device_id: '',
  system_instruction_extra: '',
  site_favicon_data: '',
  admin_group_name: '',
  admin_group_id: '',
  quota_daily_limit_requests: '250',
  quota_daily_limit_tokens: '250000',
  quota_notify_enabled: 'true',
  quota_notify_mode: 'every_interaction',
};

export function SettingsDeployTab({
  connection,
  dashboard,
  connecting,
  prefillAdminGroup,
  onClearPrefillAdminGroup,
  onConnect,
  onDisconnect,
  onDashboardUpdate,
  onNotify,
}: SettingsDeployTabProps) {
  const [section, setSection] = useState<SubSection>('config');

  const [urlInput, setUrlInput] = useState(connection.webAppUrl);
  const [tokenInput, setTokenInput] = useState(connection.adminToken);

  const faviconInputRef = useRef<HTMLInputElement | null>(null);
  const [form, setForm] = useState<BotSettings>(() => ({
    ...EMPTY_SETTINGS,
    ...(dashboard?.settings || {}),
    site_favicon_data: dashboard?.settings?.site_favicon_data || loadSavedFavicon(),
  }));
  const [savingSettings, setSavingSettings] = useState(false);
  const [initializingSheets, setInitializingSheets] = useState(false);
  const [testingAdminGroup, setTestingAdminGroup] = useState(false);

  const [copiedCode, setCopiedCode] = useState(false);
  const [completedSteps, setCompletedSteps] = useState<Record<number, boolean>>({});

  useEffect(() => {
    setUrlInput(connection.webAppUrl);
  }, [connection.webAppUrl]);

  useEffect(() => {
    if (dashboard?.settings) {
      const incomingModel =
        dashboard.settings.gemini_model === 'gemini-2.5-pro'
          ? 'gemini-2.5-flash'
          : dashboard.settings.gemini_model || EMPTY_SETTINGS.gemini_model;
      setForm({
        ...EMPTY_SETTINGS,
        ...dashboard.settings,
        gemini_model: incomingModel,
        site_favicon_data: dashboard.settings.site_favicon_data || loadSavedFavicon(),
      });
    }
  }, [dashboard?.settings]);

  useEffect(() => {
    if (prefillAdminGroup?.id) {
      setSection('config');
      setForm((prev) => ({
        ...prev,
        admin_group_id: prefillAdminGroup.id,
        admin_group_name: prefillAdminGroup.name || prev.admin_group_name || 'Grup WA Admin DUWD',
      }));
      onNotify(
        'info',
        'ID Grup Admin diisikan otomatis',
        'Klik "Simpan Pengaturan ke Sheet" atau "Tes Kirim ke Grup Admin" untuk mengaktifkannya.'
      );
      onClearPrefillAdminGroup?.();
    }
  }, [prefillAdminGroup, onClearPrefillAdminGroup, onNotify]);

  async function handleFaviconFilePicked(file: File | null) {
    if (!file) return;
    try {
      const pngDataUrl = await rasterizeImageToFaviconPng(file);
      setForm((prev) => ({ ...prev, site_favicon_data: pngDataUrl }));
      saveFaviconLocally(pngDataUrl);
      applyDocumentFavicon(pngDataUrl);
      onNotify(
        'success',
        'Favicon berhasil dipasang di browser',
        connection.connected
          ? 'Klik "Simpan Pengaturan ke Sheet" agar favicon tersinkron ke semua perangkat.'
          : 'Favicon aktif di browser ini. Hubungkan GAS & simpan agar tersimpan di Google Sheets.'
      );
    } catch (err) {
      onNotify('error', 'Gagal memproses logo favicon', err instanceof Error ? err.message : '');
    } finally {
      if (faviconInputRef.current) faviconInputRef.current.value = '';
    }
  }

  function handleResetFavicon() {
    setForm((prev) => ({ ...prev, site_favicon_data: '' }));
    saveFaviconLocally('');
    applyDocumentFavicon('');
    onNotify('info', 'Favicon dikembalikan ke bawaan');
  }

  async function handleConnectSubmit(e: React.FormEvent) {
    e.preventDefault();
    await onConnect(urlInput, tokenInput);
  }

  async function handleInitSheets() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan Web App Apps Script terlebih dahulu');
      return;
    }
    setInitializingSheets(true);
    try {
      const res = await initSpreadsheetStructure(connection.webAppUrl, connection.adminToken);
      onNotify(
        'success',
        'Struktur Google Sheets siap',
        `Spreadsheet "${res.spreadsheetName}" memiliki ${res.sheets.length} tab lengkap (${res.sheets.join(', ')}).`
      );
      await onConnect(connection.webAppUrl, connection.adminToken);
    } catch (err) {
      onNotify(
        'error',
        'Gagal menginisialisasi tab Sheet',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setInitializingSheets(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!connection.connected) {
      onNotify('info', 'Hubungkan backend Apps Script terlebih dahulu');
      return;
    }
    setSavingSettings(true);
    try {
      const folderSource = form.drive_folder_url.trim() || form.drive_folder_id.trim();
      const extractedFolderId = extractDriveIdFromInput(folderSource);
      const updated = await saveBotSettings(connection.webAppUrl, connection.adminToken, {
        ...form,
        drive_folder_id: extractedFolderId,
        drive_folder_url: extractedFolderId
          ? `https://drive.google.com/drive/folders/${extractedFolderId}`
          : '',
      });
      onDashboardUpdate(updated);
      onNotify('success', 'Pengaturan bot disimpan ke Google Sheets');
    } catch (err) {
      onNotify('error', 'Gagal menyimpan pengaturan', err instanceof Error ? err.message : '');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleTestAdminGroup() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan backend Apps Script terlebih dahulu');
      return;
    }
    const targetGroupId = (form.admin_group_id || '').trim();
    if (!targetGroupId) {
      onNotify(
        'info',
        'Isi ID Grup WA Admin terlebih dahulu',
        'Masukkan ID Grup (contoh: 120363...@g.us) lalu klik tombol ini lagi.'
      );
      return;
    }
    setTestingAdminGroup(true);
    try {
      // Pastikan ID & Nama Grup terbaru tersimpan ke Sheet sebelum mengirim pesan tes
      const updated = await saveBotSettings(connection.webAppUrl, connection.adminToken, {
        admin_group_name: (form.admin_group_name || '').trim(),
        admin_group_id: targetGroupId,
        mipos_send_endpoint: form.mipos_send_endpoint,
        mipos_device_id: form.mipos_device_id,
      });
      onDashboardUpdate(updated);
      const res = await sendTestAdminGroupMessage(connection.webAppUrl, connection.adminToken);
      onNotify('success', 'Pesan tes terkirim ke Grup WA Admin', res.detail);
    } catch (err) {
      onNotify(
        'error',
        'Pengiriman pesan tes ke MiPOS gagal',
        err instanceof Error ? err.message : 'Periksa MIPOS_API_KEY, Endpoint, dan ID Grup.'
      );
    } finally {
      setTestingAdminGroup(false);
    }
  }

  async function handleCopyCodeGs() {
    try {
      await navigator.clipboard.writeText(codeGsSource);
      setCopiedCode(true);
      onNotify('success', 'Kode code.gs disalin ke clipboard');
      window.setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      onNotify('error', 'Gagal menyalin otomatis', 'Gunakan tombol Unduh code.gs di sebelahnya.');
    }
  }

  function handleDownloadCodeGs() {
    const blob = new Blob([codeGsSource], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'code.gs';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('success', 'File code.gs berhasil diunduh');
  }

  const detectedFolderId = extractDriveIdFromInput(
    form.drive_folder_url || form.drive_folder_id
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Pengaturan, Kode Backend &amp; Panduan Deploy
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Hubungkan endpoint Web App Google Apps Script, atur folder Google Drive &amp; Rate
            Limiter, tinjau struktur Sheet, dan salin file <span className="font-mono">code.gs</span>.
          </p>
        </div>

        {/* Sub-section Segmented Control */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-white/80 border border-slate-200/80 self-start">
          {(
            [
              { id: 'config', label: 'Koneksi & Bot', icon: SlidersHorizontal },
              { id: 'schema', label: 'Struktur Sheet', icon: Database },
              { id: 'backend', label: 'Kode code.gs', icon: Code2 },
              { id: 'deploy', label: 'Panduan Deploy', icon: ShieldCheck },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  section === item.id
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 1: CONNECTION + SETTINGS */}
      {section === 'config' && (
        <div className="space-y-6">
          {/* GAS Web App Connection Card */}
          <form
            onSubmit={handleConnectSubmit}
            autoComplete="on"
            className="ios-surface rounded-3xl p-6 sm:p-8 space-y-5"
          >
            {/* Hidden username anchor agar Pengelola Sandi Chrome/Edge dapat menyimpan & autofill Admin Token 1 klik */}
            <input
              type="text"
              name="username"
              value="admin-duwd-tanya-bot"
              readOnly
              autoComplete="username"
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
            />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  1. Koneksi Endpoint Google Apps Script
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Demi keamanan, Token Admin tidak ditulis ke penyimpanan lokal browser — Anda dapat
                  menyimpannya di Pengelola Sandi Chrome/Edge untuk isi otomatis (autofill) 1 klik.
                </p>
              </div>
              {connection.connected && (
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="text-xs font-semibold text-rose-700 hover:underline self-start sm:self-auto cursor-pointer"
                >
                  Putuskan Sesi
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  URL Web App Google Apps Script (berakhiran /exec)
                </label>
                <input
                  type="url"
                  name="webapp_url"
                  autoComplete="url"
                  required
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>

              <div className="lg:col-span-5">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Admin Access Token (sesuai ADMIN_TOKEN di Script Properties)
                </label>
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Masukkan ADMIN_TOKEN"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled={!connection.connected || initializingSheets}
                onClick={handleInitSheets}
                className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-[#0071E3]" />
                {initializingSheets
                  ? 'Membuat 6 Tab Sheet...'
                  : 'Inisialisasi / Verifikasi 6 Tab Sheet'}
              </button>

              <button
                type="submit"
                disabled={connecting}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                <Link2 className="w-4 h-4" />
                {connecting
                  ? 'Menghubungkan...'
                  : connection.connected
                  ? 'Hubungkan Ulang & Muat Data'
                  : 'Hubungkan Sekarang'}
              </button>
            </div>
          </form>

          {/* Dynamic Settings Editor (Google Sheets tab Settings) */}
          <form onSubmit={handleSaveSettings} className="ios-surface rounded-3xl p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                2. Parameter Bot, Google Drive &amp; Rate Limiter (Tab Settings)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Seluruh nilai di bawah disimpan pada tab <span className="font-mono">Settings</span>{' '}
                di Google Sheets dan langsung berlaku untuk pesan WhatsApp berikutnya.
              </p>
            </div>

            {/* Drive Folder & Trigger */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-6">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Tautan atau ID Folder Google Drive Target (Penyimpanan Berkas Asli)
                </label>
                <div className="relative">
                  <FolderOpen className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={form.drive_folder_url || form.drive_folder_id}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        drive_folder_url: e.target.value,
                        drive_folder_id: extractDriveIdFromInput(e.target.value),
                      })
                    }
                    placeholder="https://drive.google.com/drive/folders/1AbCdEf..."
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  />
                </div>
                {detectedFolderId && (
                  <p className="mt-1 text-[11px] font-mono text-emerald-700">
                    Folder ID terdeteksi: {detectedFolderId}
                  </p>
                )}
              </div>

              <div className="lg:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Kata Kode Pemicu
                </label>
                <input
                  type="text"
                  value={form.trigger_keyword}
                  onChange={(e) => setForm({ ...form, trigger_keyword: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Huruf besar/kecil bebas &amp; boleh di awal, tengah, atau akhir pesan.
                </p>
              </div>

              <div className="lg:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Status Layanan Bot
                </label>
                <select
                  value={form.bot_active}
                  onChange={(e) => setForm({ ...form, bot_active: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                >
                  <option value="true">Aktif (Merespons WA)</option>
                  <option value="false">Nonaktif Sementara</option>
                </select>
              </div>
            </div>

            {/* AI Model & Retrieval */}
            <div className="pt-4 border-t border-slate-200/75 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Model Gemini (di Server GAS)
                </label>
                <select
                  value={form.gemini_model}
                  onChange={(e) => setForm({ ...form, gemini_model: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                >
                  <option value="gemini-2.5-flash">
                    gemini-2.5-flash (Stabil · Free Tier Rekomendasi)
                  </option>
                  <option value="gemini-3-flash-preview">
                    gemini-3-flash-preview (Cepat · Free Tier)
                  </option>
                  <option value="gemini-2.5-flash-lite">
                    gemini-2.5-flash-lite (Ringan · Kuota Free Tier Besar)
                  </option>
                  <option value="gemini-3.1-pro-preview">
                    gemini-3.1-pro-preview (Mendalam · Khusus Billing/Berbayar)
                  </option>
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  Untuk API Key gratis, gunakan seri Flash. Model 3.1 Pro membutuhkan Billing aktif.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Maks Potongan Konteks Lintas Dokumen
                </label>
                <input
                  type="number"
                  min={4}
                  max={35}
                  value={form.max_context_chunks}
                  onChange={(e) => setForm({ ...form, max_context_chunks: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Jumlah halaman/bagian paling relevan yang dibaca AI per pertanyaan (ideal: 12–20).
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Device ID MiPOS (Opsional)
                </label>
                <input
                  type="text"
                  value={form.mipos_device_id}
                  onChange={(e) => setForm({ ...form, mipos_device_id: e.target.value })}
                  placeholder="Kosongkan jika hanya 1 perangkat"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Diisi jika akun MiPOS memiliki lebih dari satu nomor WhatsApp terhubung.
                </p>
              </div>
            </div>

            {/* Rate Limiter Controls */}
            <div className="pt-4 border-t border-slate-200/75 space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  Pembatas Request (Rate Limiter per Pengirim / Grup)
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Melindungi kuota API Gemini &amp; mencegah spam di grup WhatsApp secara otomatis.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Maks Request / Jendela
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={form.rate_limit_max_requests}
                    onChange={(e) => setForm({ ...form, rate_limit_max_requests: e.target.value })}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Batas jumlah pertanyaan maksimal dalam 1 siklus waktu (misal: 5 kali).
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Durasi Jendela (Menit)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={form.rate_limit_window_minutes}
                    onChange={(e) =>
                      setForm({ ...form, rate_limit_window_minutes: e.target.value })
                    }
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Rentang waktu hitung kuota sebelum reset ke 0 lagi (misal: tiap 5 menit).
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Jeda Minimum Antar Pesan (Detik)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    value={form.rate_limit_cooldown_seconds}
                    onChange={(e) =>
                      setForm({ ...form, rate_limit_cooldown_seconds: e.target.value })
                    }
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Jarak waktu minimal antar 2 pertanyaan beruntun dari pengirim/grup sama.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Pesan Balasan Saat Rate Limit Tercapai
                  </label>
                  <textarea
                    rows={3}
                    value={form.rate_limit_message}
                    onChange={(e) => setForm({ ...form, rate_limit_message: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Pesan Standar Bila Informasi Tidak Ada di Sumber
                  </label>
                  <textarea
                    rows={3}
                    value={form.not_found_message}
                    onChange={(e) => setForm({ ...form, not_found_message: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  />
                </div>
              </div>
            </div>

            {/* MiPOS Send Endpoint & Extra Tone */}
            <div className="pt-4 border-t border-slate-200/75 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Endpoint API Kirim Pesan MiPOS (wa.mipos.id / ReChat)
                </label>
                <input
                  type="url"
                  value={form.mipos_send_endpoint}
                  onChange={(e) => setForm({ ...form, mipos_send_endpoint: e.target.value })}
                  placeholder="https://wa.mipos.id/api/send-message"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Catatan Gaya Bahasa Tambahan (Opsional)
                </label>
                <input
                  type="text"
                  value={form.system_instruction_extra}
                  onChange={(e) => setForm({ ...form, system_instruction_extra: e.target.value })}
                  placeholder="Contoh: Gunakan sapaan resmi Departemen Urusan Wilayah dan Daerah"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>
            </div>

            {/* Grup WA Admin & Notifikasi Sisa Kuota */}
            <div className="pt-4 border-t border-slate-200/75 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Users className="w-4 h-4 text-[#0071E3] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Grup WA Admin &amp; Notifikasi Update Sisa Kuota
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Masukkan nama dan ID Grup WA Admin agar bot otomatis mengirim update sisa kuota
                      harian. Jika belum tahu ID Grup, kirim 1 pesan apa saja di grup lalu cek tab{' '}
                      <span className="font-semibold text-slate-700">Kuota</span> untuk menangkap ID
                      Grup otomatis.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!connection.connected || testingAdminGroup}
                  onClick={handleTestAdminGroup}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
                >
                  <Send className="w-3.5 h-3.5 text-[#0071E3]" />
                  {testingAdminGroup ? 'Mengirim Tes...' : 'Tes Kirim ke Grup Admin'}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nama Grup WA Admin
                  </label>
                  <input
                    type="text"
                    value={form.admin_group_name || ''}
                    onChange={(e) => setForm({ ...form, admin_group_name: e.target.value })}
                    placeholder="Contoh: Admin DUWD Tanya Bot"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    ID Grup WA Admin (Format @g.us)
                  </label>
                  <input
                    type="text"
                    value={form.admin_group_id || ''}
                    onChange={(e) => setForm({ ...form, admin_group_id: e.target.value })}
                    placeholder="Contoh: 120363123456789012@g.us"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Notifikasi Kuota ke Grup
                  </label>
                  <select
                    value={form.quota_notify_enabled || 'true'}
                    onChange={(e) => setForm({ ...form, quota_notify_enabled: e.target.value })}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  >
                    <option value="true">Aktif (Otomatis)</option>
                    <option value="false">Nonaktif (Manual saja)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Frekuensi Update Kuota
                  </label>
                  <select
                    value={form.quota_notify_mode || 'every_interaction'}
                    onChange={(e) => setForm({ ...form, quota_notify_mode: e.target.value })}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  >
                    <option value="every_interaction">Setiap kali bot membalas WA</option>
                    <option value="every_5_requests">Setiap kelipatan 5 request</option>
                    <option value="threshold_only">Hanya saat kuota &gt;= 75% / 429</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Target Batas Request / Hari
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={50000}
                    value={form.quota_daily_limit_requests || '250'}
                    onChange={(e) =>
                      setForm({ ...form, quota_daily_limit_requests: e.target.value })
                    }
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Target Batas Token / Hari
                  </label>
                  <input
                    type="number"
                    min={10000}
                    max={50000000}
                    step={10000}
                    value={form.quota_daily_limit_tokens || '250000'}
                    onChange={(e) => setForm({ ...form, quota_daily_limit_tokens: e.target.value })}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                  />
                </div>
              </div>
            </div>

            {/* Favicon / Logo Portal Uploader */}
            <div className="pt-4 border-t border-slate-200/75 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {form.site_favicon_data ? (
                    <img
                      src={form.site_favicon_data}
                      alt="Pratinjau Favicon Portal DUWD"
                      className="w-10 h-10 object-contain"
                    />
                  ) : (
                    <span className="font-display text-lg font-bold text-[#0071E3]">D</span>
                  )}
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Favicon Tab Browser (Logo Wahdah Islamiyah)
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Unggah logo PNG/JPG/WEBP/ICO/SVG. Otomatis dioptimalkan ke 128×128 px dan
                    disimpan ke tab Settings Google Sheets.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={faviconInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/x-icon,image/svg+xml,.ico"
                  className="hidden"
                  onChange={(e) => handleFaviconFilePicked(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => faviconInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#0071E3]" />
                  Unggah Logo Favicon
                </button>
                {form.site_favicon_data && (
                  <button
                    type="button"
                    onClick={handleResetFavicon}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                API Key Gemini &amp; MiPOS tidak diatur di sini — keduanya disimpan aman di Script
                Properties Google Apps Script.
              </p>
              <button
                type="submit"
                disabled={!connection.connected || savingSettings}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan ke Sheet'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SECTION 2: GOOGLE SHEETS SCHEMA */}
      {section === 'schema' && (
        <div className="space-y-6">
          <div className="ios-surface rounded-3xl p-6 sm:p-7">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Rancangan 6 Tab Google Sheets (Pemetaan Header Dinamis)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Seluruh fungsi di <span className="font-mono">code.gs</span> membaca dan menulis
              berdasarkan nama header baris pertama (bukan indeks angka statis), sehingga aman jika
              urutan kolom digeser atau ditambah kolom catatan internal.
            </p>
          </div>

          {GOOGLE_SHEETS_SCHEMA.map((tab) => (
            <section key={tab.tabName} className="ios-surface rounded-3xl p-6 sm:p-7 space-y-4">
              <div>
                <h3 className="font-mono text-base font-semibold text-[#0071E3]">
                  Tab: {tab.tabName}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">{tab.summary}</p>
              </div>
              <div className="overflow-x-auto border-t border-slate-200/75">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200/80 text-xs text-slate-500">
                      <th className="py-2.5 pr-4 font-semibold">Nama Header Kolom</th>
                      <th className="py-2.5 px-4 font-semibold">Fungsi</th>
                      <th className="py-2.5 pl-4 font-semibold">Contoh Nilai</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60">
                    {tab.columns.map((col) => (
                      <tr key={col.name}>
                        <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {col.name}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{col.purpose}</td>
                        <td className="py-2.5 pl-4 font-mono text-xs text-slate-500">
                          {col.example}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      {/* SECTION 3: BACKEND CODE.GS VIEWER */}
      {section === 'backend' && (
        <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Kode Backend Google Apps Script (code.gs)
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                File ini juga tersedia langsung di root repositori GitHub Anda (
                <span className="font-mono">/code.gs</span>) untuk disalin ke Google Apps Script.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleCopyCodeGs}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] whitespace-nowrap cursor-pointer"
              >
                {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copiedCode ? 'Tersalin' : 'Salin Seluruh code.gs'}
              </button>
              <button
                type="button"
                onClick={handleDownloadCodeGs}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Unduh code.gs
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-slate-950 text-slate-100 p-4 sm:p-5 overflow-x-auto max-h-[560px] overflow-y-auto border border-slate-800">
            <pre className="font-mono text-xs leading-relaxed whitespace-pre">
              <code>{codeGsSource}</code>
            </pre>
          </div>
        </section>
      )}

      {/* SECTION 4: DEPLOY GUIDE & SCRIPT PROPERTIES */}
      {section === 'deploy' && (
        <div className="space-y-6">
          {/* Script Properties Reference */}
          <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-4">
            <div className="flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Daftar Script Properties di Google Apps Script
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Tambahkan variabel berikut pada{' '}
                  <span className="font-semibold text-slate-800">
                    Apps Script &rarr; Project Settings &rarr; Script Properties
                  </span>{' '}
                  agar kunci rahasia tidak pernah muncul di kode maupun repositori GitHub.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border-t border-slate-200/75">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200/80 text-xs text-slate-500">
                    <th className="py-2.5 pr-4 font-semibold">Property Key</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold">Keterangan</th>
                    <th className="py-2.5 pl-4 font-semibold">Format Contoh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60">
                  {SCRIPT_PROPERTIES_GUIDE.map((prop) => (
                    <tr key={prop.key}>
                      <td className="py-3 pr-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {prop.key}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                        <span className={prop.required ? 'text-[#0071E3]' : 'text-slate-500'}>
                          {prop.required ? 'Wajib' : 'Opsional'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{prop.description}</td>
                      <td className="py-3 pl-4 font-mono text-xs text-slate-500">
                        {prop.example}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Step-by-Step Interactive Checklist */}
          <section className="ios-surface rounded-3xl p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Panduan Deploy Lengkap (Step-by-Step)
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                Tandai setiap tahapan yang sudah selesai untuk memantau kesiapan sistem produksi di{' '}
                <span className="font-mono text-slate-900">duwd.web.id</span>.
              </p>
            </div>

            <ol className="divide-y divide-slate-200/75">
              {DEPLOY_STEPS.map((item) => {
                const checked = Boolean(completedSteps[item.step]);
                return (
                  <li key={item.step} className="py-5 first:pt-0 last:pb-0">
                    <label className="flex items-start gap-4 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setCompletedSteps((prev) => ({ ...prev, [item.step]: !prev[item.step] }))
                        }
                        className="mt-1 h-5 w-5 rounded-md border-slate-300 text-[#0071E3] focus:ring-[#0071E3] shrink-0"
                      />
                      <div className="space-y-2">
                        <p
                          className={`font-display text-base font-bold ${
                            checked ? 'line-through text-slate-400' : 'text-slate-900'
                          }`}
                        >
                          0{item.step}. {item.title}
                        </p>
                        <ul className="space-y-1.5 text-xs sm:text-sm text-slate-600 leading-relaxed list-disc pl-4">
                          {item.details.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    </label>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      )}
    </div>
  );
}
