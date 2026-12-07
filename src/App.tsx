import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileCode2,
  FileText,
  Gauge,
  History,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Menu,
  MessageSquareText,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  Settings2,
  UploadCloud,
  Users,
  X,
} from 'lucide-react';
import { BlueprintsTab } from './components/BlueprintsTab';
import { BotTesterTab } from './components/BotTesterTab';
import { DocumentsTab } from './components/DocumentsTab';
import { GroupsTab } from './components/GroupsTab';
import { LogsTab } from './components/LogsTab';
import { NumberValidatorTab } from './components/NumberValidatorTab';
import { OverviewTab } from './components/OverviewTab';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { QuotaTab } from './components/QuotaTab';
import { SettingsDeployTab } from './components/SettingsDeployTab';
import {
  applyDocumentFavicon,
  clearSavedAdminToken,
  fetchDashboard,
  loadCachedDashboard,
  loadSavedAdminToken,
  loadSavedFavicon,
  loadSavedWebAppUrl,
  saveAdminToken,
  saveCachedDashboard,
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

interface NavItemDef {
  id: AppTab;
  label: string;
  icon: typeof LayoutDashboard;
  group: 'Utama' | 'WhatsApp & Grup' | 'Monitoring' | 'Pengembangan';
}

const NAV_ITEMS: NavItemDef[] = [
  { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard, group: 'Utama' },
  { id: 'documents', label: 'Dokumen', icon: FileText, group: 'Utama' },
  { id: 'tester', label: 'Uji Bot', icon: MessageSquareText, group: 'Utama' },
  { id: 'groups', label: 'Grup WA', icon: Users, group: 'WhatsApp & Grup' },
  { id: 'validator', label: 'Cek Nomor', icon: PhoneCall, group: 'WhatsApp & Grup' },
  { id: 'quota', label: 'Kuota', icon: Gauge, group: 'Monitoring' },
  { id: 'logs', label: 'Riwayat', icon: History, group: 'Monitoring' },
  { id: 'settings', label: 'Pengaturan', icon: Settings2, group: 'Monitoring' },
  { id: 'blueprints', label: 'Modul Fitur (.TXT)', icon: FileCode2, group: 'Pengembangan' },
];

const NAV_GROUPS: NavItemDef['group'][] = [
  'Utama',
  'WhatsApp & Grup',
  'Monitoring',
  'Pengembangan',
];

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [connection, setConnection] = useState<ConnectionConfig>(() => {
    const savedUrl = loadSavedWebAppUrl();
    const savedToken = loadSavedAdminToken();
    const cachedDash = savedUrl && savedToken ? loadCachedDashboard() : null;
    return {
      webAppUrl: savedUrl,
      adminToken: savedToken,
      connected: Boolean(savedUrl && savedToken && cachedDash),
      lastSyncedWita: cachedDash?.summary?.serverTimeWita,
    };
  });
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(() => {
    const savedUrl = loadSavedWebAppUrl();
    const savedToken = loadSavedAdminToken();
    return savedUrl && savedToken ? loadCachedDashboard() : null;
  });
  const [autoConnecting, setAutoConnecting] = useState(() =>
    Boolean(loadSavedWebAppUrl() && loadSavedAdminToken())
  );
  const didAutoConnectRef = useRef(false);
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

  const handleDashboardUpdate = useCallback((next: DashboardPayload) => {
    setDashboard(next);
    saveCachedDashboard(next);
  }, []);

  const handleSelectTab = useCallback((tab: AppTab) => {
    setActiveTab(tab);
    setMobileDrawerOpen(false);
  }, []);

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

  const connectWithCredentials = useCallback(
    async (webAppUrl: string, adminToken: string, opts?: { silent?: boolean }) => {
      const cleanUrl = webAppUrl.trim();
      const cleanToken = adminToken.trim();
      if (!cleanUrl || !cleanToken) return;
      setLoading(true);
      try {
        const data = await fetchDashboard(cleanUrl, cleanToken);
        saveWebAppUrl(cleanUrl);
        saveAdminToken(cleanToken);
        saveCachedDashboard(data);
        setConnection({
          webAppUrl: cleanUrl,
          adminToken: cleanToken,
          connected: true,
          lastSyncedWita: data.summary.serverTimeWita,
        });
        setDashboard(data);
        if (!opts?.silent) {
          notify(
            'success',
            'Terhubung ke Google Apps Script',
            `Spreadsheet "${data.summary.spreadsheetName}" berhasil dimuat.`
          );
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Periksa URL Web App dan ADMIN_TOKEN Anda.';
        const isInvalidToken = /token admin tidak valid|admin_token belum diatur/i.test(errMsg);
        if (isInvalidToken) {
          clearSavedAdminToken();
          saveCachedDashboard(null);
          setConnection((prev) => ({
            ...prev,
            adminToken: '',
            connected: false,
          }));
          setDashboard(null);
        }
        if (!opts?.silent || isInvalidToken) {
          notify(
            'error',
            isInvalidToken ? 'Token Admin tidak valid' : 'Koneksi ke Apps Script gagal',
            errMsg
          );
        }
      } finally {
        setLoading(false);
        setAutoConnecting(false);
      }
    },
    [notify]
  );

  const handleConnect = useCallback(
    async (webAppUrl: string, adminToken: string) => {
      await connectWithCredentials(webAppUrl, adminToken, { silent: false });
    },
    [connectWithCredentials]
  );

  // Auto-login otomatis saat aplikasi web / PWA dibuka jika URL & Token sudah tersimpan di perangkat
  useEffect(() => {
    if (didAutoConnectRef.current) return;
    didAutoConnectRef.current = true;
    const savedUrl = loadSavedWebAppUrl();
    const savedToken = loadSavedAdminToken();
    if (savedUrl && savedToken) {
      void connectWithCredentials(savedUrl, savedToken, { silent: true });
    } else {
      setAutoConnecting(false);
    }
  }, [connectWithCredentials]);

  const handleDisconnect = useCallback(() => {
    clearSavedAdminToken();
    saveCachedDashboard(null);
    setConnection((prev) => ({
      webAppUrl: prev.webAppUrl,
      adminToken: '',
      connected: false,
    }));
    setDashboard(null);
    notify('info', 'Sesi koneksi diakhiri', 'Token tersimpan di perangkat ini telah dihapus.');
  }, [notify]);

  const handleRefresh = useCallback(async () => {
    if (!connection.connected || !connection.webAppUrl || !connection.adminToken) return;
    setLoading(true);
    try {
      const data = await fetchDashboard(connection.webAppUrl, connection.adminToken);
      setDashboard(data);
      saveCachedDashboard(data);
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

  const activeNavMeta = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];

  const renderSidebarNav = (collapsed: boolean) => (
    <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
      {NAV_GROUPS.map((groupName) => {
        const items = NAV_ITEMS.filter((item) => item.group === groupName);
        return (
          <div key={groupName}>
            {!collapsed && (
              <p className="px-3 mb-1.5 text-[11px] font-semibold tracking-wide text-slate-400">
                {groupName}
              </p>
            )}
            <nav aria-label={groupName} className="space-y-1">
              {items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const hasLiveGroupJob = item.id === 'groups' && backgroundGroupJob?.running;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    title={collapsed ? item.label : undefined}
                    className={`w-full min-h-[40px] flex items-center gap-3 rounded-xl transition-colors cursor-pointer ${
                      collapsed ? 'justify-center px-2' : 'px-3'
                    } ${
                      isActive
                        ? 'bg-[#0071E3] text-white font-semibold shadow-sm'
                        : 'text-slate-700 hover:bg-slate-900/[0.05] hover:text-slate-950 font-medium'
                    }`}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    {!collapsed && (
                      <span className="text-[13px] whitespace-nowrap truncate flex-1 text-left">
                        {item.label}
                      </span>
                    )}
                    {!collapsed && hasLiveGroupJob && (
                      <span
                        className={`text-[10px] font-semibold ${
                          isActive ? 'text-white/90' : 'text-[#0071E3]'
                        }`}
                      >
                        Proses
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-dvh w-full flex">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-dvh ios-glass-bar border-r border-slate-200/80 transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[74px]' : 'w-[244px]'
        }`}
      >
        <div
          className={`h-14 border-b border-slate-200/80 flex items-center ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => handleSelectTab('overview')}
              className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap truncate cursor-pointer"
            >
              DUWD - WA BOT
            </button>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            aria-label={sidebarCollapsed ? 'Perluas menu samping' : 'Ciutkan menu samping'}
            title={sidebarCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
            className="min-w-[34px] min-h-[34px] rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-900/[0.05] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {renderSidebarNav(sidebarCollapsed)}

        <div className={sidebarCollapsed ? 'px-2.5 pb-3' : 'px-3 pb-3'}>
          <PWAInstallButton variant={sidebarCollapsed ? 'icon' : 'sidebar'} />
        </div>

        {!sidebarCollapsed && (
          <div className="px-4 py-3 border-t border-slate-200/80 text-[11px] text-slate-500">
            <p className="font-medium text-slate-700 truncate">
              {connection.connected ? 'Terhubung ke Apps Script' : 'Sesi belum terhubung'}
            </p>
            <p className="mt-0.5 truncate tabular-nums">
              {connection.lastSyncedWita
                ? `Sinkron: ${connection.lastSyncedWita}`
                : 'bot.duwd.web.id'}
            </p>
          </div>
        )}
      </aside>

      {/* Mobile Slide-Over Left Drawer */}
      {mobileDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <button
            type="button"
            aria-label="Tutup menu navigasi"
            onClick={() => setMobileDrawerOpen(false)}
            className="fixed inset-0 bg-slate-950/35 backdrop-blur-[2px]"
          />
          <aside className="relative z-10 w-[272px] max-w-[82vw] h-full ios-glass-bar border-r border-slate-200 shadow-2xl flex flex-col">
            <div className="h-14 px-4 border-b border-slate-200/80 flex items-center justify-between">
              <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
                DUWD - WA BOT
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Tutup menu"
                className="min-w-[38px] min-h-[38px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarNav(false)}
            <div className="px-3 pb-3">
              <PWAInstallButton variant="sidebar" />
            </div>
            <div className="px-4 py-3 border-t border-slate-200/80 text-[11px] text-slate-500 pb-safe">
              <p className="font-medium text-slate-700 truncate">
                {connection.connected ? 'Terhubung ke Apps Script' : 'Sesi belum terhubung'}
              </p>
              <p className="mt-0.5 truncate">bot.duwd.web.id</p>
            </div>
          </aside>
        </div>
      )}

      {/* Right Full-Width Workspace Column (97% fluid canvas) */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Slim Contextual Top Bar */}
        <header className="sticky top-0 z-30 ios-glass-bar border-b border-slate-200/80">
          <div className="w-[97%] mx-auto h-12 lg:h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Buka menu navigasi"
                className="lg:hidden min-w-[40px] min-h-[40px] -ml-1 rounded-xl text-slate-700 hover:bg-slate-900/[0.05] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <button
                  type="button"
                  onClick={() => handleSelectTab('overview')}
                  className="lg:hidden font-display font-bold text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  DUWD Bot
                </button>
                <span className="lg:hidden text-slate-300" aria-hidden="true">
                  /
                </span>
                <span className="hidden lg:inline text-slate-400 whitespace-nowrap shrink-0">
                  {activeNavMeta.group}
                </span>
                <span className="hidden lg:inline text-slate-300" aria-hidden="true">
                  /
                </span>
                <span className="font-semibold text-slate-900 truncate">
                  {activeNavMeta.label}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="lg:hidden">
                <PWAInstallButton variant="compact" />
              </div>
              <button
                type="button"
                onClick={() => handleSelectTab('documents')}
                className="inline-flex items-center justify-center gap-1.5 min-h-[36px] lg:min-h-[38px] px-3 sm:px-4 py-1.5 rounded-xl bg-[#0071E3] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062C4] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span className="hidden sm:inline">Unggah Dokumen</span>
                <span className="sm:hidden">Unggah</span>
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

        {/* Main Content Viewport: 97% Full-Screen Width */}
        <main className="flex-1 w-[97%] mx-auto py-5 sm:py-6 pb-24 lg:pb-12">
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
                onClick={() => handleSelectTab('groups')}
                className="inline-flex items-center justify-center min-h-[34px] px-3.5 py-1.5 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] whitespace-nowrap self-start sm:self-auto cursor-pointer"
              >
                Lihat Progres
              </button>
            </div>
          )}

          {/* Quick-Reconnect Bar: hanya muncul bila belum login dan sedang tidak auto-connecting */}
          {!connection.connected &&
            !autoConnecting &&
            connection.webAppUrl &&
            activeTab !== 'settings' &&
            activeTab !== 'blueprints' && (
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
                    <span className="font-semibold text-slate-900">Sesi aman terkunci</span> ·
                    Masukkan Admin Token (atau isi otomatis dari browser) untuk menyambung ulang.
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
              onNavigate={handleSelectTab}
            />
          )}

          {activeTab === 'documents' && (
            <DocumentsTab
              connection={connection}
              dashboard={dashboard}
              loading={loading}
              onRefresh={handleRefresh}
              onDashboardUpdate={handleDashboardUpdate}
              onNotify={notify}
              onNavigate={handleSelectTab}
            />
          )}

          {activeTab === 'tester' && (
            <BotTesterTab
              connection={connection}
              dashboard={dashboard}
              loading={loading}
              onRefreshLogs={handleRefresh}
              onNotify={notify}
              onNavigate={handleSelectTab}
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
              onNavigate={handleSelectTab}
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
              onNavigate={handleSelectTab}
              onNotify={notify}
            />
          )}

          {activeTab === 'quota' && (
            <QuotaTab
              connection={connection}
              dashboard={dashboard}
              loading={loading}
              onRefresh={handleRefresh}
              onDashboardUpdate={handleDashboardUpdate}
              onNotify={notify}
              onNavigate={handleSelectTab}
            />
          )}

          {activeTab === 'logs' && (
            <LogsTab
              connection={connection}
              dashboard={dashboard}
              loading={loading}
              onRefresh={handleRefresh}
              onDashboardUpdate={handleDashboardUpdate}
              onNotify={notify}
              onNavigate={handleSelectTab}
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
              onDashboardUpdate={handleDashboardUpdate}
              onNotify={notify}
            />
          )}

          {activeTab === 'blueprints' && <BlueprintsTab onNotify={notify} />}
        </main>

        {/* Quiet Footer (Desktop) */}
        <footer className="hidden lg:block border-t border-slate-200/70 py-4">
          <div className="w-[97%] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
            <span>Departemen Urusan Wilayah dan Daerah (DUWD) · DUWD - WA BOT</span>
            <span>bot.duwd.web.id · Layanan Arsip &amp; Asisten WhatsApp</span>
          </div>
        </footer>
      </div>

      {/* Mobile Native-Style Quick Bottom Navigation (5 Thumb-Zone Actions) */}
      <nav
        aria-label="Navigasi cepat seluler"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 ios-glass-bar border-t border-slate-200/85 pb-safe"
      >
        <div className="grid grid-cols-5 h-[56px]">
          {[
            { id: 'overview' as const, label: 'Beranda', icon: LayoutDashboard },
            { id: 'groups' as const, label: 'Grup WA', icon: Users },
            { id: 'validator' as const, label: 'Cek WA', icon: PhoneCall },
            { id: 'tester' as const, label: 'Uji Bot', icon: MessageSquareText },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  isActive ? 'text-[#0071E3]' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
              mobileDrawerOpen ? 'text-[#0071E3]' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Menu className="w-5 h-5" />
            <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
              Menu
            </span>
          </button>
        </div>
      </nav>

      {/* Offline Connectivity Banner */}
      <OfflineIndicator />

      {/* Non-Blocking Toast Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-5 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)]"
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
