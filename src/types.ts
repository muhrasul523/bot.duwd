export type AppTab =
  | 'overview'
  | 'documents'
  | 'tester'
  | 'groups'
  | 'validator'
  | 'quota'
  | 'logs'
  | 'settings'
  | 'blueprints';

export type DocumentStatus = 'ACTIVE' | 'INACTIVE';

export interface DocumentRecord {
  doc_id: string;
  file_name: string;
  citation_title?: string;
  file_type: string;
  source_mode:
    | 'drive_upload'
    | 'google_sheet_link'
    | 'google_docs_link'
    | 'google_slides_link'
    | 'web_link';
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
  status: 'SENT' | 'RATE_LIMITED' | 'NOT_FOUND' | 'ERROR' | 'TEST_OK' | 'QUOTA_EXHAUSTED';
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

export interface QuotaUsageRecord {
  date_wita: string;
  model_name: string;
  requests_total: number;
  requests_success: number;
  requests_429: number;
  requests_error: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  wa_messages_sent: number;
  last_updated_wita: string;
}

export interface LastUsageTx {
  trigger: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  model: string;
  keyLabel: string;
  timestampWita: string;
}

export interface QuotaSummary {
  todayWita: string;
  perKeyDailyRequestLimit?: number;
  perKeyDailyTokenLimit?: number;
  dailyRequestLimit: number;
  dailyTokenLimit: number;
  todayRequestsTotal: number;
  todayRequestsSuccess: number;
  todayRequests429: number;
  todayRequestsError: number;
  todayRemainingRequests: number;
  todayRequestUsagePct: number;
  todayInputTokens: number;
  todayOutputTokens: number;
  todayTotalTokens: number;
  todayRemainingTokens: number;
  todayTokenUsagePct: number;
  todayWaSent: number;
  allTimeRequests: number;
  allTimeTokens: number;
  adminGroupName: string;
  adminGroupId: string;
  quotaNotifyEnabled: boolean;
  quotaNotifyMode: string;
  activeKeyLabel?: string;
  activeKeySlot?: number;
  readyApiKeysCount?: number;
  activeApiKeysCount?: number;
  totalApiKeysCount?: number;
  lastUsageTx?: LastUsageTx | null;
}

export interface ApiKeyRecord {
  key_id: string;
  label: string;
  key_masked: string;
  priority: number;
  status: 'ACTIVE' | 'INACTIVE';
  health_state: 'READY' | 'COOLDOWN' | 'INVALID' | 'DISABLED';
  cooldown_until_ms: number;
  cooldown_until_wita: string;
  usage_today: number;
  usage_date_wita: string;
  total_requests: number;
  total_429: number;
  last_used_wita: string;
  last_error: string;
  notes: string;
  updated_at_wita: string;
  is_env_fallback?: boolean;
  is_currently_active?: boolean;
}

export interface ApiKeyPoolSummary {
  totalKeys: number;
  activeKeys: number;
  readyKeys: number;
  cooldownKeys: number;
  invalidKeys: number;
  inactiveKeys: number;
  hasEnvFallback: boolean;
  currentActiveKeyId: string;
  currentActiveKeySlot: number;
  currentActiveKeyLabel: string;
  currentActiveKeyMasked: string;
  currentActiveModel: string;
  lastSwitchedWita: string;
}

export interface LastWebhookDiagnostic {
  timestamp_wita: string;
  status: string;
  reason: string;
  chat_type: string;
  sender_id: string;
  sender_name: string;
  group_id: string;
  group_name: string;
  from_me: boolean;
  text_preview: string;
  payload_keys: string;
  send_ok?: boolean;
  send_error?: string;
}

export interface GatewayStatusInfo {
  activeProvider: 'wapisender' | 'rechat';
  activeProviderLabel: string;
  hasWapisenderApiKey: boolean;
  wapisenderApiKeyMasked: string;
  wapisenderDeviceKey: string;
  wapisenderBaseUrl: string;
  hasMiposApiKey: boolean;
  miposApiKeyMasked: string;
  miposEndpoint: string;
  miposDeviceId: string;
}

export interface WapisenderGroupItem {
  jid: string;
  name: string;
  topic?: string;
  owner?: string;
  participantsCount: number;
}

export interface WapisenderGroupParticipant {
  jid: string;
  phone: string;
  name: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  role: 'super_admin' | 'admin' | 'member';
  messageCount: number;
  lastActiveWita: string;
}

export interface WapisenderGroupDetail {
  jid: string;
  name: string;
  topic: string;
  owner: string;
  participantsCount: number;
  participants: WapisenderGroupParticipant[];
}

export interface WapisenderJoinRequest {
  jid: string;
  phone: string;
  requestedAt: number;
}

export interface GroupActivityStat {
  phone: string;
  name: string;
  count: number;
  lastWita: string;
}

export interface PhoneCandidate {
  id: string;
  name: string;
  rawPhone: string;
  normalizedPhone: string;
  note?: string;
  source: string;
}

export interface ValidatedPhoneResult extends PhoneCandidate {
  valid: boolean;
  jid: string;
  checkedAtWita: string;
}

export interface WapisenderDeviceInfo {
  deviceKey: string;
  name: string;
  phone: string;
  status: string;
  webhookUrl: string;
  raw?: Record<string, unknown>;
}

export interface BotSettings {
  trigger_keyword: string;
  drive_folder_id: string;
  drive_folder_url: string;
  gemini_model: string;
  gemini_fallback_model?: string;
  rate_limit_max_requests: string;
  rate_limit_window_minutes: string;
  rate_limit_cooldown_seconds: string;
  rate_limit_message: string;
  not_found_message: string;
  max_context_chunks: string;
  bot_active: string;
  wa_provider?: 'wapisender' | 'rechat' | string;
  wapisender_base_url?: string;
  wapisender_device_key?: string;
  wapisender_simulate_typing?: string;
  wapisender_quote_reply?: string;
  wapisender_priority_roles?: string;
  wapisender_react_processing?: string;
  wapisender_processing_emoji?: string;
  answer_cache_enabled?: string;
  followup_memory_enabled?: string;
  smalltalk_enabled?: string;
  mipos_send_endpoint: string;
  mipos_device_id: string;
  system_instruction_extra: string;
  site_favicon_data?: string;
  admin_group_name?: string;
  admin_group_id?: string;
  quota_daily_limit_requests?: string;
  quota_daily_limit_tokens?: string;
  quota_notify_enabled?: string;
  quota_notify_mode?: string;
  quota_low_threshold_pct?: string;
  quota_check_keywords?: string;
  quota_exhausted_message?: string;
  access_restriction_enabled?: string;
  super_admin_numbers?: string;
  admin_numbers?: string;
  admin_directory_sheet_url?: string;
  admin_max_words?: string;
  admin_max_requests?: string;
  admin_window_minutes?: string;
  admin_cooldown_seconds?: string;
  admin_max_chunks?: string;
  public_max_words?: string;
  public_max_requests?: string;
  public_window_minutes?: string;
  public_cooldown_seconds?: string;
  public_max_chunks?: string;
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
  superAdminCount?: number;
  adminCount?: number;
  avgResponseMs?: number;
}

export interface DashboardPayload {
  summary: DashboardSummary;
  documents: DocumentRecord[];
  logs: ChatLogRecord[];
  rateLimits: RateLimitRecord[];
  settings: BotSettings;
  quotaSummary?: QuotaSummary;
  quotaHistory?: QuotaUsageRecord[];
  lastWebhook?: LastWebhookDiagnostic | null;
  lastWebhookTrace?: LastWebhookDiagnostic | null;
  lastStatusWebhook?: LastWebhookDiagnostic | null;
  apiKeys?: ApiKeyRecord[];
  apiKeyPool?: ApiKeyPoolSummary;
  gatewayStatus?: GatewayStatusInfo;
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
