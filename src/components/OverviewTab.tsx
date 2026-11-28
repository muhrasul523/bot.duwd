import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  ExternalLink,
  FileText,
  FolderOpen,
  Gauge,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Table2,
  UploadCloud,
  Users,
} from 'lucide-react';
import type { AppTab, ConnectionConfig, DashboardPayload } from '../types';

interface OverviewTabProps {
  connection: ConnectionConfig;
  dashboard: DashboardPayload | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigate: (tab: AppTab) => void;
}

function safeHttpsUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function formatNum(n: number | undefined): string {
  return (Number(n) || 0).toLocaleString('id-ID');
}

function formatShortDayLabel(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return isoDate;
  const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  return `${days[d.getDay()]} ${parts[2]}`;
}

function getLast7DateKeys(todayWita?: string): string[] {
  let base = new Date();
  if (todayWita && /^\d{4}-\d{2}-\d{2}$/.test(todayWita)) {
    const [y, m, d] = todayWita.split('-').map(Number);
    base = new Date(y, m - 1, d);
  }
  const keys: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    keys.push(`${yyyy}-${mm}-${dd}`);
  }
  return keys;
}

interface DonutSlice {
  id: string;
  label: string;
  value: number;
  color: string;
}

export function OverviewTab({
  connection,
  dashboard,
  loading,
  onRefresh,
  onNavigate,
}: OverviewTabProps) {
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [donutMode, setDonutMode] = useState<'channel' | 'status'>('channel');
  const [hoveredSliceId, setHoveredSliceId] = useState<string | null>(null);

  const summary = dashboard?.summary;
  const quota = dashboard?.quotaSummary;
  const logs = dashboard?.logs ?? [];
  const quotaHistory = dashboard?.quotaHistory ?? [];

  const driveLink = safeHttpsUrl(summary?.driveFolderUrl);
  const sheetLink = safeHttpsUrl(summary?.spreadsheetUrl);

  // Build 7-day activity & quota series
  const trendSeries = useMemo(() => {
    const dateKeys = getLast7DateKeys(quota?.todayWita);
    const byDate: Record<string, { requests: number; waSent: number; tokens: number }> = {};
    dateKeys.forEach((k) => {
      byDate[k] = { requests: 0, waSent: 0, tokens: 0 };
    });

    quotaHistory.forEach((row) => {
      const k = String(row.date_wita || '').slice(0, 10);
      if (byDate[k]) {
        byDate[k].requests += Number(row.requests_total) || 0;
        byDate[k].waSent += Number(row.wa_messages_sent) || 0;
        byDate[k].tokens += Number(row.total_tokens) || 0;
      }
    });

    return dateKeys.map((date) => ({
      date,
      label: formatShortDayLabel(date),
      requests: byDate[date].requests,
      waSent: byDate[date].waSent,
      tokens: byDate[date].tokens,
    }));
  }, [quotaHistory, quota?.todayWita]);

  const maxBarValue = useMemo(() => {
    let maxVal = 4;
    trendSeries.forEach((d) => {
      if (d.requests > maxVal) maxVal = d.requests;
      if (d.waSent > maxVal) maxVal = d.waSent;
    });
    return maxVal;
  }, [trendSeries]);

  const activeDay = hoveredDayIdx !== null ? trendSeries[hoveredDayIdx] : trendSeries[trendSeries.length - 1];

  // Build donut data for channel or status distribution
  const donutSlices: DonutSlice[] = useMemo(() => {
    if (donutMode === 'channel') {
      let groupCount = 0;
      let privateCount = 0;
      let webCount = 0;
      logs.forEach((l) => {
        if (l.chat_type === 'group') groupCount++;
        else if (l.chat_type === 'web_test') webCount++;
        else privateCount++;
      });
      return [
        { id: 'group', label: 'Grup WhatsApp', value: groupCount, color: '#0071E3' },
        { id: 'private', label: 'Chat Pribadi (Japri)', value: privateCount, color: '#10B981' },
        { id: 'web_test', label: 'Uji Portal Web', value: webCount, color: '#8B5CF6' },
      ];
    }

    let okCount = 0;
    let notFoundCount = 0;
    let limitedCount = 0;
    let restOrErrCount = 0;
    logs.forEach((l) => {
      if (l.status === 'SENT' || l.status === 'TEST_OK') okCount++;
      else if (l.status === 'NOT_FOUND') notFoundCount++;
      else if (l.status === 'RATE_LIMITED') limitedCount++;
      else restOrErrCount++;
    });
    return [
      { id: 'ok', label: 'Berhasil Terjawab', value: okCount, color: '#10B981' },
      { id: 'not_found', label: 'Di Luar Arsip', value: notFoundCount, color: '#F59E0B' },
      { id: 'limited', label: 'Dibatasi Antrean', value: limitedCount, color: '#0071E3' },
      { id: 'rest', label: 'Istirahat / Kendala', value: restOrErrCount, color: '#EF4444' },
    ];
  }, [logs, donutMode]);

  const donutTotal = useMemo(
    () => donutSlices.reduce((acc, s) => acc + s.value, 0),
    [donutSlices]
  );

  const answeredRatePct = useMemo(() => {
    if (logs.length === 0) return 100;
    const answered = logs.filter((l) => l.status === 'SENT' || l.status === 'TEST_OK').length;
    return Math.round((answered / logs.length) * 100);
  }, [logs]);

  const reqUsagePct = quota?.todayRequestUsagePct ?? 0;
  const reqBarColor =
    reqUsagePct >= 80 ? 'bg-rose-600' : reqUsagePct >= 60 ? 'bg-amber-500' : 'bg-[#0071E3]';

  const avgMs = summary?.avgResponseMs ?? 0;
  const avgRespSeconds =
    avgMs > 0 ? (avgMs / 1000).toFixed(1).replace('.', ',') + ' dtk' : '—';

  // Compute SVG donut arc dasharrays (radius 54, circumference ~339.29)
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let runningOffset = 0;
  const donutArcs = donutSlices.map((slice) => {
    const pct = donutTotal > 0 ? slice.value / donutTotal : 0;
    const length = pct * circumference;
    const arc = {
      ...slice,
      pct: Math.round(pct * 100),
      dashArray: `${length} ${circumference - length}`,
      dashOffset: -runningOffset,
    };
    runningOffset += length;
    return arc;
  });

  const highlightedSlice =
    hoveredSliceId ? donutArcs.find((a) => a.id === hoveredSliceId) || null : null;

  return (
    <div className="space-y-6">
      {/* Compact Executive Header */}
      <section className="ios-surface rounded-3xl p-6 sm:p-7">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <p className="text-xs font-medium tracking-wide text-slate-500">
              Departemen Urusan Wilayah dan Daerah · Ringkasan Layanan
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Dasbor DUWD - WA BOT
            </h1>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 pt-0.5">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                <span
                  className={`w-2 h-2 rounded-full ${
                    connection.connected && summary?.botActive
                      ? 'bg-emerald-500'
                      : connection.connected
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                  }`}
                />
                {connection.connected
                  ? summary?.botActive
                    ? 'Layanan Aktif'
                    : 'Layanan Nonaktif'
                  : 'Belum Terhubung'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Pemicu:{' '}
                <strong className="font-mono text-slate-900">
                  {summary?.triggerKeyword || 'duwd-tanya'}
                </strong>
              </span>
              {summary?.serverTimeWita && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{summary.serverTimeWita}</span>
                </>
              )}
              {driveLink && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={driveLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#0071E3] hover:underline"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Drive
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </>
              )}
              {sheetLink && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={sheetLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#0071E3] hover:underline"
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    Sheet
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {connection.connected ? (
              <>
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-2xl border border-slate-200 bg-white/90 text-slate-800 text-xs sm:text-sm font-semibold hover:bg-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#0071E3]" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  {loading ? 'Memuat...' : 'Perbarui'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('documents')}
                  className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 rounded-2xl bg-[#0071E3] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062C4] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UploadCloud className="w-4 h-4" />
                  Unggah Dokumen
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                Hubungkan Portal
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 4 Summary KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="ios-surface rounded-2xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Interaksi</p>
            <MessageSquareText className="w-4 h-4 text-[#0071E3]" />
          </div>
          <p className="font-display text-3xl font-bold text-slate-900 tabular-nums">
            {summary ? formatNum(summary.totalChats) : '—'}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {summary
              ? `${answeredRatePct}% terjawab · ${formatNum(quota?.todayWaSent)} WA hari ini`
              : 'Hubungkan portal untuk memuat'}
          </p>
        </div>

        <div className="ios-surface rounded-2xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Sisa Kuota Hari Ini</p>
            <Gauge className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="font-display text-3xl font-bold text-slate-900 tabular-nums">
            {quota ? formatNum(quota.todayRemainingRequests) : '—'}
            {quota && <span className="text-sm font-medium text-slate-500 ml-1">req</span>}
          </p>
          <div className="space-y-1.5">
            <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${reqBarColor}`}
                style={{ width: `${Math.min(100, reqUsagePct)}%` }}
              />
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              {quota
                ? `Terpakai ${formatNum(quota.todayRequestsTotal)} / ${formatNum(quota.dailyRequestLimit)} (${reqUsagePct}%)`
                : 'Target kuota harian'}
            </p>
          </div>
        </div>

        <div className="ios-surface rounded-2xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Arsip Sumber Aktif</p>
            <FileText className="w-4 h-4 text-violet-600" />
          </div>
          <p className="font-display text-3xl font-bold text-slate-900 tabular-nums">
            {summary ? formatNum(summary.activeDocuments) : '—'}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {summary
              ? `${formatNum(summary.activeChunks)} bagian aktif · ${summary.inactiveDocuments} nonaktif`
              : 'Dokumen & Google Sheets resmi'}
          </p>
        </div>

        <div className="ios-surface rounded-2xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Validasi Akses Nomor</p>
            <ShieldCheck className="w-4 h-4 text-amber-600" />
          </div>
          <p className="font-display text-3xl font-bold text-slate-900 tabular-nums">
            {summary ? formatNum((summary.superAdminCount || 0) + (summary.adminCount || 0)) : '—'}
            {summary && <span className="text-sm font-medium text-slate-500 ml-1">terdaftar</span>}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {summary
              ? `${summary.superAdminCount || 0} Super Admin · ${summary.adminCount || 0} Pengurus DUWD`
              : 'Super Admin, Pengurus & Publik'}
          </p>
        </div>
      </section>

      {/* Interactive Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: 7-Day Activity & Quota Bar Chart */}
        <div className="lg:col-span-7 ios-surface rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Tren Aktivitas 7 Hari Terakhir
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan permintaan AI harian dan pesan WhatsApp yang terkirim.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0071E3]" />
                Permintaan AI
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                Pesan WA
              </span>
            </div>
          </div>

          {/* Interactive SVG Grouped Bar Chart */}
          <div className="w-full overflow-x-auto">
            <svg
              viewBox="0 0 560 210"
              className="w-full h-52 min-w-[340px]"
              role="img"
              aria-label="Grafik aktivitas 7 hari terakhir"
            >
              {/* Horizontal subtle guide lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                const y = 170 - ratio * 145;
                const val = Math.round(maxBarValue * ratio);
                return (
                  <g key={idx}>
                    <line
                      x1="36"
                      y1={y}
                      x2="548"
                      y2={y}
                      stroke="#E2E8F0"
                      strokeDasharray={idx === 0 ? undefined : '3 4'}
                      strokeWidth="1"
                    />
                    <text
                      x="28"
                      y={y + 4}
                      textAnchor="end"
                      fill="#94A3B8"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {trendSeries.map((day, idx) => {
                const groupWidth = (548 - 44) / 7;
                const xCenter = 44 + groupWidth * idx + groupWidth / 2;
                const reqHeight = Math.max(
                  day.requests > 0 ? 6 : 2,
                  (day.requests / maxBarValue) * 145
                );
                const waHeight = Math.max(
                  day.waSent > 0 ? 6 : 2,
                  (day.waSent / maxBarValue) * 145
                );
                const isSelected =
                  hoveredDayIdx === idx || (hoveredDayIdx === null && idx === trendSeries.length - 1);

                return (
                  <g
                    key={day.date}
                    onMouseEnter={() => setHoveredDayIdx(idx)}
                    onMouseLeave={() => setHoveredDayIdx(null)}
                    onClick={() => setHoveredDayIdx(idx)}
                    className="cursor-pointer"
                  >
                    {isSelected && (
                      <rect
                        x={xCenter - 26}
                        y={18}
                        width={52}
                        height={158}
                        rx={12}
                        fill="#0071E3"
                        fillOpacity="0.06"
                      />
                    )}
                    {/* Request Bar */}
                    <rect
                      x={xCenter - 16}
                      y={170 - reqHeight}
                      width={14}
                      height={reqHeight}
                      rx={5}
                      fill="#0071E3"
                      fillOpacity={isSelected ? 1 : 0.78}
                    />
                    {/* WA Sent Bar */}
                    <rect
                      x={xCenter + 2}
                      y={170 - waHeight}
                      width={14}
                      height={waHeight}
                      rx={5}
                      fill="#10B981"
                      fillOpacity={isSelected ? 1 : 0.78}
                    />
                    {/* Day Label */}
                    <text
                      x={xCenter}
                      y={192}
                      textAnchor="middle"
                      fill={isSelected ? '#0F172A' : '#64748B'}
                      fontWeight={isSelected ? 700 : 500}
                      fontSize="10.5"
                    >
                      {day.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Active Day Detail Strip */}
          <div className="pt-3 border-t border-slate-200/75 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="font-mono font-semibold text-slate-900">
              {activeDay?.date || '—'}
            </span>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 tabular-nums">
              <span>
                Permintaan:{' '}
                <strong className="text-[#0071E3]">{formatNum(activeDay?.requests)}</strong>
              </span>
              <span>
                WA Terkirim:{' '}
                <strong className="text-emerald-700">{formatNum(activeDay?.waSent)}</strong>
              </span>
              <span>
                Token: <strong className="text-slate-900">{formatNum(activeDay?.tokens)}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Right: Channel & Status Donut Chart */}
        <div className="lg:col-span-5 ios-surface rounded-3xl p-6 sm:p-7 flex flex-col justify-between gap-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Distribusi Interaksi
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Proporsi percakapan terbaru berdasarkan {donutMode === 'channel' ? 'saluran' : 'status'}.
              </p>
            </div>
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/90 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setDonutMode('channel');
                  setHoveredSliceId(null);
                }}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-all cursor-pointer ${
                  donutMode === 'channel'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Saluran
              </button>
              <button
                type="button"
                onClick={() => {
                  setDonutMode('status');
                  setHoveredSliceId(null);
                }}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-all cursor-pointer ${
                  donutMode === 'status'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Status
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-6 my-auto">
            {/* Donut SVG */}
            <div className="relative w-36 h-36 shrink-0">
              <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="16"
                />
                {donutTotal > 0 &&
                  donutArcs.map((arc) =>
                    arc.value > 0 ? (
                      <circle
                        key={arc.id}
                        cx="70"
                        cy="70"
                        r={radius}
                        fill="none"
                        stroke={arc.color}
                        strokeWidth={hoveredSliceId === arc.id ? 20 : 16}
                        strokeDasharray={arc.dashArray}
                        strokeDashoffset={arc.dashOffset}
                        strokeLinecap="butt"
                        className="transition-all duration-200 cursor-pointer"
                        onMouseEnter={() => setHoveredSliceId(arc.id)}
                        onMouseLeave={() => setHoveredSliceId(null)}
                      />
                    ) : null
                  )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-2">
                <span className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {highlightedSlice ? `${highlightedSlice.pct}%` : formatNum(donutTotal)}
                </span>
                <span className="text-[10px] font-medium text-slate-500 leading-tight">
                  {highlightedSlice ? highlightedSlice.label : 'Total Log'}
                </span>
              </div>
            </div>

            {/* Interactive Legend */}
            <div className="flex-1 w-full space-y-2.5">
              {donutArcs.map((arc) => (
                <div
                  key={arc.id}
                  onMouseEnter={() => setHoveredSliceId(arc.id)}
                  onMouseLeave={() => setHoveredSliceId(null)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl transition-colors cursor-default ${
                    hoveredSliceId === arc.id ? 'bg-slate-100/90' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: arc.color }}
                    />
                    <span className="text-xs text-slate-700 truncate">{arc.label}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs tabular-nums shrink-0">
                    <span className="font-semibold text-slate-900">{formatNum(arc.value)}</span>
                    <span className="text-slate-400 w-9 text-right">{arc.pct}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200/75 flex items-center justify-between text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              Rata-rata respon: <strong className="text-slate-800">{avgRespSeconds}</strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('logs')}
              className="font-semibold text-[#0071E3] hover:underline cursor-pointer"
            >
              Lihat Riwayat
            </button>
          </div>
        </div>
      </section>

      {/* Bottom Operational Pulse & Quick Jump Tiles */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('documents')}
          className="ios-surface rounded-2xl p-4 flex items-center justify-between gap-3 text-left hover:border-[#0071E3]/40 transition-colors group cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 group-hover:text-[#0071E3] transition-colors">
              Kelola Arsip Sumber
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              Unggah berkas &amp; tautkan Sheet
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0071E3] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('tester')}
          className="ios-surface rounded-2xl p-4 flex items-center justify-between gap-3 text-left hover:border-[#0071E3]/40 transition-colors group cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 group-hover:text-[#0071E3] transition-colors">
              Uji Jawaban Bot
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              Simulasi tanya lintas sumber
            </p>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0071E3] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('quota')}
          className="ios-surface rounded-2xl p-4 flex items-center justify-between gap-3 text-left hover:border-[#0071E3]/40 transition-colors group cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 group-hover:text-[#0071E3] transition-colors">
              Pantau Kuota &amp; Grup Admin
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              {quota?.adminGroupName ? quota.adminGroupName : 'Atur notifikasi Grup WA'}
            </p>
          </div>
          <Users className="w-4 h-4 text-slate-400 group-hover:text-[#0071E3] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="ios-surface rounded-2xl p-4 flex items-center justify-between gap-3 text-left hover:border-[#0071E3]/40 transition-colors group cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 group-hover:text-[#0071E3] transition-colors">
              Pengaturan &amp; Hak Akses
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              Super Admin, Pengurus &amp; Publik
            </p>
          </div>
          <Settings2 className="w-4 h-4 text-slate-400 group-hover:text-[#0071E3] shrink-0" />
        </button>
      </section>
    </div>
  );
}
