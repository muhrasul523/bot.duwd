import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  PhoneCall,
  Play,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  fetchWapisenderDeviceInfo,
  fetchWapisenderGroupDetail,
  fetchWapisenderGroups,
  validateWapisenderNumbersBatch,
} from '../services/gasApi';
import type {
  AppTab,
  ConnectionConfig,
  DashboardPayload,
  PhoneCandidate,
  ValidatedPhoneResult,
  WapisenderGroupItem,
} from '../types';
import {
  deduplicateCandidates,
  downloadPhoneTemplateExcel,
  exportValidatedNumbersToExcel,
  importPhoneEntriesFromExcel,
  parsePhoneEntriesFromText,
} from '../utils/waExcelTools';

interface NumberValidatorTabProps {
  connection: ConnectionConfig;
  dashboard: DashboardPayload | null;
  prefillCandidates?: PhoneCandidate[] | null;
  onClearPrefillCandidates?: () => void;
  onSendActiveToCreateGroup: (candidates: PhoneCandidate[]) => void;
  onNavigate: (tab: AppTab) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

type InputMethod = 'manual' | 'excel' | 'group' | 'directory';
type ResultFilter = 'all' | 'active' | 'inactive';

export function NumberValidatorTab({
  connection,
  dashboard,
  prefillCandidates,
  onClearPrefillCandidates,
  onSendActiveToCreateGroup,
  onNavigate,
  onNotify,
}: NumberValidatorTabProps) {
  const [method, setMethod] = useState<InputMethod>('manual');
  const [manualText, setManualText] = useState('');
  const [candidates, setCandidates] = useState<PhoneCandidate[]>([]);
  const [results, setResults] = useState<ValidatedPhoneResult[]>([]);

  const [batchSize, setBatchSize] = useState(25);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const stopRef = useRef(false);

  const [groups, setGroups] = useState<WapisenderGroupItem[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [groupsError, setGroupsError] = useState('');
  const [checkingDevice, setCheckingDevice] = useState(false);
  const [deviceStatusLabel, setDeviceStatusLabel] = useState('');
  const [selectedGroupJid, setSelectedGroupJid] = useState('');
  const [manualGroupJid, setManualGroupJid] = useState('');
  const [scrapingGroup, setScrapingGroup] = useState(false);

  const [importingExcel, setImportingExcel] = useState(false);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  const [filterStatus, setFilterStatus] = useState<ResultFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedActive, setCopiedActive] = useState(false);

  useEffect(() => {
    if (prefillCandidates && prefillCandidates.length > 0) {
      setCandidates((prev) => deduplicateCandidates([...prev, ...prefillCandidates]));
      onNotify(
        'info',
        `${prefillCandidates.length} nomor dimuat ke antrean cek`,
        'Klik "Mulai Cek Keaktifan WA" untuk memverifikasi status aktif/tidak aktif.'
      );
      onClearPrefillCandidates?.();
    }
  }, [prefillCandidates, onClearPrefillCandidates, onNotify]);

  const activeCount = useMemo(() => results.filter((r) => r.valid).length, [results]);
  const inactiveCount = useMemo(() => results.filter((r) => !r.valid).length, [results]);
  const activePct = useMemo(
    () => (results.length > 0 ? Math.round((activeCount / results.length) * 100) : 0),
    [activeCount, results.length]
  );

  const filteredResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return results.filter((item) => {
      if (filterStatus === 'active' && !item.valid) return false;
      if (filterStatus === 'inactive' && item.valid) return false;
      if (!q) return true;
      return (
        item.normalizedPhone.includes(q) ||
        item.rawPhone.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        (item.note || '').toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q)
      );
    });
  }, [results, filterStatus, searchQuery]);

  function handleAddManualNumbers() {
    const parsed = parsePhoneEntriesFromText(manualText, 'Input Manual');
    if (parsed.length === 0) {
      onNotify(
        'info',
        'Tidak ada nomor WA valid terdeteksi',
        'Masukkan nomor dengan format 08... atau 628... (boleh disertai nama dipisah koma).'
      );
      return;
    }
    setCandidates((prev) => deduplicateCandidates([...prev, ...parsed]));
    setManualText('');
    onNotify('success', `${parsed.length} nomor ditambahkan ke antrean cek`);
  }

  async function handleExcelFileChange(file: File | null) {
    if (!file) return;
    setImportingExcel(true);
    try {
      const imported = await importPhoneEntriesFromExcel(file);
      setCandidates((prev) => deduplicateCandidates([...prev, ...imported]));
      onNotify(
        'success',
        `${imported.length} nomor berhasil diimpor dari Excel`,
        `Sumber: ${file.name}`
      );
    } catch (err) {
      onNotify(
        'error',
        'Gagal membaca file Excel',
        err instanceof Error ? err.message : 'Periksa format file .xlsx / .csv Anda.'
      );
    } finally {
      setImportingExcel(false);
      if (excelInputRef.current) excelInputRef.current.value = '';
    }
  }

  async function handleLoadGroupsForScrap() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal di tab Pengaturan terlebih dahulu');
      return;
    }
    setLoadingGroups(true);
    setGroupsError('');
    try {
      const res = await fetchWapisenderGroups(connection.webAppUrl, connection.adminToken);
      setGroups(res.groups);
      if (res.groups.length > 0 && !selectedGroupJid) {
        setSelectedGroupJid(res.groups[0].jid);
      }
      onNotify('success', `${res.total} grup WA berhasil dimuat`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setGroupsError(msg || 'Gagal memuat daftar grup Wapisender.');
      onNotify('error', 'Gagal memuat daftar grup Wapisender', msg);
    } finally {
      setLoadingGroups(false);
    }
  }

  async function handleCheckDeviceStatus() {
    if (!connection.connected) return;
    setCheckingDevice(true);
    try {
      const info = await fetchWapisenderDeviceInfo(connection.webAppUrl, connection.adminToken);
      const summary = `${info.name || info.deviceKey} (${info.phone || '-'}) · Status: ${info.status}`;
      setDeviceStatusLabel(summary);
      onNotify(
        /connect|ready|open|online/i.test(info.status) ? 'success' : 'info',
        'Status Perangkat Wapisender',
        summary
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setDeviceStatusLabel(`Gagal cek device: ${msg}`);
      onNotify('error', 'Gagal memeriksa perangkat Wapisender', msg);
    } finally {
      setCheckingDevice(false);
    }
  }

  async function handleScrapGroupByJid(jidOverride?: string) {
    const rawJid = String(jidOverride !== undefined ? jidOverride : selectedGroupJid).trim();
    if (!connection.connected || !rawJid) {
      onNotify('info', 'Pilih grup WhatsApp atau masukkan ID Grup (@g.us) terlebih dahulu');
      return;
    }
    const targetJid = rawJid.includes('@') ? rawJid : `${rawJid}@g.us`;
    setScrapingGroup(true);
    try {
      const detail = await fetchWapisenderGroupDetail(
        connection.webAppUrl,
        connection.adminToken,
        targetJid
      );
      const mapped: PhoneCandidate[] = detail.participants
        .filter((p) => p.phone)
        .map((p, idx) => ({
          id: `grp-${Date.now()}-${idx}`,
          name: p.name || '',
          rawPhone: p.phone,
          normalizedPhone: p.phone,
          note: p.isSuperAdmin ? 'Super Admin' : p.isAdmin ? 'Admin Grup' : 'Anggota',
          source: `Grup: ${detail.name}`,
        }));
      setCandidates((prev) => deduplicateCandidates([...prev, ...mapped]));
      onNotify(
        'success',
        `${mapped.length} peserta dari "${detail.name}" masuk antrean cek`,
        'Klik "Mulai Cek Keaktifan WA" untuk memvalidasi status tiap nomor.'
      );
    } catch (err) {
      onNotify(
        'error',
        'Gagal mengambil peserta grup',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setScrapingGroup(false);
    }
  }

  async function handleScrapSelectedGroup() {
    await handleScrapGroupByJid(selectedGroupJid);
  }

  function handleLoadFromSettingsDirectory() {
    const rawCombined = [
      dashboard?.settings?.super_admin_numbers || '',
      dashboard?.settings?.admin_numbers || '',
    ]
      .filter(Boolean)
      .join('\n');
    const parsed = parsePhoneEntriesFromText(rawCombined, 'Pengaturan Pengurus');
    if (parsed.length === 0) {
      onNotify(
        'info',
        'Belum ada nomor manual di Pengaturan',
        'Isi daftar nomor di Pengaturan → Akses & Batasan atau gunakan Impor Excel / Scrap Grup.'
      );
      return;
    }
    setCandidates((prev) => deduplicateCandidates([...prev, ...parsed]));
    onNotify('success', `${parsed.length} nomor pengurus dimuat ke antrean cek`);
  }

  async function handleStartValidation() {
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal di tab Pengaturan terlebih dahulu');
      return;
    }
    // Jika user mengetik di textarea manual tapi belum klik Tambah, otomatis gabungkan
    let workingList = candidates;
    if (manualText.trim()) {
      const parsedManual = parsePhoneEntriesFromText(manualText, 'Input Manual');
      if (parsedManual.length > 0) {
        workingList = deduplicateCandidates([...candidates, ...parsedManual]);
        setCandidates(workingList);
        setManualText('');
      }
    }

    if (workingList.length === 0) {
      onNotify('info', 'Belum ada nomor di antrean cek', 'Tambahkan nomor melalui salah satu metode input di atas.');
      return;
    }

    stopRef.current = false;
    setRunning(true);
    setResults([]);
    setProgress({ done: 0, total: workingList.length });

    const safeBatch = Math.max(5, Math.min(50, batchSize || 25));
    const collected: ValidatedPhoneResult[] = [];

    try {
      for (let i = 0; i < workingList.length; i += safeBatch) {
        if (stopRef.current) break;
        const slice = workingList.slice(i, i + safeBatch);
        const phones = slice.map((c) => c.normalizedPhone);
        let res: { results: { phone: string; valid: boolean; jid: string }[]; total: number };
        try {
          res = await validateWapisenderNumbersBatch(
            connection.webAppUrl,
            connection.adminToken,
            phones
          );
        } catch (batchErr) {
          const bMsg = batchErr instanceof Error ? batchErr.message : String(batchErr);
          if (/500|502|503|504|service returned error/i.test(bMsg) && phones.length > 5) {
            const subResults: { phone: string; valid: boolean; jid: string }[] = [];
            for (let s = 0; s < phones.length; s += 5) {
              if (stopRef.current) break;
              await new Promise((r) => window.setTimeout(r, 2500));
              const subRes = await validateWapisenderNumbersBatch(
                connection.webAppUrl,
                connection.adminToken,
                phones.slice(s, s + 5)
              );
              subResults.push(...subRes.results);
            }
            res = { results: subResults, total: subResults.length };
          } else {
            throw batchErr;
          }
        }

        const resultMap = new Map<string, { valid: boolean; jid: string }>();
        for (const row of res.results) {
          const cleanKey = row.phone.replace(/\D/g, '');
          resultMap.set(cleanKey, { valid: Boolean(row.valid), jid: row.jid || '' });
        }

        const nowWita = new Date().toLocaleString('id-ID', {
          timeZone: 'Asia/Makassar',
          dateStyle: 'short',
          timeStyle: 'medium',
        });

        for (let j = 0; j < slice.length; j++) {
          const cand = slice[j];
          const matched =
            resultMap.get(cand.normalizedPhone) ||
            (res.results[j]
              ? { valid: Boolean(res.results[j].valid), jid: res.results[j].jid || '' }
              : { valid: false, jid: '' });
          collected.push({
            ...cand,
            valid: matched.valid,
            jid: matched.jid,
            checkedAtWita: `${nowWita} WITA`,
          });
        }

        setResults([...collected]);
        setProgress({ done: Math.min(i + slice.length, workingList.length), total: workingList.length });
      }

      const validTotal = collected.filter((c) => c.valid).length;
      onNotify(
        'success',
        stopRef.current ? 'Pengecekan dihentikan sebagian' : 'Pengecekan nomor WA selesai',
        `${validTotal} aktif dan ${collected.length - validTotal} tidak aktif (tidak disimpan di Spreadsheet).`
      );
    } catch (err) {
      onNotify(
        'error',
        'Pengecekan nomor terhenti karena kendala',
        err instanceof Error ? err.message : 'Pastikan Device Key & API Key Wapisender aktif.'
      );
    } finally {
      setRunning(false);
    }
  }

  async function handleCopyActiveNumbers() {
    const activeNums = results.filter((r) => r.valid).map((r) => r.normalizedPhone);
    if (activeNums.length === 0) return;
    try {
      await navigator.clipboard.writeText(activeNums.join('\n'));
      setCopiedActive(true);
      onNotify('success', `${activeNums.length} nomor WA aktif disalin ke clipboard`);
      window.setTimeout(() => setCopiedActive(false), 2200);
    } catch {
      onNotify('error', 'Gagal menyalin otomatis ke clipboard');
    }
  }

  function handleSendActiveToGroupCreator() {
    const activeCandidates: PhoneCandidate[] = results
      .filter((r) => r.valid)
      .map(({ id, name, rawPhone, normalizedPhone, note, source }) => ({
        id,
        name,
        rawPhone,
        normalizedPhone,
        note,
        source,
      }));
    if (activeCandidates.length === 0) {
      onNotify('info', 'Belum ada nomor aktif untuk dikirim ke Buat Grup');
      return;
    }
    onSendActiveToCreateGroup(activeCandidates);
  }

  const progressPct =
    progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Cek Keaktifan Nomor WhatsApp
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Verifikasi massal nomor WhatsApp aktif maupun tidak aktif melalui Wapisender. Hasil
            hanya diproses di browser (tidak membebani Google Sheets) dan siap diunduh ke Excel.
          </p>
        </div>

        <button
          type="button"
          onClick={() => downloadPhoneTemplateExcel()}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap self-start sm:self-auto cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
          Unduh Template Excel (.xlsx)
        </button>
      </div>

      {!connection.connected && (
        <div className="ios-surface rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-slate-700">
            Hubungkan portal ke Google Apps Script terlebih dahulu agar pengecekan nomor melalui
            Wapisender dapat dijalankan.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] whitespace-nowrap cursor-pointer"
          >
            Buka Pengaturan
          </button>
        </div>
      )}

      {/* Input Methods Card */}
      <section className="ios-surface rounded-3xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              1. Pilih Sumber Daftar Nomor
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Anda dapat menggabungkan beberapa sumber sekaligus — nomor duplikat otomatis
              disaring.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#0071E3] tabular-nums">
            Antrean siap cek: {candidates.length} nomor
          </span>
        </div>

        {/* Segmented Method Switcher */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-slate-100/90">
          {(
            [
              { id: 'manual', label: 'Input Manual / Paste', icon: PhoneCall },
              { id: 'excel', label: 'Impor Excel / CSV', icon: FileSpreadsheet },
              { id: 'group', label: 'Scrap dari Grup WA', icon: Users },
              { id: 'directory', label: 'Nomor Pengurus', icon: UserCheck },
            ] as const
          ).map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMethod(m.id)}
                className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  method === m.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {m.label}
              </button>
            );
          })}
        </div>

        {/* Method 1: Manual / Paste */}
        {method === 'manual' && (
          <div className="space-y-3">
            <textarea
              rows={5}
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder={
                'Tempel satu nomor per baris (format bebas: 08..., 628..., +62 8...) atau sertakan nama:\nUstadz Ahmad, 081234567890\nBapak Hendra, 6285298765432\n081122334455'
              }
              className="w-full px-4 py-3 rounded-2xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500">
                Mendukung salinan teks bebas — sistem otomatis mengekstrak pola nomor HP Indonesia
                dan menormalkannya ke awalan <span className="font-mono">62</span>.
              </p>
              <button
                type="button"
                onClick={handleAddManualNumbers}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                Tambahkan ke Antrean Cek
              </button>
            </div>
          </div>
        )}

        {/* Method 2: Excel / CSV Import */}
        {method === 'excel' && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900">
                  Unggah File Excel (.xlsx, .xls) atau CSV
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Minimal memuat kolom <strong>Nama</strong> dan <strong>Nomor WA</strong>. Kolom
                  dibaca otomatis berdasarkan nama header.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => handleExcelFileChange(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => downloadPhoneTemplateExcel()}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Template Excel
                </button>
                <button
                  type="button"
                  disabled={importingExcel}
                  onClick={() => excelInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] disabled:opacity-50 cursor-pointer"
                >
                  {importingExcel ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  {importingExcel ? 'Membaca Excel...' : 'Pilih File Excel'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Method 3: Scrap from WA Group */}
        {method === 'group' && (
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Tarik Nomor Peserta Langsung dari Grup WA
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Ambil daftar grup dari perangkat Wapisender, pilih grup tujuan, lalu masukkan
                  seluruh nomor pesertanya ke antrean cek.
                </p>
              </div>
              <button
                type="button"
                disabled={loadingGroups}
                onClick={handleLoadGroupsForScrap}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap self-start sm:self-auto cursor-pointer"
              >
                {loadingGroups ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-[#0071E3]" />
                )}
                {loadingGroups ? 'Memuat Grup...' : 'Muat Daftar Grup'}
              </button>
            </div>

            {groupsError && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 space-y-2 text-xs text-amber-900">
                <p className="font-semibold">Daftar grup otomatis belum tersedia</p>
                <p className="text-[11px] leading-relaxed text-amber-800">{groupsError}</p>
                {deviceStatusLabel && (
                  <p className="text-[11px] font-mono bg-white/80 rounded-lg px-2.5 py-1.5 text-slate-700 border border-amber-200/80">
                    {deviceStatusLabel}
                  </p>
                )}
                <button
                  type="button"
                  disabled={checkingDevice}
                  onClick={handleCheckDeviceStatus}
                  className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-lg bg-amber-900 text-white text-[11px] font-semibold hover:bg-amber-800 disabled:opacity-50 cursor-pointer"
                >
                  {checkingDevice ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3 h-3" />
                  )}
                  Cek Status Device Wapisender
                </button>
              </div>
            )}

            {groups.length > 0 && (
              <div className="flex flex-col sm:flex-row gap-2.5">
                <select
                  value={selectedGroupJid}
                  onChange={(e) => setSelectedGroupJid(e.target.value)}
                  className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-900"
                >
                  {groups.map((g) => (
                    <option key={g.jid} value={g.jid}>
                      {g.name} ({g.participantsCount} peserta)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={scrapingGroup}
                  onClick={handleScrapSelectedGroup}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {scrapingGroup ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Users className="w-3.5 h-3.5" />
                  )}
                  {scrapingGroup ? 'Menarik Peserta...' : 'Ambil Peserta Grup'}
                </button>
              </div>
            )}

            {/* Direct Group ID Scrap Fallback */}
            <div className="pt-3 border-t border-slate-200/75 space-y-2">
              <p className="text-xs font-medium text-slate-700">
                Atau tarik peserta langsung via ID Grup (<span className="font-mono">@g.us</span>):
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={manualGroupJid}
                  onChange={(e) => setManualGroupJid(e.target.value)}
                  placeholder="Contoh: 120363412892674930@g.us"
                  className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400"
                />
                <button
                  type="button"
                  disabled={scrapingGroup}
                  onClick={() => handleScrapGroupByJid(manualGroupJid)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {scrapingGroup ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Users className="w-3.5 h-3.5" />
                  )}
                  Tarik via ID Grup
                </button>
              </div>
              {dashboard?.settings.admin_group_id && (
                <button
                  type="button"
                  onClick={() => {
                    const gid = String(dashboard.settings.admin_group_id || '').trim();
                    if (!gid) return;
                    setManualGroupJid(gid);
                    void handleScrapGroupByJid(gid);
                  }}
                  className="text-xs text-[#0071E3] font-medium hover:underline cursor-pointer"
                >
                  Tarik peserta Grup Admin tersimpan ({dashboard.settings.admin_group_name || dashboard.settings.admin_group_id})
                </button>
              )}
            </div>
          </div>
        )}

        {/* Method 4: Directory */}
        {method === 'directory' && (
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Muat Nomor Super Admin &amp; Pengurus dari Pengaturan
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                Langsung mengecek nomor yang terdaftar di tab Pengaturan → Akses &amp; Batasan.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadFromSettingsDirectory}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap self-start sm:self-auto cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              Muat Nomor Pengurus
            </button>
          </div>
        )}

        {/* Action Bar: Batch Size + Start / Stop / Clear */}
        <div className="pt-4 border-t border-slate-200/75 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600">
              <span>Ukuran batch:</span>
              <select
                value={batchSize}
                disabled={running}
                onChange={(e) => setBatchSize(Number(e.target.value))}
                className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-mono text-xs text-slate-900 tabular-nums"
              >
                <option value={10}>10 nomor / request</option>
                <option value={25}>25 nomor / request</option>
                <option value={40}>40 nomor / request</option>
              </select>
            </label>

            {candidates.length > 0 && !running && (
              <button
                type="button"
                onClick={() => {
                  setCandidates([]);
                  setResults([]);
                  setProgress({ done: 0, total: 0 });
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Kosongkan Antrean ({candidates.length})
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {running ? (
              <button
                type="button"
                onClick={() => {
                  stopRef.current = true;
                }}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-2xl bg-rose-600 text-white text-xs sm:text-sm font-semibold hover:bg-rose-700 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                Hentikan ({progress.done}/{progress.total})
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartValidation}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-xs sm:text-sm font-semibold hover:bg-[#0062C4] whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4" />
                Mulai Cek Keaktifan WA
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        {running && progress.total > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                Memvalidasi nomor ke WhatsApp melalui Wapisender...
              </span>
              <span className="font-mono font-semibold">
                {progress.done} / {progress.total} ({progressPct}%)
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200/80 overflow-hidden">
              <div
                className="h-full bg-[#0071E3] transition-all duration-300 rounded-full"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Results Section */}
      {results.length > 0 && (
        <section className="ios-surface rounded-3xl p-6 sm:p-8 space-y-6">
          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-4">
              <p className="text-[11px] font-medium text-slate-500">Total Dicek</p>
              <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                {results.length.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4">
              <p className="text-[11px] font-medium text-emerald-800">Nomor Aktif (WA)</p>
              <p className="mt-1 font-display text-2xl font-bold text-emerald-700 tabular-nums">
                {activeCount.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-2xl border border-rose-200/80 bg-rose-50/70 p-4">
              <p className="text-[11px] font-medium text-rose-800">Tidak Aktif</p>
              <p className="mt-1 font-display text-2xl font-bold text-rose-700 tabular-nums">
                {inactiveCount.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-4">
              <p className="text-[11px] font-medium text-slate-500">Tingkat Aktif</p>
              <p className="mt-1 font-display text-2xl font-bold text-[#0071E3] tabular-nums">
                {activePct}%
              </p>
            </div>
          </div>

          {/* Filter + Export Actions */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-200/75">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/90">
                {(
                  [
                    { id: 'all', label: `Semua (${results.length})` },
                    { id: 'active', label: `Aktif (${activeCount})` },
                    { id: 'inactive', label: `Tidak Aktif (${inactiveCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterStatus(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all tabular-nums cursor-pointer ${
                      filterStatus === tab.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama / nomor..."
                  className="min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={activeCount === 0}
                onClick={handleCopyActiveNumbers}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
              >
                {copiedActive ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                Salin Aktif
              </button>
              <button
                type="button"
                disabled={activeCount === 0}
                onClick={handleSendActiveToGroupCreator}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#0071E3]/30 bg-[#0071E3]/[0.06] text-xs font-semibold text-[#0071E3] hover:bg-[#0071E3]/[0.12] disabled:opacity-45 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                Kirim ke Buat Grup ({activeCount})
              </button>
              <button
                type="button"
                onClick={() =>
                  exportValidatedNumbersToExcel(
                    filteredResults.length > 0 ? filteredResults : results
                  )
                }
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Excel (.xlsx)
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto border-t border-slate-200/75">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200/80 text-xs text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">#</th>
                  <th className="py-2.5 px-3 font-semibold">Nama</th>
                  <th className="py-2.5 px-3 font-semibold">Nomor WA</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                  <th className="py-2.5 px-3 font-semibold">Keterangan</th>
                  <th className="py-2.5 pl-3 font-semibold">Sumber</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60">
                {filteredResults.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-mono text-xs text-slate-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {row.name || <span className="text-slate-400">-</span>}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                      {row.normalizedPhone}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {row.valid ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-xs text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-semibold text-xs text-rose-700">
                          <XCircle className="w-3.5 h-3.5" />
                          Tidak Aktif
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600">{row.note || '-'}</td>
                    <td className="py-2.5 pl-3 text-xs text-slate-500 whitespace-nowrap">
                      {row.source}
                    </td>
                  </tr>
                ))}
                {filteredResults.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                      Tidak ada data nomor yang cocok dengan filter pencarian.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
