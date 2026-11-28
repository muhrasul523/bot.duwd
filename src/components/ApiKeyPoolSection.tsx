import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  Power,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  addGeminiApiKey,
  deleteGeminiApiKey,
  reorderGeminiApiKey,
  resetGeminiApiKeyStatus,
  saveBotSettings,
  toggleGeminiApiKey,
} from '../services/gasApi';
import type { ApiKeyRecord, BotSettings, ConnectionConfig, DashboardPayload } from '../types';

interface ApiKeyPoolSectionProps {
  connection: ConnectionConfig;
  dashboard: DashboardPayload | null;
  form: BotSettings;
  onFormChange: (next: BotSettings) => void;
  onDashboardUpdate: (data: DashboardPayload) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

function getOrdinalBadge(priority: number): string {
  if (priority === 1) return '#1 · Utama';
  if (priority === 2) return '#2 · Kedua';
  if (priority === 3) return '#3 · Ketiga';
  return `#${priority}`;
}

export function ApiKeyPoolSection({
  connection,
  dashboard,
  form,
  onFormChange,
  onDashboardUpdate,
  onNotify,
}: ApiKeyPoolSectionProps) {
  const [labelInput, setLabelInput] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [showKeyInput, setShowKeyInput] = useState(false);

  const [adding, setAdding] = useState(false);
  const [savingModels, setSavingModels] = useState(false);
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const apiKeys = dashboard?.apiKeys ?? [];
  const pool = dashboard?.apiKeyPool;
  const managedKeysCount = apiKeys.filter((k) => !k.is_env_fallback).length;

  async function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal terlebih dahulu pada tab Koneksi & Tampilan');
      return;
    }
    const cleanKey = keyInput.trim();
    if (cleanKey.length < 20) {
      onNotify(
        'error',
        'Format API Key terlalu pendek',
        'Salin kunci lengkap dari Google AI Studio (AIza... atau AQ....) tanpa spasi.'
      );
      return;
    }

