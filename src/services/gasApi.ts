import type {
  BotSettings,
  DashboardPayload,
  DocumentRecord,
  DocumentStatus,
  GroupActivityStat,
  WapisenderDeviceInfo,
  WapisenderGroupDetail,
  WapisenderGroupItem,
  WapisenderJoinRequest,
} from '../types';

const STORAGE_URL_KEY = 'duwd_tanya_gas_webapp_url';
const STORAGE_TOKEN_KEY = 'duwd_tanya_gas_admin_token_v1';
const STORAGE_DASHBOARD_CACHE_KEY = 'duwd_tanya_dashboard_cache_v1';
const STORAGE_FAVICON_KEY = 'duwd_tanya_site_favicon';
const STORAGE_CACHED_GROUPS_KEY = 'duwd_cached_groups_v1';

export interface BotErrorDiagnosis {
  code: string;
  title: string;
  cause: string;
  solution: string;
  context: string;
  raw: string;
}

export interface BotHealthCheckReport {
  healthy: boolean;
  checkedAtWita: string;
  botActive: boolean;
  provider: string;
  deviceName: string;
  devicePhone: string;
  deviceStatus: string;
  webhookUrl: string;
  liveEngineOk: boolean;
  liveGroupsCount: number;
  liveError?: string;
  aiReadyKeys: number;
  aiActiveKeys: number;
  issues: string[];
  diagnosis: BotErrorDiagnosis | null;
}

