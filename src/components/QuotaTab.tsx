import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Send,
  Settings2,
  Users,
  Webhook,
} from 'lucide-react';
import { exportRowsToCsv, sendQuotaAlertToAdminGroup } from '../services/gasApi';
import type { AppTab, ConnectionConfig, DashboardPayload } from '../types';

interface QuotaTabProps {
  connection: ConnectionConfig;
  dashboard: DashboardPayload | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onDashboardUpdate: (data: DashboardPayload) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string, message?: string) => void;
  onNavigate: (tab: AppTab) => void;
  onUseDetectedGroupId: (groupId: string, groupName?: string) => void;
}

const NOTIFY_MODE_LABELS: Record<string, string> = {
  every_interaction: 'Setiap balasan WhatsApp',
  every_5_requests: 'Setiap kelipatan 5 request',
  threshold_only: 'Hanya saat kuota >= 75% atau HTTP 429',
};

function formatNum(n: number | undefined): string {
  return (Number(n) || 0).toLocaleString('id-ID');
}

export function QuotaTab({
  connection,
  dashboard,
  loading,
  onRefresh,
  onDashboardUpdate,
  onNotify,
  onNavigate,
  onUseDetectedGroupId,
}: QuotaTabProps) {
  const [sendingReport, setSendingReport] = useState(false);
  const [copiedGroupId, setCopiedGroupId] = useState(false);

  const quota = dashboard?.quotaSummary;
  const history = dashboard?.quotaHistory || [];
  const lastWebhook = dashboard?.lastWebhook || null;
  const lastWebhookTrace = dashboard?.lastWebhookTrace || null;
  const lastStatusWebhook = dashboard?.lastStatusWebhook || null;

  async function handleSendQuotaNow() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan backend Apps Script terlebih dahulu');
      return;
    }
    setSendingReport(true);
    try {
      const res = await sendQuotaAlertToAdminGroup(connection.webAppUrl, connection.adminToken);
      if (res.dashboard) {
        onDashboardUpdate(res.dashboard);
      }
      onNotify('success', 'Laporan kuota terkirim ke Grup WA Admin', `Tujuan: ${res.target}`);
    } catch (err) {
      onNotify(
        'error',
        'Gagal mengirim laporan kuota',
        err instanceof Error ? err.message : 'Periksa ID Grup WA Admin dan kredensial MiPOS.'
      );
    } finally {
      setSendingReport(false);
    }
  }

  function handleExportQuotaCsv() {
    if (history.length === 0) {
      onNotify('info', 'Belum ada data pemakaian kuota untuk diekspor');
      return;
    }
    const headers = [
      'Tanggal (WITA)',
      'Model Gemini',
      'Total Request',
      'Sukses',
      'Limit 429',
      'Error Lain',
      'Input Token',
      'Output Token',
      'Total Token',
      'WA Terkirim',
      'Update Terakhir (WITA)',
    ];
    const rows = history.map((h) => [
      h.date_wita,
      h.model_name,
      h.requests_total,
      h.requests_success,
      h.requests_429,
      h.requests_error,
      h.input_tokens,
      h.output_tokens,
      h.total_tokens,
      h.wa_messages_sent,
      h.last_updated_wita,
    ]);
    exportRowsToCsv(`duwd-wa-bot-kuota-${quota?.todayWita || 'riwayat'}.csv`, headers, rows);
    onNotify('success', 'Riwayat kuota berhasil diunduh (CSV)');
  }

  async function handleCopyDetectedGroupId(groupId: string) {
    try {
      await navigator.clipboard.writeText(groupId);
      setCopiedGroupId(true);
      onNotify('success', 'ID Grup disalin ke clipboard', groupId);
      window.setTimeout(() => setCopiedGroupId(false), 2000);
    } catch {
      onNotify('error', 'Gagal menyalin ID Grup');
    }
  }

  const reqBarColor =
    (quota?.todayRequestUsagePct || 0) >= 85
      ? 'bg-rose-600'
      : (quota?.todayRequestUsagePct || 0) >= 65
      ? 'bg-amber-500'
      : 'bg-[#0071E3]';

  const tokBarColor =
    (quota?.todayTokenUsagePct || 0) >= 85
      ? 'bg-rose-600'
      : (quota?.todayTokenUsagePct || 0) >= 65
      ? 'bg-amber-500'
      : 'bg-emerald-600';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Pemantauan Kuota API &amp; Diagnostik WA
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau realisasi request &amp; token Gemini API harian, kirim update ke Grup WA Admin,
            dan periksa status webhook MiPOS terakhir.
          </p>
        </div>

        {connection.connected && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportQuotaCsv}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/90 text-xs font-semibold text-slate-800 hover:bg-white whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor CSV
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {loading ? 'Memuat...' : 'Perbarui'}
            </button>
          </div>
        )}
      </div>

      {/* Disconnected Empty State */}
      {!connection.connected && (
        <section className="ios-surface rounded-3xl p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <Activity className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Hubungkan Backend untuk Melihat Kuota
            </h2>
            <p className="text-sm text-slate-600">
              Data pemakaian token harian (<span className="font-mono">QuotaUsage</span>) dan
              diagnostik webhook MiPOS dimuat langsung dari Google Sheets Anda.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] cursor-pointer"
          >
            <Settings2 className="w-4 h-4" />
            Buka Pengaturan Koneksi
          </button>
        </section>
      )}

      {/* Connected Quota Dashboard */}
      {connection.connected && quota && (
        <>
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Request Quota */}
            <section className="ios-surface rounded-3xl p-5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  Sisa Kuota Request Hari Ini (Total Pool)
                </p>
                <p className="mt-1.5 font-display text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                  {formatNum(quota.todayRemainingRequests)}
                  <span className="text-sm font-medium text-slate-500 ml-1">req</span>
                </p>
                <p className="mt-1 text-xs text-slate-600 tabular-nums">
                  Terpakai {formatNum(quota.todayRequestsTotal)} / {formatNum(quota.dailyRequestLimit)}{' '}
                  ({quota.todayRequestUsagePct}%)
                </p>
                {(quota.activeApiKeysCount ?? 1) > 1 && quota.perKeyDailyRequestLimit && (
                  <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                    {quota.activeApiKeysCount} kunci aktif × {formatNum(quota.perKeyDailyRequestLimit)} req/kunci
                  </p>
                )}
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200/80 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${reqBarColor}`}
                  style={{ width: `${Math.min(100, quota.todayRequestUsagePct)}%` }}
                />
              </div>
            </section>

            {/* Token Quota */}
            <section className="ios-surface rounded-3xl p-5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  Sisa Estimasi Token Hari Ini (Total Pool)
                </p>
                <p className="mt-1.5 font-display text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                  {formatNum(quota.todayRemainingTokens)}
                </p>
                <p className="mt-1 text-xs text-slate-600 tabular-nums">
                  In {formatNum(quota.todayInputTokens)} · Out {formatNum(quota.todayOutputTokens)} (
                  {quota.todayTokenUsagePct}%)
                </p>
                {(quota.activeApiKeysCount ?? 1) > 1 && quota.perKeyDailyTokenLimit && (
                  <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                    {quota.activeApiKeysCount} kunci aktif × {formatNum(quota.perKeyDailyTokenLimit)} tok/kunci
                  </p>
                )}
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200/80 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${tokBarColor}`}
                  style={{ width: `${Math.min(100, quota.todayTokenUsagePct)}%` }}
                />
              </div>
            </section>

            {/* WA Sent & Health */}
            <section className="ios-surface rounded-3xl p-5 flex flex-col justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-slate-500">Status Request &amp; WA Hari Ini</p>
                <p className="mt-1.5 font-display text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                  {formatNum(quota.todayWaSent)}
                  <span className="text-sm font-medium text-slate-500 ml-1">pesan WA</span>
                </p>
              </div>
              <p className="text-xs text-slate-600 tabular-nums">
                Sukses {formatNum(quota.todayRequestsSuccess)} ·{' '}
                <span className={quota.todayRequests429 > 0 ? 'text-rose-700 font-semibold' : ''}>
                  Limit 429: {formatNum(quota.todayRequests429)}
                </span>{' '}
                · Error: {formatNum(quota.todayRequestsError)}
              </p>
            </section>

            {/* Cumulative */}
            <section className="ios-surface rounded-3xl p-5 flex flex-col justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-slate-500">Akumulasi Tercatat</p>
                <p className="mt-1.5 font-display text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                  {formatNum(quota.allTimeRequests)}
                  <span className="text-sm font-medium text-slate-500 ml-1">req</span>
                </p>
              </div>
              <p className="text-xs text-slate-600 tabular-nums">
                {formatNum(quota.allTimeTokens)} total token · Tanggal {quota.todayWita}
              </p>
            </section>
          </div>

          {/* 2-Column Operations: Admin WA Group Notification + Last Webhook Diagnostic */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Admin WA Group Card */}
            <section className="ios-surface rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Notifikasi Kuota ke Grup WA Admin
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Bot otomatis mengirim update sisa kuota ke grup admin sesuai mode yang diatur.
                    </p>
                  </div>
                  <Users className="w-5 h-5 text-[#0071E3] shrink-0 mt-0.5" />
                </div>

                <dl className="divide-y divide-slate-200/70 text-xs sm:text-sm border-t border-b border-slate-200/70">
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Nama Grup Admin</dt>
                    <dd className="font-semibold text-slate-900 text-right">
                      {quota.adminGroupName || 'Belum diisi'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">ID Grup WhatsApp</dt>
                    <dd className="font-mono text-xs text-slate-800 text-right break-all">
                      {quota.adminGroupId || 'Belum diatur'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Notifikasi Otomatis</dt>
                    <dd
                      className={`font-semibold text-right ${
                        quota.quotaNotifyEnabled && quota.adminGroupId
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {quota.quotaNotifyEnabled && quota.adminGroupId
                        ? `Aktif · ${NOTIFY_MODE_LABELS[quota.quotaNotifyMode] || quota.quotaNotifyMode}`
                        : !quota.adminGroupId
                        ? 'Menunggu ID Grup di Pengaturan'
                        : 'Nonaktif'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Perintah Cepat di Grup</dt>
                    <dd className="font-mono text-xs text-slate-800 text-right">
                      {dashboard?.settings?.quota_check_keywords || 'cek kuota'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">API Key Aktif</dt>
                    <dd className="font-semibold text-slate-900 text-right">
                      {dashboard?.apiKeyPool?.currentActiveKeyLabel || quota.activeKeyLabel || 'Kunci Utama'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-slate-500">Pool API Key Ready</dt>
                    <dd
                      className={`font-semibold text-right tabular-nums ${
                        (dashboard?.apiKeyPool?.readyKeys ?? quota.readyApiKeysCount ?? 0) > 0
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {dashboard?.apiKeyPool
                        ? `${dashboard.apiKeyPool.readyKeys} dari ${dashboard.apiKeyPool.activeKeys} kunci aktif siap pakai`
                        : `${quota.readyApiKeysCount ?? 0} siap pakai`}
                    </dd>
                  </div>
                  {quota.lastUsageTx && (
                    <div className="py-2.5 flex items-start justify-between gap-4">
                      <dt className="text-slate-500 shrink-0">Pesan WA Terakhir</dt>
                      <dd className="text-right text-xs text-slate-800 tabular-nums">
                        <span className="font-semibold text-slate-900">
                          In {formatNum(quota.lastUsageTx.inputTokens)} · Out{' '}
                          {formatNum(quota.lastUsageTx.outputTokens)} · Total{' '}
                          {formatNum(quota.lastUsageTx.totalTokens)} tok
                        </span>
                        {quota.lastUsageTx.trigger && (
                          <span className="block text-[11px] text-slate-500 mt-0.5 break-words">
                            {quota.lastUsageTx.trigger}
                          </span>
                        )}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="font-semibold text-[#0071E3] hover:underline cursor-pointer"
                  >
                    Ubah Grup &amp; Batas Kuota
                  </button>
                  <span className="text-slate-300">·</span>
                  <a
                    href="https://ai.dev/rate-limit"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                  >
                    Cek Resmi AI Studio
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <button
                  type="button"
                  disabled={sendingReport || !quota.adminGroupId}
                  onClick={handleSendQuotaNow}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {sendingReport ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  {sendingReport ? 'Mengirim...' : 'Kirim Update Kuota Sekarang'}
                </button>
              </div>
            </section>

            {/* Last WhatsApp Webhook Diagnostic Card */}
            <section className="ios-surface rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Diagnostik Webhook WhatsApp (
                      {dashboard?.gatewayStatus?.activeProviderLabel || 'Wapisender'}) Terakhir
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Memeriksa apakah pesan WA masuk mencapai Google Apps Script dan apakah balasan
                      melalui gateway aktif berhasil terkirim.
                    </p>
                  </div>
                  <Webhook className="w-5 h-5 text-[#0071E3] shrink-0 mt-0.5" />
                </div>

                {!lastWebhook && !lastWebhookTrace && !lastStatusWebhook ? (
                  <div className="pt-2 space-y-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
                    <p className="font-semibold text-amber-800 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Belum ada satu pun webhook masuk dari gateway WhatsApp.
                    </p>
                    <p>
                      Bila pengiriman kuota ke grup berhasil tetapi{' '}
                      <span className="font-mono font-semibold text-slate-800">duwd-tanya</span>{' '}
                      tidak merespons, pastikan URL Webhook pada pengaturan perangkat Wapisender /
                      ReChat sudah diisi dengan alamat berikut:
                    </p>
                    <p className="font-mono text-xs text-slate-800 break-all bg-slate-100/80 rounded-xl px-3 py-2">
                      {connection.webAppUrl
                        ? `${connection.webAppUrl}?secret=ISI_WEBHOOK_SECRET_ANDA`
                        : 'https://script.google.com/macros/s/.../exec?secret=ISI_WEBHOOK_SECRET_ANDA'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {lastWebhook ? (
                      <dl className="divide-y divide-slate-200/70 text-xs border-t border-b border-slate-200/70">
                        <div className="py-2 flex items-center justify-between gap-4">
                          <dt className="text-slate-500">Waktu Masuk</dt>
                          <dd className="font-mono text-slate-800 tabular-nums text-right">
                            {lastWebhook.timestamp_wita}
                          </dd>
                        </div>
                        <div className="py-2 flex items-center justify-between gap-4">
                          <dt className="text-slate-500">Status Proses</dt>
                          <dd
                            className={`font-mono font-semibold text-right ${
                              lastWebhook.status === 'SENT' ||
                              lastWebhook.status === 'REPLIED_HELP' ||
                              lastWebhook.status === 'QUOTA_REPLIED'
                                ? 'text-emerald-700'
                                : lastWebhook.status === 'SEND_ERROR' ||
                                  lastWebhook.status === 'REJECTED_SECRET' ||
                                  lastWebhook.status === 'WEBHOOK_ERROR'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {lastWebhook.status}
                          </dd>
                        </div>
                        <div className="py-2 flex items-start justify-between gap-4">
                          <dt className="text-slate-500 shrink-0">Keterangan</dt>
                          <dd className="text-slate-800 text-right break-words">
                            {lastWebhook.reason}
                          </dd>
                        </div>
                        <div className="py-2 flex items-center justify-between gap-4">
                          <dt className="text-slate-500">Pengirim / Tipe</dt>
                          <dd className="text-slate-800 text-right font-mono break-all">
                            {lastWebhook.chat_type === 'group' ? 'Grup' : 'Japri'} ·{' '}
                            {lastWebhook.sender_name || lastWebhook.sender_id || '-'}
                            {lastWebhook.from_me ? ' (fromMe)' : ''}
                          </dd>
                        </div>
                        {lastWebhook.group_id && (
                          <div className="py-2 flex items-center justify-between gap-3">
                            <dt className="text-slate-500 shrink-0">ID Grup Terdeteksi</dt>
                            <dd className="font-mono text-slate-900 text-right break-all">
                              {lastWebhook.group_id}
                            </dd>
                          </div>
                        )}
                        {lastWebhook.text_preview && (
                          <div className="py-2 flex items-start justify-between gap-4">
                            <dt className="text-slate-500 shrink-0">Cuplikan Pesan</dt>
                            <dd className="text-slate-700 text-right break-words">
                              &ldquo;{lastWebhook.text_preview}&rdquo;
                            </dd>
                          </div>
                        )}
                        {lastWebhook.send_error && (
                          <div className="py-2 flex items-start justify-between gap-4">
                            <dt className="text-rose-700 font-semibold shrink-0">
                              Error Kirim Gateway
                            </dt>
                            <dd className="font-mono text-rose-700 text-right break-all">
                              {lastWebhook.send_error}
                            </dd>
                          </div>
                        )}
                        {lastWebhook.payload_keys && (
                          <div className="py-2 flex items-start justify-between gap-4">
                            <dt className="text-slate-500 shrink-0">Field JSON Webhook</dt>
                            <dd className="font-mono text-[11px] text-slate-500 text-right break-all">
                              {lastWebhook.payload_keys}
                            </dd>
                          </div>
                        )}
                      </dl>
                    ) : null}

                    {lastWebhookTrace && (
                      <div
                        className={`rounded-2xl border px-3.5 py-2.5 text-xs space-y-1 ${
                          lastWebhookTrace.status === 'WEBHOOK_TEST'
                            ? 'border-emerald-200 bg-emerald-50/70'
                            : lastWebhookTrace.status === 'WEBHOOK_CRASH'
                            ? 'border-rose-200 bg-rose-50/70'
                            : 'border-amber-200 bg-amber-50/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-semibold ${
                              lastWebhookTrace.status === 'WEBHOOK_TEST'
                                ? 'text-emerald-900'
                                : lastWebhookTrace.status === 'WEBHOOK_CRASH'
                                ? 'text-rose-900'
                                : 'text-amber-900'
                            }`}
                          >
                            Jejak Pesan Masuk / Tes Terakhir ({lastWebhookTrace.status})
                          </span>
                          <span className="font-mono text-[11px] text-slate-700 tabular-nums">
                            {lastWebhookTrace.timestamp_wita}
                          </span>
                        </div>
                        <p className="text-slate-800 break-words">{lastWebhookTrace.reason}</p>
                        {lastWebhookTrace.text_preview && (
                          <p className="text-slate-700 break-words">
                            Pesan: &ldquo;{lastWebhookTrace.text_preview}&rdquo; ·{' '}
                            {lastWebhookTrace.sender_name || lastWebhookTrace.sender_id || '-'}
                          </p>
                        )}
                        {lastWebhookTrace.payload_keys && (
                          <p className="font-mono text-[11px] text-slate-600 break-all">
                            Field: {lastWebhookTrace.payload_keys}
                          </p>
                        )}
                      </div>
                    )}

                    {lastStatusWebhook && (
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                        <span>{lastStatusWebhook.reason}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {lastStatusWebhook.timestamp_wita}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {lastWebhook?.group_id && (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleCopyDetectedGroupId(lastWebhook.group_id)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    {copiedGroupId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Salin ID Grup
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUseDetectedGroupId(lastWebhook.group_id, lastWebhook.group_name)
                    }
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                  >
                    Jadikan ID Grup Admin
                  </button>
                </div>
              )}
            </section>
          </div>

          {/* Daily Breakdown Table (Tab QuotaUsage) */}
          <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Riwayat Pemakaian Harian per Model (Tab QuotaUsage)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Menampilkan catatan token aktual dari respons API Gemini (
                <span className="font-mono">usageMetadata</span>) dan jumlah pesan WhatsApp keluar.
              </p>
            </div>

            {history.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500 border-t border-slate-200/75">
                Belum ada catatan pemakaian kuota. Mulai uji pertanyaan di tab Uji Bot atau WhatsApp
                untuk melihat rincian pemakaian token di sini.
              </div>
            ) : (
              <div className="overflow-x-auto border-t border-slate-200/75">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200/80 text-xs text-slate-500">
                      <th className="py-3 pr-4 font-semibold whitespace-nowrap">Tanggal (WITA)</th>
                      <th className="py-3 px-3 font-semibold whitespace-nowrap">Model Gemini</th>
                      <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">
                        Request (Sukses / 429 / Err)
                      </th>
                      <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">
                        Token Input
                      </th>
                      <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">
                        Token Output
                      </th>
                      <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">
                        Total Token
                      </th>
                      <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">
                        WA Terkirim
                      </th>
                      <th className="py-3 pl-3 font-semibold text-right whitespace-nowrap">
                        Update Terakhir
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 tabular-nums">
                    {history.map((row, idx) => (
                      <tr key={`${row.date_wita}-${row.model_name}-${idx}`}>
                        <td className="py-3 pr-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {row.date_wita}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-[#0071E3] whitespace-nowrap">
                          {row.model_name}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap text-slate-800">
                          <span className="font-semibold">{formatNum(row.requests_total)}</span>
                          <span className="text-xs text-slate-500 ml-1.5">
                            ({formatNum(row.requests_success)} /{' '}
                            <span className={row.requests_429 > 0 ? 'text-rose-700 font-semibold' : ''}>
                              {formatNum(row.requests_429)}
                            </span>{' '}
                            / {formatNum(row.requests_error)})
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right text-slate-700 whitespace-nowrap">
                          {formatNum(row.input_tokens)}
                        </td>
                        <td className="py-3 px-3 text-right text-slate-700 whitespace-nowrap">
                          {formatNum(row.output_tokens)}
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                          {formatNum(row.total_tokens)}
                        </td>
                        <td className="py-3 px-3 text-right text-slate-700 whitespace-nowrap">
                          {formatNum(row.wa_messages_sent)}
                        </td>
                        <td className="py-3 pl-3 text-right font-mono text-xs text-slate-500 whitespace-nowrap">
                          {row.last_updated_wita}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
