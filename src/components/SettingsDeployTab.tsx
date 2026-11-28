import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Bot,
  Check,
  Code2,
  Copy,
  Database,
  Download,
  FolderOpen,
  ImagePlus,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import codeGsSource from '../../code.gs?raw';
import { ApiKeyPoolSection } from './ApiKeyPoolSection';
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
  loading: boolean;
  prefillAdminGroup?: { id: string; name?: string } | null;
  onClearPrefillAdminGroup?: () => void;
  onConnect: (webAppUrl: string, adminToken: string) => Promise<void>;
  onDisconnect: () => void;
  onRefresh: () => void;
  onDashboardUpdate: (data: DashboardPayload) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

type SettingsCategory = 'connection' | 'apikeys' | 'bot' | 'access' | 'quota' | 'deploy';
type DeploySubView = 'code' | 'schema' | 'guide';

const EMPTY_SETTINGS: BotSettings = {
  trigger_keyword: 'duwd-tanya',
  drive_folder_id: '',
  drive_folder_url: '',
  gemini_model: 'gemini-2.5-flash',
  gemini_fallback_model: '',
  rate_limit_max_requests: '5',
  rate_limit_window_minutes: '5',
  rate_limit_cooldown_seconds: '15',
  rate_limit_message:
    'Mohon maaf, permintaan Anda terlalu cepat atau melebihi batas sementara. Silakan tunggu beberapa menit sebelum bertanya kembali menggunakan duwd-tanya.',
  not_found_message:
    'Mohon maaf, informasi yang Anda tanyakan tidak ditemukan dalam dokumen resmi DUWD yang aktif saat ini.',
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
  quota_low_threshold_pct: '80',
  quota_check_keywords: 'cek kuota, status kuota, sisa kuota',
  quota_exhausted_message:
    'Mohon maaf, DUWD - WA BOT sedang beristirahat sementara karena batas layanan harian telah tercapai. Insya Allah aktif kembali pada {reset_wita}. Terima kasih atas pengertiannya.',
  access_restriction_enabled: 'true',
  super_admin_numbers: '',
  admin_numbers: '',
  admin_directory_sheet_url: '',
  admin_max_words: '180',
  admin_max_requests: '10',
  admin_window_minutes: '5',
  admin_cooldown_seconds: '8',
  admin_max_chunks: '14',
  public_max_words: '90',
  public_max_requests: '3',
  public_window_minutes: '10',
  public_cooldown_seconds: '25',
  public_max_chunks: '8',
};

