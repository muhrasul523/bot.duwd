import type { BotSettings, DashboardPayload, DocumentRecord, DocumentStatus } from '../types';

const STORAGE_URL_KEY = 'duwd_tanya_gas_webapp_url';

export function loadSavedWebAppUrl(): string {
  try {
    return window.localStorage.getItem(STORAGE_URL_KEY) || '';
  } catch {
    return '';
  }
}

export function saveWebAppUrl(url: string): void {
  try {
    const clean = url.trim();
    if (clean) {
      window.localStorage.setItem(STORAGE_URL_KEY, clean);
    } else {
      window.localStorage.removeItem(STORAGE_URL_KEY);
    }
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function extractDriveIdFromInput(raw: string): string {
  const str = raw.trim();
  if (!str) return '';
  const folderMatch = str.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];
  const docMatch = str.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (docMatch) return docMatch[1];
  const idParam = str.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParam) return idParam[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(str)) return str;
  return '';
}

export function isValidGasWebAppUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'script.google.com' || parsed.hostname === 'script.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

interface GasEnvelope<T> {
  ok: boolean;
  data?: T;
  dashboard?: DashboardPayload;
  error?: string;
}

/**
 * Menggunakan Content-Type text/plain agar request lintas-domain dari GitHub Pages
 * ke Google Apps Script Web App tidak terblokir preflight CORS OPTIONS.
 */
async function postGasAction<T>(
  webAppUrl: string,
  adminToken: string,
  action: string,
  extraPayload: Record<string, unknown> = {}
): Promise<GasEnvelope<T>> {
  const cleanUrl = webAppUrl.trim();
  if (!isValidGasWebAppUrl(cleanUrl)) {
    throw new Error(
      'URL Web App Google Apps Script tidak valid. Pastikan diawali https://script.google.com/macros/s/.../exec'
    );
  }
  if (!adminToken.trim()) {
    throw new Error('Token Admin wajib diisi untuk mengakses backend Google Apps Script.');
  }

  const response = await fetch(cleanUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      action,
      adminToken: adminToken.trim(),
      ...extraPayload,
    }),
  });

  const text = await response.text();
  let parsed: GasEnvelope<T>;
  try {
    parsed = JSON.parse(text) as GasEnvelope<T>;
  } catch {
    throw new Error(
      'Respons dari Google Apps Script bukan JSON valid. Pastikan Web App di-deploy dengan akses "Anyone" dan URL berakhiran /exec.'
    );
  }

  if (!parsed.ok) {
    throw new Error(parsed.error || 'Permintaan ke Google Apps Script gagal diproses.');
  }

  return parsed;
}

export async function fetchDashboard(
  webAppUrl: string,
  adminToken: string
): Promise<DashboardPayload> {
  const res = await postGasAction<DashboardPayload>(webAppUrl, adminToken, 'getDashboard');
  if (!res.data) {
    throw new Error('Data dashboard kosong dari backend.');
  }
  return res.data;
}

export async function initSpreadsheetStructure(
  webAppUrl: string,
  adminToken: string
): Promise<{ spreadsheetName: string; spreadsheetUrl: string; sheets: string[] }> {
  const res = await postGasAction<{
    spreadsheetName: string;
    spreadsheetUrl: string;
    sheets: string[];
  }>(webAppUrl, adminToken, 'initSheets');
  if (!res.data) {
    throw new Error('Gagal menginisialisasi struktur Google Sheets.');
  }
  return res.data;
}

export async function saveBotSettings(
  webAppUrl: string,
  adminToken: string,
  settings: Partial<BotSettings>
): Promise<DashboardPayload> {
  const res = await postGasAction<BotSettings>(webAppUrl, adminToken, 'saveSettings', {
    settings,
  });
  if (!res.dashboard) {
    return fetchDashboard(webAppUrl, adminToken);
  }
  return res.dashboard;
}

export function readFileAsBase64WithProgress(
  file: File,
  onProgress: (percent: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (evt) => {
      if (evt.lengthComputable) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx !== -1 ? result.slice(commaIdx + 1) : result;
      onProgress(100);
      resolve(base64);
    };
    reader.onerror = () => {
      reject(new Error('Gagal membaca berkas dari perangkat Anda.'));
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadDocumentToGas(
  webAppUrl: string,
  adminToken: string,
  params: {
    fileName: string;
    mimeType: string;
    base64Data: string;
    folderId?: string;
    notes?: string;
    uploadedBy?: string;
  }
): Promise<{ record: DocumentRecord; dashboard: DashboardPayload }> {
  const res = await postGasAction<DocumentRecord>(webAppUrl, adminToken, 'uploadDocument', params);
  const dashboard = res.dashboard || (await fetchDashboard(webAppUrl, adminToken));
  if (!res.data) {
    throw new Error('Dokumen diunggah tetapi metadata tidak dikembalikan.');
  }
  return { record: res.data, dashboard };
}

export async function linkExternalGoogleSheet(
  webAppUrl: string,
  adminToken: string,
  params: {
    sheetUrlOrId: string;
    title?: string;
    notes?: string;
    uploadedBy?: string;
  }
): Promise<{ record: DocumentRecord; dashboard: DashboardPayload }> {
  const res = await postGasAction<DocumentRecord>(webAppUrl, adminToken, 'linkGoogleSheet', params);
  const dashboard = res.dashboard || (await fetchDashboard(webAppUrl, adminToken));
  if (!res.data) {
    throw new Error('Gagal menautkan Google Sheets.');
  }
  return { record: res.data, dashboard };
}

export async function syncExternalGoogleSheet(
  webAppUrl: string,
  adminToken: string,
  docId: string
): Promise<DashboardPayload> {
  const res = await postGasAction(webAppUrl, adminToken, 'syncGoogleSheet', { doc_id: docId });
  return res.dashboard || fetchDashboard(webAppUrl, adminToken);
}

export async function toggleDocumentActiveStatus(
  webAppUrl: string,
  adminToken: string,
  docId: string,
  status: DocumentStatus
): Promise<DashboardPayload> {
  const res = await postGasAction(webAppUrl, adminToken, 'toggleDocumentStatus', {
    doc_id: docId,
    status,
  });
  return res.dashboard || fetchDashboard(webAppUrl, adminToken);
}

export async function deleteDocumentRecord(
  webAppUrl: string,
  adminToken: string,
  docId: string,
  trashDriveFile: boolean
): Promise<DashboardPayload> {
  const res = await postGasAction(webAppUrl, adminToken, 'deleteDocument', {
    doc_id: docId,
    trashDriveFile,
  });
  return res.dashboard || fetchDashboard(webAppUrl, adminToken);
}

export async function resetRateLimitEntry(
  webAppUrl: string,
  adminToken: string,
  actorKey: string
): Promise<DashboardPayload> {
  const res = await postGasAction(webAppUrl, adminToken, 'resetRateLimit', {
    actor_key: actorKey,
  });
  return res.dashboard || fetchDashboard(webAppUrl, adminToken);
}

export async function runBotTestQuery(
  webAppUrl: string,
  adminToken: string,
  question: string
): Promise<{
  answer: string;
  citations: string[];
  matchedChunks: number;
  status: string;
  responseMs: number;
  timestampWita: string;
}> {
  const res = await postGasAction<{
    answer: string;
    citations: string[];
    matchedChunks: number;
    status: string;
    responseMs: number;
    timestampWita: string;
  }>(webAppUrl, adminToken, 'testQuery', { question });
  if (!res.data) {
    throw new Error('Bot tidak mengembalikan respons uji.');
  }
  return res.data;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => {
    const s = String(val ?? '');
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
