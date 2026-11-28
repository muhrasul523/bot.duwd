import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { exportRowsToCsv, resetRateLimitEntry } from '../services/gasApi';
import type { AppTab, ChatLogRecord, ConnectionConfig, DashboardPayload } from '../types';

interface LogsTabProps {
  connection: ConnectionConfig;
  dashboard: DashboardPayload | null;
  loading: boolean;
  onRefresh: () => void;
  onDashboardUpdate: (data: DashboardPayload) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string, message?: string) => void;
  onNavigate: (tab: AppTab) => void;
}

const STATUS_LABELS: Record<ChatLogRecord['status'], { label: string; colorClass: string }> = {
  SENT: { label: 'Terkirim', colorClass: 'text-emerald-700' },
  TEST_OK: { label: 'Uji Web', colorClass: 'text-[#0071E3]' },
  NOT_FOUND: { label: 'Tidak Ditemukan', colorClass: 'text-amber-700' },
  RATE_LIMITED: { label: 'Dibatasi', colorClass: 'text-amber-700' },
  QUOTA_EXHAUSTED: { label: 'Bot Istirahat (Kuota Habis)', colorClass: 'text-rose-700' },
  ERROR: { label: 'Gagal', colorClass: 'text-rose-700' },
};

export function LogsTab({
  connection,
  dashboard,
  loading,
  onRefresh,
  onDashboardUpdate,
  onNotify,
  onNavigate,
}: LogsTabProps) {
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState<'ALL' | 'group' | 'private' | 'web_test'>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [resettingActor, setResettingActor] = useState<string | null>(null);

  const logs = dashboard?.logs ?? [];
  const rateLimits = dashboard?.rateLimits ?? [];

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((item) => {
      if (channelFilter !== 'ALL' && item.chat_type !== channelFilter) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.sender_name.toLowerCase().includes(q) ||
        item.group_name.toLowerCase().includes(q) ||
        item.citations.toLowerCase().includes(q)
      );
    });
  }, [logs, search, channelFilter]);

  function handleExportCsv() {
    if (filteredLogs.length === 0) {
      onNotify('info', 'Belum ada data log untuk diunduh');
      return;
    }
    exportRowsToCsv(
      `duwd-wa-bot-riwayat-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Log ID',
        'Waktu (WITA)',
        'Saluran',
        'Pengirim',
        'Grup',
        'Pertanyaan',
        'Jawaban',
        'Sitasi',
        'Status',
        'Durasi (ms)',
        'Error',
      ],
      filteredLogs.map((l) => [
        l.log_id,
        l.timestamp_wita,
        l.chat_type,
        l.sender_name || l.sender_id,
        l.group_name || l.group_id,
        l.question,
        l.answer,
        l.citations,
        l.status,
        l.response_ms,
        l.error_detail,
      ])
    );
    onNotify('success', 'CSV Riwayat berhasil diunduh');
  }

  async function handleResetRateLimit(actorKey: string) {
    if (!connection.connected) return;
    setResettingActor(actorKey);
    try {
      const updated = await resetRateLimitEntry(
        connection.webAppUrl,
        connection.adminToken,
        actorKey
      );
      onDashboardUpdate(updated);
      onNotify(
        'success',
        actorKey === '__ALL__' ? 'Seluruh antrean Rate Limit direset' : 'Rate Limit pengirim direset'
      );
    } catch (err) {
      onNotify('error', 'Gagal mereset Rate Limit', err instanceof Error ? err.message : '');
    } finally {
      setResettingActor(null);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Riwayat Interaksi &amp; Pembatas Request
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau pertanyaan masuk dari japri &amp; grup WhatsApp berwaktu WITA beserta status
            Rate Limiter aktif.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-white/85 text-xs font-semibold text-slate-800 hover:bg-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh CSV
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={!connection.connected || loading}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            {loading ? 'Memuat...' : 'Perbarui'}
          </button>
        </div>
      </div>

      {/* ChatLogs Section */}
      <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Log Percakapan (ChatLogs)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Menampilkan {filteredLogs.length} dari {logs.length} entri terbaru · Zona waktu WITA
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari pertanyaan, pengirim, sitasi..."
                className="w-full sm:w-64 min-h-[40px] pl-9 pr-3.5 py-2 rounded-xl border border-slate-200 bg-white/90 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              />
            </div>

            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/90 self-start">
              {(
                [
                  { id: 'ALL', label: 'Semua' },
                  { id: 'group', label: 'Grup' },
                  { id: 'private', label: 'Japri' },
                  { id: 'web_test', label: 'Uji Web' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChannelFilter(opt.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    channelFilter === opt.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {!connection.connected ? (
          <div className="py-12 text-center space-y-3 border-t border-slate-200/70">
            <MessageSquare className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">
              Hubungkan Google Apps Script untuk Melihat Log Percakapan
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Seluruh interaksi WhatsApp dari MiPOS dicatat otomatis ke tab ChatLogs di Google
              Sheets Anda.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="mt-2 inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] cursor-pointer"
            >
              Atur Koneksi Backend
            </button>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="py-12 text-center space-y-2 border-t border-slate-200/70">
            <MessageSquare className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">Belum ada riwayat percakapan</p>
            <p className="text-xs text-slate-500">
              Coba kirim pesan <span className="font-mono">duwd-tanya</span> lewat WhatsApp atau tab
              Uji Bot.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/75 border-t border-slate-200/75">
            {filteredLogs.map((log) => {
              const isOpen = expandedId === log.log_id;
              const statusMeta = STATUS_LABELS[log.status] || {
                label: log.status,
                colorClass: 'text-slate-700',
              };
              const channelLabel =
                log.chat_type === 'group'
                  ? `Grup: ${log.group_name || log.group_id}`
                  : log.chat_type === 'web_test'
                  ? 'Uji Portal Web'
                  : 'Chat Pribadi (Japri)';

              return (
                <div key={log.log_id} className="py-4">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : log.log_id)}
                    className="w-full text-left flex items-start justify-between gap-4 cursor-pointer"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {log.question || '(Tanpa teks pertanyaan)'}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                        <span className={`font-semibold ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{channelLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{log.sender_name || log.sender_id}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{log.timestamp_wita}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{log.response_ms} ms</span>
                      </div>
                    </div>

                    <span className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500 shrink-0">
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="mt-3 pt-3 border-t border-slate-200/70 space-y-3 text-sm">
                      <div>
                        <p className="text-xs font-semibold text-slate-500 mb-1">Jawaban Bot</p>
                        <p className="text-slate-800 whitespace-pre-wrap leading-relaxed bg-slate-50/90 rounded-2xl p-4 border border-slate-200/70">
                          {log.answer || '—'}
                        </p>
                      </div>
                      {log.citations && (
                        <div>
                          <p className="text-xs font-semibold text-slate-500 mb-0.5">
                            Sitasi Dokumen
                          </p>
                          <p className="text-xs text-slate-700">{log.citations}</p>
                        </div>
                      )}
                      {log.error_detail && (
                        <div>
                          <p className="text-xs font-semibold text-rose-700 mb-0.5">
                            Catatan Kendala
                          </p>
                          <p className="text-xs font-mono text-rose-700">{log.error_detail}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* RateLimit Monitor Section */}
      <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Pemantau Pembatas Request (RateLimit)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Daftar pengirim atau grup yang tercatat menggunakan kuota jendela waktu aktif.
            </p>
          </div>
          {connection.connected && rateLimits.length > 0 && (
            <button
              type="button"
              disabled={resettingActor !== null}
              onClick={() => handleResetRateLimit('__ALL__')}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap self-start cursor-pointer"
            >
              {resettingActor === '__ALL__' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              {resettingActor === '__ALL__' ? 'Mereset...' : 'Reset Semua Batas'}
            </button>
          )}
        </div>

        {rateLimits.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 border-t border-slate-200/70">
            <ShieldAlert className="w-6 h-6 text-slate-400 mx-auto mb-2" />
            Belum ada catatan pembatas request aktif di tab RateLimit.
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-slate-200/75">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200/80 text-xs text-slate-500">
                  <th className="py-3 pr-4 font-semibold">Pengirim / Grup</th>
                  <th className="py-3 px-4 font-semibold">Saluran</th>
                  <th className="py-3 px-4 font-semibold text-right">Request Jendela</th>
                  <th className="py-3 px-4 font-semibold text-right">Diblokir</th>
                  <th className="py-3 px-4 font-semibold">Terakhir (WITA)</th>
                  <th className="py-3 pl-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 tabular-nums">
                {rateLimits.map((rl) => (
                  <tr key={rl.actor_key} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-4 font-mono text-xs text-slate-900">{rl.actor_key}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {rl.chat_type === 'group' ? 'Grup' : 'Japri'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900">
                      {rl.request_count}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-amber-700 font-semibold">
                      {rl.blocked_count}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">
                      {rl.last_request_wita}
                    </td>
                    <td className="py-3 pl-4 text-right">
                      <button
                        type="button"
                        disabled={resettingActor === rl.actor_key}
                        onClick={() => handleResetRateLimit(rl.actor_key)}
                        className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                      >
                        {resettingActor === rl.actor_key ? (
                          <Loader2 className="w-3 h-3 animate-spin text-[#0071E3]" />
                        ) : (
                          <RotateCcw className="w-3 h-3" />
                        )}
                        Reset
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
