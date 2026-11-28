export type AppTab = 'overview' | 'documents' | 'tester' | 'logs' | 'settings';

export type DocumentStatus = 'ACTIVE' | 'INACTIVE';

export interface DocumentRecord {
  doc_id: string;
  file_name: string;
  file_type: string;
  source_mode: 'drive_upload' | 'google_sheet_link';
  drive_file_id: string;
  drive_url: string;
  folder_id: string;
  status: DocumentStatus;
  total_chunks: number;
  uploaded_by: string;
  uploaded_at_wita: string;
  notes: string;
}

export interface ChatLogRecord {
  log_id: string;
  timestamp_wita: string;
  chat_type: 'group' | 'private' | 'web_test';
  sender_id: string;
  sender_name: string;
  group_id: string;
  group_name: string;
  question: string;
  answer: string;
  citations: string;
  status: 'SENT' | 'RATE_LIMITED' | 'NOT_FOUND' | 'ERROR' | 'TEST_OK';
  response_ms: number;
  error_detail: string;
}

export interface RateLimitRecord {
  actor_key: string;
  chat_type: string;
  window_start_ms: number;
  request_count: number;
  last_request_ms: number;
  last_request_wita: string;
  blocked_count: number;
}

export interface BotSettings {
  trigger_keyword: string;
  drive_folder_id: string;
  drive_folder_url: string;
  gemini_model: string;
  rate_limit_max_requests: string;
  rate_limit_window_minutes: string;
  rate_limit_cooldown_seconds: string;
  rate_limit_message: string;
  not_found_message: string;
  max_context_chunks: string;
  bot_active: string;
  mipos_send_endpoint: string;
  mipos_device_id: string;
  system_instruction_extra: string;
  site_favicon_data?: string;
}

export interface DashboardSummary {
  totalDocuments: number;
  activeDocuments: number;
  inactiveDocuments: number;
  totalChunks: number;
  activeChunks: number;
  totalChats: number;
  rateLimitedCount: number;
  spreadsheetUrl: string;
  spreadsheetName: string;
  driveFolderId: string;
  driveFolderUrl: string;
  botActive: boolean;
  triggerKeyword: string;
  geminiModel: string;
  serverTimeWita: string;
}

export interface DashboardPayload {
  summary: DashboardSummary;
  documents: DocumentRecord[];
  logs: ChatLogRecord[];
  rateLimits: RateLimitRecord[];
  settings: BotSettings;
}

export interface UploadProgressState {
  active: boolean;
  fileName: string;
  percent: number;
  stageLabel: string;
  detail: string;
}

export interface TestQueryMessage {
  id: string;
  role: 'user' | 'bot';
  text: string;
  citations?: string[];
  matchedChunks?: number;
  responseMs?: number;
  timestampWita: string;
  isError?: boolean;
}

export interface ConnectionConfig {
  webAppUrl: string;
  adminToken: string;
  connected: boolean;
  lastSyncedWita?: string;
}

export interface ToastNotice {
  id: string;
  kind: 'success' | 'error' | 'info';
  title: string;
  message?: string;
}