export function loadCachedGroupsLocally(): WapisenderGroupItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_CACHED_GROUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WapisenderGroupItem[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedGroupsLocally(groups: WapisenderGroupItem[]): void {
  try {
    if (Array.isArray(groups) && groups.length > 0) {
      window.localStorage.setItem(STORAGE_CACHED_GROUPS_KEY, JSON.stringify(groups.slice(0, 200)));
    }
  } catch {
    // Abaikan jika storage penuh
  }
}

const DEFAULT_FAVICON_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%230071E3'/%3E%3Ctext x='50%25' y='54%25' dominant-baseline='middle' text-anchor='middle' font-family='sans-serif' font-weight='700' font-size='26' fill='white'%3ED%3C/text%3E%3C/svg%3E";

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

export function loadSavedAdminToken(): string {
  try {
    return window.localStorage.getItem(STORAGE_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function saveAdminToken(token: string): void {
  try {
    const clean = token.trim();
    if (clean) {
      window.localStorage.setItem(STORAGE_TOKEN_KEY, clean);
    } else {
      window.localStorage.removeItem(STORAGE_TOKEN_KEY);
    }
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function clearSavedAdminToken(): void {
  try {
    window.localStorage.removeItem(STORAGE_TOKEN_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

export function loadCachedDashboard(): DashboardPayload | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_DASHBOARD_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardPayload;
    return parsed && parsed.summary ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCachedDashboard(data: DashboardPayload | null): void {
  try {
    if (data) {
      window.localStorage.setItem(STORAGE_DASHBOARD_CACHE_KEY, JSON.stringify(data));
    } else {
      window.localStorage.removeItem(STORAGE_DASHBOARD_CACHE_KEY);
    }
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function isSafeFaviconDataUrl(dataUrl: string): boolean {
  return /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl.trim());
}

export function loadSavedFavicon(): string {
  try {
    const raw = window.localStorage.getItem(STORAGE_FAVICON_KEY) || '';
    return isSafeFaviconDataUrl(raw) ? raw : '';
  } catch {
    return '';
  }
}

export function saveFaviconLocally(dataUrl: string): void {
  try {
    const clean = dataUrl.trim();
    if (clean && isSafeFaviconDataUrl(clean)) {
      window.localStorage.setItem(STORAGE_FAVICON_KEY, clean);
    } else {
      window.localStorage.removeItem(STORAGE_FAVICON_KEY);
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function applyDocumentFavicon(dataUrl?: string): void {
  const clean = (dataUrl || '').trim();
  const href = clean && isSafeFaviconDataUrl(clean) ? clean : DEFAULT_FAVICON_SVG;

  let link = document.getElementById('app-favicon') as HTMLLinkElement | null;
  if (!link) {
    link = document.querySelector("link[rel~='icon']") as HTMLLinkElement | null;
  }
  if (!link) {
    link = document.createElement('link');
    link.id = 'app-favicon';
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.type = href.startsWith('data:image/png') ? 'image/png' : 'image/svg+xml';
  link.href = href;

  let appleIcon = document.querySelector("link[rel='apple-touch-icon']") as HTMLLinkElement | null;
  if (!appleIcon) {
    appleIcon = document.createElement('link');
    appleIcon.rel = 'apple-touch-icon';
    document.head.appendChild(appleIcon);
  }
  appleIcon.href = href;
}

/**
 * Mengonversi berkas logo (PNG/JPG/WEBP/ICO/SVG) ke PNG 128x128 yang ringan & aman
 * agar cocok untuk favicon browser sekaligus muat di sel Google Sheets Settings.
 */
export function rasterizeImageToFaviconPng(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/') && !/\.(ico|png|jpe?g|webp|svg)$/i.test(file.name)) {
      reject(new Error('Format berkas harus berupa gambar (PNG, JPG, WEBP, ICO, atau SVG).'));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Browser tidak mendukung pemrosesan gambar kanvas.'));
          return;
        }
        ctx.clearRect(0, 0, size, size);
        const scale = Math.min(size / img.width, size / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const offsetX = (size - drawW) / 2;
        const offsetY = (size - drawH) / 2;
        ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

        const pngDataUrl = canvas.toDataURL('image/png');
        URL.revokeObjectURL(objectUrl);
        if (pngDataUrl.length > 42000) {
          // Fallback ke ukuran 64x64 jika gambar sangat detail
          const smallCanvas = document.createElement('canvas');
          smallCanvas.width = 64;
          smallCanvas.height = 64;
          const sCtx = smallCanvas.getContext('2d');
          if (sCtx) {
            sCtx.drawImage(canvas, 0, 0, 64, 64);
            resolve(smallCanvas.toDataURL('image/png'));
            return;
          }
        }
        resolve(pngDataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err instanceof Error ? err : new Error('Gagal memproses gambar logo.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Gambar logo tidak dapat dibaca. Coba gunakan berkas PNG atau JPG.'));
    };
    img.src = objectUrl;
  });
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
    originalFileName?: string;
    documentName: string;
    citationTitle: string;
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

export async function linkExternalSource(
  webAppUrl: string,
  adminToken: string,
  params: {
    sourceUrl: string;
    documentName: string;
    citationTitle: string;
    notes?: string;
    uploadedBy?: string;
  }
): Promise<{ record: DocumentRecord; dashboard: DashboardPayload }> {
  const res = await postGasAction<DocumentRecord>(
    webAppUrl,
    adminToken,
    'linkExternalSource',
    params
  );
  const dashboard = res.dashboard || (await fetchDashboard(webAppUrl, adminToken));
  if (!res.data) {
    throw new Error('Gagal menautkan sumber.');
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
  return linkExternalSource(webAppUrl, adminToken, {
    sourceUrl: params.sheetUrlOrId,
    documentName: params.title || 'Google Sheets DUWD',
    citationTitle: params.title || 'Google Sheets DUWD',
    notes: params.notes,
    uploadedBy: params.uploadedBy,
  });
}

export async function updateDocumentRecord(
  webAppUrl: string,
  adminToken: string,
  params: {
    doc_id: string;
    documentName: string;
    citationTitle: string;
    notes?: string;
  }
): Promise<DashboardPayload> {
  const res = await postGasAction(webAppUrl, adminToken, 'updateDocument', params);
  return res.dashboard || fetchDashboard(webAppUrl, adminToken);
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

export async function sendQuotaAlertToAdminGroup(
  webAppUrl: string,
  adminToken: string
): Promise<{ sent: boolean; target: string; detail: string; dashboard?: DashboardPayload }> {
  const res = await postGasAction<{ sent: boolean; target: string; detail: string }>(
    webAppUrl,
    adminToken,
    'sendQuotaAlertNow'
  );
  if (!res.data) {
    throw new Error('Tidak ada respons pengiriman laporan kuota.');
  }
  return { ...res.data, dashboard: res.dashboard };
}

export async function sendTestAdminGroupMessage(
  webAppUrl: string,
  adminToken: string,
  customMessage?: string
): Promise<{ sent: boolean; target: string; detail: string }> {
  const res = await postGasAction<{ sent: boolean; target: string; detail: string }>(
    webAppUrl,
    adminToken,
    'testAdminGroupMessage',
    { message: customMessage || '' }
  );
  if (!res.data) {
    throw new Error('Tidak ada respons tes pengiriman WhatsApp.');
  }
  return res.data;
}

export async function addGeminiApiKey(
  webAppUrl: string,
  adminToken: string,
  params: { label: string; apiKey: string; notes?: string }
): Promise<DashboardPayload> {
  const res = await postGasAction(webAppUrl, adminToken, 'addApiKey', params);
  return res.dashboard || fetchDashboard(webAppUrl, adminToken);
}

export async function toggleGeminiApiKey(
  webAppUrl: string,
  adminToken: string,
  keyId: string,
  status: 'ACTIVE' | 'INACTIVE'
): Promise<DashboardPayload> {
  const res = await postGasAction(webAppUrl, adminToken, 'toggleApiKeyStatus', {
    key_id: keyId,
    status,
  });
  return res.dashboard || fetchDashboard(webAppUrl, adminToken);
}

export async function reorderGeminiApiKey(
  webAppUrl: string,
  adminToken: string,
  keyId: string,
  direction: 'up' | 'down'
): Promise<DashboardPayload> {
  const res = await postGasAction(webAppUrl, adminToken, 'reorderApiKey', {
    key_id: keyId,
    direction,
  });
  return res.dashboard || fetchDashboard(webAppUrl, adminToken);
}

export async function resetGeminiApiKeyStatus(
  webAppUrl: string,
  adminToken: string,
  keyId: string
): Promise<DashboardPayload> {
  const res = await postGasAction(webAppUrl, adminToken, 'resetApiKeyCooldown', {
    key_id: keyId,
  });
  return res.dashboard || fetchDashboard(webAppUrl, adminToken);
}

export async function deleteGeminiApiKey(
  webAppUrl: string,
  adminToken: string,
  keyId: string
): Promise<DashboardPayload> {
  const res = await postGasAction(webAppUrl, adminToken, 'deleteApiKey', {
    key_id: keyId,
  });
  return res.dashboard || fetchDashboard(webAppUrl, adminToken);
}

export async function saveGatewayApiSecret(
  webAppUrl: string,
  adminToken: string,
  provider: 'wapisender' | 'rechat',
  apiKey: string
): Promise<{
  provider: 'wapisender' | 'rechat';
  saved: boolean;
  masked: string;
  dashboard: DashboardPayload;
}> {
  const res = await postGasAction<{
    provider: 'wapisender' | 'rechat';
    saved: boolean;
    masked: string;
  }>(webAppUrl, adminToken, 'saveGatewaySecret', { provider, apiKey });
  const dashboard = res.dashboard || (await fetchDashboard(webAppUrl, adminToken));
  if (!res.data) {
    throw new Error('Gagal menyimpan API Key gateway ke server.');
  }
  return { ...res.data, dashboard };
}

export async function fetchWapisenderGroups(
  webAppUrl: string,
  adminToken: string,
  opts?: { deviceKey?: string; baseUrl?: string }
): Promise<{
  groups: WapisenderGroupItem[];
  total: number;
  fromCache?: boolean;
  cachedAtWita?: string;
  liveError?: string;
  diagnosis?: BotErrorDiagnosis | null;
}> {
  const res = await postGasAction<{
    groups: WapisenderGroupItem[];
    total: number;
    fromCache?: boolean;
    cachedAtWita?: string;
    liveError?: string;
    diagnosis?: BotErrorDiagnosis | null;
  }>(webAppUrl, adminToken, 'fetchWapisenderGroups', opts || {});
  if (!res.data) {
    throw new Error('Daftar grup Wapisender tidak dikembalikan oleh server.');
  }
  if (res.data.groups && res.data.groups.length > 0) {
    saveCachedGroupsLocally(res.data.groups);
  }
  return res.data;
}

export async function fetchWapisenderDeviceInfo(
  webAppUrl: string,
  adminToken: string,
  opts?: { deviceKey?: string; baseUrl?: string }
): Promise<WapisenderDeviceInfo> {
  const res = await postGasAction<WapisenderDeviceInfo>(
    webAppUrl,
    adminToken,
    'getWapisenderDeviceInfo',
    opts || {}
  );
  if (!res.data) {
    throw new Error('Status perangkat Wapisender tidak dikembalikan oleh server.');
  }
  return res.data;
}

export async function reconnectWapisenderDevice(
  webAppUrl: string,
  adminToken: string,
  opts?: { deviceKey?: string; baseUrl?: string }
): Promise<{
  reconnected: boolean;
  attempts: { path: string; ok: boolean; httpCode: number; error: string }[];
  health: BotHealthCheckReport;
}> {
  const res = await postGasAction<{
    reconnected: boolean;
    attempts: { path: string; ok: boolean; httpCode: number; error: string }[];
    health: BotHealthCheckReport;
  }>(webAppUrl, adminToken, 'reconnectWapisenderDevice', opts || {});
  if (!res.data) {
    throw new Error('Respons pemulihan koneksi Wapisender kosong.');
  }
  return res.data;
}

export async function runBotHealthCheck(
  webAppUrl: string,
  adminToken: string,
  notifyOnError = false
): Promise<BotHealthCheckReport> {
  const res = await postGasAction<BotHealthCheckReport>(
    webAppUrl,
    adminToken,
    'runBotHealthCheck',
    { notifyOnError }
  );
  if (!res.data) {
    throw new Error('Laporan pemeriksaan kesehatan bot kosong.');
  }
  return res.data;
}

export async function installHealthWatchdog(
  webAppUrl: string,
  adminToken: string
): Promise<{
  installed: boolean;
  intervalMinutes: number;
  replacedOldTriggers: number;
  installedAtWita: string;
}> {
  const res = await postGasAction<{
    installed: boolean;
    intervalMinutes: number;
    replacedOldTriggers: number;
    installedAtWita: string;
  }>(webAppUrl, adminToken, 'installHealthWatchdog');
  if (!res.data) {
    throw new Error('Gagal memasang pengawas kesehatan bot otomatis.');
  }
  return res.data;
}

export async function clearBotAnswerCache(
  webAppUrl: string,
  adminToken: string
): Promise<{ cleared: boolean; version: string }> {
  const res = await postGasAction<{ cleared: boolean; version: string }>(
    webAppUrl,
    adminToken,
    'clearAnswerCache'
  );
  if (!res.data) {
    throw new Error('Gagal membersihkan cache jawaban.');
  }
  return res.data;
}

export async function validateWapisenderNumbersBatch(
  webAppUrl: string,
  adminToken: string,
  phones: string[]
): Promise<{ results: { phone: string; valid: boolean; jid: string }[]; total: number }> {
  const res = await postGasAction<{
    results: { phone: string; valid: boolean; jid: string }[];
    total: number;
  }>(webAppUrl, adminToken, 'validateWapisenderNumbers', { phones });
  if (!res.data) {
    throw new Error('Server tidak mengembalikan hasil validasi nomor.');
  }
  return res.data;
}

export async function fetchWapisenderGroupDetail(
  webAppUrl: string,
  adminToken: string,
  groupJid: string
): Promise<WapisenderGroupDetail> {
  const res = await postGasAction<WapisenderGroupDetail>(
    webAppUrl,
    adminToken,
    'getWapisenderGroupInfo',
    { groupJid }
  );
  if (!res.data) {
    throw new Error('Detail peserta grup tidak dikembalikan oleh server.');
  }
  return res.data;
}

export async function createWapisenderGroup(
  webAppUrl: string,
  adminToken: string,
  name: string,
  participants: string[]
): Promise<{ jid: string; name: string; message: string }> {
  const res = await postGasAction<{ jid: string; name: string; message: string }>(
    webAppUrl,
    adminToken,
    'createWapisenderGroup',
    { name, participants }
  );
  if (!res.data) {
    throw new Error('Pembuatan grup baru gagal diproses oleh server.');
  }
  return res.data;
}

export async function updateWapisenderGroupParticipants(
  webAppUrl: string,
  adminToken: string,
  groupJid: string,
  participantAction: 'add' | 'remove' | 'promote' | 'demote',
  participants: string[]
): Promise<{ ok: boolean; action: string; count: number; message: string }> {
  const res = await postGasAction<{
    ok: boolean;
    action: string;
    count: number;
    message: string;
  }>(webAppUrl, adminToken, 'updateWapisenderGroupParticipants', {
    groupJid,
    participantAction,
    participants,
  });
  if (!res.data) {
    throw new Error('Pembaruan peserta grup gagal diproses.');
  }
  return res.data;
}

export async function fetchWapisenderGroupJoinRequests(
  webAppUrl: string,
  adminToken: string,
  groupJid: string
): Promise<{ requests: WapisenderJoinRequest[]; total: number }> {
  const res = await postGasAction<{ requests: WapisenderJoinRequest[]; total: number }>(
    webAppUrl,
    adminToken,
    'getWapisenderGroupJoinRequests',
    { groupJid }
  );
  if (!res.data) {
    throw new Error('Daftar permintaan gabung tidak dikembalikan.');
  }
  return res.data;
}

export async function updateWapisenderGroupJoinRequests(
  webAppUrl: string,
  adminToken: string,
  groupJid: string,
  requestAction: 'approve' | 'reject',
  participants: string[]
): Promise<{ ok: boolean; action: string; count: number; message: string }> {
  const res = await postGasAction<{
    ok: boolean;
    action: string;
    count: number;
    message: string;
  }>(webAppUrl, adminToken, 'updateWapisenderGroupJoinRequests', {
    groupJid,
    requestAction,
    participants,
  });
  if (!res.data) {
    throw new Error('Pemrosesan join request gagal.');
  }
  return res.data;
}

export async function sendWapisenderInviteMessage(
  webAppUrl: string,
  adminToken: string,
  phone: string,
  message: string
): Promise<{ sent: boolean; phone: string }> {
  const res = await postGasAction<{ sent: boolean; phone: string }>(
    webAppUrl,
    adminToken,
    'sendWapisenderInviteMessage',
    { phone, message }
  );
  if (!res.data) {
    throw new Error('Gagal mengirim pesan undangan grup.');
  }
  return res.data;
}

export async function fetchGroupActivityStats(
  webAppUrl: string,
  adminToken: string,
  groupJid: string
): Promise<{ items: GroupActivityStat[]; totalTracked: number }> {
  const res = await postGasAction<{ items: GroupActivityStat[]; totalTracked: number }>(
    webAppUrl,
    adminToken,
    'getGroupActivityStats',
    { groupJid }
  );
  if (!res.data) {
    throw new Error('Data aktivitas grup tidak dikembalikan.');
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
