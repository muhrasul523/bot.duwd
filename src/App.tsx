import { useCallback, useEffect, useState } from 'react';
import {
  FileText,
  Gauge,
  History,
  KeyRound,
  LayoutDashboard,
  Loader2,
  MessageSquareText,
  PhoneCall,
  Settings2,
  UploadCloud,
  Users,
  X,
} from 'lucide-react';
import { BotTesterTab } from './components/BotTesterTab';
import { DocumentsTab } from './components/DocumentsTab';
import { GroupsTab } from './components/GroupsTab';
import { LogsTab } from './components/LogsTab';
import { NumberValidatorTab } from './components/NumberValidatorTab';
import { OverviewTab } from './components/OverviewTab';
import { QuotaTab } from './components/QuotaTab';
import { SettingsDeployTab } from './components/SettingsDeployTab';
import {
  applyDocumentFavicon,
  fetchDashboard,
  loadSavedFavicon,
  loadSavedWebAppUrl,
  saveFaviconLocally,
  saveWebAppUrl,
} from './services/gasApi';
import type {
  AppTab,
  ConnectionConfig,
  DashboardPayload,
  PhoneCandidate,
  ToastNotice,
} from './types';

const NAV_ITEMS: { id: AppTab; label: string; shortLabel: string; icon: typeof LayoutDashboard }[] =
  [
    { id: 'overview', label: 'Ringkasan', shortLabel: 'Ringkasan', icon: LayoutDashboard },
    { id: 'documents', label: 'Dokumen', shortLabel: 'Dokumen', icon: FileText },
    { id: 'tester', label: 'Uji Bot', shortLabel: 'Uji Bot', icon: MessageSquareText },
    { id: 'groups', label: 'Grup WA', shortLabel: 'Grup WA', icon: Users },
    { id: 'validator', label: 'Cek Nomor', shortLabel: 'Cek WA', icon: PhoneCall },
    { id: 'quota', label: 'Kuota', shortLabel: 'Kuota', icon: Gauge },
    { id: 'logs', label: 'Riwayat', shortLabel: 'Riwayat', icon: History },
    { id: 'settings', label: 'Pengaturan', shortLabel: 'Atur', icon: Settings2 },
  ];

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('overview');
  const [connection, setConnection] = useState<ConnectionConfig>(() => ({
    webAppUrl: loadSavedWebAppUrl(),
    adminToken: '',
    connected: false,
  }));
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [quickToken, setQuickToken] = useState('');
  const [prefillValidatorCandidates, setPrefillValidatorCandidates] = useState<
    PhoneCandidate[] | null
  >(null);
  const [prefillCreateGroupCandidates, setPrefillCreateGroupCandidates] = useState<
    PhoneCandidate[] | null
  >(null);
  const [backgroundGroupJob, setBackgroundGroupJob] = useState<{
    running: boolean;
    groupName: string;
    progressText: string;
  } | null>(null);

  useEffect(() => {
    const cached = loadSavedFavicon();
    if (cached) {
      applyDocumentFavicon(cached);
    }
  }, []);

  useEffect(() => {
    const remoteFavicon = dashboard?.settings?.site_favicon_data;
    if (remoteFavicon !== undefined) {
      saveFaviconLocally(remoteFavicon);
      applyDocumentFavicon(remoteFavicon);
    }
  }, [dashboard?.settings?.site_favicon_data]);

  const notify = useCallback(
    (kind: ToastNotice['kind'], title: string, message?: string) => {
      const id = 't-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
      setToasts((prev) => [...prev.slice(-2), { id, kind, title, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleConnect = useCallback(
    async (webAppUrl: string, adminToken: string) => {
      setLoading(true);
      try {
        const data = await fetchDashboard(webAppUrl, adminToken);
        saveWebAppUrl(webAppUrl);
        setConnection({
          webAppUrl: webAppUrl.trim(),
          adminToken: adminToken.trim(),
          connected: true,
          lastSyncedWita: data.summary.serverTimeWita,
        });
        setDashboard(data);
        notify(
          'success',
          'Terhubung ke Google Apps Script',
          `Spreadsheet "${data.summary.spreadsheetName}" berhasil dimuat.`
        );
      } catch (err) {
        notify(
          'error',
          'Koneksi ke Apps Script gagal',
          err instanceof Error ? err.message : 'Periksa URL Web App dan ADMIN_TOKEN Anda.'
        );
      } finally {
        setLoading(false);
      }
    },
    [notify]
  );

  const handleDisconnect = useCallback(() => {
    setConnection((prev) => ({
      webAppUrl: prev.webAppUrl,
      adminToken: '',
      connected: false,
    }));
    setDashboard(null);
    notify('info', 'Sesi koneksi diakhiri');
  }, [notify]);

  const handleRefresh = useCallback(async () => {
    if (!connection.connected) return;
    setLoading(true);
    try {
      const data = await fetchDashboard(connection.webAppUrl, connection.adminToken);
      setDashboard(data);
      setConnection((prev) => ({
        ...prev,
        lastSyncedWita: data.summary.serverTimeWita,
      }));
    } catch (err) {
      notify(
        'error',
        'Gagal memperbarui data',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setLoading(false);
    }
  }, [connection.adminToken, connection.connected, connection.webAppUrl, notify]);

  const handleQuickReconnect = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!connection.webAppUrl || !quickToken.trim()) return;
      await handleConnect(connection.webAppUrl, quickToken);
      setQuickToken('');
    },
    [connection.webAppUrl, handleConnect, quickToken]
  );

  const handleSendParticipantsToValidator = useCallback((candidates: PhoneCandidate[]) => {
    setPrefillValidatorCandidates(candidates);
    setActiveTab('validator');
  }, []);

  const handleClearPrefillValidator = useCallback(() => {
    setPrefillValidatorCandidates(null);
  }, []);

  const handleSendActiveToCreateGroup = useCallback((candidates: PhoneCandidate[]) => {
    setPrefillCreateGroupCandidates(candidates);
    setActiveTab('groups');
  }, []);

  const handleClearPrefillCreateGroup = useCallback(() => {
    setPrefillCreateGroupCandidates(null);
  }, []);

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Top Navigation Bar: Strict 3-Zone Contract on Desktop, Compact 52px on Mobile */}
      <header className="sticky top-0 z-30 ios-glass-bar border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            DUWD - WA BOT
          </button>

          {/* Zone 2: Clean Single-Line Text Navigation Links (Desktop) */}
          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-4 lg:gap-5 text-sm font-medium text-slate-600 overflow-x-auto"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-slate-950 font-semibold underline decoration-[#0071E3] decoration-2 underline-offset-8'
                      : 'hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action Button */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('documents')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062C4] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" />
              Unggah Dokumen
            </button>
          </div>
        </div>
        {loading && (
          <div
            role="progressbar"
            aria-label="Memuat data terbaru"
            className="h-0.5 w-full bg-sky-100 overflow-hidden"
          >
            <div className="h-full w-1/2 bg-[#0071E3] animate-pulse mx-auto rounded-full" />
          </div>
        )}
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-24 md:pb-12">
        {/* Live Background Group Creation Banner: tetap berjalan saat berpindah tab */}
        {backgroundGroupJob?.running && activeTab !== 'groups' && (
          <div className="mb-5 ios-surface rounded-2xl px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border border-[#0071E3]/25 bg-[#0071E3]/[0.04]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="h-2.5 w-2.5 rounded-full bg-[#0071E3] animate-pulse shrink-0" />
              <p className="text-xs sm:text-sm text-slate-800 truncate">
                <strong className="font-semibold text-slate-900">
                  Proses Grup &ldquo;{backgroundGroupJob.groupName}&rdquo; berjalan di latar:
                </strong>{' '}
                {backgroundGroupJob.progressText}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('groups')}
              className="inline-flex items-center justify-center min-h-[34px] px-3.5 py-1.5 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] whitespace-nowrap self-start sm:self-auto cursor-pointer"
            >
              Lihat Progres
            </button>
          </div>
        )}

        {/* Quick-Reconnect Bar: muncul bila URL GAS tersimpan & sesi terkunci setelah refresh */}
        {!connection.connected && connection.webAppUrl && activeTab !== 'settings' && (
          <form
            onSubmit={handleQuickReconnect}
            autoComplete="on"
            className="mb-6 ios-surface rounded-2xl px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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
            <div className="flex items-center gap-2.5 min-w-0">
              <KeyRound className="w-4 h-4 text-[#0071E3] shrink-0" />
              <p className="text-xs text-slate-700 leading-snug">
                <span className="font-semibold text-slate-900">Sesi aman terkunci</span> · Masukkan
                Admin Token (atau isi otomatis dari browser) untuk menyambung ulang.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
                value={quickToken}
                onChange={(e) => setQuickToken(e.target.value)}
                placeholder="ADMIN_TOKEN"
                className="w-44 sm:w-52 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {loading ? 'Menyambung...' : 'Hubungkan'}
              </button>
            </div>
          </form>
        )}

        {activeTab === 'overview' && (
          <OverviewTab
            connection={connection}
            dashboard={dashboard}
            loading={loading}
            onRefresh={handleRefresh}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'documents' && (
          <DocumentsTab
            connection={connection}
            dashboard={dashboard}
            loading={loading}
            onRefresh={handleRefresh}
            onDashboardUpdate={setDashboard}
            onNotify={notify}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'tester' && (
          <BotTesterTab
            connection={connection}
            dashboard={dashboard}
            loading={loading}
            onRefreshLogs={handleRefresh}
            onNotify={notify}
            onNavigate={setActiveTab}
          />
        )}

        <div className={activeTab === 'groups' ? 'block' : 'hidden'}>
          <GroupsTab
            connection={connection}
            savedAdminGroupId={dashboard?.settings.admin_group_id}
            savedAdminGroupName={dashboard?.settings.admin_group_name}
            prefillCreateCandidates={prefillCreateGroupCandidates}
            onClearPrefillCreateCandidates={handleClearPrefillCreateGroup}
            onSendParticipantsToValidator={handleSendParticipantsToValidator}
            onBackgroundJobChange={setBackgroundGroupJob}
            onNavigate={setActiveTab}
            onNotify={notify}
          />
        </div>

        {activeTab === 'validator' && (
          <NumberValidatorTab
            connection={connection}
            dashboard={dashboard}
            prefillCandidates={prefillValidatorCandidates}
            onClearPrefillCandidates={handleClearPrefillValidator}
            onSendActiveToCreateGroup={handleSendActiveToCreateGroup}
            onNavigate={setActiveTab}
            onNotify={notify}
          />
        )}

        {activeTab === 'quota' && (
          <QuotaTab
            connection={connection}
            dashboard={dashboard}
            loading={loading}
            onRefresh={handleRefresh}
            onDashboardUpdate={setDashboard}
            onNotify={notify}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'logs' && (
          <LogsTab
            connection={connection}
            dashboard={dashboard}
            loading={loading}
            onRefresh={handleRefresh}
            onDashboardUpdate={setDashboard}
            onNotify={notify}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsDeployTab
            connection={connection}
            dashboard={dashboard}
            connecting={loading}
            loading={loading}
            prefillAdminGroup={null}
            onClearPrefillAdminGroup={() => {}}
            onConnect={handleConnect}
            onDisconnect={handleDisconnect}
            onRefresh={handleRefresh}
            onDashboardUpdate={setDashboard}
            onNotify={notify}
          />
        )}
      </main>

      {/* Quiet Desktop Footer */}
      <footer className="hidden md:block border-t border-slate-200/70 py-5">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 flex items-center justify-between text-xs text-slate-500">
          <span>Departemen Urusan Wilayah dan Daerah (DUWD) · DUWD - WA BOT</span>
          <span>bot.duwd.web.id · Layanan Arsip &amp; Asisten WhatsApp</span>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Tab Bar (Horizontally Scrollable Thumb-Zone Bar) */}
      <nav
        aria-label="Navigasi seluler"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 ios-glass-bar border-t border-slate-200/85 pb-safe"
      >
        <div className="flex items-center overflow-x-auto h-[60px] px-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-w-[68px] flex-1 min-h-[44px] px-1.5 flex flex-col items-center justify-center gap-0.5 transition-colors shrink-0 cursor-pointer ${
                  isActive ? 'text-[#0071E3]' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Non-Blocking Toast Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)]"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-2xl p-4 shadow-lg border backdrop-blur-xl flex items-start justify-between gap-3 ${
                toast.kind === 'error'
                  ? 'bg-rose-50/95 border-rose-200 text-rose-900'
                  : toast.kind === 'success'
                  ? 'bg-white/95 border-emerald-200 text-slate-900'
                  : 'bg-white/95 border-slate-200 text-slate-900'
              }`}
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold">{toast.title}</p>
                {toast.message && (
                  <p className="mt-0.5 text-xs text-slate-600 break-words">{toast.message}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Tutup notifikasi"
                className="min-w-[28px] min-h-[28px] flex items-center justify-center text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
