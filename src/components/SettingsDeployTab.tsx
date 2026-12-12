import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Bot,
  Check,
  Code2,
  Copy,
  Database,
  Download,
  Eraser,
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
  Smartphone,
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
  clearBotAnswerCache,
  extractDriveIdFromInput,
  fetchWapisenderDeviceInfo,
  fetchWapisenderGroups,
  initSpreadsheetStructure,
  installHealthWatchdog,
  loadSavedFavicon,
  rasterizeImageToFaviconPng,
  reconnectWapisenderDevice,
  saveBotSettings,
  saveFaviconLocally,
  saveGatewayApiSecret,
  sendTestAdminGroupMessage,
  type BotHealthCheckReport,
} from '../services/gasApi';
import type {
  BotSettings,
  ConnectionConfig,
  DashboardPayload,
  WapisenderDeviceInfo,
  WapisenderGroupItem,
} from '../types';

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
  rate_limit_max_requests: '60',
  rate_limit_window_minutes: '5',
  rate_limit_cooldown_seconds: '0',
  rate_limit_message:
    '⏳ Mohon menunggu sebentar, silakan kirim pertanyaan kembali dalam {wait_time} agar semua pertanyaan dapat dijawab cepat dan tertib.',
  not_found_message:
    'Mohon maaf, informasi yang Anda tanyakan tidak ditemukan dalam dokumen resmi DUWD yang aktif saat ini.',
  max_context_chunks: '22',
  bot_active: 'true',
  wa_provider: 'wapisender',
  wapisender_base_url: 'https://wapisender.id/api',
  wapisender_device_key: '',
  wapisender_simulate_typing: 'true',
  wapisender_quote_reply: 'true',
  wapisender_priority_roles: 'super_admin,admin',
  wapisender_react_processing: 'true',
  wapisender_processing_emoji: '⏳',
  answer_cache_enabled: 'true',
  followup_memory_enabled: 'true',
  smalltalk_enabled: 'true',
  mipos_send_endpoint: 'https://wa.mipos.id/api/send-message',
  mipos_device_id: '',
  system_instruction_extra: '',
  site_favicon_data: '',
  admin_group_name: '',
  admin_group_id: '',
  quota_daily_limit_requests: '250',
  quota_daily_limit_tokens: '2000000',
  quota_notify_enabled: 'true',
  quota_notify_mode: 'every_interaction',
  quota_low_threshold_pct: '80',
  quota_check_keywords: 'cek kuota, status kuota, sisa kuota',
  quota_exhausted_message:
    'Mohon maaf, DUWD - WA BOT sedang beristirahat sementara karena batas layanan harian telah tercapai. Insya Allah aktif kembali pada {reset_wita}. Terima kasih atas pengertiannya.',
  access_restriction_enabled: 'false',
  super_admin_numbers: '',
  admin_numbers: '',
  admin_directory_sheet_url: '',
  admin_max_words: '600',
  admin_max_requests: '100',
  admin_window_minutes: '5',
  admin_cooldown_seconds: '0',
  admin_max_chunks: '18',
  public_max_words: '350',
  public_max_requests: '60',
  public_window_minutes: '5',
  public_cooldown_seconds: '0',
  public_max_chunks: '12',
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

  const [wapiSecretInput, setWapiSecretInput] = useState('');
  const [savingWapiSecret, setSavingWapiSecret] = useState(false);
  const [rechatSecretInput, setRechatSecretInput] = useState('');
  const [savingRechatSecret, setSavingRechatSecret] = useState(false);
  const [checkingDevice, setCheckingDevice] = useState(false);
  const [deviceInfo, setDeviceInfo] = useState<WapisenderDeviceInfo | null>(null);
  const [reconnectingBot, setReconnectingBot] = useState(false);
  const [healthReport, setHealthReport] = useState<BotHealthCheckReport | null>(null);
  const [reconnectNote, setReconnectNote] = useState('');
  const [installingWatchdog, setInstallingWatchdog] = useState(false);
  const [watchdogInstalledAt, setWatchdogInstalledAt] = useState('');
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [wapiGroups, setWapiGroups] = useState<WapisenderGroupItem[]>([]);
  const [showGroupPicker, setShowGroupPicker] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);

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

  async function handleSaveGatewaySecret(provider: 'wapisender' | 'rechat') {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal terlebih dahulu');
      return;
    }
    const rawKey = (provider === 'wapisender' ? wapiSecretInput : rechatSecretInput).trim();
    if (rawKey.length < 8) {
      onNotify(
        'info',
        'API Key belum lengkap',
        'Tempelkan API Key lengkap dari dashboard penyedia gateway.'
      );
      return;
    }
    if (provider === 'wapisender') setSavingWapiSecret(true);
    else setSavingRechatSecret(true);

    try {
      const res = await saveGatewayApiSecret(
        connection.webAppUrl,
        connection.adminToken,
        provider,
        rawKey
      );
      // Ikut simpan konfigurasi gateway di form (termasuk Device Key) agar tidak ter-reset saat dashboard dimuat ulang
      const gatewayPatch: Partial<BotSettings> =
        provider === 'wapisender'
          ? {
              wa_provider: form.wa_provider || 'wapisender',
              wapisender_base_url: (form.wapisender_base_url || 'https://wapisender.id/api').trim(),
              ...(form.wapisender_device_key?.trim()
                ? { wapisender_device_key: form.wapisender_device_key.trim() }
                : {}),
            }
          : {
              wa_provider: form.wa_provider || 'rechat',
              mipos_send_endpoint: form.mipos_send_endpoint,
              mipos_device_id: form.mipos_device_id,
            };
      const syncedDashboard = await saveBotSettings(
        connection.webAppUrl,
        connection.adminToken,
        gatewayPatch
      );
      onDashboardUpdate(syncedDashboard || res.dashboard);
      if (provider === 'wapisender') setWapiSecretInput('');
      else setRechatSecretInput('');
      onNotify(
        'success',
        `API Key ${provider === 'wapisender' ? 'Wapisender' : 'ReChat / MiPOS'} tersimpan aman`,
        provider === 'wapisender' && !form.wapisender_device_key?.trim()
          ? `Tersimpan (${res.masked}). Jangan lupa isi Device Key Wapisender lalu klik Simpan Pengaturan.`
          : `Disimpan di Script Properties server (${res.masked}) beserta konfigurasi gateway.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Gagal menyimpan API Key gateway',
        err instanceof Error ? err.message : ''
      );
    } finally {
      if (provider === 'wapisender') setSavingWapiSecret(false);
      else setSavingRechatSecret(false);
    }
  }

  async function handleCheckWapisenderDevice() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal terlebih dahulu');
      return;
    }
    const dk = (form.wapisender_device_key || '').trim();
    if (!dk) {
      onNotify(
        'info',
        'Device Key Wapisender belum diisi',
        'Salin Device Key (contoh: V5-WIJQGS atau WAPI-XXXXXX) dari menu Devices di wapisender.id terlebih dahulu.'
      );
      return;
    }
    setCheckingDevice(true);
    try {
      const baseUrl = (form.wapisender_base_url || 'https://wapisender.id/api').trim();
      const info = await fetchWapisenderDeviceInfo(connection.webAppUrl, connection.adminToken, {
        deviceKey: dk,
        baseUrl,
      });
      setDeviceInfo(info);
      // Simpan otomatis Device Key yang sudah terverifikasi ke tab Settings
      const updated = await saveBotSettings(connection.webAppUrl, connection.adminToken, {
        wa_provider: 'wapisender',
        wapisender_base_url: baseUrl,
        wapisender_device_key: dk,
      });
      onDashboardUpdate(updated);
      onNotify(
        'success',
        'Perangkat Wapisender terhubung & tersimpan',
        `${info.name || info.deviceKey} · ${info.phone || 'Nomor aktif'} (${info.status})`
      );
    } catch (err) {
      setDeviceInfo(null);
      onNotify(
        'error',
        'Gagal memeriksa perangkat Wapisender',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setCheckingDevice(false);
    }
  }

  async function handleReconnectAndHealthCheck() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal terlebih dahulu');
      return;
    }
    setReconnectingBot(true);
    try {
      const res = await reconnectWapisenderDevice(connection.webAppUrl, connection.adminToken, {
        deviceKey: (form.wapisender_device_key || '').trim() || undefined,
        baseUrl: (form.wapisender_base_url || 'https://wapisender.id/api').trim(),
      });
      setHealthReport(res.health);
      const anyAttemptOk = Array.isArray(res.attempts) && res.attempts.some((a) => a.ok);
      setReconnectNote(
        anyAttemptOk
          ? 'Permintaan reconnect diterima oleh Wapisender.'
          : 'API Wapisender tidak mengizinkan reconnect jarak jauh (wajib Disconnect → Scan QR ulang langsung di dashboard wapisender.id).'
      );
      if (res.health.healthy) {
        onNotify(
          'success',
          'Bot sehat & koneksi WhatsApp aktif!',
          `Mesin WA live OK (${res.health.liveGroupsCount} grup), ${res.health.aiReadyKeys} API Key AI siap.`
        );
      } else {
        onNotify(
          'error',
          res.health.diagnosis?.title || 'Ditemukan gangguan pada mesin bot',
          res.health.diagnosis?.cause || res.health.issues[0] || ''
        );
      }
    } catch (err) {
      onNotify(
        'error',
        'Gagal menjalankan pemeriksaan & pemulihan bot',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setReconnectingBot(false);
    }
  }

  async function handleInstallWatchdog() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal terlebih dahulu');
      return;
    }
    setInstallingWatchdog(true);
    try {
      const res = await installHealthWatchdog(connection.webAppUrl, connection.adminToken);
      setWatchdogInstalledAt(res.installedAtWita);
      onNotify(
        'success',
        `Pengawas Otomatis aktif (setiap ${res.intervalMinutes} menit)`,
        'Jika terjadi HTTP 500 atau bot tidak aktif, sistem otomatis mencoba reconnect & melapor ke Grup Admin.'
      );
    } catch (err) {
      onNotify(
        'error',
        'Gagal mengaktifkan pengawas otomatis',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setInstallingWatchdog(false);
    }
  }

  async function handleLoadWapisenderGroups() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal terlebih dahulu');
      return;
    }
    setLoadingGroups(true);
    try {
      const res = await fetchWapisenderGroups(connection.webAppUrl, connection.adminToken, {
        deviceKey: (form.wapisender_device_key || '').trim() || undefined,
        baseUrl: (form.wapisender_base_url || 'https://wapisender.id/api').trim(),
      });
      setWapiGroups(res.groups);
      setShowGroupPicker(true);
      onNotify(
        'success',
        `${res.total} grup WhatsApp ditemukan`,
        'Klik salah satu grup di bawah untuk mengisi Nama & ID Grup Admin secara otomatis.'
      );
    } catch (err) {
      onNotify(
        'error',
        'Gagal mengambil daftar grup Wapisender',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setLoadingGroups(false);
    }
  }

  async function handleClearAnswerCache() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal terlebih dahulu');
      return;
    }
    setClearingCache(true);
    try {
      await clearBotAnswerCache(connection.webAppUrl, connection.adminToken);
      onNotify(
        'success',
        'Cache jawaban dibersihkan',
        'Pertanyaan berikutnya akan dibaca ulang langsung dari dokumen terbaru.'
      );
    } catch (err) {
      onNotify('error', 'Gagal membersihkan cache', err instanceof Error ? err.message : '');
    } finally {
      setClearingCache(false);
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
    const activeProvider = (form.wa_provider || 'wapisender').toLowerCase() === 'rechat'
      ? 'rechat'
      : 'wapisender';
    try {
      const updated = await saveBotSettings(connection.webAppUrl, connection.adminToken, {
        admin_group_name: (form.admin_group_name || '').trim(),
        admin_group_id: targetGroupId,
        wa_provider: activeProvider,
        wapisender_base_url: form.wapisender_base_url,
        wapisender_device_key: form.wapisender_device_key,
        mipos_send_endpoint: form.mipos_send_endpoint,
        mipos_device_id: form.mipos_device_id,
      });
      onDashboardUpdate(updated);
      const res = await sendTestAdminGroupMessage(connection.webAppUrl, connection.adminToken);
      onNotify('success', 'Pesan tes terkirim ke Grup WA Admin', res.detail);
    } catch (err) {
      onNotify(
        'error',
        `Pengiriman pesan tes ke ${activeProvider === 'rechat' ? 'ReChat / MiPOS' : 'Wapisender'} gagal`,
        err instanceof Error
          ? err.message
          : 'Periksa API Key gateway, Device Key/Endpoint, dan ID Grup.'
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
            { id: 'bot', label: 'Bot & Gateway WA', icon: Bot },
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
                  Sesi login disimpan otomatis di perangkat ini agar aplikasi HP/PWA langsung masuk
                  tanpa input ulang token setiap kali dibuka. Klik <strong>Putuskan Sesi</strong>{' '}
                  kapan saja bila ingin keluar dari perangkat ini.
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

      {/* SUB-TAB 2: BOT & GATEWAY WA */}
      {category === 'bot' && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          {/* Card 1: Gateway Switcher (Wapisender Default vs ReChat/MiPOS Preserved) */}
          <section className="ios-surface rounded-3xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Penyedia Gateway WhatsApp Aktif
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih layanan WhatsApp yang digunakan untuk mengirim dan menerima pesan. Pengaturan
                  ReChat / MiPOS tetap tersimpan utuh dan dapat diaktifkan kembali kapan saja.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0071E3] shrink-0">
                <Smartphone className="w-3.5 h-3.5" />
                Aktif:{' '}
                {(form.wa_provider || 'wapisender').toLowerCase() === 'rechat'
                  ? 'ReChat / MiPOS'
                  : 'Wapisender'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {(
                [
                  {
                    id: 'wapisender' as const,
                    title: 'Wapisender (Default)',
                    desc: 'Mendukung simulasi mengetik, reply kutipan pesan, reaksi emoji proses, prioritas antrean admin, dan ambil daftar grup otomatis.',
                  },
                  {
                    id: 'rechat' as const,
                    title: 'ReChat / MiPOS (Cadangan Utuh)',
                    desc: 'Mempertahankan integrasi wa.mipos.id / ReChat sebelumnya tanpa menghapus konfigurasi maupun endpoint lama.',
                  },
                ] as const
              ).map((opt) => {
                const selected =
                  opt.id === 'rechat'
                    ? (form.wa_provider || 'wapisender').toLowerCase() === 'rechat'
                    : (form.wa_provider || 'wapisender').toLowerCase() !== 'rechat';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setForm({ ...form, wa_provider: opt.id })}
                    className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                      selected
                        ? 'border-[#0071E3] bg-[#0071E3]/[0.05] ring-2 ring-[#0071E3]/15'
                        : 'border-slate-200/90 bg-white/80 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-bold text-slate-900">
                        {opt.title}
                      </span>
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          selected
                            ? 'border-[#0071E3] bg-[#0071E3] text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {selected && <Check className="w-2.5 h-2.5" />}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{opt.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Config Panel for Wapisender */}
            {(form.wa_provider || 'wapisender').toLowerCase() !== 'rechat' ? (
              <div className="pt-5 border-t border-slate-200/75 space-y-5">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-5">
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Base URL API Wapisender
                    </label>
                    <input
                      type="url"
                      value={form.wapisender_base_url || 'https://wapisender.id/api'}
                      onChange={(e) => setForm({ ...form, wapisender_base_url: e.target.value })}
                      placeholder="https://wapisender.id/api"
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                    />
                  </div>

                  <div className="lg:col-span-4">
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Device Key Wapisender
                    </label>
                    <input
                      type="text"
                      value={form.wapisender_device_key || ''}
                      onChange={(e) => setForm({ ...form, wapisender_device_key: e.target.value })}
                      placeholder="Contoh: V5-WIJQGS"
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Salin <span className="font-mono">Device Key</span> /{' '}
                      <span className="font-mono">device_id</span> dari menu Devices di
                      wapisender.id.
                    </p>
                  </div>

                  <div className="lg:col-span-3 flex items-end">
                    <button
                      type="button"
                      disabled={!connection.connected || checkingDevice}
                      onClick={handleCheckWapisenderDevice}
                      className="w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      {checkingDevice ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                      ) : (
                        <Activity className="w-3.5 h-3.5 text-[#0071E3]" />
                      )}
                      {checkingDevice ? 'Memeriksa...' : 'Cek Status Device'}
                    </button>
                  </div>
                </div>

                {deviceInfo && (
                  <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        Perangkat: {deviceInfo.name || deviceInfo.deviceKey} ·{' '}
                        <span className="font-mono">{deviceInfo.phone || '-'}</span>
                      </p>
                      {deviceInfo.webhookUrl && (
                        <p className="text-[11px] text-emerald-800 font-mono break-all">
                          Webhook aktif: {deviceInfo.webhookUrl}
                        </p>
                      )}
                    </div>
                    <span className="font-mono font-semibold uppercase text-emerald-700">
                      {deviceInfo.status}
                    </span>
                  </div>
                )}

                {/* Pemulihan Koneksi Anti-HTTP 500 & Watchdog Notifikasi Error ke Grup Admin */}
                <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Pemulihan Koneksi (Anti-HTTP 500) &amp; Notifikasi Error ke Grup Admin
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                        Menguji mesin WA live (mendeteksi sesi macet meski status terlihat
                        connected), memulihkan koneksi, serta mengaktifkan pengawas otomatis tiap 10
                        menit yang mengirim laporan Error + Penyebab + Solusi ke Grup Admin.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!connection.connected || reconnectingBot}
                      onClick={handleReconnectAndHealthCheck}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] disabled:opacity-50 cursor-pointer"
                    >
                      {reconnectingBot ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      {reconnectingBot
                        ? 'Memeriksa & Memulihkan...'
                        : 'Cek Kesehatan Bot & Reconnect WA'}
                    </button>
                    <button
                      type="button"
                      disabled={!connection.connected || installingWatchdog}
                      onClick={handleInstallWatchdog}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                    >
                      {installingWatchdog ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                      ) : (
                        <Bell className="w-3.5 h-3.5 text-[#0071E3]" />
                      )}
                      {installingWatchdog
                        ? 'Mengaktifkan...'
                        : 'Aktifkan Pengawas Error Otomatis (10 Menit)'}
                    </button>
                  </div>
                  {watchdogInstalledAt && (
                    <p className="text-[11px] text-emerald-700 font-medium">
                      Pengawas otomatis aktif sejak {watchdogInstalledAt} (cek setiap 10 menit).
                    </p>
                  )}
                  {healthReport && (
                    <div
                      className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                        healthReport.healthy
                          ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                          : 'border-amber-200 bg-amber-50/90 text-amber-950'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold">
                          {healthReport.healthy
                            ? 'Semua Sistem Sehat & Bot Aktif'
                            : healthReport.diagnosis?.title || 'Ditemukan Gangguan pada Bot'}
                        </p>
                        <span className="font-mono text-[11px] opacity-80">
                          {healthReport.checkedAtWita}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                        <p>
                          <strong>Sakelar Bot:</strong>{' '}
                          {healthReport.botActive ? 'Aktif' : 'Nonaktif'}
                        </p>
                        <p>
                          <strong>Status DB Device:</strong> {healthReport.deviceStatus || '-'}
                        </p>
                        <p>
                          <strong>Mesin WA Live:</strong>{' '}
                          {healthReport.liveEngineOk
                            ? `Aktif (${healthReport.liveGroupsCount} grup terbaca)`
                            : 'Macet / HTTP 500 (dari server Wapisender)'}
                        </p>
                        <p>
                          <strong>API Key AI Siap:</strong> {healthReport.aiReadyKeys} /{' '}
                          {healthReport.aiActiveKeys}
                        </p>
                      </div>
                      {healthReport.webhookUrl ? (
                        <div className="text-[11px] space-y-0.5">
                          <p className="font-mono break-all opacity-90">
                            Webhook: {healthReport.webhookUrl}
                          </p>
                          {connection.webAppUrl &&
                            (healthReport.webhookUrl.split('?')[0].trim() ===
                            connection.webAppUrl.split('?')[0].trim() ? (
                              <p className="text-emerald-700 font-medium">
                                URL Webhook cocok dengan URL Web App portal saat ini.
                              </p>
                            ) : (
                              <p className="text-rose-700 font-semibold">
                                Perhatian: URL Webhook di Wapisender berbeda dengan URL Web App
                                portal — segera perbarui di dashboard Wapisender!
                              </p>
                            ))}
                        </div>
                      ) : (
                        <p className="text-[11px] font-semibold text-rose-700">
                          Peringatan: URL Webhook di Wapisender kosong — pesan duwd-tanya tidak akan
                          diteruskan ke bot!
                        </p>
                      )}
                      {!healthReport.healthy && healthReport.liveError && (
                        <p className="text-[11px] font-mono bg-white/80 rounded-lg px-2.5 py-1.5 text-slate-700 border border-amber-200/80 break-all">
                          Respons Wapisender: {healthReport.liveError}
                        </p>
                      )}
                      {!healthReport.healthy && reconnectNote && (
                        <p className="text-[11px] font-medium text-amber-900">{reconnectNote}</p>
                      )}
                      {healthReport.diagnosis && (
                        <div className="pt-1.5 border-t border-amber-200/80 space-y-1.5 text-[11px] leading-relaxed">
                          <p>
                            <strong>Penyebab:</strong> {healthReport.diagnosis.cause}
                          </p>
                          <p className="whitespace-pre-line">
                            <strong>Solusi:</strong>{'\n'}
                            {healthReport.diagnosis.solution}
                          </p>
                          {!healthReport.liveEngineOk && (
                            <div className="pt-1 flex flex-wrap items-center gap-2">
                              <a
                                href="https://wapisender.id"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-lg bg-amber-900 text-white text-[11px] font-semibold hover:bg-amber-800"
                              >
                                Buka Dashboard Wapisender (Disconnect &amp; Scan QR)
                              </a>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Secure WAPISENDER_API_KEY saver */}
                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-800">
                      API Key Wapisender (Disimpan Aman di Script Properties GAS)
                    </label>
                    <span className="font-mono text-[11px] text-slate-600">
                      {dashboard?.gatewayStatus?.hasWapisenderApiKey
                        ? `Tersimpan: ${dashboard.gatewayStatus.wapisenderApiKeyMasked}`
                        : 'Belum diatur di server'}
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="password"
                      value={wapiSecretInput}
                      onChange={(e) => setWapiSecretInput(e.target.value)}
                      placeholder="Tempel API Key dari menu API Access di wapisender.id"
                      className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                    />
                    <button
                      type="button"
                      disabled={!connection.connected || savingWapiSecret || !wapiSecretInput.trim()}
                      onClick={() => handleSaveGatewaySecret('wapisender')}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      {savingWapiSecret ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <KeyRound className="w-3.5 h-3.5" />
                      )}
                      {savingWapiSecret ? 'Menyimpan...' : 'Simpan API Key ke Server'}
                    </button>
                  </div>
                </div>

                {/* Wapisender Interactive Messaging Controls */}
                <div className="space-y-3 pt-1">
                  <p className="text-xs font-semibold text-slate-800">
                    Fitur Interaksi Canggih Wapisender
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(
                      [
                        {
                          key: 'wapisender_simulate_typing' as const,
                          title: 'Simulasi Mengetik (Anti-Ban)',
                          desc: 'Menampilkan status mengetik alami sebelum bot mengirim balasan.',
                        },
                        {
                          key: 'wapisender_quote_reply' as const,
                          title: 'Balas dengan Kutipan Pesan (Quote Reply)',
                          desc: 'Mengutip pesan penanya agar rapi dan jelas terutama di grup ramai.',
                        },
                        {
                          key: 'wapisender_react_processing' as const,
                          title: 'Reaksi Emoji Saat Memproses',
                          desc: 'Memberi tanda emoji otomatis begitu pertanyaan duwd-tanya mulai diproses.',
                        },
                      ] as const
                    ).map((toggle) => {
                      const active = (form[toggle.key] || 'true').toLowerCase() !== 'false';
                      return (
                        <button
                          key={toggle.key}
                          type="button"
                          role="switch"
                          aria-checked={active}
                          onClick={() =>
                            setForm({ ...form, [toggle.key]: active ? 'false' : 'true' })
                          }
                          className={`text-left p-3.5 rounded-2xl border transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                            active
                              ? 'border-[#0071E3]/40 bg-[#0071E3]/[0.04]'
                              : 'border-slate-200 bg-white/80'
                          }`}
                        >
                          <div>
                            <p className="text-xs font-semibold text-slate-900">{toggle.title}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                              {toggle.desc}
                            </p>
                          </div>
                          <span
                            className={`mt-0.5 inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-semibold shrink-0 ${
                              active
                                ? 'bg-[#0071E3] text-white'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </button>
                      );
                    })}

                    <div className="p-3.5 rounded-2xl border border-slate-200 bg-white/80 space-y-2">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-800 mb-1">
                            Prioritas Antrean
                          </label>
                          <select
                            value={form.wapisender_priority_roles || 'super_admin,admin'}
                            onChange={(e) =>
                              setForm({ ...form, wapisender_priority_roles: e.target.value })
                            }
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                          >
                            <option value="super_admin,admin">Super Admin &amp; Pengurus</option>
                            <option value="super_admin">Super Admin saja</option>
                            <option value="all">Semua Penanya</option>
                            <option value="none">Nonaktif</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-800 mb-1">
                            Emoji Proses
                          </label>
                          <input
                            type="text"
                            maxLength={4}
                            value={form.wapisender_processing_emoji || '⏳'}
                            onChange={(e) =>
                              setForm({ ...form, wapisender_processing_emoji: e.target.value })
                            }
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-center text-sm"
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Menggunakan parameter <span className="font-mono">is_priority</span> dan{' '}
                        <span className="font-mono">/message/reaction</span> resmi Wapisender.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* Config Panel for ReChat / MiPOS (100% Preserved) */
              <div className="pt-5 border-t border-slate-200/75 space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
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

                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-800">
                      MIPOS_API_KEY (Tersimpan di Script Properties GAS)
                    </label>
                    <span className="font-mono text-[11px] text-slate-600">
                      {dashboard?.gatewayStatus?.hasMiposApiKey
                        ? `Tersimpan: ${dashboard.gatewayStatus.miposApiKeyMasked}`
                        : 'Belum diatur di server'}
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="password"
                      value={rechatSecretInput}
                      onChange={(e) => setRechatSecretInput(e.target.value)}
                      placeholder="Opsional: isi untuk memperbarui MIPOS_API_KEY di server"
                      className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                    />
                    <button
                      type="button"
                      disabled={
                        !connection.connected || savingRechatSecret || !rechatSecretInput.trim()
                      }
                      onClick={() => handleSaveGatewaySecret('rechat')}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      {savingRechatSecret ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <KeyRound className="w-3.5 h-3.5" />
                      )}
                      {savingRechatSecret ? 'Menyimpan...' : 'Perbarui MIPOS_API_KEY'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {saveFooter}
          </section>

          {/* Card 2: Kualitas Jawaban AI & Hemat Kuota */}
          <section className="ios-surface rounded-3xl p-6 sm:p-8 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Kecerdasan Balasan AI &amp; Penghematan Kuota
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Semua fakta tetap wajib bersumber dari dokumen DUWD, dengan penghematan token
                  otomatis untuk pertanyaan berulang, sapaan sopan, dan pertanyaan lanjutan.
                </p>
              </div>
              <button
                type="button"
                disabled={!connection.connected || clearingCache}
                onClick={handleClearAnswerCache}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
              >
                {clearingCache ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                ) : (
                  <Eraser className="w-3.5 h-3.5 text-[#0071E3]" />
                )}
                {clearingCache ? 'Membersihkan...' : 'Bersihkan Cache Jawaban'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(
                [
                  {
                    key: 'answer_cache_enabled' as const,
                    title: 'Answer Cache Pintar (0 Token)',
                    desc: 'Pertanyaan serupa dijawab instan dari cache tanpa memotong kuota Gemini. Otomatis reset bila dokumen diubah.',
                  },
                  {
                    key: 'followup_memory_enabled' as const,
                    title: 'Memori Lanjutan (2–3 Pesan)',
                    desc: 'Memahami pertanyaan susulan seperti "itu kapan?" atau "siapa ketuanya?" selama 10 menit terakhir.',
                  },
                  {
                    key: 'smalltalk_enabled' as const,
                    title: 'Sapaan Umum Sopan (0 Token)',
                    desc: 'Menjawab salam, selamat pagi, apa kabar, dan terima kasih secara santun tanpa halusinasi fakta.',
                  },
                ] as const
              ).map((item) => {
                const active = (form[item.key] || 'true').toLowerCase() !== 'false';
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="switch"
                    aria-checked={active}
                    onClick={() => setForm({ ...form, [item.key]: active ? 'false' : 'true' })}
                    className={`text-left p-4 rounded-2xl border transition-colors flex flex-col justify-between gap-3 cursor-pointer ${
                      active
                        ? 'border-[#0071E3]/40 bg-[#0071E3]/[0.04]'
                        : 'border-slate-200 bg-white/80'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900">{item.title}</p>
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold shrink-0 ${
                            active
                              ? 'bg-[#0071E3] text-white'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Card 3: Perilaku Bot & Template Pesan */}
          <section className="ios-surface rounded-3xl p-6 sm:p-8 space-y-6">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Perilaku Bot, Model AI &amp; Template Balasan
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
                <p className="mt-1 text-[11px] text-slate-500">
                  Penanda <span className="font-mono text-slate-800">{'{wait_time}'}</span> otomatis
                  diisi perkiraan sisa waktu tunggu (misal: <span className="font-mono">3 detik</span> atau{' '}
                  <span className="font-mono">1 menit 15 detik</span>).
                </p>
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

            {saveFooter}
          </section>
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
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
              <p className="text-[11px] text-slate-500">
                Setelah mengubah sakelar atau preset ini, klik tombol{' '}
                <strong>Simpan Pengaturan</strong> di bawah agar langsung berlaku di WhatsApp.
              </p>
              <button
                type="button"
                onClick={() => {
                  setForm({
                    ...form,
                    access_restriction_enabled: 'false',
                    max_context_chunks: '22',
                    quota_daily_limit_tokens: '2000000',
                    rate_limit_max_requests: '60',
                    rate_limit_window_minutes: '5',
                    rate_limit_cooldown_seconds: '0',
                    rate_limit_message:
                      '⏳ Mohon menunggu sebentar, silakan kirim pertanyaan kembali dalam {wait_time} agar semua pertanyaan dapat dijawab cepat dan tertib.',
                    admin_max_words: '600',
                    admin_max_requests: '100',
                    admin_window_minutes: '5',
                    admin_cooldown_seconds: '0',
                    admin_max_chunks: '18',
                    public_max_words: '350',
                    public_max_requests: '60',
                    public_window_minutes: '5',
                    public_cooldown_seconds: '0',
                    public_max_chunks: '12',
                  });
                  onNotify(
                    'info',
                    'Preset Super Cepat & Tanpa Batasan diisi',
                    'Mode Terbuka (0 dtk jeda, jawaban lengkap & target token 2 juta/key) siap disimpan — klik Simpan Pengaturan di bawah.'
                  );
                }}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl border border-[#0071E3]/30 bg-[#0071E3]/[0.06] text-xs font-semibold text-[#0071E3] hover:bg-[#0071E3]/[0.12] whitespace-nowrap self-start sm:self-auto cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Terapkan Mode Tanpa Jeda &amp; Tanpa Batasan
              </button>
            </div>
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
                  min={60}
                  max={2000}
                  value={form.admin_max_words || '600'}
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
                  max={200}
                  value={form.admin_max_requests || '30'}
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
                  value={form.admin_cooldown_seconds || '2'}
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
                  max={35}
                  value={form.admin_max_chunks || '18'}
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
                3. Publik / Umum — Cepat &amp; Tetap Lengkap Sesuai Sumber
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Berlaku otomatis untuk semua nomor di luar Super Admin &amp; Pengurus DUWD. Jika
                data lengkap tersedia di sumber arsip, bot tetap menjawab utuh dengan jeda singkat.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Maks Kata Jawaban
                </label>
                <input
                  type="number"
                  min={50}
                  max={1500}
                  value={form.public_max_words || '350'}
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
                  max={100}
                  value={form.public_max_requests || '10'}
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
                  value={form.public_window_minutes || '5'}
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
                  value={form.public_cooldown_seconds || '3'}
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
                  max={30}
                  value={form.public_max_chunks || '12'}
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
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
              {(form.wa_provider || 'wapisender').toLowerCase() !== 'rechat' && (
                <button
                  type="button"
                  disabled={!connection.connected || loadingGroups}
                  onClick={handleLoadWapisenderGroups}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#0071E3]/30 bg-[#0071E3]/[0.06] text-xs font-semibold text-[#0071E3] hover:bg-[#0071E3]/[0.12] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {loadingGroups ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Users className="w-3.5 h-3.5" />
                  )}
                  {loadingGroups ? 'Mengambil Grup...' : 'Ambil Daftar Grup Otomatis'}
                </button>
              )}
              <button
                type="button"
                disabled={!connection.connected || testingAdminGroup}
                onClick={handleTestAdminGroup}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {testingAdminGroup ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                ) : (
                  <Send className="w-3.5 h-3.5 text-[#0071E3]" />
                )}
                {testingAdminGroup ? 'Mengirim Tes...' : 'Tes Kirim ke Grup Admin'}
              </button>
            </div>
          </div>

          {showGroupPicker && wapiGroups.length > 0 && (
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800">
                  Pilih Grup WhatsApp dari Wapisender ({wapiGroups.length} grup)
                </p>
                <button
                  type="button"
                  onClick={() => setShowGroupPicker(false)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-200/70 rounded-xl border border-slate-200 bg-white">
                {wapiGroups.map((grp) => (
                  <button
                    key={grp.jid}
                    type="button"
                    onClick={() => {
                      setForm({
                        ...form,
                        admin_group_name: grp.name,
                        admin_group_id: grp.jid,
                      });
                      setShowGroupPicker(false);
                      onNotify(
                        'info',
                        `Grup "${grp.name}" dipilih`,
                        'Klik Simpan Pengaturan atau Tes Kirim ke Grup Admin.'
                      );
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">{grp.name}</p>
                      <p className="text-[11px] font-mono text-slate-500 truncate">{grp.jid}</p>
                    </div>
                    {grp.participantsCount > 0 && (
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                        {grp.participantsCount} anggota
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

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