    setAdding(true);
    try {
      const updated = await addGeminiApiKey(connection.webAppUrl, connection.adminToken, {
        label: labelInput.trim(),
        apiKey: cleanKey,
        notes: notesInput.trim(),
      });
      onDashboardUpdate(updated);
      setLabelInput('');
      setKeyInput('');
      setNotesInput('');
      setShowKeyInput(false);
      onNotify(
        'success',
        'API Key ditambahkan ke Pool',
        'Kunci rahasia disimpan aman di server dan siap dipakai rotasi otomatis.'
      );
    } catch (err) {
      onNotify('error', 'Gagal menambahkan API Key', err instanceof Error ? err.message : '');
    } finally {
      setAdding(false);
    }
  }

  async function handleSaveModelOptions(e: React.FormEvent) {
    e.preventDefault();
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal terlebih dahulu');
      return;
    }
    setSavingModels(true);
    try {
      const updated = await saveBotSettings(connection.webAppUrl, connection.adminToken, {
        gemini_model: form.gemini_model,
        gemini_fallback_model: form.gemini_fallback_model || '',
      });
      onDashboardUpdate(updated);
      onNotify('success', 'Pengaturan model utama & cadangan disimpan');
    } catch (err) {
      onNotify('error', 'Gagal menyimpan pilihan model', err instanceof Error ? err.message : '');
    } finally {
      setSavingModels(false);
    }
  }

  async function handleToggle(key: ApiKeyRecord) {
    setBusyKeyId(key.key_id);
    try {
      const nextStatus = key.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      const updated = await toggleGeminiApiKey(
        connection.webAppUrl,
        connection.adminToken,
        key.key_id,
        nextStatus
      );
      onDashboardUpdate(updated);
      onNotify(
        'success',
        nextStatus === 'ACTIVE' ? 'API Key diaktifkan' : 'API Key dinonaktifkan',
        `${key.label} (${key.key_masked})`
      );
    } catch (err) {
      onNotify('error', 'Gagal mengubah status API Key', err instanceof Error ? err.message : '');
    } finally {
      setBusyKeyId(null);
    }
  }

  async function handleReorder(key: ApiKeyRecord, direction: 'up' | 'down') {
    setBusyKeyId(key.key_id);
    try {
      const updated = await reorderGeminiApiKey(
        connection.webAppUrl,
        connection.adminToken,
        key.key_id,
        direction
      );
      onDashboardUpdate(updated);
    } catch (err) {
      onNotify('error', 'Gagal mengubah urutan prioritas', err instanceof Error ? err.message : '');
    } finally {
      setBusyKeyId(null);
    }
  }

  async function handleResetCooldown(keyId: string) {
    setBusyKeyId(keyId);
    try {
      const updated = await resetGeminiApiKeyStatus(
        connection.webAppUrl,
        connection.adminToken,
        keyId
      );
      onDashboardUpdate(updated);
      onNotify(
        'success',
        keyId === '__ALL__' ? 'Seluruh status limit direset ke Ready' : 'Status API Key direset ke Ready'
      );
    } catch (err) {
      onNotify('error', 'Gagal mereset status limit', err instanceof Error ? err.message : '');
    } finally {
      setBusyKeyId(null);
    }
  }

  async function handleDelete(key: ApiKeyRecord) {
    setBusyKeyId(key.key_id);
    try {
      const updated = await deleteGeminiApiKey(
        connection.webAppUrl,
        connection.adminToken,
        key.key_id
      );
      onDashboardUpdate(updated);
      setConfirmDeleteId(null);
      onNotify('success', 'API Key dihapus dari Pool', `${key.label} (${key.key_masked})`);
    } catch (err) {
      onNotify('error', 'Gagal menghapus API Key', err instanceof Error ? err.message : '');
    } finally {
      setBusyKeyId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Pool Status Summary Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="ios-surface rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">API Key Sedang Dipakai</p>
          <p className="font-display text-base sm:text-lg font-bold text-slate-900 break-words">
            {pool?.currentActiveKeyLabel || 'Belum ada kunci aktif'}
          </p>
          <p className="font-mono text-xs text-slate-500">
            {pool?.currentActiveKeyMasked || '—'}
            {pool?.currentActiveModel ? ` · ${pool.currentActiveModel}` : ''}
          </p>
        </div>

        <div className="ios-surface rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Total API Key Siap Pakai (Ready)</p>
          <p className="font-display text-2xl sm:text-3xl font-bold text-emerald-700 tabular-nums">
            {pool ? pool.readyKeys : '—'}
            {pool && (
              <span className="text-sm font-medium text-slate-500 ml-1.5">
                / {pool.activeKeys} kunci aktif
              </span>
            )}
          </p>
          <p className="text-xs text-slate-500">
            Otomatis berpindah ke prioritas berikutnya bila terkena limit 429.
          </p>
        </div>

        <div className="ios-surface rounded-2xl p-5 flex flex-col justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-slate-500">Status Jeda &amp; Total Pool</p>
            <p className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {pool ? pool.totalKeys : '—'}
              <span className="text-sm font-medium text-slate-500 ml-1.5">kunci terdaftar</span>
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {pool
                ? `${pool.cooldownKeys} jeda limit · ${pool.invalidKeys} tidak valid · ${pool.inactiveKeys} nonaktif`
                : 'Mendukung 10–20+ API Key cadangan'}
            </p>
          </div>
          {connection.connected && pool && (pool.cooldownKeys > 0 || pool.invalidKeys > 0) && (
            <button
              type="button"
              disabled={busyKeyId === '__ALL__'}
              onClick={() => handleResetCooldown('__ALL__')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 self-start cursor-pointer"
            >
              {busyKeyId === '__ALL__' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              Reset Semua Status Limit
            </button>
          )}
        </div>
      </section>

      {/* Add New API Key + Model Primary/Fallback Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Form Tambah API Key */}
        <form
          onSubmit={handleAddSubmit}
          autoComplete="off"
          className="lg:col-span-7 ios-surface rounded-3xl p-6 sm:p-7 flex flex-col justify-between space-y-5"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Tambah Gemini API Key ke Pool
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tempel API Key baru dari Google AI Studio (bisa menambah 10–20+ kunci dari project
                  berbeda tanpa mengedit kode). Kunci asli disimpan aman di server dan hanya
                  ditampilkan tersamarkan di layar.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nama / Label Proyek
                </label>
                <input
                  type="text"
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                  placeholder={`Contoh: Project ${managedKeysCount + 1} - Akun DUWD`}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Catatan (Opsional)
                </label>
                <input
                  type="text"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Contoh: Gmail Tim Wilayah 2"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Gemini API Key (dari Google AI Studio)
              </label>
              <div className="relative">
                <input
                  type={showKeyInput ? 'text' : 'password'}
                  required
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder="AIzaSy... atau AQ.Ab8..."
                  className="w-full min-h-[44px] pl-3.5 pr-11 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
                <button
                  type="button"
                  onClick={() => setShowKeyInput((v) => !v)}
                  aria-label={showKeyInput ? 'Sembunyikan kunci' : 'Tampilkan kunci'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 min-w-[34px] min-h-[34px] flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showKeyInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              Disimpan terpisah di Script Properties server
            </span>
            <button
              type="submit"
              disabled={!connection.connected || !keyInput.trim() || adding}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {adding ? 'Menambahkan...' : 'Tambah ke Pool'}
            </button>
          </div>
        </form>

        {/* Pengaturan Model Utama & Cadangan */}
        <form
          onSubmit={handleSaveModelOptions}
          className="lg:col-span-5 ios-surface rounded-3xl p-6 sm:p-7 flex flex-col justify-between space-y-5"
        >
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Model Utama &amp; Cadangan
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Jika model utama tidak tersedia pada suatu kunci, bot otomatis mencoba model
                cadangan sebelum berpindah ke API Key berikutnya.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Model AI Utama
              </label>
              <select
                value={form.gemini_model}
                onChange={(e) => onFormChange({ ...form, gemini_model: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              >
                <option value="gemini-2.5-flash">gemini-2.5-flash (Stabil · Free Tier)</option>
                <option value="gemini-3-flash-preview">
                  gemini-3-flash-preview (Cepat · Free Tier)
                </option>
                <option value="gemini-2.5-flash-lite">
                  gemini-2.5-flash-lite (Hemat · Kuota Besar)
                </option>
                <option value="gemini-3.1-pro-preview">
                  gemini-3.1-pro-preview (Khusus Billing)
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Model Cadangan (Fallback)
              </label>
              <select
                value={form.gemini_fallback_model || ''}
                onChange={(e) => onFormChange({ ...form, gemini_fallback_model: e.target.value })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
              >
                <option value="">Otomatis (Rantai Seri Flash)</option>
                <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite (Hemat Kuota)</option>
                <option value="gemini-2.5-flash">gemini-2.5-flash (Stabil)</option>
                <option value="gemini-3-flash-preview">gemini-3-flash-preview (Cepat)</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={!connection.connected || savingModels}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {savingModels ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {savingModels ? 'Menyimpan...' : 'Simpan Pilihan Model'}
          </button>
        </form>
      </div>

      {/* Daftar Pool API Key */}
      <section className="ios-surface rounded-3xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Daftar Urutan Prioritas API Key ({apiKeys.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Bot selalu memakai kunci aktif berstatus Ready dari urutan teratas (#1), lalu
              otomatis berpindah ke #2, #3, dst. bila kuota habis atau terkena HTTP 429.
            </p>
          </div>
        </div>

        {!connection.connected ? (
          <div className="py-10 text-center text-xs text-slate-500 border-t border-slate-200/75">
            Hubungkan portal pada sub-tab <strong>Koneksi &amp; Tampilan</strong> untuk melihat dan
            mengelola daftar API Key.
          </div>
        ) : apiKeys.length === 0 ? (
          <div className="py-10 text-center space-y-1.5 border-t border-slate-200/75">
            <KeyRound className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">Belum ada API Key di Pool</p>
            <p className="text-xs text-slate-500">
              Tambahkan API Key pertama Anda melalui formulir di atas agar rotasi otomatis aktif.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/75 border-t border-slate-200/75">
            {apiKeys.map((item, idx) => {
              const isBusy = busyKeyId === item.key_id;
              const isEnv = Boolean(item.is_env_fallback);
              const isConfirming = confirmDeleteId === item.key_id;

              const statusColor =
                item.status === 'INACTIVE'
                  ? 'text-slate-500'
                  : item.health_state === 'READY'
                  ? 'text-emerald-700'
                  : item.health_state === 'COOLDOWN'
                  ? 'text-amber-700'
                  : 'text-rose-700';

              const statusText =
                item.status === 'INACTIVE'
                  ? 'Nonaktif'
                  : item.health_state === 'READY'
                  ? 'Siap Pakai (Ready)'
                  : item.health_state === 'COOLDOWN'
                  ? `Limit Sementara${item.cooldown_until_wita ? ` s.d. ${item.cooldown_until_wita}` : ''}`
                  : 'Tidak Valid / Periksa Kunci';

              return (
                <div
                  key={item.key_id}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="font-mono text-xs font-bold text-[#0071E3]">
                        {getOrdinalBadge(item.priority)}
                      </span>
                      <span className="text-sm font-semibold text-slate-900 break-words">
                        {item.label}
                      </span>
                      {item.is_currently_active && item.status === 'ACTIVE' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Sedang Dipakai
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                      <span className="font-mono text-slate-700">{item.key_masked}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                      {!isEnv && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Hari ini: {item.usage_today} req</span>
                          <span aria-hidden="true">·</span>
                          <span>Total: {item.total_requests} req</span>
                          {item.total_429 > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-700">Limit 429: {item.total_429}×</span>
                            </>
                          )}
                        </>
                      )}
                      {item.last_used_wita && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">Terakhir: {item.last_used_wita}</span>
                        </>
                      )}
                    </div>

                    {item.notes && <p className="text-xs text-slate-600">{item.notes}</p>}
                    {item.last_error && (
                      <p className="text-[11px] font-mono text-rose-700 break-words">
                        Catatan terakhir: {item.last_error}
                      </p>
                    )}
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!isEnv && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy || idx === 0}
                          onClick={() => handleReorder(item, 'up')}
                          aria-label="Naikkan prioritas"
                          title="Naikkan prioritas"
                          className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || idx >= managedKeysCount - 1}
                          onClick={() => handleReorder(item, 'down')}
                          aria-label="Turunkan prioritas"
                          title="Turunkan prioritas"
                          className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}

                    {(item.health_state === 'COOLDOWN' || item.health_state === 'INVALID') && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleResetCooldown(item.key_id)}
                        className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        Reset Limit
                      </button>
                    )}

                    {!isEnv && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggle(item)}
                          className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                          ) : (
                            <Power className="w-3.5 h-3.5" />
                          )}
                          {item.status === 'ACTIVE' ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>

                        {!isConfirming ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(item.key_id)}
                            className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 rounded-xl border border-rose-200 bg-white text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(item)}
                              className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              Ya, Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
