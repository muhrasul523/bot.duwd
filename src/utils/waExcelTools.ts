import * as XLSX from 'xlsx';
import type {
  PhoneCandidate,
  ValidatedPhoneResult,
  WapisenderGroupDetail,
} from '../types';

export function normalizePhoneNumberId(raw: string): string {
  const cleaned = String(raw || '').split('@')[0];
  let digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  } else if (digits.startsWith('8') && digits.length >= 9 && digits.length <= 13) {
    digits = '62' + digits;
  }
  if (digits.length < 9 || digits.length > 16) return '';
  return digits;
}

export function deduplicateCandidates(list: PhoneCandidate[]): PhoneCandidate[] {
  const map = new Map<string, PhoneCandidate>();
  for (const item of list) {
    const key = item.normalizedPhone || item.rawPhone.trim();
    if (!key) continue;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, item);
    } else if (!existing.name && item.name) {
      map.set(key, { ...existing, name: item.name, note: existing.note || item.note });
    }
  }
  return Array.from(map.values());
}

/**
 * Mem-parsing input teks bebas / baris per baris:
 * - "081234567890"
 * - "Ustadz Ahmad, 081234567890"
 * - "6281234567890 ; Ustadz Ahmad ; Ketua"
 * - Teks salinan bebas yang memuat beberapa nomor WA
 */
export function parsePhoneEntriesFromText(
  rawText: string,
  sourceLabel = 'Input Manual'
): PhoneCandidate[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const out: PhoneCandidate[] = [];
  let seq = 0;

  for (const line of lines) {
    const parts = line
      .split(/[,\t;|]+/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length >= 2) {
      let foundPhone = '';
      let foundRaw = '';
      const otherParts: string[] = [];
      for (const p of parts) {
        const norm = normalizePhoneNumberId(p);
        if (!foundPhone && norm && p.replace(/\D/g, '').length >= 9) {
          foundPhone = norm;
          foundRaw = p;
        } else {
          otherParts.push(p);
        }
      }
      if (foundPhone) {
        seq += 1;
        out.push({
          id: `txt-${Date.now()}-${seq}`,
          name: otherParts[0] || '',
          rawPhone: foundRaw,
          normalizedPhone: foundPhone,
          note: otherParts.slice(1).join(' · '),
          source: sourceLabel,
        });
        continue;
      }
    }

    // Fallback: ekstrak semua pola nomor telepon dari baris bebas
    const matches = line.match(/(?:\+?62|0|62)[\s.-]*8[0-9\s.-]{7,15}/g);
    if (matches && matches.length > 0) {
      for (const m of matches) {
        const norm = normalizePhoneNumberId(m);
        if (!norm) continue;
        seq += 1;
        const guessName =
          matches.length === 1
            ? line
                .replace(m, '')
                .replace(/^[\s\-–—:,;()]+|[\s\-–—:,;()]+$/g, '')
                .trim()
            : '';
        out.push({
          id: `txt-${Date.now()}-${seq}`,
          name: guessName,
          rawPhone: m.trim(),
          normalizedPhone: norm,
          source: sourceLabel,
        });
      }
    } else {
      const directNorm = normalizePhoneNumberId(line);
      if (directNorm) {
        seq += 1;
        out.push({
          id: `txt-${Date.now()}-${seq}`,
          name: '',
          rawPhone: line,
          normalizedPhone: directNorm,
          source: sourceLabel,
        });
      }
    }
  }

  return deduplicateCandidates(out);
}

