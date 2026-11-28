import { useState } from 'react';
import { BookMarked, Loader2, RefreshCw, Send, Trash2 } from 'lucide-react';
import { runBotTestQuery } from '../services/gasApi';
import type { AppTab, ConnectionConfig, DashboardPayload, TestQueryMessage } from '../types';

interface BotTesterTabProps {
  connection: ConnectionConfig;
  dashboard: DashboardPayload | null;
  loading: boolean;
  onRefreshLogs: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string, message?: string) => void;
  onNavigate: (tab: AppTab) => void;
}

const SAMPLE_QUESTIONS = [
  'duwd-tanya Jelaskan makna pembinaan wilayah pada dokumen regulasi dan kaitkan dengan rekomendasi program kegiatan yang tersedia.',
  'duwd-tanya Bagaimana bunyi lengkap Pasal 12 pada dokumen pedoman?',
  'duwd-tanya Apa saja prioritas program kerja daerah tahun berjalan beserta sumber halamannya?',
];

export function BotTesterTab({
  connection,
  dashboard,
  loading,
  onRefreshLogs,
  onNotify,
  onNavigate,
}: BotTesterTabProps) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<TestQueryMessage[]>([]);
  const [sending, setSending] = useState(false);

  const activeDocsCount = dashboard?.summary.activeDocuments ?? 0;
  const triggerKeyword = dashboard?.summary.triggerKeyword || 'duwd-tanya';

  async function handleSend(rawQuestion?: string) {
    const q = (rawQuestion ?? input).trim();
    if (!q) return;

    if (!connection.connected) {
      onNotify(
        'info',
        'Backend belum terhubung',
        'Hubungkan URL Web App Google Apps Script terlebih dahulu pada tab Pengaturan & Deploy.'
      );
      onNavigate('settings');
      return;
    }

    const userMsg: TestQueryMessage = {
      id: 'u-' + Date.now(),
      role: 'user',
      text: q,
      timestampWita: new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!rawQuestion) setInput('');
    setSending(true);

    try {
      const result = await runBotTestQuery(connection.webAppUrl, connection.adminToken, q);
      const botMsg: TestQueryMessage = {
        id: 'b-' + Date.now(),
        role: 'bot',
        text: result.answer,
        citations: result.citations,
        matchedChunks: result.matchedChunks,
        responseMs: result.responseMs,
        timestampWita: result.timestampWita,
      };
      setMessages((prev) => [...prev, botMsg]);
      onRefreshLogs();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Gagal menjalankan simulasi.';
      setMessages((prev) => [
        ...prev,
        {
          id: 'e-' + Date.now(),
          role: 'bot',
          text: errText,
          timestampWita: '',
          isError: true,
        },
      ]);
      onNotify('error', 'Uji tanya gagal', errText);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Uji Simulasi Tanya Bot
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Uji langsung kualitas analisis lintas dokumen, ketepatan bunyi pasal, serta kelengkapan
            sitasi sebelum pengguna bertanya lewat WhatsApp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {connection.connected && (
            <button
              type="button"
              disabled={loading}
              onClick={onRefreshLogs}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/85 text-xs font-semibold text-slate-800 hover:bg-white disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {loading ? 'Memuat...' : 'Perbarui'}
            </button>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/80 text-xs font-medium text-slate-700 hover:bg-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Bersihkan
            </button>
          )}
        </div>
      </div>

      <section className="ios-surface rounded-3xl overflow-hidden flex flex-col min-h-[540px]">
        {/* Subtle Session Metadata Bar */}
        <div className="px-6 py-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-semibold text-slate-900">Simulasi Langsung ke code.gs</span>
            <span aria-hidden="true">·</span>
            <span>
              Pemicu: <strong className="font-mono text-slate-900">{triggerKeyword}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{activeDocsCount} dokumen aktif di indeks</span>
          </div>
          <span className="text-slate-500">Mode ketat anti-halusinasi</span>
        </div>

        {/* Message Thread */}
        <div className="flex-1 p-5 sm:p-6 space-y-5 overflow-y-auto max-h-[520px]">
          {messages.length === 0 ? (
            <div className="py-10 max-w-xl mx-auto text-center space-y-5">
              <div className="space-y-1.5">
                <p className="font-display text-lg font-bold text-slate-900">
                  Mulai Uji Pertanyaan Dokumen DUWD
                </p>
                <p className="text-xs sm:text-sm text-slate-600">
                  Pilih contoh pertanyaan di bawah atau ketik pertanyaan Anda sendiri dengan atau
                  tanpa awalan <span className="font-mono">{triggerKeyword}</span>.
                </p>
              </div>

              <div className="space-y-2 text-left">
                {SAMPLE_QUESTIONS.map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={sending}
                    onClick={() => handleSend(sample)}
                    className="w-full p-3.5 rounded-2xl border border-slate-200/90 bg-white/75 hover:bg-white hover:border-[#0071E3]/40 text-xs sm:text-sm text-slate-700 text-left transition-colors cursor-pointer"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[78%] rounded-2xl px-4 py-3.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-[#0071E3] text-white'
                      : msg.isError
                      ? 'bg-rose-50 text-rose-800 border border-rose-200'
                      : 'bg-slate-100/90 text-slate-900 border border-slate-200/70'
                  }`}
                >
                  {msg.text}

                  {msg.role === 'bot' && msg.citations && msg.citations.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-200/90 space-y-1">
                      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <BookMarked className="w-3.5 h-3.5 text-[#0071E3]" />
                        Sitasi Terdeteksi
                      </p>
                      <ul className="space-y-0.5 text-xs text-slate-600">
                        {msg.citations.map((cit, i) => (
                          <li key={i}>• {cit}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="mt-1.5 px-1 flex items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                  <span>{msg.role === 'user' ? 'Anda' : 'DUWD - WA BOT'}</span>
                  {msg.timestampWita && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{msg.timestampWita}</span>
                    </>
                  )}
                  {msg.responseMs !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{msg.responseMs} ms</span>
                    </>
                  )}
                  {msg.matchedChunks !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{msg.matchedChunks} potongan diperiksa</span>
                    </>
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2.5 text-xs text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-[#0071E3]" />
              <span>Mencari potongan lintas sumber &amp; menyusun jawaban ringkas akurat...</span>
            </div>
          )}
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-4 border-t border-slate-200/80 bg-white/70 flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ketik "${triggerKeyword} ..." untuk menguji jawaban bot`}
            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-2xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
          />
          <button
            type="submit"
            disabled={!input.trim() || sending}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            {sending ? 'Memproses...' : 'Kirim Uji'}
          </button>
        </form>
      </section>
    </div>
  );
}