export function SettingsDeployTab({
  connection,
  dashboard,
  connecting,
  loading,
  prefillAdminGroup,
  onClearPrefillAdminGroup,
  onConnect,
  onDisconnect,
  onRefresh,
  onDashboardUpdate,
  onNotify,
}: SettingsDeployTabProps) {
  const [category, setCategory] = useState<SettingsCategory>('connection');
  const [deployView, setDeployView] = useState<DeploySubView>('code');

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
      setCategory('quota');
      setForm((prev) => ({
        ...prev,
        admin_group_id: prefillAdminGroup.id,
        admin_group_name: prefillAdminGroup.name || prev.admin_group_name || 'Grup WA Admin DUWD',
      }));
      onNotify(
        'info',
        'ID Grup Admin diisikan otomatis',
        'Klik "Simpan Pengaturan" atau "Tes Kirim ke Grup Admin" untuk mengaktifkannya.'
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
        'Logo favicon dipasang di browser',
        connection.connected
          ? 'Klik "Simpan Pengaturan" agar logo tersimpan untuk semua perangkat.'
          : 'Logo aktif di browser ini. Hubungkan portal lalu simpan agar permanen.'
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
    onNotify('info', 'Logo favicon dikembalikan ke bawaan');
  }

  async function handleConnectSubmit(e: React.FormEvent) {
    e.preventDefault();
    await onConnect(urlInput, tokenInput);
  }

  async function handleInitSheets() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan URL Web App terlebih dahulu');
      return;
    }
    setInitializingSheets(true);
    try {
      const res = await initSpreadsheetStructure(connection.webAppUrl, connection.adminToken);
      onNotify(
        'success',
        'Struktur Google Sheets siap',
        `"${res.spreadsheetName}" memiliki ${res.sheets.length} tab lengkap (${res.sheets.join(', ')}).`
      );
      await onConnect(connection.webAppUrl, connection.adminToken);
    } catch (err) {
      onNotify(
        'error',
        'Gagal memverifikasi tab Sheet',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setInitializingSheets(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal terlebih dahulu');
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
      onNotify('success', 'Pengaturan berhasil disimpan');
    } catch (err) {
      onNotify('error', 'Gagal menyimpan pengaturan', err instanceof Error ? err.message : '');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleTestAdminGroup() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal terlebih dahulu');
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
    onNotify('success', 'Berkas code.gs berhasil diunduh');
  }

  const detectedFolderId = extractDriveIdFromInput(
    form.drive_folder_url || form.drive_folder_id
  );
  const detectedAdminSheetId = extractDriveIdFromInput(form.admin_directory_sheet_url || '');

  const saveFooter = (
    <div className="pt-4 border-t border-slate-200/75 flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-slate-500">
        Perubahan langsung tersimpan ke tab <span className="font-mono">Settings</span> dan aktif
        untuk pesan WhatsApp berikutnya.
      </p>
      <button
        type="submit"
        disabled={!connection.connected || savingSettings}
        className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
      >
        {savingSettings ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Save className="w-4 h-4" />
        )}
        {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Page Title + Refresh Button */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Pengaturan DUWD - WA BOT
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pilih kategori pengaturan di bawah agar pengelolaan lebih fokus, rapi, dan mudah dibaca.
          </p>
        </div>

        {connection.connected && (
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-white/90 text-xs font-semibold text-slate-800 hover:bg-white disabled:opacity-60 whitespace-nowrap self-start sm:self-auto cursor-pointer"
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

      {/* Category Sub-Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1.5 rounded-2xl bg-white/85 border border-slate-200/80 shadow-xs">
        {(
          [
            { id: 'connection', label: 'Koneksi & Tampilan', icon: Link2 },
            { id: 'apikeys', label: 'API Key AI', icon: KeyRound },
            { id: 'bot', label: 'Bot & Bahasa', icon: Bot },
            { id: 'access', label: 'Akses & Batasan', icon: ShieldCheck },
            { id: 'quota', label: 'Grup Admin & Kuota', icon: Bell },
            { id: 'deploy', label: 'Kode & Deploy', icon: Code2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setCategory(item.id)}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                category === item.id
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: KONEKSI & TAMPILAN */}
      {category === 'connection' && (
        <div className="space-y-6">
          <form
            onSubmit={handleConnectSubmit}
            autoComplete="on"
            className="ios-surface rounded-3xl p-6 sm:p-8 space-y-5"
          >
            <input
              type="text"
              name="username"
              value="admin-duwd-wa-bot"
              readOnly
              autoComplete="username"
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
            />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Koneksi Layanan Google Apps Script
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Token Admin tidak disimpan di penyimpanan lokal browser demi keamanan — Anda dapat
                  menyimpannya di Pengelola Sandi Chrome/Edge untuk isi otomatis 1 klik.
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
                  Token Admin (ADMIN_TOKEN di Script Properties)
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
                {initializingSheets ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                ) : (
                  <Database className="w-3.5 h-3.5 text-[#0071E3]" />
                )}
                {initializingSheets
                  ? 'Memverifikasi 7 Tab...'
                  : 'Inisialisasi / Verifikasi 7 Tab Sheet'}
              </button>

              <button
                type="submit"
                disabled={connecting}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {connecting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Link2 className="w-4 h-4" />
                )}
                {connecting
                  ? 'Menghubungkan...'
                  : connection.connected
                  ? 'Hubungkan Ulang & Muat Data'
                  : 'Hubungkan Sekarang'}
              </button>
            </div>
          </form>

          <form onSubmit={handleSaveSettings} className="ios-surface rounded-3xl p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Folder Arsip Drive &amp; Logo Portal
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Atur lokasi penyimpanan berkas asli di Google Drive dan logo tab browser portal.
              </p>
            </div>

            <div>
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

            {/* Favicon / Logo Portal */}
            <div className="pt-4 border-t border-slate-200/75 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {form.site_favicon_data ? (
                    <img
                      src={form.site_favicon_data}
                      alt="Pratinjau Favicon DUWD - WA BOT"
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
                    tersimpan untuk semua perangkat.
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

            {saveFooter}
          </form>
        </div>
      )}

      {/* SUB-TAB 1B: MANAJEMEN MULTI API KEY AI */}
      {category === 'apikeys' && (
        <ApiKeyPoolSection
          connection={connection}
          dashboard={dashboard}
          form={form}
          onFormChange={setForm}
          onDashboardUpdate={onDashboardUpdate}
          onNotify={onNotify}
        />
      )}

      {/* SUB-TAB 2: BOT & BAHASA */}
      {category === 'bot' && (
        <form onSubmit={handleSaveSettings} className="ios-surface rounded-3xl p-6 sm:p-8 space-y-6">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Perilaku Bot, Gaya Jawaban &amp; Koneksi MiPOS
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Bot secara otomatis menjawab padat hemat kuota, menggabungkan 2+ sumber relevan bila
              perlu, dan memformat teks WhatsApp secara bersih tanpa bintang ganda.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Kata Kode Pemicu WhatsApp
              </label>
              <input
                type="text"
                value={form.trigger_keyword}
                onChange={(e) => setForm({ ...form, trigger_keyword: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Pesan tanpa kata kode ini langsung dilewati tanpa membaca arsip agar hemat kuota.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Status Layanan Bot
              </label>
              <select
                value={form.bot_active}
                onChange={(e) => setForm({ ...form, bot_active: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              >
                <option value="true">Aktif (Merespons WhatsApp)</option>
                <option value="false">Nonaktif Sementara</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Model AI Gemini
              </label>
              <select
                value={form.gemini_model}
                onChange={(e) => setForm({ ...form, gemini_model: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              >
                <option value="gemini-2.5-flash">gemini-2.5-flash (Stabil · Free Tier)</option>
                <option value="gemini-3-flash-preview">
                  gemini-3-flash-preview (Cepat · Free Tier)
                </option>
                <option value="gemini-2.5-flash-lite">
                  gemini-2.5-flash-lite (Hemat · Kuota Besar)
                </option>
                <option value="gemini-3.1-pro-preview">
                  gemini-3.1-pro-preview (Khusus Billing/Berbayar)
                </option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Catatan Gaya Bahasa Tambahan (Opsional)
            </label>
            <input
              type="text"
              value={form.system_instruction_extra}
              onChange={(e) => setForm({ ...form, system_instruction_extra: e.target.value })}
              placeholder="Contoh: Gunakan bahasa resmi santun ala pengurus DUWD"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
            />
          </div>

          <div className="pt-4 border-t border-slate-200/75 grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Pesan Bila Informasi Tidak Ada di Arsip
              </label>
              <textarea
                rows={3}
                value={form.not_found_message}
                onChange={(e) => setForm({ ...form, not_found_message: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Pesan Saat Batas Frekuensi Tercapai
              </label>
              <textarea
                rows={3}
                value={form.rate_limit_message}
                onChange={(e) => setForm({ ...form, rate_limit_message: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Pesan Otomatis Saat Bot Sedang Istirahat (Kuota Harian Habis)
            </label>
            <textarea
              rows={3}
              value={form.quota_exhausted_message || ''}
              onChange={(e) => setForm({ ...form, quota_exhausted_message: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Gunakan penanda <span className="font-mono text-slate-800">{'{reset_wita}'}</span>{' '}
              untuk otomatis menampilkan hari, tanggal, dan jam WITA saat layanan aktif kembali.
            </p>
          </div>

          <div className="pt-4 border-t border-slate-200/75 grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Endpoint Kirim Pesan MiPOS (wa.mipos.id / ReChat)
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
                Device ID MiPOS (Opsional)
              </label>
              <input
                type="text"
                value={form.mipos_device_id}
                onChange={(e) => setForm({ ...form, mipos_device_id: e.target.value })}
                placeholder="Kosongkan jika hanya 1 nomor terhubung"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
            </div>
          </div>

          {saveFooter}
        </form>
      )}

      {/* SUB-TAB 3: AKSES & BATASAN (3-TIER VALIDATION + MASTER TOGGLE) */}
      {category === 'access' && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          {/* Sakelar Utama: Aktifkan / Nonaktifkan Pembatasan Peran */}
          <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Mode Pembatasan Penanya (Admin &amp; Publik)
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
                  {(form.access_restriction_enabled || 'true').toLowerCase() !== 'false'
                    ? 'Aktif — Pembatasan 3 tingkat berlaku (Super Admin penuh, Pengurus DUWD menengah, Publik hemat kata & jeda). Setiap jawaban tetap utuh tanpa terpotong di tengah kalimat.'
                    : 'Nonaktif (Mode Terbuka) — Seluruh penanya umum bebas dari pembatasan kata, jeda, dan frekuensi sehingga selalu mendapat jawaban penuh.'}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={(form.access_restriction_enabled || 'true').toLowerCase() !== 'false'}
                onClick={() =>
                  setForm({
                    ...form,
                    access_restriction_enabled:
                      (form.access_restriction_enabled || 'true').toLowerCase() !== 'false'
                        ? 'false'
                        : 'true',
                  })
                }
                className={`inline-flex items-center gap-3 min-h-[44px] px-4 py-2 rounded-2xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  (form.access_restriction_enabled || 'true').toLowerCase() !== 'false'
                    ? 'border-[#0071E3] bg-[#0071E3] text-white'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    (form.access_restriction_enabled || 'true').toLowerCase() !== 'false'
                      ? 'bg-white'
                      : 'bg-emerald-600'
                  }`}
                />
                {(form.access_restriction_enabled || 'true').toLowerCase() !== 'false'
                  ? 'Pembatasan Aktif (Klik untuk Buka Penuh)'
                  : 'Mode Terbuka Tanpa Batasan (Klik untuk Aktifkan Batasan)'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Setelah mengubah sakelar ini, klik tombol <strong>Simpan Pengaturan</strong> di bawah
              agar langsung berlaku di WhatsApp.
            </p>
          </section>

          {/* Tier 1: Super Admin */}
          <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  1. Super Admin — Akses Penuh Tanpa Batasan
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Nomor terdaftar bebas dari pembatas frekuensi, bebas jeda, dan mendapat cakupan
                  jawaban serta konteks sumber penuh.
                </p>
              </div>
              <span className="text-xs font-semibold text-[#0071E3] tabular-nums shrink-0">
                {dashboard?.summary.superAdminCount ?? 0} nomor aktif
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-8">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Daftar Nomor WhatsApp Super Admin (pisah baris baru atau koma)
                </label>
                <textarea
                  rows={3}
                  value={form.super_admin_numbers || ''}
                  onChange={(e) => setForm({ ...form, super_admin_numbers: e.target.value })}
                  placeholder={'6281234567890\n085298765432'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Boleh pakai awalan 08... atau 628... — sistem menormalkan format nomor otomatis.
                </p>
              </div>

              <div className="lg:col-span-4">
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Maks Bagian Sumber Dibaca
                </label>
                <input
                  type="number"
                  min={6}
                  max={35}
                  value={form.max_context_chunks}
                  onChange={(e) => setForm({ ...form, max_context_chunks: e.target.value })}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Ideal 16–22 bagian agar analisis lintas dokumen maksimal.
                </p>
              </div>
            </div>
          </section>

          {/* Tier 2: Admin / Pengurus DUWD */}
          <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  2. Admin / Pengurus DUWD — Akses Menengah
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Nomor dapat dibaca otomatis dari tautan Google Sheets daftar pengurus DUWD,
                  ditambah input manual bila diperlukan.
                </p>
              </div>
              <span className="text-xs font-semibold text-emerald-700 tabular-nums shrink-0">
                {dashboard?.summary.adminCount ?? 0} nomor terdeteksi
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Tautan atau ID Google Sheets Pengurus DUWD (Otomatis)
                </label>
                <input
                  type="text"
                  value={form.admin_directory_sheet_url || ''}
                  onChange={(e) => setForm({ ...form, admin_directory_sheet_url: e.target.value })}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  {detectedAdminSheetId
                    ? `ID Sheet terdeteksi: ${detectedAdminSheetId} · Semua kolom berisi nomor HP/WA akan dikenali otomatis.`
                    : 'Kosongkan jika hanya ingin memakai daftar manual di sebelah.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nomor WhatsApp Pengurus DUWD Tambahan (Manual)
                </label>
                <textarea
                  rows={2}
                  value={form.admin_numbers || ''}
                  onChange={(e) => setForm({ ...form, admin_numbers: e.target.value })}
                  placeholder="62811..., 0813..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-200/70">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Maks Kata Jawaban
                </label>
                <input
                  type="number"
                  min={40}
                  max={600}
                  value={form.admin_max_words || '180'}
                  onChange={(e) => setForm({ ...form, admin_max_words: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Maks Tanya / Siklus
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.admin_max_requests || '10'}
                  onChange={(e) => setForm({ ...form, admin_max_requests: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Siklus Waktu (Menit)
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={form.admin_window_minutes || '5'}
                  onChange={(e) => setForm({ ...form, admin_window_minutes: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Jeda Antar Pesan (Dtk)
                </label>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={form.admin_cooldown_seconds || '8'}
                  onChange={(e) => setForm({ ...form, admin_cooldown_seconds: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Maks Bagian Sumber
                </label>
                <input
                  type="number"
                  min={4}
                  max={30}
                  value={form.admin_max_chunks || '14'}
                  onChange={(e) => setForm({ ...form, admin_max_chunks: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
            </div>
          </section>

          {/* Tier 3: Publik / Umum */}
          <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-5">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                3. Publik / Umum — Mode Hemat Kuota Ketat
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Berlaku otomatis untuk semua nomor di luar Super Admin &amp; Pengurus DUWD agar
                kuota harian tetap terjaga dari penyalahgunaan.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Maks Kata Jawaban
                </label>
                <input
                  type="number"
                  min={30}
                  max={300}
                  value={form.public_max_words || '90'}
                  onChange={(e) => setForm({ ...form, public_max_words: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Maks Tanya / Siklus
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={form.public_max_requests || '3'}
                  onChange={(e) => setForm({ ...form, public_max_requests: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Siklus Waktu (Menit)
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={form.public_window_minutes || '10'}
                  onChange={(e) => setForm({ ...form, public_window_minutes: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Jeda Antar Pesan (Dtk)
                </label>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={form.public_cooldown_seconds || '25'}
                  onChange={(e) => setForm({ ...form, public_cooldown_seconds: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Maks Bagian Sumber
                </label>
                <input
                  type="number"
                  min={3}
                  max={20}
                  value={form.public_max_chunks || '8'}
                  onChange={(e) => setForm({ ...form, public_max_chunks: e.target.value })}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums"
                />
              </div>
            </div>

            {saveFooter}
          </section>
        </form>
      )}

      {/* SUB-TAB 4: GRUP ADMIN & KUOTA */}
      {category === 'quota' && (
        <form onSubmit={handleSaveSettings} className="ios-surface rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Users className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Grup WA Admin, Peringatan Kuota Tipis &amp; Perintah Cek Kuota
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Atur grup tujuan laporan kuota. Di dalam grup ini, mengetik kata kunci seperti{' '}
                  <span className="font-mono text-slate-800">cek kuota</span> otomatis menampilkan
                  status kuota terkini tanpa pratinjau tautan.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={!connection.connected || testingAdminGroup}
              onClick={handleTestAdminGroup}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
            >
              {testingAdminGroup ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
              ) : (
                <Send className="w-3.5 h-3.5 text-[#0071E3]" />
              )}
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
                placeholder="Contoh: Grup Admin - DUWD WA BOT"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-200/70">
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
                <option value="false">Nonaktif (Manual &amp; Cek Kuota saja)</option>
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
                <option value="every_5_requests">Setiap kelipatan 5 permintaan</option>
                <option value="threshold_only">Hanya saat kuota menipis / limit 429</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Ambang Peringatan Kuota Tipis (%)
              </label>
              <input
                type="number"
                min={50}
                max={99}
                value={form.quota_low_threshold_pct || '80'}
                onChange={(e) => setForm({ ...form, quota_low_threshold_pct: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Saat tercapai, bot mengirim pengingat singkat huruf tebal ke Grup Admin.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200/70">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Kata Kunci Cek Kuota di Grup Admin
              </label>
              <input
                type="text"
                value={form.quota_check_keywords || ''}
                onChange={(e) => setForm({ ...form, quota_check_keywords: e.target.value })}
                placeholder="cek kuota, status kuota, sisa kuota"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Pisahkan dengan koma. Cukup ketik salah satunya di Grup WA Admin.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Target Permintaan / Hari (per API Key)
              </label>
              <input
                type="number"
                min={10}
                max={50000}
                value={form.quota_daily_limit_requests || '250'}
                onChange={(e) => setForm({ ...form, quota_daily_limit_requests: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Total pool ({Math.max(1, dashboard?.apiKeyPool?.activeKeys || 1)} kunci aktif):{' '}
                <strong className="text-slate-800">
                  {(
                    (parseInt(form.quota_daily_limit_requests || '250', 10) || 250) *
                    Math.max(1, dashboard?.apiKeyPool?.activeKeys || 1)
                  ).toLocaleString('id-ID')}{' '}
                  req/hari
                </strong>
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Target Token / Hari (per API Key)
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
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Total pool ({Math.max(1, dashboard?.apiKeyPool?.activeKeys || 1)} kunci aktif):{' '}
                <strong className="text-slate-800">
                  {(
                    (parseInt(form.quota_daily_limit_tokens || '250000', 10) || 250000) *
                    Math.max(1, dashboard?.apiKeyPool?.activeKeys || 1)
                  ).toLocaleString('id-ID')}{' '}
                  token/hari
                </strong>
              </p>
            </div>
          </div>

          {saveFooter}
        </form>
      )}

      {/* SUB-TAB 5: KODE & DEPLOY */}
      {category === 'deploy' && (
        <div className="space-y-5">
          {/* Inner Switcher */}
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/90">
            {(
              [
                { id: 'code', label: 'Kode code.gs' },
                { id: 'schema', label: 'Struktur 7 Tab Sheet' },
                { id: 'guide', label: 'Kunci & Panduan Deploy' },
              ] as const
            ).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setDeployView(sub.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  deployView === sub.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>

          {deployView === 'code' && (
            <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Kode Server Google Apps Script (code.gs)
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Berkas ini juga tersedia langsung di root repositori GitHub Anda (
                    <span className="font-mono">/code.gs</span>) untuk disalin ke Google Apps
                    Script.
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

              <div className="rounded-2xl bg-slate-950 text-slate-100 p-4 sm:p-5 overflow-x-auto max-h-[540px] overflow-y-auto border border-slate-800">
                <pre className="font-mono text-xs leading-relaxed whitespace-pre">
                  <code>{codeGsSource}</code>
                </pre>
              </div>
            </section>
          )}

          {deployView === 'schema' && (
            <div className="space-y-5">
              <div className="ios-surface rounded-3xl p-6 sm:p-7">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Rancangan 7 Tab Google Sheets (Pemetaan Header Dinamis)
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Seluruh fungsi di <span className="font-mono">code.gs</span> membaca dan menulis
                  berdasarkan nama header baris pertama (bukan indeks angka statis).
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

          {deployView === 'guide' && (
            <div className="space-y-6">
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

              <section className="ios-surface rounded-3xl p-6 sm:p-8 space-y-6">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Panduan Deploy Lengkap (Step-by-Step)
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Tandai setiap tahapan yang sudah selesai untuk memantau kesiapan layanan di{' '}
                    <span className="font-mono text-slate-900">bot.duwd.web.id</span>.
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
                              setCompletedSteps((prev) => ({
                                ...prev,
                                [item.step]: !prev[item.step],
                              }))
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
      )}
    </div>
  );
}