export function downloadPhoneTemplateExcel(
  filename = 'Template_Cek_Nomor_WA_DUWD.xlsx'
): void {
  const rows = [
    ['Nama', 'Nomor WA', 'Keterangan'],
    ['Ustadz Ahmad Fauzi', '6281234567890', 'Pengurus Wilayah'],
    ['Bapak Hendra', '085298765432', 'Ketua Daerah'],
    ['Ibu Rahmawati', '+62 811-2233-4455', 'Sekretariat'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 28 }, { wch: 22 }, { wch: 26 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Daftar Nomor WA');
  XLSX.writeFile(wb, filename);
}

export async function importPhoneEntriesFromExcel(
  file: File,
  sourceLabel?: string
): Promise<PhoneCandidate[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('File Excel tidak memiliki sheet yang dapat dibaca.');
  }
  const sheet = wb.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<(string | number | null | undefined)[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
  });

  if (rows.length === 0) {
    throw new Error('Isi file Excel kosong.');
  }

  const headerRow = rows[0].map((h) => String(h || '').toLowerCase().trim());
  const phoneColIdx = headerRow.findIndex((h) =>
    /(wa|whatsapp|hp|handphone|telp|telepon|phone|nomor|no\.?\s*hp|no\.?\s*wa)/i.test(h)
  );
  const nameColIdx = headerRow.findIndex((h) =>
    /(nama|name|peserta|pengurus|anggota|kontak|contact)/i.test(h)
  );
  const noteColIdx = headerRow.findIndex((h) =>
    /(keterangan|catatan|jabatan|wilayah|daerah|note|divisi)/i.test(h)
  );

  const hasHeader = phoneColIdx !== -1 || nameColIdx !== -1;
  const startRow = hasHeader ? 1 : 0;
  const label = sourceLabel || `Excel: ${file.name}`;
  const out: PhoneCandidate[] = [];
  let seq = 0;

  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r] || [];
    let rawPhone = phoneColIdx !== -1 ? String(row[phoneColIdx] || '').trim() : '';
    let norm = normalizePhoneNumberId(rawPhone);

    // Jika kolom nomor belum ketemu, cari sel mana pun di baris tersebut yang berisi nomor WA
    let detectedPhoneCol = phoneColIdx;
    if (!norm) {
      for (let c = 0; c < row.length; c++) {
        const cell = String(row[c] || '').trim();
        const candidateNorm = normalizePhoneNumberId(cell);
        if (candidateNorm) {
          rawPhone = cell;
          norm = candidateNorm;
          detectedPhoneCol = c;
          break;
        }
      }
    }

    if (!norm) continue;

    let nameVal = nameColIdx !== -1 ? String(row[nameColIdx] || '').trim() : '';
    if (!nameVal) {
      for (let c = 0; c < row.length; c++) {
        if (c === detectedPhoneCol) continue;
        const cell = String(row[c] || '').trim();
        if (cell && !/^\d+$/.test(cell)) {
          nameVal = cell;
          break;
        }
      }
    }
    const noteVal = noteColIdx !== -1 ? String(row[noteColIdx] || '').trim() : '';

    seq += 1;
    out.push({
      id: `xls-${Date.now()}-${seq}`,
      name: nameVal,
      rawPhone,
      normalizedPhone: norm,
      note: noteVal,
      source: label,
    });
  }

  const deduped = deduplicateCandidates(out);
  if (deduped.length === 0) {
    throw new Error(
      'Tidak ditemukan nomor WhatsApp valid di dalam file. Gunakan Template Excel agar format kolom sesuai.'
    );
  }
  return deduped;
}

export function exportValidatedNumbersToExcel(
  results: ValidatedPhoneResult[],
  filename = `Hasil_Cek_Nomor_WA_${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  const activeCount = results.filter((r) => r.valid).length;
  const inactiveCount = results.length - activeCount;
  const pct = results.length > 0 ? Math.round((activeCount / results.length) * 100) : 0;

  const summaryRows = [
    ['Ringkasan Cek Keaktifan Nomor WhatsApp — DUWD WA BOT'],
    ['Waktu Ekspor', new Date().toLocaleString('id-ID')],
    ['Total Nomor Dicek', results.length],
    ['Nomor Aktif (Terdaftar WA)', activeCount],
    ['Nomor Tidak Aktif', inactiveCount],
    ['Persentase Aktif', `${pct}%`],
  ];

  const detailHeader = [
    'No',
    'Nama',
    'Nomor Input',
    'Nomor Normalisasi (62)',
    'Status WhatsApp',
    'JID WhatsApp',
    'Keterangan',
    'Sumber Input',
    'Waktu Cek (WITA)',
  ];
  const detailRows = results.map((r, i) => [
    i + 1,
    r.name || '-',
    r.rawPhone,
    r.normalizedPhone,
    r.valid ? 'AKTIF' : 'TIDAK AKTIF',
    r.jid || '-',
    r.note || '-',
    r.source,
    r.checkedAtWita,
  ]);

  const wb = XLSX.utils.book_new();
  const wsDetail = XLSX.utils.aoa_to_sheet([detailHeader, ...detailRows]);
  wsDetail['!cols'] = [
    { wch: 6 },
    { wch: 26 },
    { wch: 18 },
    { wch: 20 },
    { wch: 16 },
    { wch: 28 },
    { wch: 20 },
    { wch: 22 },
    { wch: 22 },
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 36 }, { wch: 24 }];

  XLSX.utils.book_append_sheet(wb, wsDetail, 'Hasil Cek Nomor');
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan');
  XLSX.writeFile(wb, filename);
}

export function exportGroupParticipantsToExcel(
  group: WapisenderGroupDetail,
  filename?: string
): void {
  const safeName = (group.name || 'Grup_WA')
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 40);
  const outFile =
    filename || `Peserta_${safeName}_${new Date().toISOString().slice(0, 10)}.xlsx`;

  const header = [
    'No',
    'Nama (Direktori / Akun WA)',
    'Nomor WA',
    'JID WhatsApp',
    'Peran di Grup',
    'Pesan Tercatat (Webhook)',
    'Aktif Terakhir (WITA)',
  ];
  const rows = group.participants.map((p, i) => [
    i + 1,
    p.name || '-',
    p.phone,
    p.jid,
    p.isSuperAdmin ? 'Super Admin' : p.isAdmin ? 'Admin Grup' : 'Anggota',
    p.messageCount || 0,
    p.lastActiveWita || '-',
  ]);

  const infoSheet = XLSX.utils.aoa_to_sheet([
    ['Informasi Grup WhatsApp'],
    ['Nama Grup', group.name],
    ['ID Grup (JID)', group.jid],
    ['Total Peserta', group.participantsCount],
    ['Owner', group.owner || '-'],
    ['Deskripsi / Topik', group.topic || '-'],
    ['Waktu Ekspor', new Date().toLocaleString('id-ID')],
  ]);
  infoSheet['!cols'] = [{ wch: 22 }, { wch: 52 }];

  const partSheet = XLSX.utils.aoa_to_sheet([header, ...rows]);
  partSheet['!cols'] = [
    { wch: 6 },
    { wch: 28 },
    { wch: 18 },
    { wch: 30 },
    { wch: 16 },
    { wch: 22 },
    { wch: 22 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, partSheet, 'Daftar Peserta');
  XLSX.utils.book_append_sheet(wb, infoSheet, 'Info Grup');
  XLSX.writeFile(wb, outFile);
}

export interface ParsedChatSenderActivity {
  senderLabel: string;
  normalizedPhone: string;
  messageCount: number;
  lastDateLabel: string;
}

export interface ParsedChatExportResult {
  totalMessages: number;
  uniqueSenders: number;
  firstDateLabel: string;
  lastDateLabel: string;
  senders: ParsedChatSenderActivity[];
}

/**
 * Mem-parsing file .txt hasil "Ekspor Chat Tanpa Media" dari WhatsApp (Android & iOS, ID & EN)
 * 100% di sisi browser (tanpa mengunggah isi chat ke server/Spreadsheet).
 */
export function parseWhatsAppChatExportTxt(content: string): ParsedChatExportResult {
  const lines = String(content || '').split(/\r?\n/);
  // Pola Android: "06/12/26 14.05 - Nama/Nomor: pesan" atau "12/06/2026, 14:05 - Nama: pesan"
  const androidRegex =
    /^(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}),?\s+(\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[APap][Mm])?)\s*-\s*([^:]+?):\s(.*)$/;
  // Pola iOS: "[06/12/26, 14.05.12] Nama/Nomor: pesan"
  const iosRegex =
    /^\[(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}),?\s+(\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[APap][Mm])?)\]\s*([^:]+?):\s(.*)$/;

  const map = new Map<string, ParsedChatSenderActivity>();
  let totalMessages = 0;
  let firstDateLabel = '';
  let lastDateLabel = '';

  for (const rawLine of lines) {
    const cleanLine = rawLine.replace(/^[\u200e\u200f\ufeff]+/, '').trim();
    if (!cleanLine) continue;

    const match = cleanLine.match(androidRegex) || cleanLine.match(iosRegex);
    if (!match) continue;

    const dateStr = `${match[1]} ${match[2]}`;
    const sender = match[3].replace(/^[\u200e\u200f]+/, '').trim();
    if (!sender) continue;
    // Abaikan baris sistem WA yang kadang memuat tanda ":"
    if (
      /(end-to-end encrypted|terenkripsi secara end-to-end|mengubah subjek|mengubah ikon|menambahkan|mengeluarkan)/i.test(
        sender
      )
    ) {
      continue;
    }

    totalMessages += 1;
    if (!firstDateLabel) firstDateLabel = dateStr;
    lastDateLabel = dateStr;

    const normPhone = normalizePhoneNumberId(sender);
    const key = normPhone || sender.toLowerCase();
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        senderLabel: sender,
        normalizedPhone: normPhone,
        messageCount: 1,
        lastDateLabel: dateStr,
      });
    } else {
      existing.messageCount += 1;
      existing.lastDateLabel = dateStr;
    }
  }

  const senders = Array.from(map.values()).sort((a, b) => b.messageCount - a.messageCount);
  return {
    totalMessages,
    uniqueSenders: senders.length,
    firstDateLabel,
    lastDateLabel,
    senders,
  };
}

export interface GroupMemberActivityRow {
  rank: number;
  name: string;
  phone: string;
  role: string;
  messageCount: number;
  status: 'Aktif' | 'Pasif (0 Pesan)';
  lastActive: string;
  source: string;
}

export function exportGroupActivityToExcel(
  groupName: string,
  rows: GroupMemberActivityRow[],
  filename?: string
): void {
  const safeName = (groupName || 'Grup_WA')
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 36);
  const outFile =
    filename || `Keaktifan_${safeName}_${new Date().toISOString().slice(0, 10)}.xlsx`;

  const activeMembers = rows.filter((r) => r.messageCount > 0).length;
  const silentMembers = rows.length - activeMembers;

  const header = [
    'Peringkat',
    'Nama / Label',
    'Nomor WA',
    'Peran',
    'Jumlah Pesan',
    'Status Keaktifan',
    'Aktif Terakhir',
    'Sumber Data',
  ];
  const body = rows.map((r) => [
    r.rank,
    r.name || '-',
    r.phone || '-',
    r.role,
    r.messageCount,
    r.status,
    r.lastActive || '-',
    r.source,
  ]);

  const ws = XLSX.utils.aoa_to_sheet([header, ...body]);
  ws['!cols'] = [
    { wch: 10 },
    { wch: 28 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
    { wch: 22 },
    { wch: 22 },
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet([
    ['Analisis Keaktifan Anggota Grup WhatsApp'],
    ['Nama Grup', groupName],
    ['Total Anggota Dianalisis', rows.length],
    ['Anggota Aktif (>= 1 Pesan)', activeMembers],
    ['Anggota Pasif (0 Pesan)', silentMembers],
    ['Waktu Ekspor', new Date().toLocaleString('id-ID')],
  ]);
  wsSummary['!cols'] = [{ wch: 28 }, { wch: 36 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Keaktifan Anggota');
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan');
  XLSX.writeFile(wb, outFile);
}
