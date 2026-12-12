/**
 * ============================================================================
 * DUWD TANYA BOT — BACKEND GOOGLE APPS SCRIPT (code.gs)
 * Departemen Urusan Wilayah dan Daerah (DUWD)
 * ============================================================================
 * Arsitektur:
 * - Terikat pada Google Sheets (Database: Documents, DocumentsIndex, ChatLogs,
 *   RateLimit, Settings) dengan pemetaan kolom dinamis berdasarkan nama header.
 * - Berkas dokumen asli disimpan permanen ke folder Google Drive target.
 * - Menerima Webhook WhatsApp (Japri & Grup) dari MiPOS (wa.mipos.id / ReChat)
 *   dengan pemicu kata kode "duwd-tanya", pembatas request (Rate Limiter),
 *   analisis AI lintas dokumen ketat anti-halusinasi + wajib sitasi sumber.
 * - Melayani Web Admin Frontend (GitHub Pages: duwd.web.id).
 *
 * SCRIPT PROPERTIES WAJIB DIATUR DI APPS SCRIPT (Project Settings > Script Properties):
 * - GEMINI_API_KEY   : API Key Gemini dari Google AI Studio
 * - MIPOS_API_KEY    : API Key / Token autentikasi MiPOS (wa.mipos.id)
 * - WEBHOOK_SECRET   : Secret token verifikasi webhook MiPOS (misal via ?secret=...)
 * - ADMIN_TOKEN      : Token rahasia login Web Admin duwd.web.id
 * - SPREADSHEET_ID   : (Opsional) ID Spreadsheet jika script tidak container-bound
 *
 * ADVANCED SERVICE DISARANKAN:
 * - Aktifkan "Drive API" pada menu Services (+) di editor Apps Script agar
 *   konversi & ekstraksi DOCX, XLSX, dan PPTX berjalan otomatis.
 * ============================================================================
 */

var TIMEZONE_WITA = 'Asia/Makassar';

var SHEET_NAMES = {
  DOCUMENTS: 'Documents',
  INDEX: 'DocumentsIndex',
  CHAT_LOGS: 'ChatLogs',
  RATE_LIMIT: 'RateLimit',
  SETTINGS: 'Settings',
  QUOTA_USAGE: 'QuotaUsage',
  API_KEYS: 'ApiKeys',
};

var SHEET_SCHEMAS = {
  Documents: [
    'doc_id',
    'file_name',
    'citation_title',
    'file_type',
    'source_mode',
    'drive_file_id',
    'drive_url',
    'folder_id',
    'status',
    'total_chunks',
    'uploaded_by',
    'uploaded_at_wita',
    'notes',
  ],
  DocumentsIndex: [
    'chunk_id',
    'doc_id',
    'file_name',
    'citation_title',
    'location_label',
    'chunk_order',
    'content_text',
    'keywords',
    'status',
    'updated_at_wita',
  ],
  ChatLogs: [
    'log_id',
    'timestamp_wita',
    'chat_type',
    'sender_id',
    'sender_name',
    'group_id',
    'group_name',
    'question',
    'answer',
    'citations',
    'status',
    'response_ms',
    'error_detail',
  ],
  RateLimit: [
    'actor_key',
    'chat_type',
    'window_start_ms',
    'request_count',
    'last_request_ms',
    'last_request_wita',
    'blocked_count',
  ],
  Settings: [
    'setting_key',
    'setting_value',
    'description',
    'updated_at_wita',
  ],
  QuotaUsage: [
    'date_wita',
    'model_name',
    'requests_total',
    'requests_success',
    'requests_429',
    'requests_error',
    'input_tokens',
    'output_tokens',
    'total_tokens',
    'wa_messages_sent',
    'last_updated_wita',
  ],
  ApiKeys: [
    'key_id',
    'label',
    'key_masked',
    'priority',
    'status',
    'health_state',
    'cooldown_until_ms',
    'cooldown_until_wita',
    'usage_today',
    'usage_date_wita',
    'total_requests',
    'total_429',
    'last_used_wita',
    'last_error',
    'notes',
    'updated_at_wita',
  ],
};

var DEFAULT_SETTINGS = [
  {
    key: 'trigger_keyword',
    value: 'duwd-tanya',
    description: 'Kata kode pemicu agar bot merespons pesan WhatsApp (japri/grup).',
  },
  {
    key: 'drive_folder_id',
    value: '',
    description: 'ID folder Google Drive target penyimpanan dokumen sumber asli.',
  },
  {
    key: 'drive_folder_url',
    value: '',
    description: 'Tautan lengkap folder Google Drive target.',
  },
  {
    key: 'gemini_model',
    value: 'gemini-2.5-flash',
    description: 'Model Gemini utama untuk analisis tanya-jawab (Rekomendasi Free Tier: gemini-2.5-flash, gemini-3-flash-preview, gemini-2.5-flash-lite).',
  },
  {
    key: 'gemini_fallback_model',
    value: '',
    description: 'Opsional: Model Gemini cadangan bila model utama tidak tersedia atau limit 0 pada API Key aktif.',
  },
  {
    key: 'rate_limit_max_requests',
    value: '15',
    description: 'Batas maksimal permintaan per pengirim/grup dalam satu jendela waktu.',
  },
  {
    key: 'rate_limit_window_minutes',
    value: '5',
    description: 'Durasi jendela waktu pembatas request dalam menit.',
  },
  {
    key: 'rate_limit_cooldown_seconds',
    value: '0',
    description: 'Jeda minimal (detik) antar pertanyaan berturut-turut dari pengirim/grup yang sama (0 = tanpa jeda).',
  },
  {
    key: 'rate_limit_message',
    value: '⏳ Mohon menunggu sebentar, silakan kirim pertanyaan kembali dalam {wait_time} agar semua pertanyaan dapat dijawab cepat dan tertib.',
    description: 'Pesan balasan WhatsApp saat batas frekuensi tercapai ({wait_time} otomatis diganti estimasi detik/menit).',
  },
  {
    key: 'not_found_message',
    value: 'Mohon maaf, informasi yang Anda tanyakan belum tersedia pada arsip resmi DUWD saat ini.',
    description: 'Pesan standar jika jawaban tidak terdapat pada dokumen sumber.',
  },
  {
    key: 'max_context_chunks',
    value: '22',
    description: 'Jumlah maksimal bagian dokumen relevan untuk Super Admin (lintas dokumen).',
  },
  {
    key: 'bot_active',
    value: 'true',
    description: 'Status aktif layanan WhatsApp (true/false).',
  },
  {
    key: 'wa_provider',
    value: 'wapisender',
    description: 'Penyedia Gateway WhatsApp aktif: wapisender (default) atau rechat (MiPOS / ReChat).',
  },
  {
    key: 'wapisender_base_url',
    value: 'https://wapisender.id/api',
    description: 'Base URL API Wapisender (default: https://wapisender.id/api).',
  },
  {
    key: 'wapisender_device_key',
    value: '',
    description: 'Device Key perangkat aktif Wapisender (format: WAPI-XXXXXX).',
  },
  {
    key: 'wapisender_simulate_typing',
    value: 'true',
    description: 'Aktifkan simulasi mengetik (simulate_typing) pada Wapisender agar lebih natural dan aman anti-banned.',
  },
  {
    key: 'wapisender_quote_reply',
    value: 'true',
    description: 'Balas dengan mengutip pesan asli penanya (quoted_id & quoted_participant) pada Wapisender.',
  },
  {
    key: 'wapisender_priority_roles',
    value: 'true',
    description: 'Berikan antrean prioritas (is_priority: true) untuk Super Admin & Pengurus DUWD, antrean standar untuk Publik.',
  },
  {
    key: 'wapisender_react_processing',
    value: 'true',
    description: 'Kirim emoji reaksi singkat saat bot mulai memproses pertanyaan duwd-tanya di Wapisender.',
  },
  {
    key: 'wapisender_processing_emoji',
    value: '⏳',
    description: 'Emoji reaksi yang dikirim sementara bot menyiapkan jawaban di Wapisender.',
  },
  {
    key: 'answer_cache_enabled',
    value: 'true',
    description: 'Aktifkan Answer Cache pintar (0 token AI untuk pertanyaan berulang; otomatis reset saat dokumen diubah).',
  },
  {
    key: 'followup_memory_enabled',
    value: 'true',
    description: 'Aktifkan memori percakapan singkat 2-3 pesan terakhir (10 menit) agar pertanyaan lanjutan nyambung.',
  },
  {
    key: 'smalltalk_enabled',
    value: 'true',
    description: 'Izinkan bot menjawab sapaan/percakapan umum sopan (selamat pagi, assalamualaikum, terima kasih) tanpa mengarang data DUWD.',
  },
  {
    key: 'mipos_send_endpoint',
    value: 'https://wa.mipos.id/api/send-message',
    description: 'URL pengiriman pesan keluar MiPOS / ReChat (tetap disimpan utuh saat beralih ke Wapisender).',
  },
  {
    key: 'mipos_device_id',
    value: '',
    description: 'Opsional: Device ID / Session ID perangkat WhatsApp pada MiPOS / ReChat.',
  },
  {
    key: 'system_instruction_extra',
    value: '',
    description: 'Opsional: Catatan tambahan gaya bahasa resmi DUWD (tanpa melonggarkan aturan anti-halusinasi).',
  },
  {
    key: 'site_favicon_data',
    value: '',
    description: 'Data PNG base64 favicon kustom portal web (misal: Logo Wahdah Islamiyah).',
  },
  {
    key: 'admin_group_name',
    value: '',
    description: 'Nama Grup WhatsApp Admin untuk menerima laporan & peringatan kuota.',
  },
  {
    key: 'admin_group_id',
    value: '',
    description: 'ID Grup WhatsApp Admin (format 120363xxxx@g.us) tujuan notifikasi kuota.',
  },
  {
    key: 'quota_daily_limit_requests',
    value: '250',
    description: 'Target batas pemantauan kuota request harian PER API Key (otomatis dikalikan jumlah API Key aktif).',
  },
  {
    key: 'quota_daily_limit_tokens',
    value: '2000000',
    description: 'Target batas pemantauan kuota token harian PER API Key (otomatis dikalikan jumlah API Key aktif).',
  },
  {
    key: 'quota_notify_enabled',
    value: 'true',
    description: 'Aktifkan notifikasi update sisa kuota ke Grup WA Admin (true/false).',
  },
  {
    key: 'quota_notify_mode',
    value: 'every_interaction',
    description: 'Frekuensi notifikasi kuota ke Grup Admin: every_interaction, every_5_requests, atau threshold_only.',
  },
  {
    key: 'quota_low_threshold_pct',
    value: '80',
    description: 'Ambang persentase pemakaian kuota (%) untuk mengirim peringatan singkat tebal ke Grup Admin.',
  },
  {
    key: 'quota_check_keywords',
    value: 'cek kuota, status kuota, sisa kuota',
    description: 'Kata kunci khusus di Grup WA Admin untuk meminta laporan kuota saat ini secara otomatis.',
  },
  {
    key: 'quota_exhausted_message',
    value: 'Mohon maaf, layanan DUWD - WA BOT sedang beristirahat sementara karena batas harian telah tercapai. Silakan coba kembali mulai {reset_wita}.',
    description: 'Pesan balasan sopan saat kuota harian habis ({reset_wita} otomatis diganti hari & jam WITA).',
  },
  {
    key: 'access_restriction_enabled',
    value: 'false',
    description: 'Aktifkan pembatasan peran Admin & Publik (true) atau buka akses penuh untuk umum tanpa batasan & tanpa jeda (false).',
  },
  {
    key: 'super_admin_numbers',
    value: '',
    description: 'Daftar nomor WA Super Admin (akses penuh tanpa batasan, pisahkan koma/baris baru, format 628...).',
  },
  {
    key: 'admin_numbers',
    value: '',
    description: 'Daftar nomor WA Admin / Pengurus DUWD manual (akses menengah, pisahkan koma/baris baru).',
  },
  {
    key: 'admin_directory_sheet_url',
    value: '',
    description: 'Opsional: Tautan/ID Google Sheet daftar Pengurus DUWD untuk mendeteksi nomor WA Admin otomatis.',
  },
  {
    key: 'admin_max_words',
    value: '600',
    description: 'Batas panduan jumlah kata jawaban untuk Admin / Pengurus DUWD (leluasa untuk data lengkap dari sumber).',
  },
  {
    key: 'admin_max_requests',
    value: '100',
    description: 'Batas maksimal permintaan per jendela waktu untuk Admin / Pengurus DUWD.',
  },
  {
    key: 'admin_window_minutes',
    value: '5',
    description: 'Durasi jendela waktu pembatas (menit) untuk Admin / Pengurus DUWD.',
  },
  {
    key: 'admin_cooldown_seconds',
    value: '0',
    description: 'Jeda minimal antar pertanyaan (detik) untuk Admin / Pengurus DUWD (0 = tanpa jeda).',
  },
  {
    key: 'admin_max_chunks',
    value: '18',
    description: 'Jumlah maksimal bagian dokumen konteks untuk Admin / Pengurus DUWD.',
  },
  {
    key: 'public_max_words',
    value: '350',
    description: 'Batas panduan jumlah kata jawaban untuk penanya Publik/Umum (cukup luas untuk data dari sumber).',
  },
  {
    key: 'public_max_requests',
    value: '60',
    description: 'Batas maksimal permintaan per jendela waktu untuk penanya Publik/Umum.',
  },
  {
    key: 'public_window_minutes',
    value: '5',
    description: 'Durasi jendela waktu pembatas (menit) untuk penanya Publik/Umum.',
  },
  {
    key: 'public_cooldown_seconds',
    value: '0',
    description: 'Jeda minimal antar pertanyaan (detik) untuk penanya Publik/Umum (0 = tanpa jeda).',
  },
  {
    key: 'public_max_chunks',
    value: '12',
    description: 'Jumlah maksimal bagian dokumen konteks untuk penanya Publik/Umum.',
  },
  {
    key: 'last_webhook_info',
    value: '',
    description: 'Catatan diagnostik otomatis webhook MiPOS terakhir (tanpa data rahasia).',
  },
];

// Penanda re-entrancy LockService dalam 1 eksekusi agar antrean FIFO global tidak deadlock
var SCRIPT_LOCK_HELD_ = false;

function withScriptLock_(timeoutMs, fn) {
  if (SCRIPT_LOCK_HELD_) {
    return fn();
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(timeoutMs || 25000);
  SCRIPT_LOCK_HELD_ = true;
  try {
    return fn();
  } finally {
    SCRIPT_LOCK_HELD_ = false;
    try {
      lock.releaseLock();
    } catch (e) {}
  }
}

var INDONESIAN_STOPWORDS = {
  yang: 1, dan: 1, di: 1, ke: 1, dari: 1, untuk: 1, pada: 1, dengan: 1,
  adalah: 1, ialah: 1, yaitu: 1, dalam: 1, atau: 1, ini: 1, itu: 1,
  ada: 1, tidak: 1, bukan: 1, akan: 1, telah: 1, sudah: 1, bisa: 1,
  dapat: 1, apa: 1, bagaimana: 1, mengapa: 1, kapan: 1, siapa: 1,
  dimana: 1, mana: 1, jelaskan: 1, sebutkan: 1, berikan: 1, tolong: 1,
  mohon: 1, saya: 1, kami: 1, kita: 1, anda: 1, mereka: 1, tersebut: 1,
  sebagai: 1, oleh: 1, agar: 1, supaya: 1, karena: 1, jika: 1, bila: 1,
  maka: 1, tentang: 1, terkait: 1, mengenai: 1, sesuai: 1, secara: 1,
  juga: 1, serta: 1, namun: 1, tetapi: 1, tapi: 1, lebih: 1, sangat: 1,
  hanya: 1, saja: 1, para: 1, bagi: 1, antara: 1, atas: 1, bawah: 1,
  per: 1, nya: 1, pun: 1, lah: 1, kah: 1, duwd: 1, tanya: 1,
};

/**
 * ============================================================================
 * 1. INISIALISASI SPREADSHEET & HELPER HEADER DINAMIS
 * ============================================================================
 */

function setupSpreadsheet() {
  var ss = getSpreadsheet_();
  ensureAllSheets_(ss);
  return {
    ok: true,
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    sheets: Object.keys(SHEET_SCHEMAS),
    timestampWita: formatWita_(new Date()),
  };
}

function getSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var propId = (props.getProperty('SPREADSHEET_ID') || '').trim();
  if (propId) {
    return SpreadsheetApp.openById(propId);
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('Spreadsheet tidak ditemukan. Pastikan script terikat pada Google Sheets atau isi SPREADSHEET_ID di Script Properties.');
  }
  return active;
}

function ensureAllSheets_(ss) {
  Object.keys(SHEET_SCHEMAS).forEach(function (sheetName) {
    ensureSheetHeaders_(ss, sheetName, SHEET_SCHEMAS[sheetName]);
  });
  seedDefaultSettings_(ss);
}

function ensureSheetHeaders_(ss, sheetName, requiredHeaders) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, requiredHeaders.length).setValues([requiredHeaders]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, requiredHeaders.length).setFontWeight('bold');
    return sheet;
  }

  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var existingHeaders = sheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map(function (h) {
      return String(h || '').trim();
    });

  var missing = requiredHeaders.filter(function (req) {
    return existingHeaders.indexOf(req) === -1;
  });

  if (missing.length > 0) {
    var startCol = existingHeaders.length + 1;
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]);
    sheet.getRange(1, startCol, 1, missing.length).setFontWeight('bold');
  }

  return sheet;
}

/**
 * Membaca peta kolom secara DINAMIS berdasarkan nama header di baris 1.
 * Mengembalikan object { headerName: zeroBasedIndex }.
 */
function getHeaderMap_(sheet) {
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) {
    return {};
  }
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var map = {};
  for (var i = 0; i < headers.length; i++) {
    var name = String(headers[i] || '').trim();
    if (name) {
      map[name] = i;
    }
  }
  return map;
}

/**
 * Membaca seluruh baris data pada sheet sebagai array of object
 * berdasarkan nama header kolom secara dinamis (+ _rowNumber 1-based).
 */
function readSheetObjects_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) {
    return [];
  }
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0].map(function (h) {
    return String(h || '').trim();
  });

  var results = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var isEmpty = true;
    var obj = { _rowNumber: r + 1 };
    for (var c = 0; c < headers.length; c++) {
      var header = headers[c];
      if (!header) continue;
      var val = row[c];
      if (val !== '' && val !== null && val !== undefined) {
        isEmpty = false;
      }
      obj[header] = val;
    }
    if (!isEmpty) {
      results.push(obj);
    }
  }
  return results;
}

/**
 * Menambahkan 1 baris berdasarkan nama header kolom (dinamis).
 */
function appendRowByHeader_(sheet, recordObj) {
  batchAppendByHeader_(sheet, [recordObj]);
}

/**
 * Menambahkan banyak baris sekaligus berdasarkan nama header kolom (dinamis).
 */
function batchAppendByHeader_(sheet, recordList) {
  if (!recordList || recordList.length === 0) return;
  var lastCol = sheet.getLastColumn();
  var headers = sheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map(function (h) {
      return String(h || '').trim();
    });

  var rows = recordList.map(function (rec) {
    return headers.map(function (h) {
      return rec[h] !== undefined && rec[h] !== null ? rec[h] : '';
    });
  });

  var startRow = sheet.getLastRow() + 1;
  sheet.getRange(startRow, 1, rows.length, headers.length).setValues(rows);
}

/**
 * Memperbarui kolom tertentu pada baris tertentu berdasarkan nama header.
 */
function updateRowByHeader_(sheet, rowNumber, updatesObj) {
  var headerMap = getHeaderMap_(sheet);
  Object.keys(updatesObj).forEach(function (key) {
    if (headerMap[key] !== undefined) {
      sheet.getRange(rowNumber, headerMap[key] + 1).setValue(updatesObj[key]);
    }
  });
}

function seedDefaultSettings_(ss) {
  var sheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  var rows = readSheetObjects_(sheet);
  var existingKeys = {};
  rows.forEach(function (r) {
    existingKeys[String(r.setting_key || '').trim()] = true;
  });

  var nowWita = formatWita_(new Date());
  var toInsert = [];
  DEFAULT_SETTINGS.forEach(function (item) {
    if (!existingKeys[item.key]) {
      toInsert.push({
        setting_key: item.key,
        setting_value: item.value,
        description: item.description,
        updated_at_wita: nowWita,
      });
    }
  });

  if (toInsert.length > 0) {
    batchAppendByHeader_(sheet, toInsert);
  }
}

function getSettingsMap_(ss) {
  var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.SETTINGS, SHEET_SCHEMAS.Settings);
  var rows = readSheetObjects_(sheet);
  var map = {};
  DEFAULT_SETTINGS.forEach(function (item) {
    map[item.key] = item.value;
  });
  rows.forEach(function (r) {
    var k = String(r.setting_key || '').trim();
    if (k) {
      map[k] = String(r.setting_value === undefined || r.setting_value === null ? '' : r.setting_value);
    }
  });
  return map;
}

/**
 * ============================================================================
 * 2. ENTRY POINT HTTP: doGet & doPost (ADMIN WEB APP + WEBHOOK MIPOS)
 * ============================================================================
 */

function doGet(e) {
  var params = (e && e.parameter) || {};
  if (params.action === 'health') {
    return jsonResponse_({
      ok: true,
      service: 'DUWD - WA BOT Backend',
      timeWita: formatWita_(new Date()),
    });
  }
  return jsonResponse_({
    ok: true,
    service: 'DUWD - WA BOT Webhook & Admin API',
    timeWita: formatWita_(new Date()),
    note: 'Gunakan POST JSON untuk Webhook MiPOS atau Portal Web Admin bot.duwd.web.id.',
  });
}

function doPost(e) {
  var startMs = Date.now();
  try {
    var rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var payload = parseIncomingPayload_(rawBody, e && e.parameter ? e.parameter : {});

    // Routing 1: Permintaan dari Frontend Web Admin (memiliki payload.action)
    if (payload && payload.action && isAdminAction_(payload.action)) {
      return handleAdminAction_(payload, e && e.parameter ? e.parameter : {});
    }

    // Routing 2: Webhook Pesan Masuk WhatsApp dari MiPOS (wa.mipos.id / ReChat)
    return handleMiposWebhook_(payload, e && e.parameter ? e.parameter : {}, startMs);
  } catch (err) {
    var errMessage = err && err.message ? err.message : String(err);
    try {
      recordIgnoredWebhookTrace_({
        timestamp_wita: formatWita_(new Date()),
        status: 'WEBHOOK_CRASH',
        reason: 'Error internal doPost: ' + errMessage.slice(0, 220),
        chat_type: 'unknown',
        sender_id: '',
        sender_name: '',
        group_id: '',
        group_name: '',
        from_me: false,
        text_preview: '',
        payload_keys: '',
      });
    } catch (logErr) {}
    return jsonResponse_({
      ok: false,
      error: errMessage,
      timeWita: formatWita_(new Date()),
    });
  }
}

function parseIncomingPayload_(rawBody, queryParams) {
  var qp = queryParams && typeof queryParams === 'object' ? queryParams : {};
  if (!rawBody || !rawBody.trim()) {
    return qp;
  }
  try {
    var parsedJson = JSON.parse(rawBody);
    if (parsedJson && typeof parsedJson === 'object') {
      return parsedJson;
    }
  } catch (jsonErr) {}

  // Fallback jika MiPOS/ReChat mengirim x-www-form-urlencoded di body POST
  var merged = {};
  Object.keys(qp).forEach(function (k) {
    merged[k] = qp[k];
  });
  try {
    var trimmed = rawBody.trim();
    if (trimmed.indexOf('=') !== -1) {
      var pairs = trimmed.split('&');
      for (var i = 0; i < pairs.length; i++) {
        var part = pairs[i];
        if (!part) continue;
        var eqIdx = part.indexOf('=');
        var rawK = eqIdx === -1 ? part : part.slice(0, eqIdx);
        var rawV = eqIdx === -1 ? '' : part.slice(eqIdx + 1);
        var decodedK = decodeURIComponent(rawK.replace(/\+/g, ' ')).trim();
        var decodedV = decodeURIComponent(rawV.replace(/\+/g, ' '));
        if (!decodedK) continue;
        if (
          (decodedV.charAt(0) === '{' && decodedV.charAt(decodedV.length - 1) === '}') ||
          (decodedV.charAt(0) === '[' && decodedV.charAt(decodedV.length - 1) === ']')
        ) {
          try {
            merged[decodedK] = JSON.parse(decodedV);
            continue;
          } catch (nestedErr) {}
        }
        merged[decodedK] = decodedV;
      }
    }
  } catch (formErr) {}
  return merged;
}

function isAdminAction_(action) {
  var allowed = {
    getDashboard: 1,
    initSheets: 1,
    uploadDocument: 1,
    linkGoogleSheet: 1,
    linkExternalSource: 1,
    syncGoogleSheet: 1,
    updateDocument: 1,
    toggleDocumentStatus: 1,
    deleteDocument: 1,
    saveSettings: 1,
    resetRateLimit: 1,
    testQuery: 1,
    sendQuotaAlertNow: 1,
    testAdminGroupMessage: 1,
    addApiKey: 1,
    toggleApiKeyStatus: 1,
    reorderApiKey: 1,
    resetApiKeyCooldown: 1,
    deleteApiKey: 1,
    fetchWapisenderGroups: 1,
    getWapisenderDeviceInfo: 1,
    saveGatewaySecret: 1,
    clearAnswerCache: 1,
    validateWapisenderNumbers: 1,
    getWapisenderGroupInfo: 1,
    createWapisenderGroup: 1,
    updateWapisenderGroupParticipants: 1,
    getWapisenderGroupJoinRequests: 1,
    updateWapisenderGroupJoinRequests: 1,
    sendWapisenderInviteMessage: 1,
    getGroupActivityStats: 1,
    reconnectWapisenderDevice: 1,
    runBotHealthCheck: 1,
    installHealthWatchdog: 1,
  };
  return Boolean(allowed[String(action || '')]);
}

function verifyAdminToken_(payload, queryParams) {
  var props = PropertiesService.getScriptProperties();
  var expected = (props.getProperty('ADMIN_TOKEN') || '').trim();
  if (!expected) {
    throw new Error('ADMIN_TOKEN belum diatur pada Script Properties di Google Apps Script.');
  }
  var provided = String(payload.adminToken || queryParams.adminToken || '').trim();
  if (!constantTimeEqual_(expected, provided)) {
    throw new Error('Token Admin tidak valid. Periksa kembali ADMIN_TOKEN Anda.');
  }
}

function verifyWebhookSecret_(payload, queryParams) {
  var props = PropertiesService.getScriptProperties();
  var expected = (props.getProperty('WEBHOOK_SECRET') || '').trim();
  if (!expected) {
    // Jika admin belum mengatur WEBHOOK_SECRET, izinkan sementara namun disarankan segera diisi
    return true;
  }
  var provided = String(
    queryParams.secret ||
      queryParams.token ||
      payload.secret ||
      payload.webhook_secret ||
      payload.token ||
      ''
  ).trim();
  return constantTimeEqual_(expected, provided);
}

function constantTimeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * ============================================================================
 * 3. HANDLER WEBHOOK WHATSAPP MIPOS (JAPRI & GRUP + TRIGGER + RATE LIMITER)
 * ============================================================================
 */

function getFastRoutingConfig_() {
  try {
    var cache = CacheService.getScriptCache();
    var cached = cache.get('duwd_fast_routing_v1');
    if (cached) {
      return JSON.parse(cached);
    }
  } catch (e) {}

  var ss = getSpreadsheet_();
  var settings = getSettingsMap_(ss);
  var cfg = {
    trigger: (settings.trigger_keyword || 'duwd-tanya').trim(),
    adminGroupId: (settings.admin_group_id || '').trim(),
    quotaKeywords: (settings.quota_check_keywords || 'cek kuota, status kuota, sisa kuota').trim(),
    botActive: String(settings.bot_active || 'true').toLowerCase() === 'true',
    waProvider: getActiveWaProvider_(settings),
    wapisenderBaseUrl: String(settings.wapisender_base_url || 'https://wapisender.id/api').trim(),
    wapisenderDeviceKey: String(settings.wapisender_device_key || '').trim(),
    wapisenderReactProcessing:
      String(settings.wapisender_react_processing || 'true').toLowerCase() !== 'false',
    wapisenderProcessingEmoji: String(settings.wapisender_processing_emoji || '⏳').trim() || '⏳',
    wapisenderQuoteReply:
      String(settings.wapisender_quote_reply || 'true').toLowerCase() !== 'false',
  };
  try {
    CacheService.getScriptCache().put('duwd_fast_routing_v1', JSON.stringify(cfg), 300);
  } catch (e2) {}
  return cfg;
}

function formatWaitDurationId_(totalSeconds) {
  var sec = Math.max(1, Math.ceil(Number(totalSeconds) || 0));
  if (sec < 60) {
    return sec + ' detik';
  }
  var mins = Math.floor(sec / 60);
  var rem = sec % 60;
  return rem > 0 ? mins + ' menit ' + rem + ' detik' : mins + ' menit';
}

function isAdminGroupQuotaCommand_(msg, adminGroupId, quotaKeywordsRaw) {
  if (!msg.isGroup || !adminGroupId || !msg.groupId) return false;
  if (String(msg.groupId).trim() !== String(adminGroupId).trim()) return false;
  var textLower = String(msg.text || '').toLowerCase().trim();
  if (!textLower) return false;
  var list = String(quotaKeywordsRaw || 'cek kuota, status kuota, sisa kuota')
    .split(/[\n,;]+/)
    .map(function (k) {
      return k.trim().toLowerCase();
    })
    .filter(Boolean);
  for (var i = 0; i < list.length; i++) {
    if (textLower.indexOf(list[i]) !== -1) {
      return true;
    }
  }
  return false;
}

function handleMiposWebhook_(payload, queryParams, startMs) {
  // 1. Validasi secret cepat (tanpa menyentuh Sheet)
  var msg = normalizeMiposMessage_(payload);

  if (!verifyWebhookSecret_(payload, queryParams)) {
    try {
      var ssReject = getSpreadsheet_();
      recordLastWebhookInfo_(ssReject, {
        timestamp_wita: formatWita_(new Date()),
        status: 'REJECTED_SECRET',
        reason: 'Parameter ?secret=... tidak cocok dengan WEBHOOK_SECRET.',
        chat_type: msg.isGroup ? 'group' : 'private',
        sender_id: msg.senderId,
        sender_name: msg.senderName,
        group_id: msg.groupId,
        group_name: msg.groupName,
        from_me: msg.fromMe,
        text_preview: msg.text.slice(0, 120),
        payload_keys: buildPayloadKeysSummary_(payload),
      });
    } catch (e) {}
    return jsonResponse_({ ok: false, error: 'Webhook secret tidak valid.' });
  }

  // 2. Tangani event tes webhook & abaikan event status non-pesan-masuk secara terpisah
  //    agar message.status / device.status tidak menimpa jejak pesan masuk!
  var eventName = String(payload.event || payload.eventName || '').toLowerCase().trim();
  if (eventName === 'webhook.test' || eventName === 'test') {
    recordIgnoredWebhookTrace_({
      timestamp_wita: formatWita_(new Date()),
      status: 'WEBHOOK_TEST',
      reason: 'Sinyal Kirim Tes dari dashboard ReChat / MiPOS berhasil diterima dengan benar.',
      chat_type: msg.isGroup ? 'group' : 'private',
      sender_id: msg.senderId,
      sender_name: msg.senderName,
      group_id: msg.groupId,
      group_name: msg.groupName,
      from_me: false,
      text_preview: msg.text.slice(0, 120),
      payload_keys: buildPayloadKeysSummary_(payload),
    });
    return jsonResponse_({ ok: true, received: eventName, timeWita: formatWita_(new Date()) });
  }
  if (
    eventName &&
    /(?:^|[._-])(ack|receipt|presence|connection|typing|outbound|messages?\.update|status\.update|message\.ack|messages?\.status|device[._-]status|reaction|group_participant_join|group_participant_leave)(?:$|[._-])/i.test(
      eventName
    )
  ) {
    recordStatusWebhookTrace_({
      timestamp_wita: formatWita_(new Date()),
      status: 'IGNORED_EVENT',
      reason: 'Event sistem "' + eventName + '" diterima & diabaikan (bukan pertanyaan masuk).',
      chat_type: msg.isGroup ? 'group' : 'private',
      sender_id: msg.senderId,
      sender_name: msg.senderName,
      group_id: msg.groupId,
      group_name: msg.groupName,
      from_me: msg.fromMe,
      text_preview: msg.text.slice(0, 120),
      payload_keys: buildPayloadKeysSummary_(payload),
    });
    return jsonResponse_({ ok: true, ignored: true, reason: 'event status: ' + eventName });
  }

  // 3. Abaikan pesan dari bot sendiri, teks kosong, atau pesan balasan sistem secara instan
  if (
    msg.fromMe ||
    !msg.text ||
    msg.text.indexOf('*Update Kuota DUWD') !== -1 ||
    msg.text.indexOf('*Status Kuota DUWD') !== -1 ||
    msg.text.indexOf('*PERINGATAN KUOTA DUWD') !== -1 ||
    msg.text.indexOf('*PERINGATAN POOL API KEY') !== -1 ||
    msg.text.indexOf('*PERPINDAHAN OTOMATIS API KEY') !== -1 ||
    msg.text.indexOf('*Sumber Referensi:*') !== -1 ||
    msg.text.indexOf('*Sumber:*') !== -1
  ) {
    recordIgnoredWebhookTrace_({
      timestamp_wita: formatWita_(new Date()),
      status: msg.fromMe ? 'IGNORED_FROM_ME' : !msg.text ? 'IGNORED_EMPTY_TEXT' : 'IGNORED_SYSTEM_MSG',
      reason: msg.fromMe
        ? 'Diabaikan karena terdeteksi fromMe=true (pesan keluar dari nomor bot).'
        : !msg.text
        ? 'Webhook masuk tanpa isi teks pesan (mungkin tipe media/struktur field gateway berubah).'
        : 'Diabaikan karena terdeteksi sebagai pesan otomatis sistem.',
      chat_type: msg.isGroup ? 'group' : 'private',
      sender_id: msg.senderId,
      sender_name: msg.senderName,
      group_id: msg.groupId,
      group_name: msg.groupName,
      from_me: msg.fromMe,
      text_preview: msg.text.slice(0, 120),
      payload_keys: buildPayloadKeysSummary_(payload),
    });
    return jsonResponse_({ ok: true, ignored: true, reason: 'fromMe atau pesan sistem' });
  }

  // 3B. Catat penghitung keaktifan anggota grup secara sangat ringan (tanpa menyimpan isi pesan & tanpa buka Sheet)
  if (msg.isGroup && msg.groupId && msg.senderId) {
    try {
      recordGroupActivityFast_(msg.groupId, msg.senderId, msg.senderName);
    } catch (actErr) {}
  }

  // 4. FILTER CEPAT TANPA BACA SHEET: Abaikan pesan yang TIDAK memuat kata kunci pemicu
  //    maupun perintah "cek kuota" dari Grup Admin agar trafik ramai tidak mengganggu antrean!
  var routing = getFastRoutingConfig_();
  var isQuotaCmd = isAdminGroupQuotaCommand_(msg, routing.adminGroupId, routing.quotaKeywords);
  var extracted = extractTriggeredQuestion_(msg.text, routing.trigger);

  // 4B. Siklus Reaksi Centang Hijau (✅) Pintar:
  //     - Jika penanya menanggapi balik (chat biasa tanpa kata kunci), jadwalkan hapus ✅ otomatis 2 menit lagi.
  //     - Jika penanya mengajukan pertanyaan baru (dengan kata kunci), hapus ✅ lama sekarang agar hanya 1 ✅ terakhir.
  //     - Sekaligus bersihkan ✅ lain yang sudah melewati batas 2 menit.
  try {
    handleAskerIncomingMessageForCheckmarks_(msg, Boolean(extracted.matched));
  } catch (chkErr) {}

  if (!isQuotaCmd && !extracted.matched) {
    recordIgnoredWebhookTrace_({
      timestamp_wita: formatWita_(new Date()),
      status: 'IGNORED_NO_KEYWORD',
      reason: 'Pesan masuk tidak memuat kata pemicu "' + routing.trigger + '".',
      chat_type: msg.isGroup ? 'group' : 'private',
      sender_id: msg.senderId,
      sender_name: msg.senderName,
      group_id: msg.groupId,
      group_name: msg.groupName,
      from_me: msg.fromMe,
      text_preview: msg.text.slice(0, 120),
      payload_keys: buildPayloadKeysSummary_(payload),
    });
    // Hanya catat diagnostik ke Sheet bila ID Grup Admin belum diatur dan pesan datang dari grup @g.us
    if (!routing.adminGroupId && msg.isGroup && msg.groupId.indexOf('@g.us') !== -1) {
      try {
        var ssCap = getSpreadsheet_();
        recordLastWebhookInfo_(ssCap, {
          timestamp_wita: formatWita_(new Date()),
          status: 'GROUP_DETECTED',
          reason: 'ID Grup terdeteksi (pesan tanpa kata pemicu diabaikan).',
          chat_type: 'group',
          sender_id: msg.senderId,
          sender_name: msg.senderName,
          group_id: msg.groupId,
          group_name: msg.groupName,
          from_me: false,
          text_preview: msg.text.slice(0, 80),
          payload_keys: buildPayloadKeysSummary_(payload),
        });
      } catch (eCap) {}
    }
    return jsonResponse_({ ok: true, ignored: true, reason: 'tanpa kata kunci' });
  }

  var targetDestination = msg.isGroup ? msg.groupId : msg.replyTarget || msg.senderId;

  // 5. ANTI-DOUBEL & ANTI-RETRY ATOMIK: Klaim pesan SEBELUM masuk antrean FIFO
  var dedupCheck = claimWebhookMessageOnce_(msg, targetDestination);
  if (!dedupCheck.allowed) {
    recordIgnoredWebhookTrace_({
      timestamp_wita: formatWita_(new Date()),
      status: 'IGNORED_DUPLICATE',
      reason: dedupCheck.reason,
      chat_type: msg.isGroup ? 'group' : 'private',
      sender_id: msg.senderId,
      sender_name: msg.senderName,
      group_id: msg.groupId,
      group_name: msg.groupName,
      from_me: msg.fromMe,
      text_preview: msg.text.slice(0, 120),
      payload_keys: buildPayloadKeysSummary_(payload),
    });
    return jsonResponse_({
      ok: true,
      ignored: true,
      duplicate: true,
      reason: dedupCheck.reason,
    });
  }

  // 5B. REAKSI INSTAN (⏳) & DETEKSI ANTREAN REAL-TIME SEBELUM MENUNGGU LOCK
  //     Agar penanya langsung melihat reaksi ⏳ seketika (bahkan jika ada antrean),
  //     dan langsung menerima info perkiraan waktu tunggu bila sedang ada pertanyaan lain yang diproses!
  var fastSenderJid =
    msg.senderJid ||
    (normalizeWaNumber_(msg.senderId) ? normalizeWaNumber_(msg.senderId) + '@s.whatsapp.net' : '');
  var fastGatewaySettings = {
    wa_provider: routing.waProvider || 'wapisender',
    wapisender_base_url: routing.wapisenderBaseUrl || 'https://wapisender.id/api',
    wapisender_device_key: routing.wapisenderDeviceKey || msg.deviceId || '',
    wapisender_quote_reply: routing.wapisenderQuoteReply === false ? 'false' : 'true',
    wapisender_simulate_typing: 'false',
  };

  var reactionSentAtMs = 0;
  if (
    !isQuotaCmd &&
    extracted.matched &&
    extracted.question &&
    routing.botActive !== false &&
    fastGatewaySettings.wa_provider === 'wapisender' &&
    fastGatewaySettings.wapisender_device_key &&
    routing.wapisenderReactProcessing !== false &&
    msg.messageId &&
    fastSenderJid
  ) {
    try {
      var instantEmoji = routing.wapisenderProcessingEmoji || '⏳';
      var instantReactRes = sendWapisenderReaction_(
        fastGatewaySettings,
        targetDestination,
        msg.isGroup,
        msg.messageId,
        fastSenderJid,
        instantEmoji
      );
      if (instantReactRes && instantReactRes.ok) {
        reactionSentAtMs = Date.now();
      }
    } catch (instantReactErr) {}
  }

  // Pantau panjang antrean aktif di CacheService & akuisisi ScriptLock cepat (tryLock 500ms)
  var queueCache = null;
  var queueCount = 1;
  try {
    queueCache = CacheService.getScriptCache();
    var prevQ = parseInt(queueCache.get('duwd_active_queue_count_v1') || '0', 10) || 0;
    queueCount = Math.max(1, prevQ + 1);
    queueCache.put('duwd_active_queue_count_v1', String(queueCount), 60);
  } catch (qIncErr) {}

  var scriptLock = LockService.getScriptLock();
  var gotImmediateLock = false;
  try {
    gotImmediateLock = scriptLock.tryLock(500);
  } catch (tryLockErr) {
    gotImmediateLock = false;
  }

  if (!gotImmediateLock) {
    // Ada pertanyaan lain yang sedang diproses -> kirim info estimasi waktu tunggu terlebih dahulu!
    if (
      !isQuotaCmd &&
      extracted.matched &&
      extracted.question &&
      routing.botActive !== false &&
      fastGatewaySettings.wa_provider === 'wapisender' &&
      fastGatewaySettings.wapisender_device_key
    ) {
      try {
        var estQueueSec = Math.max(6, Math.min(90, (queueCount - 1) * 6 + 6));
        var estQueueText = formatWaitDurationId_(estQueueSec);
        sendWapisenderMessage_(
          fastGatewaySettings,
          targetDestination,
          '⏳ Mohon menunggu sebentar, saat ini ada antrean pertanyaan lain. Kami akan segera menjawab pertanyaan Anda dalam perkiraan ±' +
            estQueueText +
            '.',
          msg.isGroup,
          {
            quotedId: msg.messageId,
            quotedParticipant: fastSenderJid,
            isPriority: true,
            simulateTyping: false,
          }
        );
      } catch (qNoticeErr) {}
    }
    scriptLock.waitLock(28000);
  }

  SCRIPT_LOCK_HELD_ = true;
  try {
    var ss = getSpreadsheet_();
    var settings = getSettingsMap_(ss);
    // Auto-fallback Device Key Wapisender dari payload webhook masuk jika belum diisi di Settings
    if (!String(settings.wapisender_device_key || '').trim() && msg.deviceId) {
      settings.wapisender_device_key = msg.deviceId;
    }
    var payloadKeys = buildPayloadKeysSummary_(payload);

    // 6A. Perintah khusus di Grup WA Admin: "cek kuota" (tanpa preview link)
    if (isQuotaCmd) {
      var cmdRes = sendQuotaUpdateToAdminGroup_(
        ss,
        settings,
        'Permintaan Cek Kuota (' + (msg.senderName || msg.senderId) + ')'
      );
      recordLastWebhookInfo_(ss, {
        timestamp_wita: formatWita_(new Date()),
        status: cmdRes.ok ? 'QUOTA_REPLIED' : 'SEND_ERROR',
        reason: cmdRes.ok ? 'Laporan kuota dikirim ke Grup Admin.' : cmdRes.error,
        chat_type: 'group',
        sender_id: msg.senderId,
        sender_name: msg.senderName,
        group_id: msg.groupId,
        group_name: msg.groupName,
        from_me: false,
        text_preview: msg.text.slice(0, 120),
        payload_keys: payloadKeys,
        send_ok: cmdRes.ok,
        send_error: cmdRes.error,
      });
      return jsonResponse_({ ok: cmdRes.ok, replied: 'quota_command', error: cmdRes.error });
    }

    var trigger = (settings.trigger_keyword || 'duwd-tanya').trim();

    // Cek apakah layanan sedang aktif
    if (String(settings.bot_active || 'true').toLowerCase() !== 'true') {
      if (reactionSentAtMs > 0 && msg.messageId && fastSenderJid) {
        try {
          sendWapisenderReaction_(settings, targetDestination, msg.isGroup, msg.messageId, fastSenderJid, '');
        } catch (offClearErr) {}
      }
      recordLastWebhookInfo_(ss, {
        timestamp_wita: formatWita_(new Date()),
        status: 'IGNORED_BOT_OFF',
        reason: 'Status layanan sedang Nonaktif di Pengaturan.',
        chat_type: msg.isGroup ? 'group' : 'private',
        sender_id: msg.senderId,
        sender_name: msg.senderName,
        group_id: msg.groupId,
        group_name: msg.groupName,
        from_me: msg.fromMe,
        text_preview: msg.text.slice(0, 120),
        payload_keys: payloadKeys,
      });
      return jsonResponse_({ ok: true, ignored: true, reason: 'bot sedang nonaktif' });
    }

    // Jika pengguna hanya mengetik kata pemicu tanpa pertanyaan
    if (!extracted.question) {
      var helpReply =
        'Halo, untuk bertanya seputar informasi resmi DUWD, sertakan kata *' +
        trigger +
        '* beserta pertanyaan Anda.\n\nContoh:\n• ' +
        trigger +
        ' Apa program prioritas DUWD 2027?';
      var helpSend = sendMiposMessage_(settings, targetDestination, helpReply, msg.isGroup, {
        quotedId: msg.messageId,
        quotedParticipant: fastSenderJid,
        isPriority: true,
      });
      if (helpSend.ok && !helpSend.skippedDuplicate) {
        recordWaSentQuota_(ss, settings.gemini_model || 'gemini-2.5-flash', 1);
      }
      recordLastWebhookInfo_(ss, {
        timestamp_wita: formatWita_(new Date()),
        status: helpSend.ok ? 'REPLIED_HELP' : 'SEND_ERROR',
        reason: helpSend.ok ? 'Mengirim panduan singkat.' : helpSend.error,
        chat_type: msg.isGroup ? 'group' : 'private',
        sender_id: msg.senderId,
        sender_name: msg.senderName,
        group_id: msg.groupId,
        group_name: msg.groupName,
        from_me: msg.fromMe,
        text_preview: msg.text.slice(0, 120),
        payload_keys: payloadKeys,
        send_ok: helpSend.ok,
        send_error: helpSend.error,
      });
      return jsonResponse_({ ok: helpSend.ok, replied: 'help', error: helpSend.error });
    }

    // 6B. VALIDASI PERAN PENANYA (3 Tingkat: Super Admin / Admin Pengurus DUWD / Publik)
    var policy = resolveSenderAccessPolicy_(ss, msg.senderId, settings);
    var actorKey =
      policy.role.toLowerCase() +
      ':' +
      (normalizeWaNumber_(msg.senderId) || msg.senderId || msg.groupId);

    // Super Admin bebas batasan rate limiter; Admin & Publik mengikuti aturan perannya
    if (!policy.bypassRateLimit) {
      var rateCheck = checkAndRecordRateLimit_(
        ss,
        actorKey,
        msg.isGroup ? 'group' : 'private',
        settings,
        policy
      );
      if (!rateCheck.allowed) {
        if (reactionSentAtMs > 0 && msg.messageId && fastSenderJid) {
          try {
            sendWapisenderReaction_(settings, targetDestination, msg.isGroup, msg.messageId, fastSenderJid, '');
          } catch (rlClearErr) {}
        }
        var waitDurationLabel = formatWaitDurationId_(rateCheck.waitSeconds || 5);
        var rawRlTemplate = String(settings.rate_limit_message || '').trim();
        var waitMsg =
          rawRlTemplate && rawRlTemplate.indexOf('{wait_time}') !== -1
            ? rawRlTemplate.replace(/\{wait_time\}/gi, '*' + waitDurationLabel + '*')
            : '⏳ Mohon menunggu sebentar, silakan kirim pertanyaan kembali dalam *' +
              waitDurationLabel +
              '* agar semua pertanyaan dapat kami jawab dengan cepat dan tertib.';
        var rlSend = sendMiposMessage_(settings, targetDestination, waitMsg, msg.isGroup, {
          quotedId: msg.messageId,
          quotedParticipant: fastSenderJid,
          isPriority: false,
        });
        if (rlSend.ok && !rlSend.skippedDuplicate) {
          recordWaSentQuota_(ss, settings.gemini_model || 'gemini-2.5-flash', 1);
        }
        logChatInteraction_(ss, {
          chat_type: msg.isGroup ? 'group' : 'private',
          sender_id: msg.senderId,
          sender_name: (msg.senderName || msg.senderId) + ' [' + policy.label + ']',
          group_id: msg.groupId,
          group_name: msg.groupName,
          question: extracted.question,
          answer: waitMsg,
          citations: '',
          status: 'RATE_LIMITED',
          response_ms: Date.now() - startMs,
          error_detail: rlSend.ok ? rateCheck.reason : rlSend.error,
        });
        recordLastWebhookInfo_(ss, {
          timestamp_wita: formatWita_(new Date()),
          status: 'RATE_LIMITED',
          reason: '[' + policy.label + '] ' + (rlSend.ok ? rateCheck.reason : rlSend.error),
          chat_type: msg.isGroup ? 'group' : 'private',
          sender_id: msg.senderId,
          sender_name: msg.senderName,
          group_id: msg.groupId,
          group_name: msg.groupName,
          from_me: msg.fromMe,
          text_preview: msg.text.slice(0, 120),
          payload_keys: payloadKeys,
          send_ok: rlSend.ok,
          send_error: rlSend.error,
        });
        return jsonResponse_({ ok: true, status: 'RATE_LIMITED', reason: rateCheck.reason });
      }
    }

    var priorityMode = String(settings.wapisender_priority_roles || 'super_admin,admin')
      .trim()
      .toLowerCase();
    var isPriorityRole = true;
    if (priorityMode === 'none' || priorityMode === 'false') {
      isPriorityRole = false;
    } else if (priorityMode === 'super_admin') {
      isPriorityRole = policy.role === 'SUPER_ADMIN';
    } else if (priorityMode === 'all') {
      isPriorityRole = true;
    } else {
      isPriorityRole = policy.role === 'SUPER_ADMIN' || policy.role === 'ADMIN';
    }
    var effectiveSenderJid = fastSenderJid;
    var replySendOptions = {
      quotedId: msg.messageId,
      quotedParticipant: effectiveSenderJid,
      isPriority: isPriorityRole,
    };

    // Fallback: bila reaksi ⏳ belum sempat terkirim sebelum lock (misal device key baru terbaca dari Sheet), kirim sekarang!
    if (
      reactionSentAtMs === 0 &&
      getActiveWaProvider_(settings) === 'wapisender' &&
      String(settings.wapisender_react_processing || 'true').toLowerCase() !== 'false' &&
      msg.messageId &&
      effectiveSenderJid
    ) {
      try {
        var procEmoji = String(settings.wapisender_processing_emoji || '⏳').trim() || '⏳';
        var fallbackReactRes = sendWapisenderReaction_(
          settings,
          targetDestination,
          msg.isGroup,
          msg.messageId,
          effectiveSenderJid,
          procEmoji
        );
        if (fallbackReactRes && fallbackReactRes.ok) {
          reactionSentAtMs = Date.now();
        }
      } catch (reactErr) {}
    }

    var memoryKey =
      (msg.isGroup ? 'grp:' + msg.groupId + ':' : 'prv:') +
      (normalizeWaNumber_(msg.senderId) || msg.senderId || targetDestination);

    // 6C. Jawab pertanyaan berbasis sumber + cache pintar + follow-up memory + small-talk sopan
    var aiResult;
    try {
      aiResult = answerFromKnowledgeBase_(ss, extracted.question, settings, policy, {
        memoryKey: memoryKey,
        senderName: msg.senderName,
      });
    } catch (aiErr) {
      // Hapus reaksi ⏳ bila pemrosesan AI gagal agar tidak menggantung di pesan penanya
      if (
        reactionSentAtMs > 0 &&
        getActiveWaProvider_(settings) === 'wapisender' &&
        msg.messageId &&
        effectiveSenderJid
      ) {
        try {
          sendWapisenderReaction_(
            settings,
            targetDestination,
            msg.isGroup,
            msg.messageId,
            effectiveSenderJid,
            ''
          );
        } catch (errClearReact) {}
      }
      var errText = String(aiErr && aiErr.message ? aiErr.message : aiErr);
      var isTempRateLimit = errText.indexOf('[TEMP_RATE_LIMIT]') !== -1;
      var isQuotaErr =
        errText.indexOf('[DAILY_QUOTA_EXHAUSTED]') !== -1 ||
        errText.indexOf('429') !== -1 ||
        errText.toLowerCase().indexOf('kuota') !== -1 ||
        errText.toLowerCase().indexOf('quota') !== -1 ||
        errText.toLowerCase().indexOf('rate') !== -1;

      if (isTempRateLimit) {
        var tempBusyMsg =
          '⏳ Mohon menunggu sebentar, layanan sedang menerima banyak pertanyaan bersamaan. Silakan kirim ulang pertanyaan Anda dalam *±30 detik*.';
        var tempSend = sendMiposMessage_(
          settings,
          targetDestination,
          tempBusyMsg,
          msg.isGroup,
          replySendOptions
        );
        if (tempSend.ok && !tempSend.skippedDuplicate) {
          recordWaSentQuota_(ss, settings.gemini_model || 'gemini-2.5-flash', 1);
        }
        logChatInteraction_(ss, {
          chat_type: msg.isGroup ? 'group' : 'private',
          sender_id: msg.senderId,
          sender_name: (msg.senderName || msg.senderId) + ' [' + policy.label + ']',
          group_id: msg.groupId,
          group_name: msg.groupName,
          question: extracted.question,
          answer: tempBusyMsg,
          citations: '',
          status: 'RATE_LIMITED',
          response_ms: Date.now() - startMs,
          error_detail: errText.slice(0, 400),
        });
        recordLastWebhookInfo_(ss, {
          timestamp_wita: formatWita_(new Date()),
          status: 'TEMP_RATE_LIMIT',
          reason: 'Lonjakan RPM/TPM sementara (±30 dtk). Tidak menghentikan layanan harian.',
          chat_type: msg.isGroup ? 'group' : 'private',
          sender_id: msg.senderId,
          sender_name: msg.senderName,
          group_id: msg.groupId,
          group_name: msg.groupName,
          from_me: msg.fromMe,
          text_preview: msg.text.slice(0, 120),
          payload_keys: payloadKeys,
          send_ok: tempSend.ok,
          send_error: tempSend.error,
        });
        return jsonResponse_({ ok: true, status: 'TEMP_RATE_LIMIT' });
      }

      if (isQuotaErr) {
        var resetWita = getNextGeminiResetWita_();
        var restTemplate =
          String(settings.quota_exhausted_message || '').trim() ||
          'Mohon maaf, layanan DUWD - WA BOT sedang beristirahat sementara karena batas harian telah tercapai. Silakan coba kembali mulai {reset_wita}.';
        var restMsg = restTemplate.replace(/\{reset_wita\}/gi, resetWita);

        var restSend = sendMiposMessage_(
          settings,
          targetDestination,
          restMsg,
          msg.isGroup,
          replySendOptions
        );
        if (restSend.ok && !restSend.skippedDuplicate) {
          recordWaSentQuota_(ss, settings.gemini_model || 'gemini-2.5-flash', 1);
        }

        logChatInteraction_(ss, {
          chat_type: msg.isGroup ? 'group' : 'private',
          sender_id: msg.senderId,
          sender_name: (msg.senderName || msg.senderId) + ' [' + policy.label + ']',
          group_id: msg.groupId,
          group_name: msg.groupName,
          question: extracted.question,
          answer: restMsg,
          citations: '',
          status: 'QUOTA_EXHAUSTED',
          response_ms: Date.now() - startMs,
          error_detail: errText.slice(0, 400),
        });

        recordLastWebhookInfo_(ss, {
          timestamp_wita: formatWita_(new Date()),
          status: 'QUOTA_EXHAUSTED',
          reason: 'Kuota harian seluruh API Key habis. Pesan istirahat (reset ' + resetWita + ') dikirim ke penanya.',
          chat_type: msg.isGroup ? 'group' : 'private',
          sender_id: msg.senderId,
          sender_name: msg.senderName,
          group_id: msg.groupId,
          group_name: msg.groupName,
          from_me: msg.fromMe,
          text_preview: msg.text.slice(0, 120),
          payload_keys: payloadKeys,
          send_ok: restSend.ok,
          send_error: restSend.error,
        });

        try {
          var exhaustedPool = getApiKeyPoolState_(ss).summary;
          sendLowQuotaShortAlert_(
            ss,
            settings,
            '*PERINGATAN KUOTA DUWD - WA BOT*\n' +
              '*Seluruh ' +
              exhaustedPool.activeKeys +
              ' API Key aktif di pool sedang mencapai batas kuota harian (0 Ready).*\n' +
              '*Layanan sedang beristirahat sementara hingga sekitar ' +
              resetWita +
              ' atau tambahkan API Key cadangan baru di portal.*',
            'exhausted'
          );
        } catch (alertErr) {}

        return jsonResponse_({ ok: true, status: 'QUOTA_EXHAUSTED', resetWita: resetWita });
      }

      logChatInteraction_(ss, {
        chat_type: msg.isGroup ? 'group' : 'private',
        sender_id: msg.senderId,
        sender_name: (msg.senderName || msg.senderId) + ' [' + policy.label + ']',
        group_id: msg.groupId,
        group_name: msg.groupName,
        question: extracted.question,
        answer: '',
        citations: '',
        status: 'ERROR',
        response_ms: Date.now() - startMs,
        error_detail: errText.slice(0, 400),
      });

      recordLastWebhookInfo_(ss, {
        timestamp_wita: formatWita_(new Date()),
        status: 'WEBHOOK_ERROR',
        reason: 'Gagal memproses jawaban: ' + errText.slice(0, 220),
        chat_type: msg.isGroup ? 'group' : 'private',
        sender_id: msg.senderId,
        sender_name: msg.senderName,
        group_id: msg.groupId,
        group_name: msg.groupName,
        from_me: msg.fromMe,
        text_preview: msg.text.slice(0, 120),
        payload_keys: payloadKeys,
        send_ok: false,
        send_error: errText.slice(0, 240),
      });

      try {
        notifyAdminGroupSystemError_(
          ss,
          settings,
          'Webhook duwd-tanya (Pemrosesan AI)',
          errText,
          (msg.isGroup ? 'Grup: ' + (msg.groupName || msg.groupId) : 'Japri') +
            ' · Penanya: ' +
            (msg.senderName || msg.senderId)
        );
      } catch (notifyAiErr) {}

      return jsonResponse_({ ok: false, status: 'ERROR', error: errText });
    }

    // 6D. Kirim balasan secepat mungkin ke WhatsApp via Gateway Aktif (Wapisender / ReChat)
    // Jeda pengaman sangat tipis 150ms hanya bila jawaban berasal dari cache/sapaan instan
    if (reactionSentAtMs > 0) {
      var elapsedSinceReact = Date.now() - reactionSentAtMs;
      if (elapsedSinceReact < 150) {
        try {
          Utilities.sleep(150 - elapsedSinceReact);
        } catch (reactSleepErr) {}
      }
    }
    var sendResult = sendMiposMessage_(
      settings,
      targetDestination,
      aiResult.answer,
      msg.isGroup,
      replySendOptions
    );
    if (sendResult.ok && !sendResult.skippedDuplicate) {
      recordWaSentQuota_(ss, settings.gemini_model || 'gemini-2.5-flash', 1);
    }

    // Langsung ubah reaksi pada pesan PENANYA menjadi centang hijau (✅) segera setelah jawaban terkirim,
    // atau hapus reaksi ⏳ bila pengiriman gagal agar tidak menggantung.
    if (
      getActiveWaProvider_(settings) === 'wapisender' &&
      String(settings.wapisender_react_processing || 'true').toLowerCase() !== 'false' &&
      msg.messageId &&
      effectiveSenderJid
    ) {
      if (sendResult.ok) {
        try {
          Utilities.sleep(200);
          var doneReactRes = sendWapisenderReaction_(
            settings,
            targetDestination,
            msg.isGroup,
            msg.messageId,
            effectiveSenderJid,
            '✅'
          );
          if (doneReactRes && doneReactRes.ok) {
            var chkConvKey = buildCheckmarkConvKey_(
              msg.isGroup,
              targetDestination,
              msg.senderId || effectiveSenderJid
            );
            registerActiveCheckmarkReaction_(
              settings,
              chkConvKey,
              targetDestination,
              msg.isGroup,
              msg.messageId,
              effectiveSenderJid
            );
          }
        } catch (doneReactErr) {}
      } else if (reactionSentAtMs > 0) {
        try {
          Utilities.sleep(150);
          sendWapisenderReaction_(
            settings,
            targetDestination,
            msg.isGroup,
            msg.messageId,
            effectiveSenderJid,
            ''
          );
        } catch (clearReactErr) {}
      }
    }

    var replySourceTag = aiResult.fromCache
      ? ' · Cache 0-Token'
      : aiResult.isSmallTalk
      ? ' · Sapaan Umum'
      : '';

    // Catat log ke tab ChatLogs (WITA)
    logChatInteraction_(ss, {
      chat_type: msg.isGroup ? 'group' : 'private',
      sender_id: msg.senderId,
      sender_name: (msg.senderName || msg.senderId) + ' [' + policy.label + ']',
      group_id: msg.groupId,
      group_name: msg.groupName,
      question: extracted.question,
      answer: aiResult.answer,
      citations: aiResult.citations.join('; '),
      status: sendResult.ok ? aiResult.status : 'ERROR',
      response_ms: Date.now() - startMs,
      error_detail: sendResult.ok ? '' : sendResult.error,
    });

    recordLastWebhookInfo_(ss, {
      timestamp_wita: formatWita_(new Date()),
      status: sendResult.ok ? aiResult.status : 'SEND_ERROR',
      reason: sendResult.ok
        ? 'Balasan terkirim [' +
          policy.label +
          ' · ' +
          getActiveWaProviderLabel_(settings) +
          replySourceTag +
          '].'
        : sendResult.error,
      chat_type: msg.isGroup ? 'group' : 'private',
      sender_id: msg.senderId,
      sender_name: msg.senderName,
      group_id: msg.groupId,
      group_name: msg.groupName,
      from_me: msg.fromMe,
      text_preview: msg.text.slice(0, 120),
      payload_keys: payloadKeys,
      send_ok: sendResult.ok,
      send_error: sendResult.error,
    });

    if (sendResult.ok) {
      try {
        flushPendingAdminErrorAlerts_(ss, settings);
      } catch (flushOkErr) {}
    } else {
      try {
        notifyAdminGroupSystemError_(
          ss,
          settings,
          'Pengiriman Balasan WA (duwd-tanya)',
          sendResult.error || 'Gagal mengirim balasan WhatsApp',
          (msg.isGroup ? 'Grup: ' + (msg.groupName || msg.groupId) : 'Japri') +
            ' · Penanya: ' +
            (msg.senderName || msg.senderId)
        );
      } catch (notifySendErr) {}
    }

    // 6E. Notifikasi update kuota & rincian pemakaian token pesan terakhir ke Grup WA Admin
    try {
      var contextOrigin =
        (msg.isGroup ? 'Grup: ' + (msg.groupName || msg.groupId) : 'Japri') +
        ' — ' +
        (msg.senderName || msg.senderId) +
        ' (' +
        policy.label +
        ')';
      var lastTxUsage = aiResult.usage
        ? {
            trigger: contextOrigin,
            inputTokens: aiResult.usage.inputTokens || 0,
            outputTokens: aiResult.usage.outputTokens || 0,
            totalTokens: aiResult.usage.totalTokens || 0,
            model: aiResult.usage.model || settings.gemini_model || '',
            keyLabel: aiResult.usage.keyLabel || '',
            timestampWita: formatWita_(new Date()),
          }
        : null;
      if (lastTxUsage) {
        saveLastUsageTx_(lastTxUsage);
      }
      if (
        sendResult.ok &&
        String(settings.quota_notify_enabled || 'true').toLowerCase() === 'true' &&
        String(settings.admin_group_id || '').trim()
      ) {
        if (getActiveWaProvider_(settings) === 'wapisender') {
          try {
            Utilities.sleep(250);
          } catch (sleepErr) {}
        }
        maybeNotifyAdminGroupQuota_(ss, settings, contextOrigin, lastTxUsage);
      }
    } catch (notifyErr) {}

    return jsonResponse_({
      ok: sendResult.ok,
      status: sendResult.ok ? aiResult.status : 'ERROR',
      role: policy.role,
      citations: aiResult.citations,
      error: sendResult.ok ? '' : sendResult.error,
    });
  } finally {
    SCRIPT_LOCK_HELD_ = false;
    try {
      scriptLock.releaseLock();
    } catch (relErr) {}
    try {
      if (queueCache) {
        var curQ = parseInt(queueCache.get('duwd_active_queue_count_v1') || '1', 10) || 1;
        queueCache.put('duwd_active_queue_count_v1', String(Math.max(0, curQ - 1)), 60);
      }
    } catch (qDecErr) {}
  }
}

function buildPayloadKeysSummary_(payload) {
  var payloadKeys = '';
  if (payload && typeof payload === 'object') {
    var topKeys = Object.keys(payload).filter(function (k) {
      return !/secret|token|api_?key|password/i.test(k);
    });
    payloadKeys = topKeys.join(', ');
    if (payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)) {
      var dataKeys = Object.keys(payload.data).filter(function (k) {
        return !/secret|token|api_?key|password/i.test(k);
      });
      if (dataKeys.length > 0) {
        payloadKeys += ' | data[' + dataKeys.join(', ') + ']';
      }
    }
  }
  return payloadKeys;
}

function recordLastWebhookInfo_(ss, infoObj) {
  try {
    saveSettingsMap_(ss, {
      last_webhook_info: JSON.stringify(infoObj),
    });
  } catch (e) {}
}

function recordIgnoredWebhookTrace_(infoObj) {
  try {
    CacheService.getScriptCache().put(
      'duwd_last_webhook_trace_v1',
      JSON.stringify(infoObj),
      21600
    );
  } catch (e) {}
}

function loadIgnoredWebhookTrace_() {
  try {
    var raw = CacheService.getScriptCache().get('duwd_last_webhook_trace_v1');
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function recordStatusWebhookTrace_(infoObj) {
  try {
    CacheService.getScriptCache().put(
      'duwd_last_status_trace_v1',
      JSON.stringify(infoObj),
      21600
    );
  } catch (e) {}
}

function loadStatusWebhookTrace_() {
  try {
    var raw = CacheService.getScriptCache().get('duwd_last_status_trace_v1');
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function parseBoolFlag_(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  var s = String(val === null || val === undefined ? '' : val)
    .trim()
    .toLowerCase();
  if (
    !s ||
    s === 'false' ||
    s === '0' ||
    s === 'no' ||
    s === 'off' ||
    s === 'null' ||
    s === 'undefined'
  ) {
    return false;
  }
  return s === 'true' || s === '1' || s === 'yes' || s === 'on';
}

function stripWaJidDomain_(rawJid) {
  return String(rawJid || '')
    .trim()
    .replace(/@s\.whatsapp\.net$/i, '')
    .replace(/@c\.us$/i, '')
    .replace(/@lid$/i, '')
    .replace(/:\d+$/, '');
}

/**
 * Menormalkan berbagai variasi struktur JSON Webhook MiPOS / ReChat / Baileys.
 */
function normalizeMiposMessage_(payload) {
  var root = payload && typeof payload === 'object' ? payload : {};
  var data =
    root.data && typeof root.data === 'object'
      ? root.data
      : root.payload && typeof root.payload === 'object'
      ? root.payload
      : root;

  if (data.payload && typeof data.payload === 'object' && !Array.isArray(data.payload)) {
    data = data.payload;
  } else if (data.msg && typeof data.msg === 'object' && !Array.isArray(data.msg)) {
    data = data.msg;
  }

  // Dukungan format Baileys messages array (messages[0])
  if (Array.isArray(data.messages) && data.messages[0]) {
    data = data.messages[0];
  } else if (Array.isArray(root.messages) && root.messages[0]) {
    data = root.messages[0];
  }

  var keyObj = data.key && typeof data.key === 'object' ? data.key : {};
  var baileysMsg = data.message && typeof data.message === 'object' ? data.message : null;
  // Buka pembungkus pesan sementara (Disappearing Messages / ViewOnce / DocumentWithCaption) di grup WA!
  if (baileysMsg) {
    if (baileysMsg.ephemeralMessage && baileysMsg.ephemeralMessage.message) {
      baileysMsg = baileysMsg.ephemeralMessage.message;
    } else if (baileysMsg.viewOnceMessage && baileysMsg.viewOnceMessage.message) {
      baileysMsg = baileysMsg.viewOnceMessage.message;
    } else if (baileysMsg.viewOnceMessageV2 && baileysMsg.viewOnceMessageV2.message) {
      baileysMsg = baileysMsg.viewOnceMessageV2.message;
    } else if (
      baileysMsg.documentWithCaptionMessage &&
      baileysMsg.documentWithCaptionMessage.message
    ) {
      baileysMsg = baileysMsg.documentWithCaptionMessage.message;
    }
  }

  var text = '';
  if (typeof data.message === 'string') {
    text = data.message;
  } else if (baileysMsg) {
    text =
      baileysMsg.conversation ||
      baileysMsg.text ||
      baileysMsg.body ||
      baileysMsg.message ||
      (baileysMsg.extendedTextMessage && baileysMsg.extendedTextMessage.text) ||
      (baileysMsg.imageMessage && baileysMsg.imageMessage.caption) ||
      (baileysMsg.videoMessage && baileysMsg.videoMessage.caption) ||
      (baileysMsg.documentMessage && baileysMsg.documentMessage.caption) ||
      (baileysMsg.buttonsResponseMessage && baileysMsg.buttonsResponseMessage.selectedDisplayText) ||
      (baileysMsg.listResponseMessage && baileysMsg.listResponseMessage.title) ||
      '';
  }
  if (!text) {
    var dataTextVal =
      typeof data.text === 'string'
        ? data.text
        : data.text && typeof data.text === 'object'
        ? data.text.body || data.text.text || data.text.caption || data.text.content || ''
        : '';
    var dataBodyVal =
      typeof data.body === 'string'
        ? data.body
        : data.body && typeof data.body === 'object' && typeof data.body.text === 'string'
        ? data.body.text
        : '';
    var rootTextVal =
      typeof root.text === 'string'
        ? root.text
        : root.text && typeof root.text === 'object' && typeof root.text.body === 'string'
        ? root.text.body
        : '';
    text =
      dataTextVal ||
      dataBodyVal ||
      data.pesan ||
      data.content ||
      data.caption ||
      (data.messageData && data.messageData.text) ||
      (typeof root.message === 'string' ? root.message : '') ||
      rootTextVal ||
      (typeof root.body === 'string' ? root.body : '') ||
      (typeof root.pesan === 'string' ? root.pesan : '') ||
      '';
  }

  // Deteksi otomatis nilai mana pun yang berakhiran @g.us di dalam keyObj / data / nested group / chat / info / root
  var scannedGroupJid = '';
  var scanTargets = [
    keyObj,
    data,
    data.group && typeof data.group === 'object' ? data.group : null,
    data.chat && typeof data.chat === 'object' ? data.chat : null,
    data.info && typeof data.info === 'object' ? data.info : null,
    root,
  ];
  for (var sIdx = 0; sIdx < scanTargets.length && !scannedGroupJid; sIdx++) {
    var obj = scanTargets[sIdx];
    if (!obj || typeof obj !== 'object') continue;
    var objKeys = Object.keys(obj);
    for (var kIdx = 0; kIdx < objKeys.length; kIdx++) {
      var val = obj[objKeys[kIdx]];
      if (typeof val === 'string' && val.indexOf('@g.us') !== -1) {
        scannedGroupJid = val.trim();
        break;
      }
    }
  }

  var remoteJid = String(
    scannedGroupJid ||
      keyObj.remoteJidAlt ||
      keyObj.remoteJid ||
      data.remoteJidAlt ||
      data.remoteJid ||
      data.chat_jid ||
      data.chatJid ||
      data.chat_id ||
      data.chatId ||
      data.group_jid ||
      data.groupJid ||
      data.group_id ||
      data.groupId ||
      data.jid ||
      (typeof data.group === 'string' ? data.group : '') ||
      (typeof data.chat === 'string' ? data.chat : '') ||
      root.group_id ||
      root.groupId ||
      root.chat_id ||
      ''
  ).trim();

  // Prioritaskan field nomor telepon asli (*Pn / *Alt / sender_phone) agar pengirim di SEMUA grup terdeteksi tepat
  var phoneJidCandidate = String(
    keyObj.participantPn ||
      keyObj.senderPn ||
      keyObj.participantAlt ||
      data.participantPn ||
      data.senderPn ||
      data.participantAlt ||
      data.sender_phone ||
      data.senderPhone ||
      data.phone ||
      data.number ||
      data.wa_number ||
      root.participantPn ||
      root.senderPn ||
      root.sender_phone ||
      root.phone ||
      root.number ||
      ''
  ).trim();

  // PENTING: Untuk pesan grup Wapisender, data.from sering berisi JID grup (@g.us),
  // sedangkan pengirim asli ada di data.sender_jid / data.senderJid / data.participant / data.author!
  var rawParticipantOrFrom = String(
    data.sender_jid ||
      data.senderJid ||
      keyObj.participant ||
      data.participant ||
      data.author ||
      data.sender ||
      root.sender_jid ||
      root.senderJid ||
      data.from ||
      data.pengirim ||
      root.sender ||
      root.from ||
      ''
  ).trim();

  var isGroup =
    parseBoolFlag_(data.isGroup || data.is_group || root.isGroup || root.is_group) ||
    Boolean(scannedGroupJid) ||
    remoteJid.indexOf('@g.us') !== -1 ||
    String(data.from || '').indexOf('@g.us') !== -1 ||
    rawParticipantOrFrom.indexOf('@g.us') !== -1;

  var finalGroupId = isGroup
    ? scannedGroupJid ||
      (remoteJid.indexOf('@g.us') !== -1
        ? remoteJid
        : String(data.from || '').indexOf('@g.us') !== -1
        ? String(data.from || '').trim()
        : rawParticipantOrFrom.indexOf('@g.us') !== -1
        ? rawParticipantOrFrom
        : remoteJid || rawParticipantOrFrom)
    : '';

  // Pastikan senderRaw tidak pernah berisi JID grup (@g.us) bila masih ada kandidat pengirim lain
  var cleanParticipantCandidate =
    rawParticipantOrFrom && rawParticipantOrFrom.indexOf('@g.us') === -1
      ? rawParticipantOrFrom
      : '';
  var senderRaw =
    (phoneJidCandidate && phoneJidCandidate.indexOf('@g.us') === -1 ? phoneJidCandidate : '') ||
    cleanParticipantCandidate ||
    (!isGroup ? remoteJid : '');

  var finalSenderId = stripWaJidDomain_(senderRaw);
  if (!finalSenderId && remoteJid && !isGroup) {
    finalSenderId = stripWaJidDomain_(remoteJid);
  }

  // Untuk balasan japri: pakai nomor telepon jika tersedia; bila pengirim hanya memakai @lid,
  // pertahankan akhiran @lid agar MiPOS tetap bisa mengirim balik ke chat tersebut.
  var replyTarget = '';
  if (!isGroup) {
    if (phoneJidCandidate) {
      replyTarget = stripWaJidDomain_(phoneJidCandidate);
    } else if (/@lid$/i.test(rawParticipantOrFrom)) {
      replyTarget = rawParticipantOrFrom;
    } else if (/@lid$/i.test(remoteJid)) {
      replyTarget = remoteJid;
    } else {
      replyTarget = finalSenderId || remoteJid;
    }
  }

  var senderName = String(
    data.from_name ||
      data.fromName ||
      data.senderName ||
      data.sender_name ||
      data.pushName ||
      data.push_name ||
      data.name ||
      data.nama ||
      root.from_name ||
      root.senderName ||
      root.pushName ||
      root.name ||
      finalSenderId ||
      'Pengguna WhatsApp'
  ).trim();

  var groupName = String(
    data.groupName ||
      data.group_name ||
      data.subject ||
      data.groupSubject ||
      root.groupName ||
      root.group_name ||
      ''
  ).trim();

  var fromMe = parseBoolFlag_(
    keyObj.fromMe !== undefined
      ? keyObj.fromMe
      : data.fromMe !== undefined
      ? data.fromMe
      : data.from_me !== undefined
      ? data.from_me
      : data.is_from_me !== undefined
      ? data.is_from_me
      : data.isFromMe !== undefined
      ? data.isFromMe
      : root.fromMe !== undefined
      ? root.fromMe
      : root.from_me !== undefined
      ? root.from_me
      : root.is_from_me !== undefined
      ? root.is_from_me
      : root.isFromMe
  );

  var rawDeviceOrSessionId = String(
    data.device_key ||
      data.deviceKey ||
      data.device_id ||
      data.deviceId ||
      data.session_id ||
      data.sessionId ||
      root.device_key ||
      root.deviceKey ||
      root.device_id ||
      root.deviceId ||
      root.session_id ||
      root.sessionId ||
      ''
  ).trim();

  var candidateId = String(
    keyObj.id ||
      data.messageId ||
      data.message_id ||
      data.msgId ||
      data.msg_id ||
      data.wamid ||
      root.messageId ||
      root.message_id ||
      data.id ||
      root.id ||
      ''
  ).trim();

  if (candidateId && rawDeviceOrSessionId && candidateId === rawDeviceOrSessionId) {
    candidateId = '';
  }

  var senderJid = String(
    data.sender_jid ||
      data.senderJid ||
      keyObj.participant ||
      data.participant ||
      root.sender_jid ||
      root.senderJid ||
      (!isGroup && remoteJid && remoteJid.indexOf('@') !== -1 ? remoteJid : '') ||
      (finalSenderId && /^\d{8,16}$/.test(finalSenderId)
        ? finalSenderId + '@s.whatsapp.net'
        : '')
  ).trim();

  return {
    messageId: candidateId,
    deviceId: rawDeviceOrSessionId,
    text: String(text || '').trim(),
    senderId: finalSenderId,
    senderJid: senderJid,
    replyTarget: replyTarget,
    senderName: senderName,
    groupId: finalGroupId,
    groupName: groupName,
    isGroup: isGroup,
    fromMe: fromMe,
  };
}

/**
 * Menghasilkan hash singkat deterministik (SHA-256 hex 24 karakter) untuk kunci CacheService.
 */
function shortHash_(str) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(str || ''),
    Utilities.Charset.UTF_8
  );
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var v = (bytes[i] + 256) % 256;
    hex += (v < 16 ? '0' : '') + v.toString(16);
  }
  return hex.slice(0, 24);
}

/**
 * Penjaga anti-doubel & anti-retry webhook secara atomik (LockService + CacheService).
 * Mencegah 1 pertanyaan dibalas lebih dari 1 kali saat MiPOS melakukan retry timeout
 * atau mengirim event ganda.
 */
function claimWebhookMessageOnce_(msg, targetDestination) {
  // Gunakan DocumentLock terpisah (durasi ~15ms) agar pengecekan duplikat TIDAK
  // terblokir oleh antrean FIFO ScriptLock yang sedang menunggu respons Gemini.
  var dedupLock = null;
  var gotLock = false;
  try {
    dedupLock = LockService.getDocumentLock();
    if (dedupLock) {
      gotLock = dedupLock.tryLock(5000);
    }
  } catch (e) {
    dedupLock = null;
  }

  try {
    var cache = CacheService.getScriptCache();

    // 1. Cek berdasarkan kombinasi messageId + tujuan + isi teks (TTL 10 menit)
    //    agar ID statis gateway tidak memblokir pertanyaan baru yang berbeda
    if (msg.messageId) {
      var idKey =
        'wh_mid_' +
        shortHash_(
          String(targetDestination || '') +
            '|' +
            String(msg.messageId) +
            '|' +
            normalizeText_(msg.text || '')
        );
      if (cache.get(idKey)) {
        return {
          allowed: false,
          reason: 'Duplikat webhook: messageId ' + msg.messageId + ' sudah diproses.',
        };
      }
      cache.put(idKey, '1', 600);
    }

    // 2. Cek berdasarkan sidik jari (tujuan + pengirim + teks pesan) selama 90 detik
    var fpRaw =
      String(targetDestination || '') +
      '|' +
      String(msg.senderId || '') +
      '|' +
      normalizeText_(msg.text || '');
    var fpKey = 'wh_fp_' + shortHash_(fpRaw);
    if (cache.get(fpKey)) {
      return {
        allowed: false,
        reason: 'Duplikat pesan identik dalam 90 detik (retry MiPOS diabaikan).',
      };
    }
    cache.put(fpKey, '1', 90);

    return { allowed: true, reason: '' };
  } finally {
    if (dedupLock && gotLock) {
      try {
        dedupLock.releaseLock();
      } catch (e) {}
    }
  }
}

/**
 * Mendeteksi kata pemicu "duwd-tanya" (bebas huruf besar/kecil, boleh di awal, tengah,
 * atau akhir pesan), lalu menghapus kata pemicu tersebut sambil mempertahankan seluruh
 * teks pertanyaan sebelum dan sesudahnya.
 */
function extractTriggeredQuestion_(messageText, triggerKeyword) {
  var raw = String(messageText || '').trim();
  var kw = String(triggerKeyword || 'duwd-tanya').trim();
  if (!raw || !kw) {
    return { matched: false, question: '' };
  }

  var escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Deteksi fleksibel (huruf besar/kecil bebas, opsional / atau ! di depan, di awal/tengah/akhir pesan)
  var detectRegex = new RegExp('[\\/!]?' + escaped, 'i');
  if (!detectRegex.test(raw)) {
    return { matched: false, question: '' };
  }

  var stripRegex = new RegExp('[\\/!]?' + escaped + '[:\\-,]*', 'gi');
  var cleanedQuestion = raw
    .replace(stripRegex, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.:;\-]+/, '')
    .trim();

  return {
    matched: true,
    question: cleanedQuestion,
  };
}

/**
 * ============================================================================
 * 3B. VALIDASI PENANYA 3 TINGKAT (SUPER ADMIN / ADMIN PENGURUS DUWD / PUBLIK)
 * ============================================================================
 */

function normalizeWaNumber_(raw) {
  var digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.indexOf('0062') === 0) {
    digits = '62' + digits.slice(4);
  } else if (digits.charAt(0) === '0') {
    digits = '62' + digits.slice(1);
  } else if (digits.charAt(0) === '8') {
    digits = '62' + digits;
  }
  return digits;
}

function parseWaNumberList_(rawText) {
  var out = {};
  String(rawText || '')
    .split(/[\n,;\s]+/)
    .forEach(function (part) {
      var norm = normalizeWaNumber_(part);
      if (norm.length >= 9 && norm.length <= 16) {
        out[norm] = true;
      }
    });
  return out;
}

/**
 * Mengambil nomor WA Admin (Pengurus DUWD) dari input manual + opsional Google Sheet sumber.
 * Hasil bacaan Google Sheet di-cache 10 menit agar cepat dan tidak membebani antrean.
 */
function loadAdminNumberMap_(settings) {
  var map = parseWaNumberList_(settings.admin_numbers || '');
  var dirSource = String(settings.admin_directory_sheet_url || '').trim();
  if (!dirSource) return map;

  var sheetId = extractDriveId_(dirSource);
  if (!sheetId) return map;

  var cacheKey = 'duwd_admin_dir_' + shortHash_(sheetId);
  try {
    var cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) {
      var arr = JSON.parse(cached);
      arr.forEach(function (num) {
        map[num] = true;
      });
      return map;
    }
  } catch (e) {}

  try {
    var dirSs = SpreadsheetApp.openById(sheetId);
    var extracted = {};
    dirSs.getSheets().forEach(function (sh) {
      var values = sh.getDataRange().getValues();
      if (!values || values.length === 0) return;
      for (var r = 0; r < values.length; r++) {
        for (var c = 0; c < values[r].length; c++) {
          var cell = String(values[r][c] || '').trim();
          if (!cell) continue;
          // Deteksi pola nomor telepon/WA Indonesia (08..., +628..., 628...)
          var matches = cell.match(/(?:\+?62|0)8[0-9\-\s]{7,14}/g);
          if (matches) {
            matches.forEach(function (m) {
              var n = normalizeWaNumber_(m);
              if (n.length >= 10 && n.length <= 15) {
                extracted[n] = true;
                map[n] = true;
              }
            });
          }
        }
      }
    });
    try {
      CacheService.getScriptCache().put(cacheKey, JSON.stringify(Object.keys(extracted)), 600);
    } catch (cErr) {}
  } catch (openErr) {}

  return map;
}

function resolveSenderAccessPolicy_(ss, senderId, settings) {
  var restrictionEnabled =
    String(settings.access_restriction_enabled || 'true').toLowerCase() !== 'false';
  var fullChunks = Math.max(4, Math.min(35, parseInt(settings.max_context_chunks || '22', 10) || 22));

  // Jika tombol pembatasan peran dinonaktifkan, semua penanya mendapat akses penuh tanpa batasan
  if (!restrictionEnabled) {
    return {
      role: 'OPEN_FULL',
      label: 'Umum (Tanpa Batasan)',
      bypassRateLimit: true,
      maxWords: 0,
      maxOutputTokens: 4096,
      maxChunks: fullChunks,
      maxReq: 9999,
      windowMin: 1,
      cooldownSec: 0,
    };
  }

  var normSender = normalizeWaNumber_(senderId);
  var superMap = parseWaNumberList_(settings.super_admin_numbers || '');

  if (normSender && superMap[normSender]) {
    return {
      role: 'SUPER_ADMIN',
      label: 'Super Admin',
      bypassRateLimit: true,
      maxWords: 0,
      maxOutputTokens: 4096,
      maxChunks: fullChunks,
      maxReq: 9999,
      windowMin: 1,
      cooldownSec: 0,
    };
  }

  var adminMap = loadAdminNumberMap_(settings);
  if (normSender && adminMap[normSender]) {
    var rawAdminWords = parseInt(settings.admin_max_words || '600', 10) || 600;
    // Naikkan otomatis bila masih memakai batas lama yang terlalu sempit (<= 180)
    var adminWords = Math.max(250, rawAdminWords <= 180 ? 600 : rawAdminWords);
    var rawAdminCooldown = parseInt(settings.admin_cooldown_seconds || '0', 10);
    // Hilangkan jeda lama (>= 8 dtk) agar tidak menghambat kecepatan balas
    var adminCooldown = isNaN(rawAdminCooldown) || rawAdminCooldown >= 8 ? 0 : Math.max(0, rawAdminCooldown);
    return {
      role: 'ADMIN',
      label: 'Admin DUWD',
      bypassRateLimit: adminCooldown === 0 && (parseInt(settings.admin_max_requests || '100', 10) || 100) >= 100,
      maxWords: adminWords,
      // Berikan ruang token lega (>= 2560 s/d 4096) agar data lengkap dari dokumen tidak pernah terpotong
      maxOutputTokens: Math.min(4096, Math.max(2560, Math.round(adminWords * 6))),
      maxChunks: Math.max(4, Math.min(35, parseInt(settings.admin_max_chunks || '18', 10) || 18)),
      maxReq: Math.max(30, parseInt(settings.admin_max_requests || '100', 10) || 100),
      windowMin: Math.max(1, parseInt(settings.admin_window_minutes || '5', 10) || 5),
      cooldownSec: adminCooldown,
    };
  }

  var rawPubWords = parseInt(settings.public_max_words || '350', 10) || 350;
  // Naikkan otomatis bila masih memakai batas lama yang terlalu sempit (<= 100)
  var pubWords = Math.max(200, rawPubWords <= 100 ? 350 : rawPubWords);
  var rawPubCooldown = parseInt(
    settings.public_cooldown_seconds || settings.rate_limit_cooldown_seconds || '0',
    10
  );
  // Hilangkan jeda lama (>= 8 dtk) agar respon cepat tanpa menunggu lama
  var pubCooldown = isNaN(rawPubCooldown) || rawPubCooldown >= 8 ? 0 : Math.max(0, rawPubCooldown);
  return {
    role: 'PUBLIC',
    label: 'Publik',
    bypassRateLimit: false,
    maxWords: pubWords,
    // Ruang token lega (>= 2048 s/d 3584) agar jawaban bersumber dokumen tampil utuh & lengkap
    maxOutputTokens: Math.min(3584, Math.max(2048, Math.round(pubWords * 6))),
    maxChunks: Math.max(4, Math.min(30, parseInt(settings.public_max_chunks || '12', 10) || 12)),
    maxReq: Math.max(
      20,
      parseInt(settings.public_max_requests || settings.rate_limit_max_requests || '60', 10) || 60
    ),
    windowMin: Math.max(
      1,
      parseInt(settings.public_window_minutes || settings.rate_limit_window_minutes || '5', 10) || 5
    ),
    cooldownSec: pubCooldown,
  };
}

/**
 * Pembatas Request (Rate Limiter) berbasis Google Sheets + re-entrant lock.
 */
function checkAndRecordRateLimit_(ss, actorKey, chatType, settings, policy) {
  return withScriptLock_(10000, function () {
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.RATE_LIMIT, SHEET_SCHEMAS.RateLimit);
    var rows = readSheetObjects_(sheet);

    var maxReq =
      policy && policy.maxReq
        ? policy.maxReq
        : Math.max(1, parseInt(settings.rate_limit_max_requests || '15', 10) || 15);
    var windowMin =
      policy && policy.windowMin
        ? policy.windowMin
        : Math.max(1, parseInt(settings.rate_limit_window_minutes || '5', 10) || 5);
    var cooldownSec =
      policy && policy.cooldownSec !== undefined
        ? policy.cooldownSec
        : Math.max(0, parseInt(settings.rate_limit_cooldown_seconds || '3', 10) || 3);

    var nowMs = Date.now();
    var nowWita = formatWita_(new Date(nowMs));
    var windowMs = windowMin * 60 * 1000;
    var cooldownMs = cooldownSec * 1000;

    var found = null;
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].actor_key || '') === actorKey) {
        found = rows[i];
        break;
      }
    }

    if (!found) {
      appendRowByHeader_(sheet, {
        actor_key: actorKey,
        chat_type: chatType,
        window_start_ms: nowMs,
        request_count: 1,
        last_request_ms: nowMs,
        last_request_wita: nowWita,
        blocked_count: 0,
      });
      return { allowed: true, reason: '', waitSeconds: 0 };
    }

    var windowStart = Number(found.window_start_ms) || 0;
    var reqCount = Number(found.request_count) || 0;
    var lastReq = Number(found.last_request_ms) || 0;
    var blockedCount = Number(found.blocked_count) || 0;

    // 1. Cek jeda minimum antar request (anti-spam cepat)
    if (cooldownMs > 0 && nowMs - lastReq < cooldownMs) {
      var remainCooldownSec = Math.max(1, Math.ceil((cooldownMs - (nowMs - lastReq)) / 1000));
      updateRowByHeader_(sheet, found._rowNumber, {
        blocked_count: blockedCount + 1,
        last_request_wita: nowWita,
      });
      return {
        allowed: false,
        waitSeconds: remainCooldownSec,
        reason: 'Jeda minimal ' + cooldownSec + ' detik (sisa ' + remainCooldownSec + ' detik).',
      };
    }

    // 2. Cek apakah jendela waktu sudah reset
    if (nowMs - windowStart >= windowMs) {
      updateRowByHeader_(sheet, found._rowNumber, {
        window_start_ms: nowMs,
        request_count: 1,
        last_request_ms: nowMs,
        last_request_wita: nowWita,
      });
      return { allowed: true, reason: '', waitSeconds: 0 };
    }

    // 3. Cek apakah jumlah request dalam jendela waktu melebihi batas
    if (reqCount >= maxReq) {
      var remainWindowSec = Math.max(1, Math.ceil((windowMs - (nowMs - windowStart)) / 1000));
      updateRowByHeader_(sheet, found._rowNumber, {
        blocked_count: blockedCount + 1,
        last_request_wita: nowWita,
      });
      return {
        allowed: false,
        waitSeconds: remainWindowSec,
        reason:
          'Melebihi ' +
          maxReq +
          ' permintaan dalam ' +
          windowMin +
          ' menit (tunggu ' +
          formatWaitDurationId_(remainWindowSec) +
          ').',
      };
    }

    // Izinkan dan tambah counter
    updateRowByHeader_(sheet, found._rowNumber, {
      request_count: reqCount + 1,
      last_request_ms: nowMs,
      last_request_wita: nowWita,
    });
    return { allowed: true, reason: '', waitSeconds: 0 };
  });
}

/**
 * ============================================================================
 * 3C. ADAPTER GATEWAY WHATSAPP MULTI-PROVIDER (WAPISENDER DEFAULT + RECHAT/MIPOS)
 * ============================================================================
 */

function getActiveWaProvider_(settings) {
  var raw = String((settings && settings.wa_provider) || 'wapisender')
    .trim()
    .toLowerCase();
  return raw === 'rechat' || raw === 'mipos' ? 'rechat' : 'wapisender';
}

function getActiveWaProviderLabel_(settings) {
  return getActiveWaProvider_(settings) === 'rechat' ? 'ReChat / MiPOS' : 'Wapisender';
}

function maskSecretToken_(raw) {
  var s = String(raw || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••' + s.slice(-2);
  return s.slice(0, 5) + '••••••' + s.slice(-4);
}

function buildGatewayStatusPayload_(settings) {
  var props = PropertiesService.getScriptProperties();
  var wapiKey = (props.getProperty('WAPISENDER_API_KEY') || '').trim();
  var miposKey = (props.getProperty('MIPOS_API_KEY') || '').trim();
  var provider = getActiveWaProvider_(settings);
  return {
    activeProvider: provider,
    activeProviderLabel: getActiveWaProviderLabel_(settings),
    hasWapisenderApiKey: Boolean(wapiKey),
    wapisenderApiKeyMasked: maskSecretToken_(wapiKey),
    wapisenderDeviceKey: String((settings && settings.wapisender_device_key) || '').trim(),
    wapisenderBaseUrl: String(
      (settings && settings.wapisender_base_url) || 'https://wapisender.id/api'
    ).trim(),
    hasMiposApiKey: Boolean(miposKey),
    miposApiKeyMasked: maskSecretToken_(miposKey),
    miposEndpoint: String(
      (settings && settings.mipos_send_endpoint) || 'https://wa.mipos.id/api/send-message'
    ).trim(),
    miposDeviceId: String((settings && settings.mipos_device_id) || '').trim(),
  };
}

function getWapisenderCredentials_(settings) {
  var props = PropertiesService.getScriptProperties();
  var apiKey = (props.getProperty('WAPISENDER_API_KEY') || '').trim();
  var baseUrl = String((settings && settings.wapisender_base_url) || 'https://wapisender.id/api')
    .trim()
    .replace(/\/+$/, '');
  var deviceKey = String((settings && settings.wapisender_device_key) || '').trim();
  return {
    apiKey: apiKey,
    baseUrl: baseUrl || 'https://wapisender.id/api',
    deviceKey: deviceKey,
  };
}

function wapisenderApiRequest_(settings, method, path, bodyObj, queryObj, reqOpts) {
  var cred = getWapisenderCredentials_(settings);
  if (!cred.apiKey) {
    return {
      ok: false,
      error:
        'WAPISENDER_API_KEY belum diatur. Simpan API Key Wapisender melalui Pengaturan → Bot & Gateway WA atau Script Properties.',
      data: null,
    };
  }
  var cleanPath = String(path || '').charAt(0) === '/' ? String(path) : '/' + String(path || '');
  var url = cred.baseUrl + cleanPath;
  var upperMethod = String(method || 'POST').toUpperCase();

  var fetchOpts = {
    method: upperMethod.toLowerCase(),
    headers: {
      Authorization: 'Bearer ' + cred.apiKey,
      Accept: 'application/json',
    },
    muteHttpExceptions: true,
  };

  if (upperMethod === 'GET') {
    var qs = ['api_key=' + encodeURIComponent(cred.apiKey)];
    if (cred.deviceKey) {
      qs.push('device_key=' + encodeURIComponent(cred.deviceKey));
    }
    if (queryObj && typeof queryObj === 'object') {
      Object.keys(queryObj).forEach(function (k) {
        if (queryObj[k] !== undefined && queryObj[k] !== null && queryObj[k] !== '') {
          qs.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(queryObj[k])));
        }
      });
    }
    url += (url.indexOf('?') === -1 ? '?' : '&') + qs.join('&');
  } else {
    var payload = {};
    if (bodyObj && typeof bodyObj === 'object') {
      Object.keys(bodyObj).forEach(function (k) {
        if (bodyObj[k] !== undefined) {
          payload[k] = bodyObj[k];
        }
      });
    }
    if (!payload.api_key) payload.api_key = cred.apiKey;
    if (cred.deviceKey && payload.device_key === undefined) {
      payload.device_key = cred.deviceKey;
    }
    fetchOpts.contentType = 'application/json';
    fetchOpts.payload = JSON.stringify(payload);
  }

  var max429Retries =
    reqOpts && typeof reqOpts.max429Retries === 'number'
      ? Math.max(0, Math.min(3, reqOpts.max429Retries))
      : 2;

  for (var attempt = 0; attempt <= max429Retries; attempt++) {
    try {
      var resp = UrlFetchApp.fetch(url, fetchOpts);
      var code = resp.getResponseCode();
      var rawText = resp.getContentText() || '';
      var parsed = null;
      try {
        parsed = JSON.parse(rawText);
      } catch (e) {}

      // Jika Wapisender membalas HTTP 429 (Too Many Attempts), tunggu sesuai Retry-After / backoff lalu coba ulang
      if (code === 429 && attempt < max429Retries) {
        var waitSec = attempt === 0 ? 3 : 6;
        try {
          var headers = resp.getAllHeaders ? resp.getAllHeaders() : {};
          var retryAfterRaw = headers['Retry-After'] || headers['retry-after'] || '';
          var parsedRetry = parseInt(String(retryAfterRaw || ''), 10);
          if (!isNaN(parsedRetry) && parsedRetry > 0) {
            waitSec = Math.max(2, Math.min(12, parsedRetry));
          }
        } catch (hdrErr) {}
        try {
          Utilities.sleep(waitSec * 1000);
        } catch (slErr) {}
        continue;
      }

      if (code >= 200 && code < 300) {
        if (
          parsed &&
          (parsed.status === false ||
            parsed.success === false ||
            parsed.ok === false ||
            String(parsed.status || '').toLowerCase() === 'error' ||
            String(parsed.status || '').toLowerCase() === 'failed')
        ) {
          var msgErr = parsed.message || parsed.msg || parsed.error || rawText.slice(0, 260);
          return {
            ok: false,
            error: 'Wapisender menolak permintaan: ' + String(msgErr),
            data: parsed,
            httpCode: code,
          };
        }
        return {
          ok: true,
          error: '',
          data: parsed !== null ? parsed : rawText,
          httpCode: code,
        };
      }

      var errDetail =
        (parsed && (parsed.message || parsed.error || parsed.msg)) || rawText.slice(0, 280);
      var errDetailLower = String(errDetail || '').toLowerCase();
      var isTransientReconnect =
        (code === 400 &&
          (errDetailLower.indexOf('must be connected') !== -1 ||
            errDetailLower.indexOf('not connected') !== -1)) ||
        code === 500 ||
        code === 502 ||
        code === 503 ||
        code === 504;
      if (isTransientReconnect && attempt < max429Retries) {
        try {
          Utilities.sleep(attempt === 0 ? 1500 : 3500);
        } catch (rcSleepErr) {}
        continue;
      }
      return {
        ok: false,
        error: 'Wapisender HTTP ' + code + ': ' + String(errDetail),
        data: parsed,
        httpCode: code,
      };
    } catch (err) {
      if (attempt < max429Retries) {
        try {
          Utilities.sleep(1500);
        } catch (sErr) {}
        continue;
      }
      return { ok: false, error: 'Gagal menghubungi Wapisender: ' + String(err), data: null };
    }
  }
  return { ok: false, error: 'Wapisender HTTP 429: Too Many Attempts.', data: null, httpCode: 429 };
}

/**
 * Mengirim pesan teks melalui Wapisender (`POST /api/message/send`) lengkap dengan
 * dukungan grup (`group`), japri (`to`), quote/reply (`quoted_id` + `quoted_participant`),
 * simulasi mengetik (`simulate_typing`), dan prioritas antrean (`is_priority`).
 */
function sendWapisenderMessage_(settings, target, messageText, isGroup, options) {
  var cred = getWapisenderCredentials_(settings);
  if (!cred.apiKey) {
    return {
      ok: false,
      error:
        'WAPISENDER_API_KEY belum diisi. Masukkan API Key Wapisender di Pengaturan → Bot & Gateway WA.',
    };
  }
  if (!cred.deviceKey) {
    return {
      ok: false,
      error:
        'Device Key Wapisender (format WAPI-XXXXXX) belum diisi di Pengaturan → Bot & Gateway WA.',
    };
  }

  // Penjaga lapisan akhir: cegah pengiriman ulang isi pesan identik ke tujuan sama dalam 30 detik
  var outDedupKey = 'wa_out_' + shortHash_(String(target || '') + '|' + String(messageText || ''));
  var outCache = null;
  try {
    outCache = CacheService.getScriptCache();
    if (outCache.get(outDedupKey)) {
      return { ok: true, error: '', skippedDuplicate: true };
    }
    outCache.put(outDedupKey, '1', 30);
  } catch (cacheErr) {}

  var opts = options && typeof options === 'object' ? options : {};
  var simulateTyping =
    opts.simulateTyping !== undefined
      ? Boolean(opts.simulateTyping)
      : String(settings.wapisender_simulate_typing || 'true').toLowerCase() !== 'false';
  var isPriority = opts.isPriority !== undefined ? Boolean(opts.isPriority) : true;
  var quoteEnabled =
    String(settings.wapisender_quote_reply || 'true').toLowerCase() !== 'false';

  var payload = {
    api_key: cred.apiKey,
    device_key: cred.deviceKey,
    message: String(messageText || ''),
    is_priority: isPriority,
    simulate_typing: simulateTyping,
  };

  var targetStr = String(target || '').trim();
  if (isGroup || targetStr.indexOf('@g.us') !== -1) {
    payload.group = targetStr;
  } else {
    payload.to = stripWaJidDomain_(targetStr) || targetStr;
  }

  var hasOptionalExtras = false;
  if (quoteEnabled && opts.quotedId) {
    payload.quoted_id = String(opts.quotedId).trim();
    if (opts.quotedParticipant) {
      var qp = String(opts.quotedParticipant).trim();
      if (qp.indexOf('@') === -1 && /^\d{8,16}$/.test(qp)) qp += '@s.whatsapp.net';
      payload.quoted_participant = qp;
    }
    hasOptionalExtras = true;
  }
  if (opts.tagAll) {
    payload.tag_all = true;
    hasOptionalExtras = true;
  }
  if (Array.isArray(opts.mentions) && opts.mentions.length > 0) {
    payload.mentions = opts.mentions;
    hasOptionalExtras = true;
  }

  var res = wapisenderApiRequest_(settings, 'POST', '/message/send', payload, null, {
    max429Retries: 2,
  });

  // Fallback otomatis: bila gagal bukan karena 429 saat memakai quoted_id / simulate_typing,
  // beri jeda 1,2 detik lalu coba ulang 1x dengan payload minimal bersih
  if (!res.ok && res.httpCode !== 429 && (hasOptionalExtras || simulateTyping)) {
    try {
      Utilities.sleep(1200);
    } catch (slErr) {}
    var fallbackPayload = {
      api_key: cred.apiKey,
      device_key: cred.deviceKey,
      message: String(messageText || ''),
      is_priority: true,
      simulate_typing: false,
    };
    if (payload.group) fallbackPayload.group = payload.group;
    else fallbackPayload.to = payload.to;
    var retryRes = wapisenderApiRequest_(settings, 'POST', '/message/send', fallbackPayload, null, {
      max429Retries: 1,
    });
    if (retryRes.ok) {
      res = retryRes;
    }
  }

  if (!res.ok && outCache) {
    try {
      outCache.remove(outDedupKey);
    } catch (e) {}
  }
  return { ok: res.ok, error: res.error || '', data: res.data };
}

/**
 * Helper lengkap Wapisender Messaging & Utility sesuai wapisender.id/api-docs.
 */
function sendWapisenderReaction_(settings, target, isGroup, messageId, senderJid, emoji) {
  if (!messageId || emoji === undefined || emoji === null) {
    return { ok: false, error: 'message_id dan emoji wajib diisi.' };
  }
  var payload = {
    message_id: String(messageId).trim(),
    emoji: String(emoji).trim(),
  };
  var targetStr = String(target || '').trim();
  if (isGroup || targetStr.indexOf('@g.us') !== -1) {
    payload.group = targetStr;
  } else {
    payload.to = targetStr;
  }
  if (senderJid) {
    var sj = String(senderJid).trim();
    if (sj.indexOf('@') === -1 && /^\d{8,16}$/.test(sj)) sj += '@s.whatsapp.net';
    payload.sender_jid = sj;
  }
  // Reaksi bersifat opsional: jangan retry jika terkena 429 agar jatah rate-limit disimpan untuk balasan utama
  return wapisenderApiRequest_(settings, 'POST', '/message/reaction', payload, null, {
    max429Retries: 0,
  });
}

/**
 * ============================================================================
 * MANAJEMEN SIKLUS REAKSI CENTANG HIJAU (✅) OTOMATIS
 * - Maksimal hanya 1 reaksi ✅ aktif (yang terakhir) per percakapan penanya.
 * - Jika penanya menanggapi balik, reaksi ✅ otomatis dihapus 2 menit kemudian.
 * ============================================================================
 */
var ACTIVE_CHECKMARKS_PROP_KEY_ = 'DUWD_ACTIVE_CHECKMARKS_V1';
var CHECKMARK_CLEAR_DELAY_MS_ = 2 * 60 * 1000; // 2 menit setelah penanya menanggapi balik

function buildCheckmarkConvKey_(isGroup, chatTarget, senderIdOrJid) {
  var targetClean = String(chatTarget || '').trim();
  var chatScope = isGroup
    ? 'grp:' + targetClean
    : 'prv:' + (normalizeWaNumber_(targetClean) || targetClean);
  var senderScope =
    normalizeWaNumber_(senderIdOrJid) || String(senderIdOrJid || '').trim();
  return chatScope + '|' + senderScope;
}

function loadActiveCheckmarksMap_() {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(ACTIVE_CHECKMARKS_PROP_KEY_);
    if (!raw) return {};
    var parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch (e) {}
  return {};
}

function saveActiveCheckmarksMap_(map) {
  try {
    var safeMap = map && typeof map === 'object' ? map : {};
    var now = Date.now();
    var maxAgeMs = 7 * 24 * 60 * 60 * 1000;
    var keys = Object.keys(safeMap);
    // Pangkas entri kadaluarsa > 7 hari
    for (var i = 0; i < keys.length; i++) {
      var rec = safeMap[keys[i]];
      if (!rec || !rec.messageId || (rec.answeredAtMs && now - rec.answeredAtMs > maxAgeMs)) {
        delete safeMap[keys[i]];
      }
    }
    // Batasi maksimal 120 entri terbaru agar ScriptProperties tetap sangat ringan
    var remainKeys = Object.keys(safeMap);
    if (remainKeys.length > 120) {
      remainKeys.sort(function (a, b) {
        return Number((safeMap[b] && safeMap[b].answeredAtMs) || 0) - Number((safeMap[a] && safeMap[a].answeredAtMs) || 0);
      });
      for (var k = 120; k < remainKeys.length; k++) {
        delete safeMap[remainKeys[k]];
      }
    }
    PropertiesService.getScriptProperties().setProperty(
      ACTIVE_CHECKMARKS_PROP_KEY_,
      JSON.stringify(safeMap)
    );
  } catch (e) {}
}

function scheduleCheckmarkCleanupTrigger_(delayMs) {
  try {
    if (typeof ScriptApp === 'undefined') return false;
    var triggers = ScriptApp.getProjectTriggers();
    for (var i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === 'cleanupExpiredCheckmarkReactions') {
        try {
          ScriptApp.deleteTrigger(triggers[i]);
        } catch (delErr) {}
      }
    }
    var waitMs = Math.max(60000, Number(delayMs || CHECKMARK_CLEAR_DELAY_MS_));
    ScriptApp.newTrigger('cleanupExpiredCheckmarkReactions')
      .timeBased()
      .after(waitMs)
      .create();
    return true;
  } catch (e) {
    return false;
  }
}

function registerActiveCheckmarkReaction_(settings, convKey, target, isGroup, messageId, senderJid) {
  if (!convKey || !messageId) return;
  var map = loadActiveCheckmarksMap_();
  var prev = map[convKey];
  // Pastikan hanya ada 1 reaksi ✅ (yaitu yang terakhir) dalam percakapan ini
  if (prev && prev.messageId && prev.messageId !== String(messageId).trim()) {
    try {
      Utilities.sleep(600);
      sendWapisenderReaction_(
        settings,
        prev.target || target,
        Boolean(prev.isGroup),
        prev.messageId,
        prev.senderJid || senderJid,
        ''
      );
    } catch (ePrev) {}
  }
  map[convKey] = {
    target: String(target || '').trim(),
    isGroup: Boolean(isGroup),
    messageId: String(messageId).trim(),
    senderJid: String(senderJid || '').trim(),
    answeredAtMs: Date.now(),
    repliedBackAtMs: 0,
    clearAfterMs: 0,
  };
  saveActiveCheckmarksMap_(map);
}

function flushExpiredCheckmarksNow_(settingsOpt) {
  var map = loadActiveCheckmarksMap_();
  var keys = Object.keys(map);
  if (keys.length === 0) return { cleared: 0, pendingNextMs: 0 };

  var now = Date.now();
  var dueKeys = [];
  var earliestPendingMs = 0;

  for (var i = 0; i < keys.length; i++) {
    var rec = map[keys[i]];
    if (!rec || !rec.clearAfterMs) continue;
    if (now >= rec.clearAfterMs) {
      dueKeys.push(keys[i]);
    } else if (!earliestPendingMs || rec.clearAfterMs < earliestPendingMs) {
      earliestPendingMs = rec.clearAfterMs;
    }
  }

  var cleared = 0;
  if (dueKeys.length > 0) {
    var settings = settingsOpt;
    if (!settings) {
      try {
        var ss = getSpreadsheet_();
        settings = getSettingsMap_(ss);
      } catch (eSs) {
        settings = {};
      }
    }
    if (getActiveWaProvider_(settings) === 'wapisender') {
      for (var d = 0; d < dueKeys.length; d++) {
        var dk = dueKeys[d];
        var item = map[dk];
        if (!item) continue;
        try {
          sendWapisenderReaction_(
            settings,
            item.target,
            Boolean(item.isGroup),
            item.messageId,
            item.senderJid,
            ''
          );
        } catch (eClear) {}
        delete map[dk];
        cleared++;
        if (d < dueKeys.length - 1) {
          try {
            Utilities.sleep(600);
          } catch (eSleep) {}
        }
      }
      saveActiveCheckmarksMap_(map);
    }
  }

  return {
    cleared: cleared,
    pendingNextMs: earliestPendingMs > now ? earliestPendingMs - now : 0,
  };
}

function handleAskerIncomingMessageForCheckmarks_(msg, isTriggeredQuestion) {
  if (!msg || msg.fromMe) return;
  var map = loadActiveCheckmarksMap_();
  var keys = Object.keys(map);
  if (keys.length === 0) return;

  var now = Date.now();
  var targetDest = msg.isGroup ? msg.groupId : msg.replyTarget || msg.senderId;
  var convKey = buildCheckmarkConvKey_(msg.isGroup, targetDest, msg.senderId || msg.senderJid);
  var existing = map[convKey];

  // Cek apakah ada entri lain yang sudah lewat 2 menit dan perlu segera dihapus
  var hasAnyDue = false;
  for (var i = 0; i < keys.length; i++) {
    var r = map[keys[i]];
    if (r && r.clearAfterMs && now >= r.clearAfterMs) {
      hasAnyDue = true;
      break;
    }
  }

  var settings = null;
  if (hasAnyDue || (existing && isTriggeredQuestion && existing.messageId !== msg.messageId)) {
    try {
      var ss = getSpreadsheet_();
      settings = getSettingsMap_(ss);
      if (!String(settings.wapisender_device_key || '').trim() && msg.deviceId) {
        settings.wapisender_device_key = msg.deviceId;
      }
    } catch (e) {
      settings = {};
    }
  }

  if (hasAnyDue && settings) {
    flushExpiredCheckmarksNow_(settings);
    map = loadActiveCheckmarksMap_();
    existing = map[convKey];
  }

  if (!existing || !existing.messageId || existing.messageId === msg.messageId) {
    return;
  }

  if (isTriggeredQuestion) {
    // Penanya langsung bertanya pertanyaan baru -> hapus ✅ lama segera agar hanya 1 ✅ terakhir
    if (settings && getActiveWaProvider_(settings) === 'wapisender') {
      try {
        sendWapisenderReaction_(
          settings,
          existing.target,
          Boolean(existing.isGroup),
          existing.messageId,
          existing.senderJid,
          ''
        );
      } catch (eOld) {}
    }
    delete map[convKey];
    saveActiveCheckmarksMap_(map);
  } else {
    // Penanya menanggapi balik (chat lanjutan non-trigger) -> jadwalkan hapus ✅ dalam 2 menit
    if (!existing.repliedBackAtMs) {
      existing.repliedBackAtMs = now;
      existing.clearAfterMs = now + CHECKMARK_CLEAR_DELAY_MS_;
      map[convKey] = existing;
      saveActiveCheckmarksMap_(map);
      scheduleCheckmarkCleanupTrigger_(CHECKMARK_CLEAR_DELAY_MS_ + 5000);
    }
  }
}

/**
 * Fungsi global untuk Time-Based Trigger otomatis Apps Script:
 * Menghapus reaksi ✅ pada pesan yang sudah lewat 2 menit sejak penanya menanggapi balik.
 * (Dapat juga dijalankan 1x secara manual dari editor Apps Script untuk memberi izin trigger.)
 */
function cleanupExpiredCheckmarkReactions() {
  var result = flushExpiredCheckmarksNow_(null);
  try {
    if (typeof ScriptApp !== 'undefined') {
      var triggers = ScriptApp.getProjectTriggers();
      for (var i = 0; i < triggers.length; i++) {
        if (triggers[i].getHandlerFunction() === 'cleanupExpiredCheckmarkReactions') {
          try {
            ScriptApp.deleteTrigger(triggers[i]);
          } catch (delErr) {}
        }
      }
      if (result.pendingNextMs > 0) {
        scheduleCheckmarkCleanupTrigger_(result.pendingNextMs + 5000);
      }
    }
  } catch (e) {}
  return result;
}

function sendWapisenderMedia_(settings, target, isGroup, opts) {
  var o = opts || {};
  var payload = {
    caption: o.caption || '',
    filename: o.filename || undefined,
    mimetype: o.mimetype || undefined,
    file_url: o.fileUrl || undefined,
    media_data: o.mediaData || undefined,
  };
  var targetStr = String(target || '').trim();
  if (isGroup || targetStr.indexOf('@g.us') !== -1) {
    payload.group = targetStr;
  } else {
    payload.to = targetStr;
  }
  return wapisenderApiRequest_(settings, 'POST', '/message/media', payload);
}

function sendWapisenderLocation_(settings, target, isGroup, opts) {
  var o = opts || {};
  var payload = {
    lat: o.lat,
    long: o.long,
    name: o.name || '',
    address: o.address || '',
  };
  var targetStr = String(target || '').trim();
  if (isGroup || targetStr.indexOf('@g.us') !== -1) {
    payload.group = targetStr;
  } else {
    payload.to = targetStr;
  }
  return wapisenderApiRequest_(settings, 'POST', '/message/location', payload);
}

function sendWapisenderContact_(settings, target, isGroup, opts) {
  var o = opts || {};
  var payload = {
    contact_name: o.contactName || '',
    contact_number: o.contactNumber || '',
  };
  var targetStr = String(target || '').trim();
  if (isGroup || targetStr.indexOf('@g.us') !== -1) {
    payload.group = targetStr;
  } else {
    payload.to = targetStr;
  }
  return wapisenderApiRequest_(settings, 'POST', '/message/contact', payload);
}

function sendWapisenderPoll_(settings, target, isGroup, opts) {
  var o = opts || {};
  var payload = {
    question: o.question || '',
    options: Array.isArray(o.options) ? o.options : [],
    max_validators: o.maxValidators || 1,
  };
  var targetStr = String(target || '').trim();
  if (isGroup || targetStr.indexOf('@g.us') !== -1) {
    payload.group = targetStr;
  } else {
    payload.to = targetStr;
  }
  return wapisenderApiRequest_(settings, 'POST', '/message/poll', payload);
}

function deleteWapisenderMessage_(settings, target, isGroup, messageId, senderJid, deleteType) {
  var payload = {
    message_id: String(messageId || '').trim(),
    delete_type: deleteType || 'everyone',
  };
  var targetStr = String(target || '').trim();
  if (isGroup || targetStr.indexOf('@g.us') !== -1) {
    payload.group = targetStr;
  } else {
    payload.to = targetStr;
  }
  if (senderJid) {
    payload.sender_jid = String(senderJid).trim();
  }
  return wapisenderApiRequest_(settings, 'POST', '/message/delete', payload);
}

var CACHED_GROUPS_PROP_KEY_ = 'DUWD_CACHED_GROUPS_V1';
var CACHED_GROUPS_AT_PROP_KEY_ = 'DUWD_CACHED_GROUPS_AT_V1';
var PENDING_ADMIN_ALERTS_PROP_KEY_ = 'DUWD_PENDING_ADMIN_ALERTS_V1';
var WATCHDOG_LAST_STATE_PROP_KEY_ = 'DUWD_WATCHDOG_LAST_STATE_V1';

function saveCachedGroupsSnapshot_(groupsList) {
  try {
    if (!Array.isArray(groupsList) || groupsList.length === 0) return;
    var slim = groupsList.slice(0, 120).map(function (g) {
      return {
        jid: String(g.jid || ''),
        name: String(g.name || '').slice(0, 90),
        topic: '',
        owner: '',
        participantsCount: Number(g.participantsCount) || 0,
      };
    });
    var jsonStr = JSON.stringify(slim);
    while (jsonStr.length > 7800 && slim.length > 10) {
      slim = slim.slice(0, Math.floor(slim.length * 0.8));
      jsonStr = JSON.stringify(slim);
    }
    var props = PropertiesService.getScriptProperties();
    props.setProperty(CACHED_GROUPS_PROP_KEY_, jsonStr);
    props.setProperty(CACHED_GROUPS_AT_PROP_KEY_, formatWita_(new Date()));
  } catch (e) {}
}

function loadCachedGroupsSnapshot_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var raw = props.getProperty(CACHED_GROUPS_PROP_KEY_);
    var at = props.getProperty(CACHED_GROUPS_AT_PROP_KEY_) || '';
    if (!raw) return { groups: [], cachedAtWita: '' };
    var parsed = JSON.parse(raw);
    return {
      groups: Array.isArray(parsed) ? parsed : [],
      cachedAtWita: at,
    };
  } catch (e) {
    return { groups: [], cachedAtWita: '' };
  }
}

/**
 * Mendiagnosa error secara otomatis ke bahasa Indonesia yang jelas:
 * Error apa, apa penyebabnya, dan langkah solusi cepat bagi Admin.
 */
function diagnoseBotError_(contextName, rawError) {
  var err = String(rawError || 'Error tidak dikenal').trim();
  var lower = err.toLowerCase();
  var ctx = String(contextName || 'Layanan DUWD - WA BOT').trim();

  if (
    lower.indexOf('http 500') !== -1 ||
    lower.indexOf('service returned error: 500') !== -1 ||
    lower.indexOf('http 502') !== -1 ||
    lower.indexOf('http 503') !== -1 ||
    lower.indexOf('http 504') !== -1
  ) {
    return {
      code: 'WAPISENDER_5XX',
      title: 'Server / Mesin WhatsApp Wapisender Error (HTTP 500)',
      cause:
        'Sesi mesin WhatsApp pada server Wapisender sedang macet (zombie session) atau server internal Wapisender mengalami gangguan sementara—meskipun status di database masih tertulis "connected". Kondisi ini juga menyebabkan pesan duwd-tanya tidak masuk/tidak dibalas.',
      solution:
        '1) Error HTTP 500 ini berasal dari server/sesi Wapisender (bukan bug portal).\n2) Buka dashboard https://wapisender.id → menu Perangkat (Devices) → klik Disconnect pada perangkat bot, tunggu 10 detik, lalu hubungkan / Scan QR ulang dari HP WA Bot.\n3) Jika seluruh perangkat di Wapisender tetap HTTP 500 (server Wapisender sedang gangguan), Anda bisa beralih sementara ke gateway cadangan "ReChat / MiPOS" di menu Pengaturan → Bot & Gateway WA.',
      context: ctx,
      raw: err.slice(0, 260),
    };
  }

  if (
    lower.indexOf('must be connected') !== -1 ||
    lower.indexOf('not connected') !== -1 ||
    lower.indexOf('disconnected') !== -1
  ) {
    return {
      code: 'WAPISENDER_DISCONNECTED',
      title: 'Perangkat WhatsApp Bot Terputus (Disconnected)',
      cause:
        'Tautan WhatsApp pada perangkat Wapisender terputus atau logout dari HP, sehingga bot tidak bisa membaca pesan masuk maupun mengirim balasan.',
      solution:
        '1) Buka dashboard Wapisender → menu Perangkat.\n2) Scan ulang QR Code menggunakan HP WhatsApp Bot DUWD.\n3) Setelah status Connected, uji kirim "duwd-tanya halo" di WA.',
      context: ctx,
      raw: err.slice(0, 260),
    };
  }

  var ctxLower = ctx.toLowerCase();
  var isGeminiErr =
    lower.indexOf('gemini') !== -1 ||
    lower.indexOf('resource_exhausted') !== -1 ||
    lower.indexOf('quota') !== -1 ||
    lower.indexOf('kuota') !== -1;
  if (
    lower.indexOf('too many attempts') !== -1 ||
    (!isGeminiErr && lower.indexOf('too many requests') !== -1) ||
    (!isGeminiErr &&
      lower.indexOf('429') !== -1 &&
      (lower.indexOf('wapisender') !== -1 ||
        ctxLower.indexOf('wapisender') !== -1 ||
        ctxLower.indexOf('grup') !== -1 ||
        ctxLower.indexOf('validasi') !== -1 ||
        ctxLower.indexOf('kirim') !== -1))
  ) {
    return {
      code: 'WAPISENDER_429',
      title: 'Batas Kecepatan Request Wapisender Tercapai (HTTP 429)',
      cause: 'Terlalu banyak permintaan API Wapisender dikirim dalam waktu bersamaan.',
      solution:
        'Tunggu 30–60 detik lalu coba lagi. Untuk cek nomor atau tambah peserta massal, gunakan batch lebih kecil dan jeda aman.',
      context: ctx,
      raw: err.slice(0, 260),
    };
  }

  if (
    lower.indexOf('api_key_invalid') !== -1 ||
    lower.indexOf('api key not valid') !== -1 ||
    lower.indexOf('permission_denied') !== -1
  ) {
    return {
      code: 'GEMINI_INVALID_KEY',
      title: 'API Key Gemini Tidak Valid / Ditolak',
      cause: 'Salah satu kunci API Gemini kadaluarsa, salah salin, atau dinonaktifkan di Google AI Studio.',
      solution:
        'Buka bot.duwd.web.id → Pengaturan → API Key AI, hapus/ganti kunci yang berstatus INVALID dengan API Key baru yang aktif.',
      context: ctx,
      raw: err.slice(0, 260),
    };
  }

  if (lower.indexOf('quota') !== -1 || lower.indexOf('kuota') !== -1 || lower.indexOf('429') !== -1) {
    return {
      code: 'GEMINI_QUOTA',
      title: 'Batas Kuota / Trafik Gemini AI Tercapai',
      cause: 'Lonjakan permintaan per menit (RPM/TPM) atau batas kuota harian API Key Gemini tercapai.',
      solution:
        '1) Buka Pengaturan → API Key AI → klik "Reset Semua Status Limit" bila limit hanya sementara.\n2) Tambahkan API Key cadangan baru jika semua kuota harian benar-benar habis.',
      context: ctx,
      raw: err.slice(0, 260),
    };
  }

  if (lower.indexOf('bot sedang nonaktif') !== -1 || lower.indexOf('bot_active') !== -1) {
    return {
      code: 'BOT_DISABLED',
      title: 'Layanan Bot Sedang Nonaktif',
      cause: 'Sakelar Status Layanan Bot di menu Pengaturan sedang dalam posisi Nonaktif.',
      solution: 'Buka Pengaturan → Bot & Gateway WA → ubah Status Layanan Bot menjadi Aktif lalu klik Simpan.',
      context: ctx,
      raw: err.slice(0, 260),
    };
  }

  return {
    code: 'GENERAL_ERROR',
    title: 'Gangguan Operasional pada ' + ctx,
    cause: 'Terjadi kendala teknis saat memproses permintaan pada layanan backend atau gateway.',
    solution:
      '1) Buka bot.duwd.web.id → Pengaturan → klik "Cek Kesehatan Bot & Reconnect WA".\n2) Periksa status perangkat di dashboard Wapisender dan status API Key Gemini.\n3) Periksa tab Riwayat untuk detail log terakhir.',
    context: ctx,
    raw: err.slice(0, 260),
  };
}

function enqueuePendingAdminAlert_(alertObj) {
  try {
    var props = PropertiesService.getScriptProperties();
    var raw = props.getProperty(PENDING_ADMIN_ALERTS_PROP_KEY_);
    var list = [];
    if (raw) {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    }
    if (list.length > 0 && list[list.length - 1].code === alertObj.code) {
      list[list.length - 1] = alertObj;
    } else {
      list.push(alertObj);
    }
    if (list.length > 5) {
      list = list.slice(list.length - 5);
    }
    props.setProperty(PENDING_ADMIN_ALERTS_PROP_KEY_, JSON.stringify(list));
  } catch (e) {}
}

/**
 * Mengirim notifikasi error lengkap (Error, Penyebab, Solusi) ke Grup WA Admin.
 * Anti-spam 10 menit per jenis error. Jika WA sedang down (HTTP 500), laporan otomatis
 * disimpan ke antrean dan dikirim segera begitu bot/Wapisender pulih kembali!
 */
function notifyAdminGroupSystemError_(ss, settings, contextName, rawError, extraDetail) {
  var diag = diagnoseBotError_(contextName, rawError);
  var nowWita = formatWita_(new Date());

  try {
    var cfg = settings || getSettingsMap_(ss || getSpreadsheet_());
    var groupId = String(cfg.admin_group_id || '').trim();
    if (!groupId) return { sent: false, queued: false, diagnosis: diag };

    var dedupKey = 'duwd_err_alert_' + diag.code;
    var cache = CacheService.getScriptCache();
    if (cache.get(dedupKey)) {
      return { sent: false, queued: false, skippedDedup: true, diagnosis: diag };
    }
    cache.put(dedupKey, '1', 600);

    var lines = [
      '🚨 *LAPORAN GANGGUAN DUWD - WA BOT*',
      '*Waktu:* ' + nowWita,
      '*Bagian:* ' + diag.context,
      '',
      '*Error:* ' + diag.title,
      '*Penyebab:* ' + diag.cause,
      '',
      '*Solusi Cepat:*',
      diag.solution,
    ];
    if (extraDetail) {
      lines.push('');
      lines.push('_Konteks: ' + String(extraDetail).slice(0, 140) + '_');
    }
    lines.push('_Detail Teknis: ' + diag.raw + '_');

    var messageBody = lines.join('\n');
    var isGroup = groupId.indexOf('@g.us') !== -1 || groupId.indexOf('-') !== -1;
    var sendRes = sendMiposMessage_(cfg, groupId, messageBody, isGroup, {
      simulateTyping: false,
      isPriority: true,
    });

    if (sendRes && sendRes.ok) {
      if (!sendRes.skippedDuplicate) {
        try {
          recordWaSentQuota_(ss || getSpreadsheet_(), cfg.gemini_model || 'gemini-2.5-flash', 1);
        } catch (qE) {}
      }
      return { sent: true, queued: false, diagnosis: diag };
    }

    enqueuePendingAdminAlert_({
      code: diag.code,
      timeWita: nowWita,
      title: diag.title,
      cause: diag.cause,
      solution: diag.solution,
      context: diag.context,
      raw: diag.raw,
    });
    return { sent: false, queued: true, diagnosis: diag };
  } catch (e) {
    enqueuePendingAdminAlert_({
      code: diag.code,
      timeWita: nowWita,
      title: diag.title,
      cause: diag.cause,
      solution: diag.solution,
      context: diag.context,
      raw: diag.raw,
    });
    return { sent: false, queued: true, diagnosis: diag };
  }
}

function flushPendingAdminErrorAlerts_(ss, settings) {
  try {
    var props = PropertiesService.getScriptProperties();
    var raw = props.getProperty(PENDING_ADMIN_ALERTS_PROP_KEY_);
    if (!raw) return 0;
    var list = JSON.parse(raw);
    if (!Array.isArray(list) || list.length === 0) {
      props.deleteProperty(PENDING_ADMIN_ALERTS_PROP_KEY_);
      return 0;
    }
    var cfg = settings || getSettingsMap_(ss || getSpreadsheet_());
    var groupId = String(cfg.admin_group_id || '').trim();
    if (!groupId) return 0;

    var latest = list[list.length - 1];
    var lines = [
      '✅ *DUWD - WA BOT SUDAH PULIH & AKTIF KEMBALI*',
      '*Waktu Pulih:* ' + formatWita_(new Date()),
      '',
      'Sebelumnya sempat terjadi ' + list.length + ' gangguan saat koneksi WA terputus:',
      '• *Waktu Gangguan:* ' + (latest.timeWita || '-'),
      '• *Bagian:* ' + (latest.context || '-'),
      '• *Error:* ' + (latest.title || '-'),
      '• *Penyebab:* ' + (latest.cause || '-'),
      '',
      '*Rekomendasi Pencegahan:*',
      latest.solution || 'Pastikan sesi perangkat Wapisender tetap stabil.',
    ];
    var isGroup = groupId.indexOf('@g.us') !== -1 || groupId.indexOf('-') !== -1;
    var res = sendMiposMessage_(cfg, groupId, lines.join('\n'), isGroup, {
      simulateTyping: false,
      isPriority: true,
    });
    if (res && res.ok) {
      props.deleteProperty(PENDING_ADMIN_ALERTS_PROP_KEY_);
      return list.length;
    }
    return 0;
  } catch (e) {
    return 0;
  }
}

function fetchWapisenderGroups_(settings) {
  var cred = getWapisenderCredentials_(settings);
  if (!cred.deviceKey) {
    throw new Error(
      'Device Key Wapisender (WAPI-XXXXXX) belum diisi di Pengaturan → Bot & Gateway WA.'
    );
  }
  var res = wapisenderApiRequest_(settings, 'POST', '/device/groups', {
    device_key: cred.deviceKey,
  });
  if (!res.ok) {
    var baseErr = res.error || 'Gagal mengambil daftar grup dari Wapisender.';
    if (/device must be connected/i.test(baseErr)) {
      var liveStatusHint = '';
      try {
        var devInfo = getWapisenderDeviceInfo_(settings);
        if (devInfo && devInfo.status) {
          liveStatusHint = ' (Status perangkat saat ini di Wapisender: "' + devInfo.status + '").';
        }
      } catch (infoErr) {}
      throw new Error(
        baseErr +
          liveStatusHint +
          ' Pastikan perangkat berstatus Connected di dashboard Wapisender → Perangkat, atau gunakan fitur Buka Grup via ID (@g.us).'
      );
    }
    throw new Error(baseErr);
  }
  var rawList = [];
  if (res.data && Array.isArray(res.data.data)) {
    rawList = res.data.data;
  } else if (res.data && res.data.data && Array.isArray(res.data.data.groups)) {
    rawList = res.data.data.groups;
  } else if (Array.isArray(res.data)) {
    rawList = res.data;
  }
  var mapped = rawList
    .map(function (g) {
      var jid = String(g.jid || g.id || g.group_jid || g.groupId || '').trim();
      var name = String(g.name || g.subject || g.title || jid || 'Grup Tanpa Nama').trim();
      var count = Number(
        typeof g.participants === 'number'
          ? g.participants
          : g.participants_count ||
              g.participant_count ||
              g.size ||
              (Array.isArray(g.participants) ? g.participants.length : 0)
      );
      return {
        jid: jid,
        name: name,
        topic: String(g.topic || g.description || '').trim(),
        owner: String(g.owner || '').trim(),
        participantsCount: count || 0,
      };
    })
    .filter(function (item) {
      return Boolean(item.jid);
    });
  if (mapped.length > 0) {
    saveCachedGroupsSnapshot_(mapped);
  }
  return mapped;
}

function fetchWapisenderGroupsWithFallback_(ss, settings) {
  try {
    var liveGroups = fetchWapisenderGroups_(settings);
    try {
      flushPendingAdminErrorAlerts_(ss, settings);
    } catch (fErr) {}
    return {
      groups: liveGroups,
      total: liveGroups.length,
      fromCache: false,
      cachedAtWita: '',
      liveError: '',
      diagnosis: null,
    };
  } catch (err) {
    var errMsg = err && err.message ? err.message : String(err);
    var alertRes = notifyAdminGroupSystemError_(ss, settings, 'Muat Daftar Grup WA', errMsg, '');
    var cached = loadCachedGroupsSnapshot_();
    if (cached.groups.length > 0) {
      return {
        groups: cached.groups,
        total: cached.groups.length,
        fromCache: true,
        cachedAtWita: cached.cachedAtWita,
        liveError: errMsg,
        diagnosis: alertRes.diagnosis || diagnoseBotError_('Muat Daftar Grup WA', errMsg),
      };
    }
    throw err;
  }
}

/**
 * Mencoba memulihkan sesi mesin WhatsApp Wapisender yang macet (HTTP 500 zombie session),
 * memastikan bot_active = true, dan membersihkan cache routing.
 */
function reconnectWapisenderDevice_(ss, settings) {
  var cfg = settings || getSettingsMap_(ss);
  var cred = getWapisenderCredentials_(cfg);
  var attempts = [];
  var reconnected = false;

  // Pastikan sakelar bot_active menyala
  if (String(cfg.bot_active || 'true').toLowerCase() !== 'true') {
    saveSettingsMap_(ss, { bot_active: 'true' });
    cfg.bot_active = 'true';
  }
  try {
    CacheService.getScriptCache().remove('duwd_fast_routing_v1');
  } catch (cErr) {}

  if (cred.deviceKey) {
    var candidatePaths = ['/device/reconnect', '/device/restart', '/device/start'];
    for (var i = 0; i < candidatePaths.length; i++) {
      var p = candidatePaths[i];
      var r = wapisenderApiRequest_(
        cfg,
        'POST',
        p,
        { device_key: cred.deviceKey },
        null,
        { max429Retries: 0 }
      );
      attempts.push({ path: p, ok: r.ok, httpCode: r.httpCode || 0, error: r.error || '' });
      if (r.ok) {
        reconnected = true;
        try {
          Utilities.sleep(2000);
        } catch (sErr) {}
        break;
      }
    }
  }

  var health = runBotHealthCheck_(ss, cfg, { notifyOnError: false });
  return {
    reconnected: reconnected || health.healthy,
    attempts: attempts,
    health: health,
  };
}

/**
 * Pemeriksaan kesehatan menyeluruh: status bot_active, DB Wapisender (/device/info),
 * uji mesin WA LIVE (/device/groups agar mendeteksi HTTP 500 zombie session),
 * URL Webhook, dan kesiapan pool API Key Gemini.
 */
function runBotHealthCheck_(ss, settings, opts) {
  var cfg = settings || getSettingsMap_(ss);
  var notifyOnError = opts && opts.notifyOnError === true;
  var nowWita = formatWita_(new Date());

  var botActive = String(cfg.bot_active || 'true').toLowerCase() === 'true';
  var provider = getActiveWaProvider_(cfg);
  var deviceStatus = 'unknown';
  var deviceName = '';
  var devicePhone = '';
  var webhookUrl = '';
  var liveEngineOk = false;
  var liveGroupsCount = 0;
  var liveError = '';

  if (provider === 'wapisender') {
    try {
      var info = getWapisenderDeviceInfo_(cfg);
      deviceStatus = info.status || 'unknown';
      deviceName = info.name || info.deviceKey;
      devicePhone = info.phone || '';
      webhookUrl = info.webhookUrl || '';
    } catch (infoErr) {
      liveError = infoErr && infoErr.message ? infoErr.message : String(infoErr);
    }

    try {
      var liveGroups = fetchWapisenderGroups_(cfg);
      liveEngineOk = true;
      liveGroupsCount = liveGroups.length;
    } catch (grpErr) {
      liveEngineOk = false;
      liveError = grpErr && grpErr.message ? grpErr.message : String(grpErr);
    }
  } else {
    liveEngineOk = true;
    deviceStatus = 'rechat-active';
  }

  var poolSummary = getApiKeyPoolState_(ss).summary;
  var aiReady = poolSummary.readyKeys > 0;
  var issues = [];

  if (!botActive) {
    issues.push('Sakelar bot_active sedang NONAKTIF.');
  }
  if (provider === 'wapisender' && !liveEngineOk) {
    issues.push('Mesin WA Wapisender gagal merespons live (' + liveError + ').');
  }
  if (provider === 'wapisender' && !webhookUrl) {
    issues.push('URL Webhook di perangkat Wapisender kosong — pesan duwd-tanya tidak akan diteruskan ke bot.');
  }
  if (!aiReady) {
    issues.push('Tidak ada API Key Gemini berstatus READY (' + poolSummary.readyKeys + '/' + poolSummary.activeKeys + ').');
  }

  var healthy = issues.length === 0;
  var diagnosis = null;
  if (!healthy) {
    var primaryErr = !botActive
      ? 'bot sedang nonaktif (bot_active=false)'
      : !liveEngineOk
      ? liveError
      : !aiReady
      ? 'Semua API Key Gemini mencapai batas kuota'
      : issues.join(' | ');
    diagnosis = diagnoseBotError_('Pemeriksaan Kesehatan Bot', primaryErr);
    if (notifyOnError) {
      notifyAdminGroupSystemError_(ss, cfg, 'Pengawas Kesehatan Bot', primaryErr, issues.join(' · '));
    }
  } else {
    try {
      flushPendingAdminErrorAlerts_(ss, cfg);
    } catch (flErr) {}
  }

  return {
    healthy: healthy,
    checkedAtWita: nowWita,
    botActive: botActive,
    provider: provider,
    deviceName: deviceName,
    devicePhone: devicePhone,
    deviceStatus: deviceStatus,
    webhookUrl: webhookUrl,
    liveEngineOk: liveEngineOk,
    liveGroupsCount: liveGroupsCount,
    liveError: liveError,
    aiReadyKeys: poolSummary.readyKeys,
    aiActiveKeys: poolSummary.activeKeys,
    issues: issues,
    diagnosis: diagnosis,
  };
}

function installHealthWatchdogTrigger_() {
  var triggers = ScriptApp.getProjectTriggers();
  var removed = 0;
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction && triggers[i].getHandlerFunction() === 'runBotHealthWatchdog') {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  ScriptApp.newTrigger('runBotHealthWatchdog').timeBased().everyMinutes(10).create();
  return {
    installed: true,
    intervalMinutes: 10,
    replacedOldTriggers: removed,
    installedAtWita: formatWita_(new Date()),
  };
}

/**
 * Fungsi Trigger otomatis (setiap 10 menit) untuk mengawasi kesehatan bot.
 * Mendeteksi HTTP 500 zombie session, mencoba reconnect otomatis, mengirim laporan
 * Error + Penyebab + Solusi ke Grup Admin, dan memberi kabar segera saat bot kembali normal.
 */
function runBotHealthWatchdog() {
  var ss = getSpreadsheet_();
  var settings = getSettingsMap_(ss);
  var props = PropertiesService.getScriptProperties();
  var prevState = props.getProperty(WATCHDOG_LAST_STATE_PROP_KEY_) || 'HEALTHY';

  var report = runBotHealthCheck_(ss, settings, { notifyOnError: false });
  if (!report.healthy) {
    // Coba pulihkan otomatis sekali bila mesin WA macet
    if (!report.liveEngineOk && getActiveWaProvider_(settings) === 'wapisender') {
      try {
        var rec = reconnectWapisenderDevice_(ss, settings);
        if (rec && rec.health && rec.health.healthy) {
          report = rec.health;
        }
      } catch (recErr) {}
    }
  }

  if (!report.healthy) {
    props.setProperty(WATCHDOG_LAST_STATE_PROP_KEY_, 'ERROR');
    var errJoined = report.issues.join(' | ');
    notifyAdminGroupSystemError_(ss, settings, 'Pengawas Otomatis (10 Menit)', errJoined, '');
    return report;
  }

  if (prevState === 'ERROR') {
    props.setProperty(WATCHDOG_LAST_STATE_PROP_KEY_, 'HEALTHY');
    var flushed = flushPendingAdminErrorAlerts_(ss, settings);
    if (flushed === 0) {
      var groupId = String(settings.admin_group_id || '').trim();
      if (groupId) {
        var isGroup = groupId.indexOf('@g.us') !== -1 || groupId.indexOf('-') !== -1;
        sendMiposMessage_(
          settings,
          groupId,
          '✅ *DUWD - WA BOT KEMBALI NORMAL*\n*Waktu:* ' +
            formatWita_(new Date()) +
            '\nMesin WhatsApp (' +
            (report.deviceName || 'Wapisender') +
            ') dan ' +
            report.aiReadyKeys +
            ' API Key AI aktif serta siap melayani perintah *duwd-tanya*.',
          isGroup,
          { simulateTyping: false, isPriority: true }
        );
      }
    }
  } else {
    props.setProperty(WATCHDOG_LAST_STATE_PROP_KEY_, 'HEALTHY');
    flushPendingAdminErrorAlerts_(ss, settings);
  }
  return report;
}

function getWapisenderDeviceInfo_(settings) {
  var cred = getWapisenderCredentials_(settings);
  if (!cred.deviceKey) {
    throw new Error(
      'Device Key Wapisender belum diisi di Pengaturan → Bot & Gateway WA.'
    );
  }
  var res = wapisenderApiRequest_(settings, 'POST', '/device/info', {
    device_key: cred.deviceKey,
  });
  if (!res.ok) {
    throw new Error(res.error || 'Gagal memeriksa status perangkat Wapisender.');
  }
  var d = (res.data && res.data.data) || res.data || {};
  return {
    deviceKey: String(d.unique_id || d.device_key || d.key || cred.deviceKey),
    name: String(d.name || d.device_name || ''),
    phone: String(d.phone || d.number || d.wid || ''),
    status: String(d.status || d.connection_status || (d.connected ? 'connected' : 'unknown')),
    webhookUrl: String(d.webhook_url || d.webhook || ''),
    raw: d,
  };
}

function validateWapisenderNumbers_(settings, phones) {
  var cred = getWapisenderCredentials_(settings);
  if (!cred.deviceKey) {
    throw new Error(
      'Device Key Wapisender belum diisi di Pengaturan → Bot & Gateway WA.'
    );
  }
  var list = (Array.isArray(phones) ? phones : [phones])
    .map(function (p) {
      return normalizeWaNumber_(p) || String(p || '').replace(/\D/g, '');
    })
    .filter(Boolean);
  if (list.length === 0) {
    return [];
  }
  // Selalu kirim format array `phones: [...]` (termasuk untuk 1 nomor) karena lebih stabil di Wapisender;
  // jika gagal pada 1 nomor, coba fallback ke parameter tunggal `phone`.
  var res = wapisenderApiRequest_(settings, 'POST', '/device/validate', {
    device_key: cred.deviceKey,
    phones: list,
  });
  if (!res.ok && list.length === 1) {
    try {
      Utilities.sleep(1500);
    } catch (valSleepErr) {}
    var singleFallback = wapisenderApiRequest_(settings, 'POST', '/device/validate', {
      device_key: cred.deviceKey,
      phone: String(list[0]),
    });
    if (singleFallback.ok) {
      res = singleFallback;
    }
  }
  if (!res.ok) {
    throw new Error(res.error || 'Gagal memvalidasi nomor WhatsApp melalui Wapisender.');
  }
  var raw = (res.data && res.data.data) || res.data || [];
  var arr = Array.isArray(raw) ? raw : [raw];
  return arr.map(function (item, idx) {
    var phoneVal = String(item.phone || item.number || list[idx] || '').trim();
    var jidVal = String(item.jid || '').trim();
    var isValid = Boolean(
      item.valid === true ||
        item.exists === true ||
        item.registered === true ||
        item.is_registered === true ||
        String(item.status || '').toLowerCase() === 'valid' ||
        String(item.status || '').toLowerCase() === 'active'
    );
    return {
      phone: phoneVal,
      valid: isValid,
      jid: jidVal || (isValid && phoneVal ? phoneVal + '@s.whatsapp.net' : ''),
    };
  });
}

/**
 * Penghitung aktivitas anggota grup yang ringan (tanpa menyimpan isi pesan & tanpa lock Sheet).
 */
function recordGroupActivityFast_(groupId, senderId, senderName) {
  var gid = String(groupId || '').trim();
  var phone = normalizeWaNumber_(senderId) || stripWaJidDomain_(senderId);
  if (!gid || !phone) return;
  var propKey = 'DUWD_GRP_ACT_' + shortHash_(gid);
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty(propKey) || '';
  var map = {};
  if (raw) {
    try {
      map = JSON.parse(raw) || {};
    } catch (e) {
      map = {};
    }
  }
  var entry = map[phone] || { count: 0, name: '', lastWita: '' };
  entry.count = (Number(entry.count) || 0) + 1;
  var cleanName = String(senderName || '').trim();
  if (cleanName && cleanName !== phone && cleanName !== 'Pengguna WhatsApp') {
    entry.name = cleanName.slice(0, 60);
  }
  entry.lastWita = formatWita_(new Date());
  map[phone] = entry;

  // Jaga ukuran properti tetap aman (< 8 KB) dengan membatasi maks 120 anggota teraktif per grup
  var keys = Object.keys(map);
  if (keys.length > 120) {
    keys.sort(function (a, b) {
      return (Number(map[b].count) || 0) - (Number(map[a].count) || 0);
    });
    var trimmed = {};
    for (var i = 0; i < 110; i++) {
      trimmed[keys[i]] = map[keys[i]];
    }
    map = trimmed;
  }
  props.setProperty(propKey, JSON.stringify(map));
}

function getGroupActivityMap_(groupId) {
  var gid = String(groupId || '').trim();
  if (!gid) return {};
  try {
    var raw = PropertiesService.getScriptProperties().getProperty('DUWD_GRP_ACT_' + shortHash_(gid));
    return raw ? JSON.parse(raw) || {} : {};
  } catch (e) {
    return {};
  }
}

/**
 * Mengambil peta nomor WA -> nama dari Google Sheet Direktori Pengurus DUWD (cached 10 menit)
 * untuk memperkaya tampilan nama peserta grup WhatsApp.
 */
function loadAdminDirectoryNameMap_(settings) {
  var nameMap = {};
  var dirSource = String((settings && settings.admin_directory_sheet_url) || '').trim();
  if (!dirSource) return nameMap;
  var sheetId = extractDriveId_(dirSource);
  if (!sheetId) return nameMap;

  var cacheKey = 'duwd_dir_names_' + shortHash_(sheetId);
  try {
    var cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) {
      return JSON.parse(cached) || {};
    }
  } catch (e) {}

  try {
    var dirSs = SpreadsheetApp.openById(sheetId);
    var sheets = dirSs.getSheets();
    for (var s = 0; s < sheets.length; s++) {
      var values = sheets[s].getDataRange().getDisplayValues();
      if (!values || values.length < 2) continue;
      var headers = values[0].map(function (h) {
        return String(h || '').toLowerCase().trim();
      });
      var nameCol = -1;
      for (var c = 0; c < headers.length; c++) {
        if (/(nama|name|pengurus|anggota|ustadz|personil)/i.test(headers[c])) {
          nameCol = c;
          break;
        }
      }
      for (var r = 1; r < values.length; r++) {
        var row = values[r];
        var candidateName = nameCol !== -1 ? String(row[nameCol] || '').trim() : '';
        for (var k = 0; k < row.length; k++) {
          var cell = String(row[k] || '').trim();
          if (!cell) continue;
          var matches = cell.match(/(?:\+?62|0)8[0-9\-\s]{7,15}/g);
          if (!matches) continue;
          for (var m = 0; m < matches.length; m++) {
            var norm = normalizeWaNumber_(matches[m]);
            if (norm && candidateName && !nameMap[norm]) {
              nameMap[norm] = candidateName;
            }
          }
        }
      }
    }
    try {
      CacheService.getScriptCache().put(cacheKey, JSON.stringify(nameMap), 600);
    } catch (ce) {}
  } catch (err) {}
  return nameMap;
}

function formatWapisenderGroupPathJid_(groupJid) {
  // Pertahankan karakter '@', '.', '-', '_' di JID grup (contoh: 120363190080775702@g.us)
  // karena route Laravel Wapisender mengharapkan JID asli, bukan %40.
  return String(groupJid || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9@._\-]/g, '');
}

function unwrapWapisenderGroupObject_(rawResp) {
  var root = rawResp && typeof rawResp === 'object' ? rawResp : {};
  var candidates = [
    root.data && root.data.group,
    root.data && root.data.info,
    root.data && root.data.data,
    root.group,
    root.info,
    root.data,
    root,
  ];
  for (var i = 0; i < candidates.length; i++) {
    var obj = candidates[i];
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
    if (
      obj.participants ||
      obj.Participants ||
      obj.members ||
      obj.Members ||
      obj.name ||
      obj.Name ||
      obj.subject ||
      obj.Subject
    ) {
      return obj;
    }
  }
  return (root.data && typeof root.data === 'object' ? root.data : root) || {};
}

function getWapisenderGroupInfo_(ss, settings, groupJid) {
  var cred = getWapisenderCredentials_(settings);
  if (!cred.deviceKey) {
    throw new Error('Device Key Wapisender belum diisi di Pengaturan → Bot & Gateway WA.');
  }
  var cleanJid = formatWapisenderGroupPathJid_(groupJid);
  if (!cleanJid) {
    throw new Error('Group JID wajib diisi.');
  }

  // Kirim path JID mentah sesuai dokumentasi resmi Wapisender: GET /api/groups/120363...@g.us
  var res = wapisenderApiRequest_(settings, 'GET', '/groups/' + cleanJid, null, {});
  if (!res.ok) {
    // Fallback terakhir bila server mengharuskan URL-encoded
    var encRes = wapisenderApiRequest_(
      settings,
      'GET',
      '/groups/' + encodeURIComponent(cleanJid),
      null,
      {}
    );
    if (encRes.ok) {
      res = encRes;
    } else {
      throw new Error(res.error || 'Gagal mengambil detail grup dari Wapisender.');
    }
  }

  var d = unwrapWapisenderGroupObject_(res.data);
  var rawPartSource =
    d.participants ||
    d.Participants ||
    d.members ||
    d.Members ||
    (res.data && Array.isArray(res.data.participants) ? res.data.participants : null) ||
    [];
  var rawParticipants = Array.isArray(rawPartSource)
    ? rawPartSource
    : rawPartSource && typeof rawPartSource === 'object'
    ? Object.keys(rawPartSource).map(function (k) {
        var val = rawPartSource[k];
        if (val && typeof val === 'object') {
          if (!val.jid && !val.JID && !val.id) val.jid = k;
          return val;
        }
        return String(k);
      })
    : [];

  var activityMap = getGroupActivityMap_(cleanJid);
  var dirNames = loadAdminDirectoryNameMap_(settings);

  var participants = rawParticipants
    .map(function (p) {
      var isObj = p && typeof p === 'object';
      var jid = String(
        !isObj
          ? p
          : p.jid || p.JID || p.id || p.ID || p.participant || p.Participant || p.LID || p.lid || ''
      ).trim();
      var phoneCandidate = String(
        !isObj
          ? p
          : p.PhoneNumber ||
              p.phone_number ||
              p.phoneNumber ||
              p.phone ||
              p.Phone ||
              p.number ||
              p.Number ||
              p.pn ||
              p.PN ||
              jid
      ).trim();
      var strippedPhone = stripWaJidDomain_(phoneCandidate) || stripWaJidDomain_(jid);
      var phone = normalizeWaNumber_(strippedPhone) || strippedPhone;
      var act = activityMap[phone] || null;

      var roleRaw = isObj ? String(p.role || p.Role || p.admin || p.Admin || '').toLowerCase() : '';
      var isSuperAdmin = Boolean(
        isObj &&
          (p.super_admin === true ||
            p.SuperAdmin === true ||
            p.IsSuperAdmin === true ||
            p.is_super_admin === true ||
            roleRaw === 'superadmin' ||
            roleRaw === 'super_admin' ||
            roleRaw === 'creator' ||
            roleRaw === 'owner')
      );
      var isAdmin = Boolean(
        isSuperAdmin ||
          (isObj &&
            (p.admin === true ||
              p.Admin === true ||
              p.IsAdmin === true ||
              p.is_admin === true ||
              roleRaw === 'admin'))
      );
      var resolvedName =
        (isObj &&
          (p.name ||
            p.Name ||
            p.DisplayName ||
            p.display_name ||
            p.push_name ||
            p.PushName ||
            p.notify ||
            p.Notify)) ||
        dirNames[phone] ||
        (act && act.name) ||
        '';
      return {
        jid: jid || (phone ? phone + '@s.whatsapp.net' : ''),
        phone: phone,
        name: String(resolvedName || '').trim(),
        isAdmin: isAdmin,
        isSuperAdmin: isSuperAdmin,
        role: isSuperAdmin ? 'super_admin' : isAdmin ? 'admin' : 'member',
        messageCount: act ? Number(act.count) || 0 : 0,
        lastActiveWita: act ? String(act.lastWita || '') : '',
      };
    })
    .filter(function (item) {
      return Boolean(item.jid || item.phone);
    });

  return {
    jid: String(d.jid || d.JID || d.id || d.ID || cleanJid),
    name: String(d.name || d.Name || d.subject || d.Subject || d.group_name || d.title || cleanJid),
    topic: String(d.topic || d.Topic || d.description || d.Description || ''),
    owner: String(d.owner || d.Owner || d.OwnerJID || d.owner_jid || ''),
    participantsCount: participants.length,
    participants: participants,
  };
}

function createWapisenderGroup_(settings, name, participants) {
  var cred = getWapisenderCredentials_(settings);
  if (!cred.deviceKey) {
    throw new Error('Device Key Wapisender belum diisi di Pengaturan → Bot & Gateway WA.');
  }
  var cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Nama grup baru wajib diisi.');
  }
  var list = (Array.isArray(participants) ? participants : [])
    .map(function (p) {
      return normalizeWaNumber_(p) || String(p || '').replace(/\D/g, '');
    })
    .filter(Boolean);
  if (list.length === 0) {
    throw new Error('Minimal 1 nomor peserta awal wajib diisi untuk membuat grup.');
  }
  var res = wapisenderApiRequest_(settings, 'POST', '/groups/create', {
    device_key: cred.deviceKey,
    name: cleanName,
    participants: list,
  });
  if (!res.ok) {
    throw new Error(res.error || 'Gagal membuat grup baru di Wapisender.');
  }
  var d = (res.data && res.data.data) || res.data || {};
  return {
    jid: String(d.jid || d.group_jid || d.id || ''),
    name: cleanName,
    message: String((res.data && res.data.message) || 'Pembuatan grup berhasil diproses.'),
    raw: d,
  };
}

function updateWapisenderGroupParticipants_(settings, groupJid, actionType, participants) {
  var cred = getWapisenderCredentials_(settings);
  if (!cred.deviceKey) {
    throw new Error('Device Key Wapisender belum diisi di Pengaturan → Bot & Gateway WA.');
  }
  var cleanJid = formatWapisenderGroupPathJid_(groupJid);
  var act = String(actionType || '').trim().toLowerCase();
  if (!cleanJid || ['add', 'remove', 'promote', 'demote'].indexOf(act) === -1) {
    throw new Error('Parameter grup atau aksi peserta (add/remove/promote/demote) tidak valid.');
  }
  var list = (Array.isArray(participants) ? participants : [])
    .map(function (p) {
      var raw = String(p || '').trim();
      if (raw.indexOf('@') !== -1) return raw;
      return normalizeWaNumber_(raw) || raw.replace(/\D/g, '');
    })
    .filter(Boolean);
  if (list.length === 0) {
    throw new Error('Daftar nomor/JID peserta tidak boleh kosong.');
  }
  var res = wapisenderApiRequest_(
    settings,
    'POST',
    '/groups/' + cleanJid + '/participants',
    {
      device_key: cred.deviceKey,
      action: act,
      participants: list,
    }
  );
  if (!res.ok) {
    throw new Error(res.error || 'Gagal memperbarui peserta grup di Wapisender.');
  }
  return {
    ok: true,
    action: act,
    count: list.length,
    message: String((res.data && res.data.message) || 'Permintaan pembaruan peserta dikirim.'),
    raw: res.data,
  };
}

function getWapisenderGroupJoinRequests_(settings, groupJid) {
  var cred = getWapisenderCredentials_(settings);
  if (!cred.deviceKey) {
    throw new Error('Device Key Wapisender belum diisi di Pengaturan → Bot & Gateway WA.');
  }
  var cleanJid = formatWapisenderGroupPathJid_(groupJid);
  var res = wapisenderApiRequest_(
    settings,
    'GET',
    '/groups/' + cleanJid + '/join-requests',
    null,
    {}
  );
  if (!res.ok) {
    throw new Error(res.error || 'Gagal memuat permintaan bergabung grup.');
  }
  var raw = (res.data && res.data.data) || [];
  return (Array.isArray(raw) ? raw : []).map(function (item) {
    var jid = String(item.jid || item.JID || item.id || '').trim();
    return {
      jid: jid,
      phone: normalizeWaNumber_(stripWaJidDomain_(jid)) || stripWaJidDomain_(jid),
      requestedAt: Number(item.requested_at || 0),
    };
  });
}

function updateWapisenderGroupJoinRequests_(settings, groupJid, actionType, participants) {
  var cred = getWapisenderCredentials_(settings);
  if (!cred.deviceKey) {
    throw new Error('Device Key Wapisender belum diisi di Pengaturan → Bot & Gateway WA.');
  }
  var cleanJid = formatWapisenderGroupPathJid_(groupJid);
  var act = String(actionType || '').trim().toLowerCase();
  if (!cleanJid || ['approve', 'reject'].indexOf(act) === -1) {
    throw new Error('Aksi join request harus approve atau reject.');
  }
  var list = (Array.isArray(participants) ? participants : [])
    .map(function (p) {
      var raw = String(p || '').trim();
      if (raw.indexOf('@') !== -1) return raw;
      var norm = normalizeWaNumber_(raw);
      return norm ? norm + '@s.whatsapp.net' : raw;
    })
    .filter(Boolean);
  var res = wapisenderApiRequest_(
    settings,
    'POST',
    '/groups/' + cleanJid + '/join-requests',
    {
      device_key: cred.deviceKey,
      action: act,
      participants: list,
    }
  );
  if (!res.ok) {
    throw new Error(res.error || 'Gagal memproses join request grup.');
  }
  return {
    ok: true,
    action: act,
    count: list.length,
    message: String((res.data && res.data.message) || 'Permintaan join request diproses.'),
  };
}

/**
 * Dispatcher Pengiriman Pesan WhatsApp:
 * - Jika `wa_provider === 'wapisender'` (default) -> kirim via Wapisender (`/api/message/send`)
 * - Jika `wa_provider === 'rechat'` -> kirim via ReChat / MiPOS (kode lama tetap utuh 100%)
 */
function sendMiposMessage_(settings, target, messageText, isGroup, options) {
  if (getActiveWaProvider_(settings) === 'wapisender') {
    return sendWapisenderMessage_(settings, target, messageText, isGroup, options);
  }
  return sendRechatMessage_(settings, target, messageText, isGroup);
}

/**
 * Mengirim balasan pesan ke WhatsApp melalui API MiPOS (wa.mipos.id / ReChat).
 * Menyertakan preview_url: false & linkPreview: false agar tautan tidak melebarkan pesan.
 */
function sendRechatMessage_(settings, target, messageText, isGroup) {
  var props = PropertiesService.getScriptProperties();
  var apiKey = (props.getProperty('MIPOS_API_KEY') || '').trim();
  var endpoint = (settings.mipos_send_endpoint || 'https://wa.mipos.id/api/send-message').trim();
  var deviceId = (settings.mipos_device_id || '').trim();

  if (!apiKey) {
    return { ok: false, error: 'MIPOS_API_KEY belum diisi di Script Properties.' };
  }
  if (!endpoint) {
    return { ok: false, error: 'mipos_send_endpoint belum dikonfigurasi di Pengaturan.' };
  }

  var bodyObj = {
    api_key: apiKey,
    recipient_type: isGroup ? 'group' : 'individual',
    to: target,
    target: target,
    number: target,
    type: 'text',
    text: {
      body: messageText,
      preview_url: false,
    },
    preview_url: false,
    linkPreview: false,
    message: messageText,
    is_group: Boolean(isGroup),
  };
  if (deviceId) {
    bodyObj.device_id = deviceId;
    bodyObj.sender = deviceId;
  }

  // Penjaga lapisan akhir: cegah pengiriman ulang isi pesan yang persis sama ke tujuan sama dalam 30 detik
  var outDedupKey = 'wa_out_' + shortHash_(String(target || '') + '|' + String(messageText || ''));
  var outCache = null;
  try {
    outCache = CacheService.getScriptCache();
    if (outCache.get(outDedupKey)) {
      return { ok: true, error: '', skippedDuplicate: true };
    }
    outCache.put(outDedupKey, '1', 30);
  } catch (cacheErr) {}

  try {
    var resp = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'X-API-Key': apiKey,
      },
      payload: JSON.stringify(bodyObj),
      muteHttpExceptions: true,
    });

    var code = resp.getResponseCode();
    var rawText = resp.getContentText() || '';
    if (code >= 200 && code < 300) {
      // Beberapa gateway MiPOS/MPWA/Baileys mengembalikan HTTP 200 tetapi status: false di dalam JSON
      try {
        var jsonResp = JSON.parse(rawText);
        if (
          jsonResp &&
          (jsonResp.status === false ||
            jsonResp.success === false ||
            jsonResp.ok === false ||
            String(jsonResp.status || '').toLowerCase() === 'error' ||
            String(jsonResp.status || '').toLowerCase() === 'failed')
        ) {
          if (outCache) {
            try {
              outCache.remove(outDedupKey);
            } catch (e) {}
          }
          var errMsg =
            jsonResp.message ||
            jsonResp.msg ||
            jsonResp.error ||
            rawText.slice(0, 260);
          return {
            ok: false,
            error: 'MiPOS menolak pengiriman: ' + String(errMsg),
          };
        }
      } catch (parseErr) {
        // Respons non-JSON tapi HTTP 2xx tetap dianggap berhasil
      }
      return { ok: true, error: '' };
    }
    if (outCache) {
      try {
        outCache.remove(outDedupKey);
      } catch (e) {}
    }
    return {
      ok: false,
      error: 'MiPOS HTTP ' + code + ': ' + rawText.slice(0, 300),
    };
  } catch (err) {
    if (outCache) {
      try {
        outCache.remove(outDedupKey);
      } catch (e) {}
    }
    return { ok: false, error: String(err) };
  }
}

/**
 * ============================================================================
 * 4. RETRIEVAL LINTAS DOKUMEN & ANALISIS GEMINI KETAT ANTI-HALUSINASI
 * ============================================================================
 */

function formatCleanCitationLabel_(chunk, docMeta) {
  // Cukup sebut Judul Sitasi atau Nama Dokumen yang rapi (tanpa nama sheet/baris yang rancu)
  var label =
    (docMeta && String(docMeta.citation_title || '').trim()) ||
    String(chunk.citation_title || '').trim() ||
    (docMeta && String(docMeta.file_name || '').trim()) ||
    String(chunk.file_name || '').trim() ||
    'Arsip Resmi DUWD';
  return label;
}

/**
 * Merapikan hasil format Markdown AI menjadi format asli WhatsApp yang bersih:
 * - Mengubah **tebal** -> *tebal* agar tidak ada bintang ganda terlihat
 * - Mengubah bullet - atau * di awal baris -> • agar tidak bentrok dengan *tebal*
 * - Menghapus spasi liar di dalam tanda *...* dan _..._
 */
function sanitizeWhatsAppMarkdown_(rawText) {
  var text = String(rawText || '').replace(/\r\n/g, '\n');

  // 1. Heading Markdown (# Judul) -> *Judul*
  text = text.replace(/^[ \t]*#{1,6}[ \t]+(.+)$/gm, function (_, title) {
    return '*' + title.replace(/\*+/g, '').trim() + '*';
  });

  // 2. Ubah bullet list Markdown (- item atau * item) -> • item SEBELUM merapikan *tebal*
  text = text.replace(/^[ \t]*[-*•][ \t]+/gm, '• ');

  // 3. Ubah ***tebal miring*** -> *_teks_* dan **tebal** -> *tebal*
  text = text.replace(/\*{3}([^*\n]+?)\*{3}/g, function (_, inner) {
    return '*_' + inner.trim() + '_*';
  });
  text = text.replace(/\*{2}([^*\n]+?)\*{2}/g, function (_, inner) {
    return '*' + inner.trim() + '*';
  });

  // 4. Hapus sisa bintang ganda kosong atau berlebih (misal ** yang tak berpasangan)
  text = text.replace(/\*{2,}/g, '*');

  // 5. Pastikan tidak ada spasi di dalam tanda *...* atau _..._ yang bikin WhatsApp gagal render
  text = text.replace(/\*[ \t]+([^*\n]+?)[ \t]*\*/g, '*$1*');
  text = text.replace(/\*([^*\n]+?)[ \t]+\*/g, '*$1*');
  text = text.replace(/_[ \t]+([^_\n]+?)[ \t]*_/g, '_$1_');
  text = text.replace(/_([^_\n]+?)[ \t]+_/g, '_$1_');

  // 6. Rapikan kasus • *Label:* yang terkadang menyisakan spasi ganda atau tanda datar dobel
  text = text.replace(/^•[ \t]*-[ \t]*/gm, '• ');
  text = text.replace(/\n{3,}/g, '\n\n');

  return text.trim();
}

/**
 * ============================================================================
 * 4A. ANSWER CACHE PINTAR, MEMORI FOLLOW-UP, & SAPAAN UMUM SOPAN (0-TOKEN)
 * ============================================================================
 */

function getKnowledgeBaseVersion_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var ver = props.getProperty('DUWD_KB_VERSION');
    if (ver) return ver;
    props.setProperty('DUWD_KB_VERSION', '1');
    return '1';
  } catch (e) {
    return '1';
  }
}

function bumpKnowledgeBaseVersion_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var nextVer = String(Date.now());
    props.setProperty('DUWD_KB_VERSION', nextVer);
    return nextVer;
  } catch (e) {
    return String(Date.now());
  }
}

function getAnswerCacheKey_(question, policy, settings) {
  var kbVer = getKnowledgeBaseVersion_();
  var tierKey = policy
    ? String(policy.role || 'PUBLIC') + ':' + String(policy.maxWords || 0)
    : 'FULL:0';
  var modelKey = String((settings && settings.gemini_model) || 'gemini-2.5-flash').trim();
  var qNorm = normalizeText_(question);
  return 'duwd_ans_' + shortHash_(kbVer + '|' + tierKey + '|' + modelKey + '|' + qNorm);
}

function getCachedAnswer_(question, policy, settings) {
  try {
    var raw = CacheService.getScriptCache().get(getAnswerCacheKey_(question, policy, settings));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveCachedAnswer_(question, policy, settings, payloadObj) {
  try {
    CacheService.getScriptCache().put(
      getAnswerCacheKey_(question, policy, settings),
      JSON.stringify(payloadObj),
      21600 // 6 jam (otomatis ter-invalidasi lebih cepat bila dokumen berubah)
    );
  } catch (e) {}
}

function getChatFollowupHistory_(memoryKey) {
  if (!memoryKey) return [];
  try {
    var raw = CacheService.getScriptCache().get('duwd_mem_' + shortHash_(memoryKey));
    var parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function appendChatFollowupHistory_(memoryKey, question, answer) {
  if (!memoryKey || !question || !answer) return;
  try {
    var history = getChatFollowupHistory_(memoryKey);
    history.push({
      q: String(question).slice(0, 220),
      a: String(answer).replace(/\s+/g, ' ').slice(0, 320),
      at: Date.now(),
    });
    if (history.length > 3) {
      history = history.slice(history.length - 3);
    }
    CacheService.getScriptCache().put(
      'duwd_mem_' + shortHash_(memoryKey),
      JSON.stringify(history),
      600 // 10 menit
    );
  } catch (e) {}
}

function isLikelyFollowupQuestion_(question) {
  var q = normalizeText_(question);
  if (!q) return false;
  var words = q.split(' ').filter(Boolean);
  if (words.length <= 4) return true;
  return /\b(itu|tersebut|tadi|sebelumnya|lanjut|lanjutkan|detailnya|rinciannya|maksudnya|nomor|poin|yang ke|bagaimana dengan|kalau|lalu|terus|siapa ketuanya|siapa pj|kapan pelaksanaannya|berapa anggarannya)\b/i.test(
    q
  );
}

/**
 * Menangani sapaan & percakapan ringan sopan di luar dokumen secara instan (0 token AI)
 * agar tetap ramah namun tidak pernah mengarang informasi resmi DUWD.
 */
function tryBuildPoliteSmallTalkReply_(question, triggerKeyword) {
  var q = normalizeText_(question);
  if (!q) return null;
  var words = q.split(' ').filter(Boolean);
  // Hanya intercept bila kalimatnya pendek & murni sapaan/basa-basi (tidak mengandung pertanyaan substantif)
  if (words.length > 7) return null;
  if (
    /\b(program|proker|visi|misi|target|pasal|ayat|bab|anggaran|jadwal|rapat|rakernas|mukernas|pengurus|struktur|ketua|sekretaris|dpw|dpd|wilayah|daerah|laporan|data|jumlah|daftar|pedoman|sk|surat)\b/i.test(
      q
    )
  ) {
    return null;
  }

  var kw = String(triggerKeyword || 'duwd-tanya').trim();

  if (/^(ass?ala+mu\s*alaikum|salam|ass?wr\s*wb|asw)/i.test(q)) {
    return (
      'Waalaikumussalam warahmatullahi wabarakatuh. Ada informasi resmi DUWD yang bisa saya bantu? Ketik *' +
      kw +
      '* diikuti pertanyaan Anda.'
    );
  }
  if (/^(selamat\s+(pagi|siang|sore|malam)|pagi|siang|sore|malam)(\s+(bot|admin|duwd|semuanya|pak|bu|ustadz|ust))?$/i.test(q)) {
    var timeWord = q.match(/(pagi|siang|sore|malam)/i);
    var greet = timeWord ? 'Selamat ' + timeWord[1].toLowerCase() : 'Halo';
    return greet + '. Ada informasi resmi DUWD yang ingin Anda tanyakan?';
  }
  if (
    /^(halo|hai|hello|hi|permisi|punten|p|tes|test|cek|ping)(\s+(bot|admin|duwd))?$/i.test(q) ||
    /\b(apakah\s+(kamu|bot|anda)\s+(aktif|online|hidup|nyala|jalan)|bot\s+(aktif|online)|masih\s+aktif|aktif\s*(kah|gak|ga|nggak|tidak|ngga)?\??|sudah\s+aktif)\b/i.test(
      q
    )
  ) {
    return (
      'Ya, DUWD - WA BOT aktif. Silakan kirim *' +
      kw +
      '* beserta pertanyaan Anda terkait informasi resmi DUWD.'
    );
  }
  if (/\b(apa kabar|gimana kabar|bagaimana kabar|kabarnya|sehat)\b/i.test(q)) {
    return 'Alhamdulillah, layanan DUWD - WA BOT siap membantu. Ada informasi resmi DUWD yang ingin Anda tanyakan hari ini?';
  }
  if (/\b(terima\s*kasih|makasih|thanks|thank you|syukron|jazakall?ah|jazakumull?ah)\b/i.test(q)) {
    return 'Sama-sama, jazakumullahu khairan. Silakan hubungi kembali bila ada informasi DUWD lain yang dibutuhkan.';
  }
  if (/^(siapa\s+(kamu|anda)|kamu\s+siapa|ini\s+siapa|bot\s+apa)/i.test(q)) {
    return (
      'Saya *DUWD - WA BOT*, asisten informasi resmi Departemen Urusan Wilayah dan Daerah (DUWD). Ketik *' +
      kw +
      '* diikuti pertanyaan Anda.'
    );
  }
  return null;
}

function answerFromKnowledgeBase_(ss, question, settings, policy, contextOpts) {
  var opts = contextOpts && typeof contextOpts === 'object' ? contextOpts : {};
  var triggerKw = String(settings.trigger_keyword || 'duwd-tanya').trim();
  var smallTalkEnabled =
    String(settings.smalltalk_enabled || 'true').toLowerCase() !== 'false';
  var cacheEnabled =
    String(settings.answer_cache_enabled || 'true').toLowerCase() !== 'false';
  var memoryEnabled =
    String(settings.followup_memory_enabled || 'true').toLowerCase() !== 'false';

  // 1. Cek sapaan / percakapan umum sopan (0 token AI, langsung balas sopan)
  if (smallTalkEnabled) {
    var smallTalkReply = tryBuildPoliteSmallTalkReply_(question, triggerKw);
    if (smallTalkReply) {
      return {
        answer: smallTalkReply,
        citations: [],
        matchedChunks: 0,
        status: 'SENT',
        usage: null,
        isSmallTalk: true,
        fromCache: false,
      };
    }
  }

  // 2. Muat memori percakapan singkat (2-3 giliran terakhir) bila diaktifkan
  var followupHistory =
    memoryEnabled && opts.memoryKey ? getChatFollowupHistory_(opts.memoryKey) : [];
  var useFollowup = followupHistory.length > 0 && isLikelyFollowupQuestion_(question);

  // 3. Cek Answer Cache Pintar (hanya jika bukan pertanyaan lanjutan yang bergantung riwayat chat)
  if (cacheEnabled && !useFollowup) {
    var cached = getCachedAnswer_(question, policy, settings);
    if (cached && cached.answer) {
      if (memoryEnabled && opts.memoryKey) {
        appendChatFollowupHistory_(opts.memoryKey, question, cached.answer);
      }
      return {
        answer: cached.answer,
        citations: Array.isArray(cached.citations) ? cached.citations : [],
        matchedChunks: Number(cached.matchedChunks) || 0,
        status: cached.status || 'SENT',
        usage: null,
        fromCache: true,
        isSmallTalk: false,
      };
    }
  }

  var docsSheet = ensureSheetHeaders_(ss, SHEET_NAMES.DOCUMENTS, SHEET_SCHEMAS.Documents);
  var indexSheet = ensureSheetHeaders_(ss, SHEET_NAMES.INDEX, SHEET_SCHEMAS.DocumentsIndex);

  var docs = readSheetObjects_(docsSheet);
  var activeDocMap = {};
  docs.forEach(function (d) {
    if (String(d.status || '').toUpperCase() === 'ACTIVE') {
      activeDocMap[String(d.doc_id)] = d;
    }
  });

  var allChunks = readSheetObjects_(indexSheet).filter(function (c) {
    return (
      String(c.status || '').toUpperCase() === 'ACTIVE' &&
      Boolean(activeDocMap[String(c.doc_id)]) &&
      String(c.content_text || '').trim().length > 0
    );
  });

  var notFoundMsg =
    settings.not_found_message ||
    'Mohon maaf, informasi yang Anda tanyakan belum tersedia pada arsip resmi DUWD saat ini.';

  if (allChunks.length === 0) {
    return {
      answer: notFoundMsg,
      citations: [],
      matchedChunks: 0,
      status: 'NOT_FOUND',
      usage: null,
      fromCache: false,
      isSmallTalk: false,
    };
  }

  // Jika pertanyaan merupakan follow-up, gabungkan konteks pertanyaan sebelumnya ke pencarian dokumen
  var retrievalQuery = question;
  if (useFollowup) {
    var lastTurn = followupHistory[followupHistory.length - 1];
    retrievalQuery = String(lastTurn.q || '') + ' ' + question;
  }

  var maxChunks =
    policy && policy.maxChunks
      ? policy.maxChunks
      : Math.max(4, Math.min(35, parseInt(settings.max_context_chunks || '18', 10) || 18));
  var selectedChunks = selectRelevantCrossDocumentChunks_(allChunks, retrievalQuery, maxChunks);

  if (selectedChunks.length === 0) {
    return {
      answer: notFoundMsg,
      citations: [],
      matchedChunks: 0,
      status: 'NOT_FOUND',
      usage: null,
      fromCache: false,
      isSmallTalk: false,
    };
  }

  // Cek apakah kuota pool sedang menipis untuk mengaktifkan mode super-ringkas otomatis
  var isLowQuotaMode = false;
  try {
    var poolNow = getApiKeyPoolState_(ss).summary;
    var quotaNow = buildQuotaSummaryAndHistory_(ss, settings, poolNow).summary;
    var lowThreshold = Math.max(50, Math.min(99, parseInt(settings.quota_low_threshold_pct || '80', 10) || 80));
    if (
      (poolNow.activeKeys > 1 && poolNow.readyKeys <= 1) ||
      quotaNow.todayRequestUsagePct >= lowThreshold ||
      quotaNow.todayTokenUsagePct >= lowThreshold
    ) {
      isLowQuotaMode = true;
    }
  } catch (qCheckErr) {}

  // ANGGARAN KONTEKS SUPER HEMAT KUOTA & ANTI-TPM-429:
  // Ekstrak HANYA baris/cuplikan yang relevan dari tiap potongan dokumen besar (hingga 45.000 karakter)
  // sehingga 1 pertanyaan rata-rata hanya memakai ~2.000–7.000 token (bukan 280.000+ token!).
  var qNormForExcerpt = normalizeText_(retrievalQuery);
  var excerptTerms = tokenizeKeywords_(qNormForExcerpt);
  var excerptPatterns = [];
  var patMatches = qNormForExcerpt.match(/(?:pasal|ayat|bab|bagian|poin|tabel|slide|halaman)\s+[a-z0-9]+/g);
  if (patMatches) {
    patMatches.forEach(function (m) {
      excerptPatterns.push(m.trim());
    });
  }

  var maxTotalContextChars = isLowQuotaMode ? 14000 : 24000;
  var remainingChars = maxTotalContextChars;
  var contextBlockList = [];
  var usedSelectedChunks = [];

  for (var cIdx = 0; cIdx < selectedChunks.length; cIdx++) {
    if (remainingChars < 350) break;
    var chObj = selectedChunks[cIdx];
    var docMeta = activeDocMap[String(chObj.doc_id)];
    var citationLabel = formatCleanCitationLabel_(chObj, docMeta);
    var chunksLeft = Math.max(1, selectedChunks.length - cIdx);
    // Berikan porsi lebih besar untuk 3 potongan teratas yang paling relevan
    var baseShare = Math.floor(remainingChars / chunksLeft);
    var perChunkCap = Math.min(
      remainingChars,
      cIdx < 3 ? Math.max(baseShare, Math.min(4200, remainingChars)) : Math.max(1200, Math.min(2800, baseShare))
    );
    var focusedText = extractFocusedChunkExcerpt_(
      String(chObj.content_text || '').trim(),
      excerptTerms,
      excerptPatterns,
      perChunkCap
    );
    if (!focusedText) continue;
    var blockText =
      '--- SUMBER #' +
      (contextBlockList.length + 1) +
      ' ---\n' +
      'Nama Sumber: ' +
      citationLabel +
      '\n' +
      'Isi:\n' +
      focusedText;
    contextBlockList.push(blockText);
    usedSelectedChunks.push(chObj);
    remainingChars -= blockText.length;
  }

  var contextBlocks = contextBlockList.join('\n\n');
  if (usedSelectedChunks.length > 0) {
    selectedChunks = usedSelectedChunks;
  }

  var wordLimitGuidance;
  if (isLowQuotaMode) {
    wordLimitGuidance =
      'MODE HEMAT (KUOTA MENIPIS): Jawab padat dan langsung ke inti fakta dari dokumen tanpa basa-basi panjang, namun tetap pastikan poin penting dari sumber tersampaikan utuh.' +
      (policy && policy.maxWords > 0
        ? ' Panduan batas sekitar ' + policy.maxWords + ' kata dengan kalimat selesai utuh.'
        : '');
  } else if (policy && policy.maxWords > 0) {
    wordLimitGuidance =
      'KELENGKAPAN JAWABAN (' +
      policy.label +
      '): Langsung jawab inti pertanyaan tanpa basa-basi pengantar. Bila data lengkap, rincian, daftar poin, jadwal, atau penjelasan tersedia pada SUMBER RESMI DUWD, sampaikan secara LENGKAP, JELAS, dan TERSTRUKTUR hingga batas longgar sekitar ' +
      policy.maxWords +
      ' kata (jangan memotong informasi penting yang ada di sumber dan pastikan seluruh kalimat selesai utuh).';
  } else {
    wordLimitGuidance =
      'Langsung jawab inti pertanyaan tanpa basa-basi pengantar. Jika data rinci, daftar poin, jadwal, atau penjelasan tersedia di SUMBER RESMI DUWD, sampaikan secara LENGKAP, RAPI, dan UTUH (jangan memangkas informasi penting dari dokumen). Jika pertanyaan hanya menanyakan satu angka/fakta singkat, jawab langsung dan jelas.';
  }

  var smallTalkPromptRule = smallTalkEnabled
    ? '3. SAPAAN & INFORMASI DI LUAR ARSIP: Jika pesan murni berisi sapaan sopan atau basa-basi umum (salam, terima kasih, menanyakan kabar), balas singkat dan sopan tanpa bagian *Sumber:*. Namun jika menanyakan fakta, data, jadwal, kebijakan, atau informasi organisasi yang TIDAK ada pada SUMBER RESMI DUWD, jawab tegas persis: "' +
      notFoundMsg +
      '" (dilarang mengarang).'
    : '3. JIKA TIDAK DITEMUKAN: Jawab tegas persis: "' + notFoundMsg + '"';

  var extraInstruction = String(settings.system_instruction_extra || '').trim();
  var systemPrompt = [
    'Anda adalah "DUWD - WA BOT", asisten informasi resmi Departemen Urusan Wilayah dan Daerah (DUWD).',
    '',
    'ATURAN MUTLAK:',
    '1. SUMBER TUNGGAL: Untuk segala fakta, angka, nama, jadwal, dan kebijakan, jawab HANYA berdasarkan teks "SUMBER RESMI DUWD". Dilarang keras mengarang data di luar sumber.',
    '2. GABUNGKAN LINTAS SUMBER: Jika relevan dengan 2+ sumber, gabungkan informasinya secara lengkap, rapi, dan utuh.',
    smallTalkPromptRule,
    '4. JAWABAN LENGKAP & TANPA BASA-BASI: ' + wordLimitGuidance + ' Hindari kalimat pengantar bertele-tele seperti "Berdasarkan data yang saya miliki..."—langsung sajikan informasinya.',
    '5. SITASI RINGKAS: Bila jawaban bersumber dari dokumen, di baris terakhir cukup tulis:',
    '   *Sumber:*',
    '   • [Tulis persis "Nama Sumber" yang dipakai; cukup 1 baris per dokumen, JANGAN pernah menyebut nomor baris, nama tab, atau nama sheet].',
    '6. FORMAT WHATSAPP BERSIH: Gunakan *teks* (1 bintang) untuk tebal, _teks_ untuk miring, dan • untuk poin. DILARANG memakai **bintang ganda**, # heading, atau - / * sebagai bullet. Tanpa emoticon kecuali benar-benar perlu.',
    '7. BAHASA ALAMI: Hindari istilah teknis (aplikasi, database, sinkron, sistem, indeks, API).',
  ];
  if (extraInstruction) {
    systemPrompt.push('');
    systemPrompt.push('CATATAN TAMBAHAN DUWD: ' + extraInstruction);
  }

  var followupBlock = '';
  if (useFollowup && followupHistory.length > 0) {
    followupBlock =
      'RIWAYAT PERCAKAPAN SINGKAT SEBELUMNYA (untuk memahami rujukan lanjutan saja, fakta tetap wajib dari SUMBER RESMI DUWD):\n' +
      followupHistory
        .map(function (h, i) {
          return (i + 1) + '. Penanya: ' + h.q + '\n   Bot: ' + h.a;
        })
        .join('\n') +
      '\n\n';
  }

  var userPrompt =
    followupBlock +
    'PERTANYAAN:\n' +
    question +
    '\n\n' +
    'SUMBER RESMI DUWD:\n' +
    contextBlocks +
    '\n\n' +
    'Langsung jawab pertanyaan secara lengkap, jelas, dan akurat berdasarkan SUMBER RESMI DUWD tanpa kata pengantar bertele-tele, format rapi WhatsApp, dan akhiri dengan *Sumber:* bila merujuk dokumen (cukup nama sumber saja).';

  var modelName = (settings.gemini_model || 'gemini-2.5-flash').trim();
  var maxOutTokens = policy && policy.maxOutputTokens ? policy.maxOutputTokens : 3584;
  var geminiRes = callGeminiTextDetailed_(modelName, systemPrompt.join('\n'), userPrompt, maxOutTokens);
  var answerText = sanitizeWhatsAppMarkdown_(geminiRes.text);

  var uniqueCitations = [];
  var seenCit = {};
  selectedChunks.forEach(function (c) {
    var label = formatCleanCitationLabel_(c, activeDocMap[String(c.doc_id)]);
    if (!seenCit[label] && answerText.toLowerCase().indexOf(label.toLowerCase()) !== -1) {
      seenCit[label] = true;
      uniqueCitations.push(label);
    }
  });
  var hasSourceHeader = answerText.indexOf('*Sumber:*') !== -1;
  if (uniqueCitations.length === 0 && hasSourceHeader) {
    selectedChunks.slice(0, 5).forEach(function (c) {
      var label = formatCleanCitationLabel_(c, activeDocMap[String(c.doc_id)]);
      if (!seenCit[label]) {
        seenCit[label] = true;
        uniqueCitations.push(label);
      }
    });
  }

  var isNotFound =
    answerText.toLowerCase().indexOf('tidak ditemukan dalam dokumen sumber') !== -1 ||
    answerText.toLowerCase().indexOf('tidak terdapat dalam dokumen') !== -1 ||
    answerText.toLowerCase().indexOf('belum tersedia pada arsip resmi duwd') !== -1;

  var resultObj = {
    answer: answerText,
    citations: isNotFound ? [] : uniqueCitations,
    matchedChunks: selectedChunks.length,
    status: isNotFound ? 'NOT_FOUND' : 'SENT',
    usage: {
      inputTokens: geminiRes.inputTokens,
      outputTokens: geminiRes.outputTokens,
      totalTokens: geminiRes.totalTokens,
      model: geminiRes.model,
      keyLabel: geminiRes.keyLabel,
      keyMasked: geminiRes.keyMasked,
    },
    fromCache: false,
    isSmallTalk: false,
  };

  // Simpan ke memori percakapan singkat & Answer Cache bila jawaban valid
  if (!isNotFound && answerText) {
    if (memoryEnabled && opts.memoryKey) {
      appendChatFollowupHistory_(opts.memoryKey, question, answerText);
    }
    if (cacheEnabled && !useFollowup) {
      saveCachedAnswer_(question, policy, settings, {
        answer: resultObj.answer,
        citations: resultObj.citations,
        matchedChunks: resultObj.matchedChunks,
        status: resultObj.status,
      });
    }
  }

  return resultObj;
}

/**
 * Pencarian hibrida lintas dokumen:
 * - Memberikan bobot tinggi pada kecocokan frasa persis (misal "pasal 12", "ayat 3").
 * - Menjamin keragaman lintas dokumen (round-robin antar dokumen relevan) agar AI
 *   dapat mengaitkan konsep dari Dokumen A dengan program dari Dokumen B.
 */
function selectRelevantCrossDocumentChunks_(chunks, question, maxChunks) {
  var qNorm = normalizeText_(question);
  var terms = tokenizeKeywords_(qNorm);

  // Deteksi pola spesifik seperti "pasal 12", "bab iv", "ayat 2", tahun "2026"
  var exactPatterns = [];
  var pasalMatches = qNorm.match(/(?:pasal|ayat|bab|bagian|poin|tabel|slide|halaman)\s+[a-z0-9]+/g);
  if (pasalMatches) {
    pasalMatches.forEach(function (m) {
      exactPatterns.push(m.trim());
    });
  }

  var scored = chunks.map(function (c) {
    var textNorm = normalizeText_(
      String(c.file_name || '') + ' ' + String(c.location_label || '') + ' ' + String(c.content_text || '')
    );
    var keywordsNorm = normalizeText_(String(c.keywords || ''));

    var score = 0;
    var matchedTerms = 0;

    // Bonus pola spesifik (pasal/ayat/bab)
    exactPatterns.forEach(function (pat) {
      if (textNorm.indexOf(pat) !== -1) {
        score += 18;
      }
    });

    // Skor kata kunci berbobot frekuensi
    terms.forEach(function (t) {
      if (t.length < 2) return;
      var hitInText = countOccurrences_(textNorm, t);
      var hitInKeywords = keywordsNorm.indexOf(t) !== -1 ? 1 : 0;
      if (hitInText > 0 || hitInKeywords > 0) {
        matchedTerms++;
        score += Math.min(hitInText, 6) * 2.5 + hitInKeywords * 3;
      }
    });

    // Bonus cakupan istilah
    if (terms.length > 0 && matchedTerms > 1) {
      score += (matchedTerms / terms.length) * 10;
    }

    return { chunk: c, score: score };
  });

  // Urutkan berdasarkan skor tertinggi
  scored.sort(function (a, b) {
    return b.score - a.score;
  });

  var positive = scored.filter(function (s) {
    return s.score > 0;
  });

  // Jika total potongan kecil & tidak ada kecocokan langsung (misal pertanyaan sangat umum/konseptual),
  // sertakan cuplikan merata lintas dokumen agar AI tetap bisa memeriksa isi dokumen secara jujur
  if (positive.length === 0) {
    return pickBalancedAcrossDocs_(scored, Math.min(maxChunks, 10));
  }

  return pickBalancedAcrossDocs_(positive, maxChunks);
}

function pickBalancedAcrossDocs_(scoredList, limit) {
  var byDoc = {};
  var docOrder = [];
  scoredList.forEach(function (item) {
    var docId = String(item.chunk.doc_id || item.chunk.file_name);
    if (!byDoc[docId]) {
      byDoc[docId] = [];
      docOrder.push(docId);
    }
    byDoc[docId].push(item.chunk);
  });

  var selected = [];
  var round = 0;
  while (selected.length < limit) {
    var addedThisRound = false;
    for (var i = 0; i < docOrder.length && selected.length < limit; i++) {
      var list = byDoc[docOrder[i]];
      if (list[round]) {
        selected.push(list[round]);
        addedThisRound = true;
      }
    }
    if (!addedThisRound) break;
    round++;
  }
  return selected;
}

/**
 * Mengekstrak baris/paragraf yang paling relevan dari potongan dokumen/spreadsheet besar
 * (hingga 45.000 karakter) agar prompt ke Gemini selalu ramping (~2.000–7.000 token),
 * sangat hemat kuota, cepat dijawab, dan anti HTTP 429 TPM (250k tokens/menit),
 * sambil tetap menjaga 100% baris header tabel & baris tetangga (±1) agar data tetap utuh.
 */
function extractFocusedChunkExcerpt_(rawText, terms, exactPatterns, maxChars) {
  var text = String(rawText || '').trim();
  if (!text) return '';
  var budget = Math.max(400, Number(maxChars) || 3000);
  if (text.length <= budget) {
    return text;
  }

  var lines = text
    .split(/\r?\n/)
    .map(function (l) {
      return l.trim();
    })
    .filter(function (l) {
      return l.length > 0;
    });

  // Jika dokumen hanya berupa 1 paragraf raksasa tanpa newline, pecah per kalimat
  if (lines.length <= 2) {
    var sentences = text.split(/(?<=[.!?;])\s+/);
    if (sentences.length > 3) {
      lines = sentences;
    } else {
      return text.slice(0, budget);
    }
  }

  // Hitung frekuensi istilah di dalam potongan ini agar kata spesifik (misal "mamasa") berbobot jauh lebih tinggi
  var termDocFreq = {};
  var validTerms = (terms || []).filter(function (t) {
    return t && t.length >= 2;
  });
  var normLines = lines.map(function (l) {
    return normalizeText_(l);
  });
  validTerms.forEach(function (t) {
    var df = 0;
    for (var i = 0; i < normLines.length; i++) {
      if (normLines[i].indexOf(t) !== -1) df++;
    }
    termDocFreq[t] = df;
  });

  var scoredLines = [];
  for (var idx = 0; idx < lines.length; idx++) {
    var ln = normLines[idx];
    var score = 0;
    var matchedCount = 0;
    if (exactPatterns && exactPatterns.length > 0) {
      for (var p = 0; p < exactPatterns.length; p++) {
        if (ln.indexOf(exactPatterns[p]) !== -1) score += 25;
      }
    }
    for (var tIdx = 0; tIdx < validTerms.length; tIdx++) {
      var term = validTerms[tIdx];
      if (ln.indexOf(term) !== -1) {
        matchedCount++;
        var dfVal = termDocFreq[term] || 1;
        // Bobot IDF sederhana: kata jarang (seperti nama daerah "mamasa") mendapat skor tinggi!
        var idfBoost = Math.max(1.5, Math.min(12, Math.log((lines.length + 1) / dfVal) + 2));
        score += idfBoost;
      }
    }
    if (matchedCount > 1) {
      score += matchedCount * 6;
    }
    if (score > 0) {
      scoredLines.push({ idx: idx, score: score });
    }
  }

  // Jika tidak ada baris spesifik yang cocok, kirim bagian pembuka dokumen saja sesuai budget
  if (scoredLines.length === 0) {
    return text.slice(0, budget);
  }

  scoredLines.sort(function (a, b) {
    return b.score - a.score;
  });

  // Selalu simpan 2 baris pertama (judul sheet / nama kolom tabel) agar AI paham struktur kolom
  var keepMap = {};
  var usedLen = 0;
  var headerMax = Math.min(2, lines.length);
  for (var h = 0; h < headerMax; h++) {
    var headerLine = lines[h].slice(0, 500);
    if (usedLen + headerLine.length + 1 <= budget) {
      keepMap[h] = headerLine;
      usedLen += headerLine.length + 1;
    }
  }

  // Ambil baris dengan skor tertinggi beserta ±1 baris tetangganya (menjaga kesatuan entri multi-baris)
  for (var s = 0; s < scoredLines.length && usedLen < budget - 60; s++) {
    var center = scoredLines[s].idx;
    var cluster = [center, center + 1, center - 1];
    for (var c = 0; c < cluster.length; c++) {
      var targetIdx = cluster[c];
      if (targetIdx < 0 || targetIdx >= lines.length) continue;
      if (keepMap[targetIdx] !== undefined) continue;
      var lineStr = lines[targetIdx];
      if (lineStr.length > 700) {
        lineStr = lineStr.slice(0, 700) + '…';
      }
      if (usedLen + lineStr.length + 2 > budget) continue;
      keepMap[targetIdx] = lineStr;
      usedLen += lineStr.length + 2;
    }
  }

  var keptIndices = Object.keys(keepMap)
    .map(function (k) {
      return Number(k);
    })
    .sort(function (a, b) {
      return a - b;
    });

  var out = [];
  for (var k = 0; k < keptIndices.length; k++) {
    var curIdx = keptIndices[k];
    if (k > 0 && curIdx - keptIndices[k - 1] > 1) {
      out.push('...');
    }
    out.push(keepMap[curIdx]);
  }
  return out.join('\n').slice(0, budget);
}

/**
 * ============================================================================
 * 5. HANDLER API WEB ADMIN (duwd.web.id)
 * ============================================================================
 */

function handleAdminAction_(payload, queryParams) {
  verifyAdminToken_(payload, queryParams);

  var ss = getSpreadsheet_();
  ensureAllSheets_(ss);
  var action = String(payload.action);

  if (action === 'initSheets') {
    var info = setupSpreadsheet();
    return jsonResponse_({ ok: true, data: info });
  }

  if (action === 'getDashboard') {
    return jsonResponse_({ ok: true, data: buildDashboardPayload_(ss) });
  }

  if (action === 'saveSettings') {
    var updated = saveSettingsMap_(ss, payload.settings || {});
    return jsonResponse_({ ok: true, data: updated, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'uploadDocument') {
    var docRes = handleDocumentUpload_(ss, payload);
    bumpKnowledgeBaseVersion_();
    return jsonResponse_({ ok: true, data: docRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'linkGoogleSheet' || action === 'linkExternalSource') {
    var linkRes = handleLinkExternalSource_(ss, payload);
    bumpKnowledgeBaseVersion_();
    return jsonResponse_({ ok: true, data: linkRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'syncGoogleSheet') {
    var syncRes = handleSyncGoogleSheet_(ss, payload.doc_id);
    bumpKnowledgeBaseVersion_();
    return jsonResponse_({ ok: true, data: syncRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'updateDocument') {
    var updRes = handleUpdateDocument_(ss, payload);
    bumpKnowledgeBaseVersion_();
    return jsonResponse_({ ok: true, data: updRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'toggleDocumentStatus') {
    var toggleRes = handleToggleDocumentStatus_(ss, payload.doc_id, payload.status);
    bumpKnowledgeBaseVersion_();
    return jsonResponse_({ ok: true, data: toggleRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'deleteDocument') {
    var delRes = handleDeleteDocument_(ss, payload.doc_id, Boolean(payload.trashDriveFile));
    bumpKnowledgeBaseVersion_();
    return jsonResponse_({ ok: true, data: delRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'resetRateLimit') {
    var rlRes = handleResetRateLimit_(ss, payload.actor_key);
    return jsonResponse_({ ok: true, data: rlRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'testQuery') {
    var tStart = Date.now();
    var settings = getSettingsMap_(ss);
    var q = String(payload.question || '').trim();
    if (!q) {
      throw new Error('Pertanyaan uji tidak boleh kosong.');
    }
    var trigger = (settings.trigger_keyword || 'duwd-tanya').trim();
    var stripped = extractTriggeredQuestion_(q, trigger);
    var cleanQuestion = stripped.matched && stripped.question ? stripped.question : q;
    var res = answerFromKnowledgeBase_(ss, cleanQuestion, settings);
    var elapsed = Date.now() - tStart;

    logChatInteraction_(ss, {
      chat_type: 'web_test',
      sender_id: 'admin-web',
      sender_name: 'Admin DUWD (Uji Web)',
      group_id: '',
      group_name: '',
      question: cleanQuestion,
      answer: res.answer,
      citations: res.citations.join('; '),
      status: res.status === 'NOT_FOUND' ? 'NOT_FOUND' : 'TEST_OK',
      response_ms: elapsed,
      error_detail: '',
    });

    return jsonResponse_({
      ok: true,
      data: {
        answer: res.answer,
        citations: res.citations,
        matchedChunks: res.matchedChunks,
        status: res.status,
        responseMs: elapsed,
        timestampWita: formatWita_(new Date()),
      },
    });
  }

  if (action === 'sendQuotaAlertNow') {
    var settingsNow = getSettingsMap_(ss);
    var alertRes = sendQuotaUpdateToAdminGroup_(ss, settingsNow, 'Laporan Manual Portal Web');
    if (!alertRes.ok) {
      throw new Error(alertRes.error);
    }
    return jsonResponse_({
      ok: true,
      data: {
        sent: true,
        target: alertRes.target,
        detail: 'Laporan update sisa kuota berhasil dikirim ke Grup WA Admin.',
      },
      dashboard: buildDashboardPayload_(ss),
    });
  }

  if (action === 'testAdminGroupMessage') {
    var settingsTest = getSettingsMap_(ss);
    var groupId = String(settingsTest.admin_group_id || '').trim();
    var groupName = String(settingsTest.admin_group_name || 'Grup WA Admin DUWD').trim();
    if (!groupId) {
      throw new Error(
        'ID Grup WA Admin belum diisi pada menu Pengaturan. Masukkan ID Grup (format 120363...@g.us) lalu simpan terlebih dahulu.'
      );
    }
    var customMsg = String(payload.message || '').trim();
    var textToSend =
      customMsg ||
      '*Tes Koneksi DUWD - WA BOT*\n' +
        'Grup Admin: ' +
        groupName +
        '\nWaktu: ' +
        formatWita_(new Date()) +
        '\n\nPengiriman pesan WhatsApp ke Grup Admin berhasil aktif.';
    var sendTest = sendMiposMessage_(settingsTest, groupId, textToSend, groupId.indexOf('@g.us') !== -1, {
      isPriority: true,
    });
    if (!sendTest.ok) {
      throw new Error(
        'Gagal mengirim tes ke ' + getActiveWaProviderLabel_(settingsTest) + ': ' + sendTest.error
      );
    }
    if (!sendTest.skippedDuplicate) {
      recordWaSentQuota_(ss, settingsTest.gemini_model || 'gemini-2.5-flash', 1);
    }
    return jsonResponse_({
      ok: true,
      data: {
        sent: true,
        target: groupId,
        detail:
          'Pesan tes berhasil dikirim via ' +
          getActiveWaProviderLabel_(settingsTest) +
          ' ke ' +
          groupName +
          ' (' +
          groupId +
          ').',
      },
    });
  }

  if (action === 'addApiKey') {
    var addedKey = handleAddApiKey_(ss, payload);
    return jsonResponse_({ ok: true, data: addedKey, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'toggleApiKeyStatus') {
    var toggledKey = handleToggleApiKeyStatus_(ss, payload.key_id, payload.status);
    return jsonResponse_({ ok: true, data: toggledKey, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'reorderApiKey') {
    var reorderedKey = handleReorderApiKey_(ss, payload.key_id, payload.direction);
    return jsonResponse_({ ok: true, data: reorderedKey, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'resetApiKeyCooldown') {
    var resetKey = handleResetApiKeyCooldown_(ss, payload.key_id);
    return jsonResponse_({ ok: true, data: resetKey, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'deleteApiKey') {
    var deletedKey = handleDeleteApiKey_(ss, payload.key_id);
    return jsonResponse_({ ok: true, data: deletedKey, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'saveGatewaySecret') {
    var prov = String(payload.provider || 'wapisender').trim().toLowerCase();
    var secretVal = String(payload.apiKey || '').trim();
    if (!secretVal || secretVal.length < 8) {
      throw new Error('API Key gateway terlalu pendek atau kosong.');
    }
    var propName = prov === 'rechat' || prov === 'mipos' ? 'MIPOS_API_KEY' : 'WAPISENDER_API_KEY';
    PropertiesService.getScriptProperties().setProperty(propName, secretVal);
    return jsonResponse_({
      ok: true,
      data: {
        provider: prov === 'rechat' || prov === 'mipos' ? 'rechat' : 'wapisender',
        saved: true,
        masked: maskSecretToken_(secretVal),
      },
      dashboard: buildDashboardPayload_(ss),
    });
  }

  if (action === 'fetchWapisenderGroups') {
    var settingsGrp = getSettingsMap_(ss);
    if (payload.deviceKey) {
      settingsGrp.wapisender_device_key = String(payload.deviceKey).trim();
    }
    if (payload.baseUrl) {
      settingsGrp.wapisender_base_url = String(payload.baseUrl).trim();
    }
    var grpPayload = fetchWapisenderGroupsWithFallback_(ss, settingsGrp);
    return jsonResponse_({
      ok: true,
      data: grpPayload,
    });
  }

  if (action === 'getWapisenderDeviceInfo') {
    var settingsDev = getSettingsMap_(ss);
    if (payload.deviceKey) {
      settingsDev.wapisender_device_key = String(payload.deviceKey).trim();
    }
    if (payload.baseUrl) {
      settingsDev.wapisender_base_url = String(payload.baseUrl).trim();
    }
    var devInfo = getWapisenderDeviceInfo_(settingsDev);
    return jsonResponse_({
      ok: true,
      data: devInfo,
    });
  }

  if (action === 'clearAnswerCache') {
    var newVer = bumpKnowledgeBaseVersion_();
    return jsonResponse_({
      ok: true,
      data: { cleared: true, version: newVer },
    });
  }

  if (action === 'validateWapisenderNumbers') {
    var settingsVal = getSettingsMap_(ss);
    var phonesInput = Array.isArray(payload.phones) ? payload.phones : [];
    try {
      var resultsVal = validateWapisenderNumbers_(settingsVal, phonesInput);
      return jsonResponse_({
        ok: true,
        data: {
          results: resultsVal,
          total: resultsVal.length,
        },
      });
    } catch (valErr) {
      notifyAdminGroupSystemError_(
        ss,
        settingsVal,
        'Validasi Nomor WA',
        valErr && valErr.message ? valErr.message : String(valErr),
        'Jumlah batch: ' + phonesInput.length + ' nomor'
      );
      throw valErr;
    }
  }

  if (action === 'getWapisenderGroupInfo') {
    var settingsGInfo = getSettingsMap_(ss);
    try {
      var gInfo = getWapisenderGroupInfo_(ss, settingsGInfo, payload.groupJid);
      return jsonResponse_({
        ok: true,
        data: gInfo,
      });
    } catch (gInfoErr) {
      notifyAdminGroupSystemError_(
        ss,
        settingsGInfo,
        'Ambil Detail Peserta Grup',
        gInfoErr && gInfoErr.message ? gInfoErr.message : String(gInfoErr),
        'Grup: ' + String(payload.groupJid || '')
      );
      throw gInfoErr;
    }
  }

  if (action === 'createWapisenderGroup') {
    var settingsGCreate = getSettingsMap_(ss);
    try {
      var created = createWapisenderGroup_(settingsGCreate, payload.name, payload.participants);
      return jsonResponse_({
        ok: true,
        data: created,
      });
    } catch (gCreateErr) {
      notifyAdminGroupSystemError_(
        ss,
        settingsGCreate,
        'Buat Grup WhatsApp Baru',
        gCreateErr && gCreateErr.message ? gCreateErr.message : String(gCreateErr),
        'Nama grup: ' + String(payload.name || '')
      );
      throw gCreateErr;
    }
  }

  if (action === 'updateWapisenderGroupParticipants') {
    var settingsGPart = getSettingsMap_(ss);
    var partRes = updateWapisenderGroupParticipants_(
      settingsGPart,
      payload.groupJid,
      payload.participantAction,
      payload.participants
    );
    return jsonResponse_({
      ok: true,
      data: partRes,
    });
  }

  if (action === 'getWapisenderGroupJoinRequests') {
    var settingsGReq = getSettingsMap_(ss);
    var reqList = getWapisenderGroupJoinRequests_(settingsGReq, payload.groupJid);
    return jsonResponse_({
      ok: true,
      data: { requests: reqList, total: reqList.length },
    });
  }

  if (action === 'updateWapisenderGroupJoinRequests') {
    var settingsGReqUpd = getSettingsMap_(ss);
    var reqUpdRes = updateWapisenderGroupJoinRequests_(
      settingsGReqUpd,
      payload.groupJid,
      payload.requestAction,
      payload.participants
    );
    return jsonResponse_({
      ok: true,
      data: reqUpdRes,
    });
  }

  if (action === 'sendWapisenderInviteMessage') {
    var settingsInv = getSettingsMap_(ss);
    var phoneInv = normalizeWaNumber_(payload.phone) || String(payload.phone || '').trim();
    var msgInv = String(payload.message || '').trim();
    if (!phoneInv || !msgInv) {
      throw new Error('Nomor tujuan dan isi pesan undangan wajib diisi.');
    }
    var invRes = sendWapisenderMessage_(settingsInv, phoneInv, msgInv, false, {
      isPriority: false,
      simulateTyping: false,
    });
    if (!invRes.ok) {
      throw new Error(invRes.error || 'Gagal mengirim pesan undangan.');
    }
    return jsonResponse_({
      ok: true,
      data: { sent: true, phone: phoneInv },
    });
  }

  if (action === 'getGroupActivityStats') {
    var actMap = getGroupActivityMap_(payload.groupJid);
    var actList = Object.keys(actMap)
      .map(function (phone) {
        return {
          phone: phone,
          name: String(actMap[phone].name || ''),
          count: Number(actMap[phone].count) || 0,
          lastWita: String(actMap[phone].lastWita || ''),
        };
      })
      .sort(function (a, b) {
        return b.count - a.count;
      });
    return jsonResponse_({
      ok: true,
      data: { items: actList, totalTracked: actList.length },
    });
  }

  if (action === 'reconnectWapisenderDevice') {
    var settingsRec = getSettingsMap_(ss);
    if (payload.deviceKey) {
      settingsRec.wapisender_device_key = String(payload.deviceKey).trim();
    }
    if (payload.baseUrl) {
      settingsRec.wapisender_base_url = String(payload.baseUrl).trim();
    }
    var recResult = reconnectWapisenderDevice_(ss, settingsRec);
    return jsonResponse_({
      ok: true,
      data: recResult,
    });
  }

  if (action === 'runBotHealthCheck') {
    var settingsHealth = getSettingsMap_(ss);
    var healthReport = runBotHealthCheck_(ss, settingsHealth, {
      notifyOnError: Boolean(payload.notifyOnError),
    });
    return jsonResponse_({
      ok: true,
      data: healthReport,
    });
  }

  if (action === 'installHealthWatchdog') {
    var wdRes = installHealthWatchdogTrigger_();
    return jsonResponse_({
      ok: true,
      data: wdRes,
    });
  }

  throw new Error('Aksi tidak dikenali: ' + action);
}

function buildDashboardPayload_(ss) {
  var settings = getSettingsMap_(ss);
  var docs = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.DOCUMENTS));
  var chunks = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.INDEX));
  var logs = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.CHAT_LOGS));
  var rateLimits = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.RATE_LIMIT));
  var apiKeyPoolState = getApiKeyPoolState_(ss);
  var quotaData = buildQuotaSummaryAndHistory_(ss, settings, apiKeyPoolState.summary);

  var activeDocs = docs.filter(function (d) {
    return String(d.status || '').toUpperCase() === 'ACTIVE';
  }).length;

  var activeChunks = chunks.filter(function (c) {
    return String(c.status || '').toUpperCase() === 'ACTIVE';
  }).length;

  var rateLimitedCount = logs.filter(function (l) {
    return String(l.status || '') === 'RATE_LIMITED';
  }).length;

  var totalMs = 0;
  var msCount = 0;
  logs.forEach(function (l) {
    var ms = Number(l.response_ms) || 0;
    if (ms > 0) {
      totalMs += ms;
      msCount++;
    }
  });
  var avgResponseMs = msCount > 0 ? Math.round(totalMs / msCount) : 0;

  var superAdminCount = Object.keys(parseWaNumberList_(settings.super_admin_numbers || '')).length;
  var adminCount = Object.keys(loadAdminNumberMap_(settings)).length;

  // Urutkan dokumen dan log dari yang terbaru
  var cleanDocs = docs
    .map(function (d) {
      delete d._rowNumber;
      d.total_chunks = Number(d.total_chunks) || 0;
      return d;
    })
    .reverse();

  var cleanLogs = logs
    .map(function (l) {
      delete l._rowNumber;
      l.response_ms = Number(l.response_ms) || 0;
      return l;
    })
    .reverse()
    .slice(0, 150);

  var cleanRateLimits = rateLimits.map(function (r) {
    delete r._rowNumber;
    r.window_start_ms = Number(r.window_start_ms) || 0;
    r.request_count = Number(r.request_count) || 0;
    r.last_request_ms = Number(r.last_request_ms) || 0;
    r.blocked_count = Number(r.blocked_count) || 0;
    return r;
  });

  var lastWebhook = null;
  if (settings.last_webhook_info) {
    try {
      lastWebhook = JSON.parse(settings.last_webhook_info);
    } catch (e) {}
  }

  var enrichedQuotaSummary = quotaData.summary;
  enrichedQuotaSummary.activeKeyLabel = apiKeyPoolState.summary.currentActiveKeyLabel;
  enrichedQuotaSummary.activeKeySlot = apiKeyPoolState.summary.currentActiveKeySlot;
  enrichedQuotaSummary.readyApiKeysCount = apiKeyPoolState.summary.readyKeys;
  enrichedQuotaSummary.activeApiKeysCount = apiKeyPoolState.summary.activeKeys;
  enrichedQuotaSummary.totalApiKeysCount = apiKeyPoolState.summary.totalKeys;
  enrichedQuotaSummary.lastUsageTx = loadLastUsageTx_();

  return {
    summary: {
      totalDocuments: docs.length,
      activeDocuments: activeDocs,
      inactiveDocuments: docs.length - activeDocs,
      totalChunks: chunks.length,
      activeChunks: activeChunks,
      totalChats: logs.length,
      rateLimitedCount: rateLimitedCount,
      spreadsheetUrl: ss.getUrl(),
      spreadsheetName: ss.getName(),
      driveFolderId: settings.drive_folder_id || '',
      driveFolderUrl:
        settings.drive_folder_url ||
        (settings.drive_folder_id
          ? 'https://drive.google.com/drive/folders/' + settings.drive_folder_id
          : ''),
      botActive: String(settings.bot_active || 'true').toLowerCase() === 'true',
      triggerKeyword: settings.trigger_keyword || 'duwd-tanya',
      geminiModel: settings.gemini_model || 'gemini-2.5-flash',
      serverTimeWita: formatWita_(new Date()),
      superAdminCount: superAdminCount,
      adminCount: adminCount,
      avgResponseMs: avgResponseMs,
    },
    documents: cleanDocs,
    logs: cleanLogs,
    rateLimits: cleanRateLimits,
    settings: settings,
    quotaSummary: enrichedQuotaSummary,
    quotaHistory: quotaData.history,
    lastWebhook: lastWebhook,
    lastWebhookTrace: loadIgnoredWebhookTrace_(),
    lastStatusWebhook: loadStatusWebhookTrace_(),
    apiKeys: apiKeyPoolState.keys,
    apiKeyPool: apiKeyPoolState.summary,
    gatewayStatus: buildGatewayStatusPayload_(settings),
  };
}

function saveSettingsMap_(ss, updates) {
  var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.SETTINGS, SHEET_SCHEMAS.Settings);
  var rows = readSheetObjects_(sheet);
  var rowByKey = {};
  rows.forEach(function (r) {
    rowByKey[String(r.setting_key || '').trim()] = r._rowNumber;
  });

  // Otomatis ekstrak Folder ID bila admin menempelkan tautan Google Drive
  if (updates.drive_folder_url !== undefined || updates.drive_folder_id !== undefined) {
    var rawFolder = String(updates.drive_folder_url || updates.drive_folder_id || '').trim();
    var extractedId = extractDriveId_(rawFolder);
    updates.drive_folder_id = extractedId;
    updates.drive_folder_url = extractedId
      ? 'https://drive.google.com/drive/folders/' + extractedId
      : '';
  }

  var nowWita = formatWita_(new Date());
  Object.keys(updates).forEach(function (key) {
    var val = String(updates[key] === undefined || updates[key] === null ? '' : updates[key]).trim();
    if (rowByKey[key]) {
      updateRowByHeader_(sheet, rowByKey[key], {
        setting_value: val,
        updated_at_wita: nowWita,
      });
    } else {
      appendRowByHeader_(sheet, {
        setting_key: key,
        setting_value: val,
        description: '',
        updated_at_wita: nowWita,
      });
    }
  });

  // Segarkan cache routing cepat & direktori admin bila pengaturan diubah
  try {
    var cache = CacheService.getScriptCache();
    cache.remove('duwd_fast_routing_v1');
    if (updates.admin_directory_sheet_url !== undefined) {
      var sid = extractDriveId_(String(updates.admin_directory_sheet_url || ''));
      if (sid) cache.remove('duwd_admin_dir_' + shortHash_(sid));
    }
  } catch (e) {}

  return getSettingsMap_(ss);
}

/**
 * ============================================================================
 * 6. PENYIMPANAN DRIVE & EKSTRAKSI DOKUMEN MULTI-FORMAT KE GOOGLE SHEETS
 * ============================================================================
 */

function sanitizeDriveFileName_(rawName, fallbackExt) {
  var cleaned = String(rawName || '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    cleaned = 'Dokumen_DUWD';
  }
  if (fallbackExt) {
    var lowerExt = '.' + String(fallbackExt).replace(/^\./, '').toLowerCase();
    if (cleaned.toLowerCase().slice(-lowerExt.length) !== lowerExt) {
      cleaned += lowerExt;
    }
  }
  return cleaned;
}

function handleDocumentUpload_(ss, payload) {
  var settings = getSettingsMap_(ss);
  var folderId = extractDriveId_(payload.folderId || settings.drive_folder_id || settings.drive_folder_url);
  if (!folderId) {
    throw new Error(
      'Folder Google Drive target belum diatur. Silakan masukkan Tautan/ID Folder Google Drive pada menu Pengaturan terlebih dahulu.'
    );
  }

  var originalFileName = String(payload.originalFileName || payload.fileName || '').trim();
  var customDocName = String(payload.documentName || payload.fileName || '').trim();
  var citationTitle = String(payload.citationTitle || '').trim() || customDocName;
  var mimeType = String(payload.mimeType || 'application/octet-stream').trim();
  var base64Data = String(payload.base64Data || '').trim();
  var notes = String(payload.notes || '').trim();
  var uploadedBy = String(payload.uploadedBy || 'Admin DUWD').trim();

  if (!customDocName || !base64Data) {
    throw new Error('Nama dokumen dan berkas wajib diisi.');
  }
  if (!citationTitle) {
    throw new Error('Judul sitasi / nama sumber wajib diisi.');
  }

  var ext = getFileExtension_(originalFileName || customDocName);
  var driveSavedName = sanitizeDriveFileName_(customDocName, ext);

  // Simpan berkas asli ke folder Google Drive sesuai Nama Dokumen yang diisi admin
  var folder = DriveApp.getFolderById(folderId);
  var bytes = Utilities.base64Decode(base64Data);
  var blob = Utilities.newBlob(bytes, mimeType, driveSavedName);
  var savedFile = folder.createFile(blob);

  var docId = 'DOC-' + Utilities.getUuid().slice(0, 8).toUpperCase();
  var nowWita = formatWita_(new Date());

  // Ekstraksi isi dokumen per halaman/slide/sheet/baris
  var extractedChunks;
  try {
    extractedChunks = extractFileToChunks_(savedFile, bytes, mimeType, ext, driveSavedName, settings);
  } catch (extractErr) {
    // Hapus berkas sementara di Drive agar tidak menumpuk duplikat saat ekstraksi gagal
    try {
      savedFile.setTrashed(true);
    } catch (cleanupErr) {}
    throw extractErr;
  }

  if (!extractedChunks || extractedChunks.length === 0) {
    extractedChunks = [
      {
        location: 'Dokumen Penuh',
        text: '(Teks tidak dapat diekstrak otomatis dari berkas ini. Pastikan format didukung dan tidak terproteksi kata sandi.)',
      },
    ];
  }

  // Simpan potongan ke DocumentsIndex
  var indexSheet = ensureSheetHeaders_(ss, SHEET_NAMES.INDEX, SHEET_SCHEMAS.DocumentsIndex);
  var indexRecords = extractedChunks.map(function (ch, idx) {
    var cleanText = String(ch.text || '').trim();
    return {
      chunk_id: docId + '-C' + (idx + 1),
      doc_id: docId,
      file_name: driveSavedName,
      citation_title: citationTitle,
      location_label: String(ch.location || 'Bagian ' + (idx + 1)),
      chunk_order: idx + 1,
      content_text: cleanText.slice(0, 45000),
      keywords: buildTopKeywords_(cleanText),
      status: 'ACTIVE',
      updated_at_wita: nowWita,
    };
  });
  batchAppendByHeader_(indexSheet, indexRecords);

  // Simpan metadata berkas ke tab Documents
  var docsSheet = ensureSheetHeaders_(ss, SHEET_NAMES.DOCUMENTS, SHEET_SCHEMAS.Documents);
  var docRecord = {
    doc_id: docId,
    file_name: driveSavedName,
    citation_title: citationTitle,
    file_type: ext.toUpperCase() || 'FILE',
    source_mode: 'drive_upload',
    drive_file_id: savedFile.getId(),
    drive_url: savedFile.getUrl(),
    folder_id: folderId,
    status: 'ACTIVE',
    total_chunks: indexRecords.length,
    uploaded_by: uploadedBy,
    uploaded_at_wita: nowWita,
    notes: notes,
  };
  appendRowByHeader_(docsSheet, docRecord);

  return docRecord;
}

function extractFileToChunks_(savedFile, bytes, mimeType, ext, fileName, settings) {
  var modelName = (settings.gemini_model || 'gemini-2.5-flash').trim();

  // 1. TXT / MD
  if (ext === 'txt' || ext === 'md') {
    var text = Utilities.newBlob(bytes).getDataAsString('UTF-8');
    return chunkPlainText_(text, 'Bagian');
  }

  // 2. CSV
  if (ext === 'csv' || mimeType === 'text/csv') {
    var csvText = Utilities.newBlob(bytes).getDataAsString('UTF-8');
    var rows = Utilities.parseCsv(csvText);
    return chunkTabularRows_(rows, 'CSV');
  }

  // 3. PDF & Gambar (JPG / PNG / WEBP)
  // Prioritas 1: Google Drive OCR bawaan (GRATIS, tanpa memakan kuota Gemini API!)
  // Prioritas 2: Fallback ke Gemini Multimodal Flash bila Drive OCR tidak tersedia/kosong
  if (
    ext === 'pdf' ||
    ext === 'jpg' ||
    ext === 'jpeg' ||
    ext === 'png' ||
    ext === 'webp' ||
    mimeType === 'application/pdf' ||
    mimeType.indexOf('image/') === 0
  ) {
    var isPdf = ext === 'pdf' || mimeType === 'application/pdf';
    try {
      var driveOcrChunks = extractPdfOrImageViaDriveOcr_(savedFile, isPdf);
      if (driveOcrChunks && driveOcrChunks.length > 0) {
        return driveOcrChunks;
      }
    } catch (ocrErr) {
      // Lanjut ke fallback Gemini Multimodal bila Drive OCR gagal
    }

    var effectiveMime = mimeType;
    if (ext === 'pdf') effectiveMime = 'application/pdf';
    if (ext === 'jpg' || ext === 'jpeg') effectiveMime = 'image/jpeg';
    if (ext === 'png') effectiveMime = 'image/png';
    return extractBinaryWithGemini_(bytes, effectiveMime, fileName, isPdf, modelName);
  }

  // 4. Office Files (DOCX/DOC, XLSX/XLS, PPTX/PPT) via Drive API Conversion
  if (ext === 'docx' || ext === 'doc') {
    return extractWordViaDrive_(savedFile);
  }
  if (ext === 'xlsx' || ext === 'xls') {
    return extractExcelViaDrive_(savedFile);
  }
  if (ext === 'pptx' || ext === 'ppt') {
    return extractPowerPointViaDrive_(savedFile);
  }

  throw new Error('Format berkas .' + ext + ' belum didukung.');
}

/**
 * Ekstraksi teks PDF & Gambar menggunakan OCR bawaan Google Drive API (Gratis, 0 kuota Gemini).
 * Mendeteksi pemisah halaman (Page Break) untuk sitasi Halaman 1, Halaman 2, dst.
 */
function extractPdfOrImageViaDriveOcr_(savedFile, isPdf) {
  if (typeof Drive === 'undefined' || !Drive.Files) {
    throw new Error('Drive API belum diaktifkan.');
  }

  var blob = savedFile.getBlob();
  var resource = {
    name: '[TEMP_OCR] ' + savedFile.getName(),
    title: '[TEMP_OCR] ' + savedFile.getName(),
    mimeType: 'application/vnd.google-apps.document',
  };

  var created;
  if (typeof Drive.Files.create === 'function') {
    created = Drive.Files.create(resource, blob, { ocrLanguage: 'id' });
  } else if (typeof Drive.Files.insert === 'function') {
    created = Drive.Files.insert(resource, blob, {
      ocr: true,
      ocrLanguage: 'id',
      convert: true,
    });
  } else {
    throw new Error('Metode OCR Drive API tidak tersedia.');
  }

  var tempId = created.id;
  try {
    var doc = DocumentApp.openById(tempId);
    var body = doc.getBody();
    var numChildren = body.getNumChildren();
    var pages = [];
    var currentLines = [];

    for (var i = 0; i < numChildren; i++) {
      var child = body.getChild(i);
      var type = child.getType();
      var hasPageBreak = false;

      if (type === DocumentApp.ElementType.PARAGRAPH) {
        var para = child.asParagraph();
        if (para.findElement(DocumentApp.ElementType.PAGE_BREAK)) {
          hasPageBreak = true;
        }
        var txt = para.getText().trim();
        if (txt) currentLines.push(txt);
      } else if (type === DocumentApp.ElementType.LIST_ITEM) {
        var li = child.asListItem().getText().trim();
        if (li) currentLines.push('• ' + li);
      } else if (type === DocumentApp.ElementType.TABLE) {
        currentLines.push(tableToText_(child.asTable()));
      } else if (type === DocumentApp.ElementType.PAGE_BREAK) {
        hasPageBreak = true;
      }

      if (hasPageBreak && currentLines.length > 0) {
        pages.push(currentLines.join('\n'));
        currentLines = [];
      }
    }
    if (currentLines.length > 0) {
      pages.push(currentLines.join('\n'));
    }

    if (pages.length === 0) {
      return [];
    }

    if (!isPdf) {
      return [
        {
          location: 'Gambar (OCR)',
          text: pages.join('\n\n'),
        },
      ];
    }

    // Jika PDF menghasilkan pemisah halaman alami, jadikan 1 chunk per halaman (atau pecah bila sangat panjang)
    if (pages.length > 1) {
      var pageChunks = [];
      pages.forEach(function (pageText, idx) {
        var clean = pageText.trim();
        if (!clean) return;
        if (clean.length <= 3500) {
          pageChunks.push({
            location: 'Halaman ' + (idx + 1),
            text: clean,
          });
        } else {
          var sub = chunkPlainText_(clean, 'Halaman ' + (idx + 1) + ' Bagian');
          pageChunks = pageChunks.concat(sub);
        }
      });
      return pageChunks;
    }

    return chunkPlainText_(pages[0], 'Halaman/Bagian');
  } finally {
    try {
      DriveApp.getFileById(tempId).setTrashed(true);
    } catch (e) {}
  }
}

function extractBinaryWithGemini_(bytes, mimeType, fileName, isPdf, modelName) {
  var base64 = Utilities.base64Encode(bytes);
  var prompt = isPdf
    ? 'Ekstrak seluruh teks dari dokumen PDF "' +
      fileName +
      '" secara utuh, akurat, dan terstruktur PER HALAMAN. Pertahankan nomor pasal, ayat, angka, tabel (dalam bentuk teks rapi), judul bab, dan daftar poin. Jangan meringkas atau menghilangkan detail penting. Kembalikan HANYA JSON array valid tanpa markdown fence dengan struktur: [{"location": "Halaman 1", "text": "..."}, {"location": "Halaman 2", "text": "..."}].'
    : 'Lakukan OCR lengkap dan deskripsikan seluruh teks, tabel, angka, bagan, atau catatan penting pada gambar "' +
      fileName +
      '" secara akurat tanpa mengarang. Kembalikan HANYA JSON array valid tanpa markdown fence dengan struktur: [{"location": "Gambar (OCR)", "text": "..."}].';

  var raw = callGeminiMultimodal_(modelName, prompt, mimeType, base64);
  var parsed = tryParseJsonArray_(raw);
  if (parsed && parsed.length > 0) {
    return parsed
      .filter(function (item) {
        return item && String(item.text || '').trim().length > 0;
      })
      .map(function (item, idx) {
        return {
          location: String(item.location || (isPdf ? 'Halaman ' + (idx + 1) : 'Gambar (OCR)')),
          text: String(item.text || '').trim(),
        };
      });
  }

  // Fallback jika model mengembalikan teks biasa
  return chunkPlainText_(raw, isPdf ? 'Halaman/Bagian' : 'Gambar (OCR)');
}

function convertOfficeFileTemp_(savedFile, targetGoogleMime) {
  if (typeof Drive === 'undefined' || !Drive.Files) {
    throw new Error(
      'Layanan lanjutan "Drive API" belum diaktifkan di Google Apps Script. Buka Editor Apps Script > klik "+" pada Services > pilih "Drive API" > klik Add, lalu coba unggah kembali.'
    );
  }

  var blob = savedFile.getBlob();
  var resource = {
    name: '[TEMP_EXTRACT] ' + savedFile.getName(),
    title: '[TEMP_EXTRACT] ' + savedFile.getName(),
    mimeType: targetGoogleMime,
  };

  var created;
  // Kompatibel dengan Drive API v3 (create) dan v2 (insert)
  if (typeof Drive.Files.create === 'function') {
    created = Drive.Files.create(resource, blob);
  } else if (typeof Drive.Files.insert === 'function') {
    created = Drive.Files.insert(resource, blob, { convert: true });
  } else {
    throw new Error('Metode konversi Drive API tidak tersedia.');
  }
  return created.id;
}

function extractWordViaDrive_(savedFile) {
  var tempId = convertOfficeFileTemp_(savedFile, 'application/vnd.google-apps.document');
  try {
    var doc = DocumentApp.openById(tempId);
    var body = doc.getBody();
    var numChildren = body.getNumChildren();
    var parts = [];
    for (var i = 0; i < numChildren; i++) {
      var child = body.getChild(i);
      var type = child.getType();
      if (type === DocumentApp.ElementType.PARAGRAPH) {
        var txt = child.asParagraph().getText().trim();
        if (txt) parts.push(txt);
      } else if (type === DocumentApp.ElementType.LIST_ITEM) {
        var li = child.asListItem().getText().trim();
        if (li) parts.push('• ' + li);
      } else if (type === DocumentApp.ElementType.TABLE) {
        parts.push(tableToText_(child.asTable()));
      }
    }
    return chunkPlainText_(parts.join('\n'), 'Bagian Dokumen');
  } finally {
    try {
      DriveApp.getFileById(tempId).setTrashed(true);
    } catch (e) {}
  }
}

function extractExcelViaDrive_(savedFile) {
  var tempId = convertOfficeFileTemp_(savedFile, 'application/vnd.google-apps.spreadsheet');
  try {
    var tempSs = SpreadsheetApp.openById(tempId);
    return extractSpreadsheetToChunks_(tempSs);
  } finally {
    try {
      DriveApp.getFileById(tempId).setTrashed(true);
    } catch (e) {}
  }
}

function extractPowerPointViaDrive_(savedFile) {
  var tempId = convertOfficeFileTemp_(savedFile, 'application/vnd.google-apps.presentation');
  try {
    var pres = SlidesApp.openById(tempId);
    var slides = pres.getSlides();
    var chunks = [];
    slides.forEach(function (slide, idx) {
      var lines = [];
      slide.getPageElements().forEach(function (el) {
        var elType = el.getPageElementType();
        if (elType === SlidesApp.PageElementType.SHAPE) {
          var t = el.asShape().getText().asString().trim();
          if (t) lines.push(t);
        } else if (elType === SlidesApp.PageElementType.TABLE) {
          var tbl = el.asTable();
          for (var r = 0; r < tbl.getNumRows(); r++) {
            var rowCells = [];
            for (var c = 0; c < tbl.getNumColumns(); c++) {
              rowCells.push(tbl.getCell(r, c).getText().asString().trim());
            }
            lines.push(rowCells.join(' | '));
          }
        }
      });
      var notesPage = slide.getNotesPage();
      if (notesPage && notesPage.getSpeakerNotesShape()) {
        var speaker = notesPage.getSpeakerNotesShape().getText().asString().trim();
        if (speaker) {
          lines.push('[Catatan Pembicara]: ' + speaker);
        }
      }
      if (lines.length > 0) {
        chunks.push({
          location: 'Slide ' + (idx + 1),
          text: lines.join('\n'),
        });
      }
    });
    return chunks;
  } finally {
    try {
      DriveApp.getFileById(tempId).setTrashed(true);
    } catch (e) {}
  }
}

function tableToText_(table) {
  var lines = [];
  for (var r = 0; r < table.getNumRows(); r++) {
    var row = table.getRow(r);
    var cells = [];
    for (var c = 0; c < row.getNumCells(); c++) {
      cells.push(row.getCell(c).getText().trim().replace(/\s+/g, ' '));
    }
    lines.push(cells.join(' | '));
  }
  return lines.join('\n');
}

function extractSpreadsheetToChunks_(targetSs) {
  var allChunks = [];
  var sheets = targetSs.getSheets();
  sheets.forEach(function (sh) {
    var name = sh.getName();
    var lastRow = sh.getLastRow();
    var lastCol = sh.getLastColumn();
    if (lastRow < 1 || lastCol < 1) return;
    var values = sh.getRange(1, 1, lastRow, lastCol).getDisplayValues();
    var sheetChunks = chunkTabularRows_(values, 'Sheet "' + name + '"');
    allChunks = allChunks.concat(sheetChunks);
  });
  return allChunks;
}

function chunkTabularRows_(rows, prefixLabel) {
  if (!rows || rows.length === 0) return [];
  var headers = rows[0].map(function (h) {
    return String(h || '').trim();
  });
  var batchSize = 30;
  var chunks = [];

  for (var start = 1; start < rows.length; start += batchSize) {
    var end = Math.min(start + batchSize - 1, rows.length - 1);
    var lines = ['Kolom: ' + headers.join(' | ')];
    for (var r = start; r <= end; r++) {
      var cells = rows[r];
      var nonEmpty = cells.some(function (c) {
        return String(c || '').trim() !== '';
      });
      if (!nonEmpty) continue;
      var formatted = [];
      for (var c = 0; c < cells.length; c++) {
        var val = String(cells[c] || '').trim();
        if (!val) continue;
        var colLabel = headers[c] || 'Kolom ' + (c + 1);
        formatted.push(colLabel + ': ' + val);
      }
      if (formatted.length > 0) {
        lines.push('Baris ' + (r + 1) + ' -> ' + formatted.join(' ; '));
      }
    }
    if (lines.length > 1) {
      chunks.push({
        location: prefixLabel + ' Baris ' + (start + 1) + '-' + (end + 1),
        text: lines.join('\n'),
      });
    }
  }
  return chunks;
}

function chunkPlainText_(text, prefixLabel) {
  var clean = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  var maxLen = 2800;
  var paragraphs = clean.split(/\n{2,}/);
  var chunks = [];
  var buffer = '';
  var partNum = 1;

  paragraphs.forEach(function (p) {
    var piece = p.trim();
    if (!piece) return;
    if ((buffer + '\n\n' + piece).length > maxLen && buffer.length > 0) {
      chunks.push({
        location: prefixLabel + ' ' + partNum,
        text: buffer.trim(),
      });
      partNum++;
      buffer = piece;
    } else {
      buffer = buffer ? buffer + '\n\n' + piece : piece;
    }
  });

  if (buffer.trim()) {
    chunks.push({
      location: prefixLabel + ' ' + partNum,
      text: buffer.trim(),
    });
  }
  return chunks;
}

/**
 * ============================================================================
 * 7. HUBUNGKAN & SINKRONISASI GOOGLE SHEETS EKSTERNAL + KELOLA DOKUMEN
 * ============================================================================
 */

function isSafePublicWebUrl_(urlStr) {
  var s = String(urlStr || '').trim();
  var match = s.match(/^https?:\/\/([^\/:?#]+)/i);
  if (!match) return false;
  var host = match[1].toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host === '0.0.0.0' || host === '::1') return false;
  if (/\.local$|\.internal$|\.localhost$/i.test(host)) return false;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host)) return false;
  return true;
}

function extractGoogleDocToChunks_(docId) {
  var doc = DocumentApp.openById(docId);
  var body = doc.getBody();
  var numChildren = body.getNumChildren();
  var parts = [];
  for (var i = 0; i < numChildren; i++) {
    var child = body.getChild(i);
    var type = child.getType();
    if (type === DocumentApp.ElementType.PARAGRAPH) {
      var txt = child.asParagraph().getText().trim();
      if (txt) parts.push(txt);
    } else if (type === DocumentApp.ElementType.LIST_ITEM) {
      var li = child.asListItem().getText().trim();
      if (li) parts.push('• ' + li);
    } else if (type === DocumentApp.ElementType.TABLE) {
      parts.push(tableToText_(child.asTable()));
    }
  }
  return {
    title: doc.getName(),
    url: doc.getUrl(),
    chunks: chunkPlainText_(parts.join('\n'), 'Bagian Dokumen'),
  };
}

function extractGoogleSlidesToChunks_(presId) {
  var pres = SlidesApp.openById(presId);
  var slides = pres.getSlides();
  var chunks = [];
  slides.forEach(function (slide, idx) {
    var lines = [];
    slide.getPageElements().forEach(function (el) {
      var elType = el.getPageElementType();
      if (elType === SlidesApp.PageElementType.SHAPE) {
        var t = el.asShape().getText().asString().trim();
        if (t) lines.push(t);
      } else if (elType === SlidesApp.PageElementType.TABLE) {
        var tbl = el.asTable();
        for (var r = 0; r < tbl.getNumRows(); r++) {
          var rowCells = [];
          for (var c = 0; c < tbl.getNumColumns(); c++) {
            rowCells.push(tbl.getCell(r, c).getText().asString().trim());
          }
          lines.push(rowCells.join(' | '));
        }
      }
    });
    if (lines.length > 0) {
      chunks.push({ location: 'Slide ' + (idx + 1), text: lines.join('\n') });
    }
  });
  return {
    title: pres.getName(),
    url: pres.getUrl(),
    chunks: chunks,
  };
}

function extractWebPageToChunks_(urlStr) {
  if (!isSafePublicWebUrl_(urlStr)) {
    throw new Error('Tautan web tidak valid atau tidak diizinkan. Gunakan URL publik berawalan https://.');
  }
  var resp = UrlFetchApp.fetch(urlStr, {
    method: 'get',
    followRedirects: true,
    muteHttpExceptions: true,
    headers: {
      'User-Agent': 'DUWD-KnowledgeIndexer/1.0',
    },
  });
  var code = resp.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error('Gagal membuka tautan web (HTTP ' + code + '). Pastikan halaman dapat diakses publik.');
  }
  var html = resp.getContentText('UTF-8') || '';
  var titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  var pageTitle = titleMatch
    ? titleMatch[1].replace(/\s+/g, ' ').trim()
    : urlStr;

  // Bersihkan skrip, gaya, navigasi, dan tag HTML agar tersisa teks isi bersih
  var cleaned = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6])[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned || cleaned.length < 30) {
    throw new Error('Halaman web tidak memuat teks yang dapat dibaca (mungkin memerlukan login atau dirender penuh lewat JavaScript).');
  }

  return {
    title: pageTitle,
    url: urlStr,
    chunks: chunkPlainText_(cleaned, 'Bagian Web'),
  };
}

function detectExternalLinkKind_(rawUrlOrId) {
  var s = String(rawUrlOrId || '').trim();
  if (/docs\.google\.com\/spreadsheets\/d\//i.test(s)) {
    return { kind: 'google_sheet_link', fileType: 'GSHEET', id: extractDriveId_(s) };
  }
  if (/docs\.google\.com\/document\/d\//i.test(s)) {
    return { kind: 'google_docs_link', fileType: 'GDOCS', id: extractDriveId_(s) };
  }
  if (/docs\.google\.com\/presentation\/d\//i.test(s)) {
    return { kind: 'google_slides_link', fileType: 'GSLIDES', id: extractDriveId_(s) };
  }
  if (/^https?:\/\//i.test(s)) {
    return { kind: 'web_link', fileType: 'WEB', id: '' };
  }
  var bareId = extractDriveId_(s);
  if (bareId) {
    return { kind: 'google_sheet_link', fileType: 'GSHEET', id: bareId };
  }
  return { kind: '', fileType: '', id: '' };
}

function extractChunksForExternalLink_(linkKind, rawUrl, driveFileId) {
  if (linkKind === 'google_sheet_link') {
    var targetSs = SpreadsheetApp.openById(driveFileId);
    return {
      title: targetSs.getName(),
      url: targetSs.getUrl(),
      chunks: extractSpreadsheetToChunks_(targetSs),
    };
  }
  if (linkKind === 'google_docs_link') {
    return extractGoogleDocToChunks_(driveFileId);
  }
  if (linkKind === 'google_slides_link') {
    return extractGoogleSlidesToChunks_(driveFileId);
  }
  if (linkKind === 'web_link') {
    return extractWebPageToChunks_(rawUrl);
  }
  throw new Error('Jenis tautan belum didukung.');
}

function handleLinkExternalSource_(ss, payload) {
  var rawUrlOrId = String(payload.sourceUrl || payload.sheetUrlOrId || '').trim();
  var docName = String(payload.documentName || payload.title || '').trim();
  var citationTitle = String(payload.citationTitle || '').trim() || docName;
  var notes = String(payload.notes || '').trim();
  var uploadedBy = String(payload.uploadedBy || 'Admin DUWD').trim();

  if (!rawUrlOrId) {
    throw new Error('Tautan sumber wajib diisi.');
  }
  if (!docName) {
    throw new Error('Nama dokumen wajib diisi.');
  }
  if (!citationTitle) {
    throw new Error('Judul sitasi / nama sumber wajib diisi.');
  }

  var detected = detectExternalLinkKind_(rawUrlOrId);
  if (!detected.kind) {
    throw new Error('Tautan tidak dikenali. Tempel URL Google Sheets, Google Docs, Google Slides, atau tautan web (https://...).');
  }

  var extracted = extractChunksForExternalLink_(detected.kind, rawUrlOrId, detected.id);
  var chunks = extracted.chunks || [];
  if (chunks.length === 0) {
    throw new Error('Tidak ada isi teks yang ditemukan pada tautan tersebut.');
  }

  var prefix = detected.fileType || 'LINK';
  var docId = prefix + '-' + Utilities.getUuid().slice(0, 8).toUpperCase();
  var nowWita = formatWita_(new Date());

  var indexSheet = ensureSheetHeaders_(ss, SHEET_NAMES.INDEX, SHEET_SCHEMAS.DocumentsIndex);
  var indexRecords = chunks.map(function (ch, idx) {
    return {
      chunk_id: docId + '-C' + (idx + 1),
      doc_id: docId,
      file_name: docName,
      citation_title: citationTitle,
      location_label: ch.location,
      chunk_order: idx + 1,
      content_text: String(ch.text || '').slice(0, 45000),
      keywords: buildTopKeywords_(ch.text),
      status: 'ACTIVE',
      updated_at_wita: nowWita,
    };
  });
  batchAppendByHeader_(indexSheet, indexRecords);

  var docsSheet = ensureSheetHeaders_(ss, SHEET_NAMES.DOCUMENTS, SHEET_SCHEMAS.Documents);
  var record = {
    doc_id: docId,
    file_name: docName,
    citation_title: citationTitle,
    file_type: detected.fileType,
    source_mode: detected.kind,
    drive_file_id: detected.id,
    drive_url: extracted.url || rawUrlOrId,
    folder_id: '',
    status: 'ACTIVE',
    total_chunks: indexRecords.length,
    uploaded_by: uploadedBy,
    uploaded_at_wita: nowWita,
    notes: notes,
  };
  appendRowByHeader_(docsSheet, record);
  return record;
}

function handleLinkGoogleSheet_(ss, payload) {
  return handleLinkExternalSource_(ss, payload);
}

function handleSyncGoogleSheet_(ss, docId) {
  var docsSheet = ensureSheetHeaders_(ss, SHEET_NAMES.DOCUMENTS, SHEET_SCHEMAS.Documents);
  var docs = readSheetObjects_(docsSheet);
  var targetDoc = null;
  for (var i = 0; i < docs.length; i++) {
    if (String(docs[i].doc_id) === String(docId)) {
      targetDoc = docs[i];
      break;
    }
  }
  if (!targetDoc) {
    throw new Error('Dokumen tidak ditemukan: ' + docId);
  }
  var mode = String(targetDoc.source_mode || '');
  if (
    mode !== 'google_sheet_link' &&
    mode !== 'google_docs_link' &&
    mode !== 'google_slides_link' &&
    mode !== 'web_link'
  ) {
    throw new Error('Pembaruan indeks otomatis hanya berlaku untuk sumber tautan (Google Sheets, Google Docs, Google Slides, atau Web).');
  }

  var extracted = extractChunksForExternalLink_(mode, targetDoc.drive_url, targetDoc.drive_file_id);
  var chunks = extracted.chunks || [];
  var nowWita = formatWita_(new Date());

  // Hapus potongan lama untuk doc_id ini
  deleteChunksByDocId_(ss, docId);

  // Masukkan potongan terbaru
  var indexSheet = ensureSheetHeaders_(ss, SHEET_NAMES.INDEX, SHEET_SCHEMAS.DocumentsIndex);
  var currentStatus = String(targetDoc.status || 'ACTIVE').toUpperCase();
  var effectiveCitation = String(targetDoc.citation_title || '').trim() || targetDoc.file_name;
  var indexRecords = chunks.map(function (ch, idx) {
    return {
      chunk_id: docId + '-C' + (idx + 1),
      doc_id: docId,
      file_name: targetDoc.file_name,
      citation_title: effectiveCitation,
      location_label: ch.location,
      chunk_order: idx + 1,
      content_text: String(ch.text || '').slice(0, 45000),
      keywords: buildTopKeywords_(ch.text),
      status: currentStatus,
      updated_at_wita: nowWita,
    };
  });
  batchAppendByHeader_(indexSheet, indexRecords);

  updateRowByHeader_(docsSheet, targetDoc._rowNumber, {
    total_chunks: indexRecords.length,
    uploaded_at_wita: nowWita,
  });

  return { doc_id: docId, total_chunks: indexRecords.length, synced_at_wita: nowWita };
}

function handleUpdateDocument_(ss, payload) {
  return withScriptLock_(10000, function () {
    var docId = String(payload.doc_id || '').trim();
    var newDocName = String(payload.documentName || payload.file_name || '').trim();
    var newCitation = String(payload.citationTitle || payload.citation_title || '').trim();
    var newNotes = payload.notes !== undefined ? String(payload.notes || '').trim() : undefined;

    if (!docId) throw new Error('ID dokumen tidak valid.');
    if (!newDocName) throw new Error('Nama dokumen wajib diisi.');
    if (!newCitation) throw new Error('Judul sitasi / nama sumber wajib diisi.');

    var docsSheet = ensureSheetHeaders_(ss, SHEET_NAMES.DOCUMENTS, SHEET_SCHEMAS.Documents);
    var docs = readSheetObjects_(docsSheet);
    var target = null;
    for (var i = 0; i < docs.length; i++) {
      if (String(docs[i].doc_id) === docId) {
        target = docs[i];
        break;
      }
    }
    if (!target) {
      throw new Error('Dokumen tidak ditemukan: ' + docId);
    }

    var finalFileName = newDocName;
    // Jika berasal dari unggahan Drive, pertahankan ekstensi berkas dan ubah juga nama file di Drive
    if (String(target.source_mode || '') === 'drive_upload') {
      var origExt = getFileExtension_(target.file_name) || String(target.file_type || '').toLowerCase();
      finalFileName = sanitizeDriveFileName_(newDocName, origExt && origExt !== 'file' ? origExt : '');
      if (target.drive_file_id) {
        try {
          DriveApp.getFileById(target.drive_file_id).setName(finalFileName);
        } catch (renErr) {}
      }
    }

    var nowWita = formatWita_(new Date());
    var docUpdates = {
      file_name: finalFileName,
      citation_title: newCitation,
      uploaded_at_wita: nowWita,
    };
    if (newNotes !== undefined) {
      docUpdates.notes = newNotes;
    }
    updateRowByHeader_(docsSheet, target._rowNumber, docUpdates);

    // Perbarui juga file_name dan citation_title pada seluruh potongan di DocumentsIndex
    var indexSheet = ensureSheetHeaders_(ss, SHEET_NAMES.INDEX, SHEET_SCHEMAS.DocumentsIndex);
    var chunks = readSheetObjects_(indexSheet);
    var headerMap = getHeaderMap_(indexSheet);
    var fileCol = headerMap.file_name;
    var citCol = headerMap.citation_title;
    var updCol = headerMap.updated_at_wita;
    chunks.forEach(function (ch) {
      if (String(ch.doc_id) === docId) {
        if (fileCol !== undefined) indexSheet.getRange(ch._rowNumber, fileCol + 1).setValue(finalFileName);
        if (citCol !== undefined) indexSheet.getRange(ch._rowNumber, citCol + 1).setValue(newCitation);
        if (updCol !== undefined) indexSheet.getRange(ch._rowNumber, updCol + 1).setValue(nowWita);
      }
    });

    return {
      doc_id: docId,
      file_name: finalFileName,
      citation_title: newCitation,
      notes: newNotes !== undefined ? newNotes : target.notes,
      updated_at_wita: nowWita,
    };
  });
}

function handleToggleDocumentStatus_(ss, docId, nextStatus) {
  var statusVal = String(nextStatus || '').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  var docsSheet = ensureSheetHeaders_(ss, SHEET_NAMES.DOCUMENTS, SHEET_SCHEMAS.Documents);
  var docs = readSheetObjects_(docsSheet);

  var updatedDoc = false;
  for (var i = 0; i < docs.length; i++) {
    if (String(docs[i].doc_id) === String(docId)) {
      updateRowByHeader_(docsSheet, docs[i]._rowNumber, { status: statusVal });
      updatedDoc = true;
      break;
    }
  }
  if (!updatedDoc) {
    throw new Error('Dokumen tidak ditemukan: ' + docId);
  }

  var indexSheet = ensureSheetHeaders_(ss, SHEET_NAMES.INDEX, SHEET_SCHEMAS.DocumentsIndex);
  var chunks = readSheetObjects_(indexSheet);
  var headerMap = getHeaderMap_(indexSheet);
  var statusCol = headerMap.status;
  if (statusCol !== undefined) {
    chunks.forEach(function (ch) {
      if (String(ch.doc_id) === String(docId)) {
        indexSheet.getRange(ch._rowNumber, statusCol + 1).setValue(statusVal);
      }
    });
  }

  return { doc_id: docId, status: statusVal };
}

function handleDeleteDocument_(ss, docId, trashDriveFile) {
  var docsSheet = ensureSheetHeaders_(ss, SHEET_NAMES.DOCUMENTS, SHEET_SCHEMAS.Documents);
  var docs = readSheetObjects_(docsSheet);
  var target = null;
  for (var i = 0; i < docs.length; i++) {
    if (String(docs[i].doc_id) === String(docId)) {
      target = docs[i];
      break;
    }
  }
  if (!target) {
    throw new Error('Dokumen tidak ditemukan: ' + docId);
  }

  if (trashDriveFile && target.source_mode === 'drive_upload' && target.drive_file_id) {
    try {
      DriveApp.getFileById(target.drive_file_id).setTrashed(true);
    } catch (e) {}
  }

  deleteChunksByDocId_(ss, docId);
  docsSheet.deleteRow(target._rowNumber);
  return { deleted: docId };
}

function deleteChunksByDocId_(ss, docId) {
  var indexSheet = ensureSheetHeaders_(ss, SHEET_NAMES.INDEX, SHEET_SCHEMAS.DocumentsIndex);
  var chunks = readSheetObjects_(indexSheet);
  // Hapus dari bawah ke atas agar nomor baris tidak bergeser
  for (var i = chunks.length - 1; i >= 0; i--) {
    if (String(chunks[i].doc_id) === String(docId)) {
      indexSheet.deleteRow(chunks[i]._rowNumber);
    }
  }
}

function handleResetRateLimit_(ss, actorKey) {
  var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.RATE_LIMIT, SHEET_SCHEMAS.RateLimit);
  var rows = readSheetObjects_(sheet);
  if (!actorKey || actorKey === '__ALL__') {
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      sheet.deleteRows(2, lastRow - 1);
    }
    return { cleared: 'ALL' };
  }
  for (var i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i].actor_key) === String(actorKey)) {
      sheet.deleteRow(rows[i]._rowNumber);
    }
  }
  return { cleared: actorKey };
}

/**
 * ============================================================================
 * 8. GEMINI REST API CLIENT (SERVER-SIDE DI APPS SCRIPT)
 * ============================================================================
 */

function callGeminiTextDetailed_(modelName, systemInstruction, userPrompt, maxOutputTokens) {
  var genConfig = {
    temperature: 0.15,
  };
  if (maxOutputTokens && Number(maxOutputTokens) > 0) {
    genConfig.maxOutputTokens = Number(maxOutputTokens);
  }
  var payload = {
    system_instruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig: genConfig,
  };
  return executeGeminiRequestDetailed_(modelName, payload, true);
}

function callGeminiText_(modelName, systemInstruction, userPrompt, maxOutputTokens) {
  return callGeminiTextDetailed_(modelName, systemInstruction, userPrompt, maxOutputTokens).text;
}

function callGeminiMultimodal_(modelName, prompt, mimeType, base64Data) {
  var payload = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data,
            },
          },
          { text: prompt },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
    },
  };
  return executeGeminiRequest_(modelName, payload);
}

function resolveActiveGeminiModel_(rawModel) {
  var cleaned = String(rawModel || 'gemini-2.5-flash')
    .trim()
    .replace(/^models\//i, '')
    .replace(/[^a-zA-Z0-9._-]/g, '');

  // Pemetaan otomatis bila tab Settings masih menyimpan model lama yang sudah ditutup Google
  var retiredMap = {
    'gemini-2.5-pro': 'gemini-2.5-flash',
    'gemini-2.0-flash': 'gemini-2.5-flash',
    'gemini-2.0-pro': 'gemini-2.5-flash',
    'gemini-1.5-flash': 'gemini-2.5-flash',
    'gemini-1.5-pro': 'gemini-2.5-flash',
    'gemini-pro': 'gemini-2.5-flash',
  };

  return retiredMap[cleaned] || cleaned || 'gemini-2.5-flash';
}

function buildModelFallbackChain_(primaryModel, configuredFallbackModel) {
  var candidates = [resolveActiveGeminiModel_(primaryModel)];
  if (configuredFallbackModel && String(configuredFallbackModel).trim()) {
    candidates.push(resolveActiveGeminiModel_(configuredFallbackModel));
  }
  candidates.push('gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash-lite');
  var unique = [];
  candidates.forEach(function (m) {
    if (m && unique.indexOf(m) === -1) {
      unique.push(m);
    }
  });
  return unique;
}

/**
 * ============================================================================
 * 8A. MANAJEMEN MULTI-API-KEY POOL (ApiKeys Tab + Script Properties Aman)
 * ============================================================================
 * Nilai kunci rahasia asli HANYA disimpan di PropertiesService (Script Properties)
 * dengan prefix GEMINI_KEY_VAL_<key_id>. Tab ApiKeys hanya menyimpan metadata,
 * urutan prioritas, status limit, dan tampilan tersamarkan (AIzaSy••••••xxxx).
 */

var API_KEY_PROP_PREFIX = 'GEMINI_KEY_VAL_';
var ACTIVE_KEY_META_PROP = 'DUWD_ACTIVE_KEY_META';

function maskApiKey_(rawKey) {
  var s = String(rawKey || '').trim();
  if (!s) return '';
  if (s.length <= 10) return s.slice(0, 3) + '••••••';
  return s.slice(0, 6) + '••••••' + s.slice(-4);
}

function sanitizeApiError_(errText) {
  return String(errText || '')
    .replace(/AIza[0-9A-Za-z_-]{12,}/g, 'AIza••••(disembunyikan)')
    .replace(/AQ\.[0-9A-Za-z._-]{12,}/g, 'AQ.••••(disembunyikan)')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);
}

function formatApiKeyOrdinalId_(slotNum) {
  var n = Number(slotNum) || 1;
  if (n === 1) return 'API Key #1 (Utama)';
  if (n === 2) return 'API Key #2 (Kedua)';
  if (n === 3) return 'API Key #3 (Ketiga)';
  return 'API Key #' + n;
}

function formatApiKeyDisplayTitle_(slotNum, label) {
  var base = formatApiKeyOrdinalId_(slotNum);
  var cleanLabel = String(label || '').trim();
  if (!cleanLabel) return base;
  return base + ' — ' + cleanLabel;
}

function loadActiveKeyMeta_() {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(ACTIVE_KEY_META_PROP);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return null;
}

function saveActiveKeyMeta_(metaObj) {
  try {
    PropertiesService.getScriptProperties().setProperty(
      ACTIVE_KEY_META_PROP,
      JSON.stringify(metaObj || {})
    );
  } catch (e) {}
}

/**
 * Membaca seluruh pool API Key (dari tab ApiKeys + kunci bawaan Script Properties bila ada).
 * Mengembalikan:
 * - keys: daftar aman untuk frontend (HANYA key_masked, tanpa nilai kunci asli)
 * - candidates: daftar internal berurut prioritas dengan rawKey (khusus eksekusi server)
 * - summary: ringkasan jumlah Ready/Cooldown/Active + API Key aktif terakhir
 */
function getApiKeyPoolState_(ss) {
  var props = PropertiesService.getScriptProperties();
  var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.API_KEYS, SHEET_SCHEMAS.ApiKeys);
  var rows = readSheetObjects_(sheet);
  var nowMs = Date.now();
  var today = formatDateWita_(new Date());
  var activeMeta = loadActiveKeyMeta_();

  rows.sort(function (a, b) {
    return (Number(a.priority) || 9999) - (Number(b.priority) || 9999);
  });

  var keys = [];
  var candidates = [];
  var seenHashes = {};

  rows.forEach(function (row, idx) {
    var keyId = String(row.key_id || '').trim();
    if (!keyId) return;

    var rawKey = (props.getProperty(API_KEY_PROP_PREFIX + keyId) || '').trim();
    if (rawKey) {
      seenHashes[shortHash_(rawKey)] = true;
    }

    var manualStatus = String(row.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    var storedHealth = String(row.health_state || 'READY').toUpperCase();
    var cooldownUntilMs = Number(row.cooldown_until_ms) || 0;
    var cooldownUntilWita = String(row.cooldown_until_wita || '').trim();
    var usageDate = normalizeDateWitaValue_(row.usage_date_wita);
    var usageToday = usageDate === today ? Number(row.usage_today) || 0 : 0;

    var effectiveHealth = storedHealth;
    if (manualStatus === 'INACTIVE') {
      effectiveHealth = 'DISABLED';
    } else if (!rawKey) {
      effectiveHealth = 'INVALID';
    } else if (storedHealth === 'COOLDOWN') {
      if (cooldownUntilMs <= nowMs) {
        effectiveHealth = 'READY';
        cooldownUntilMs = 0;
        cooldownUntilWita = '';
      }
    } else if (storedHealth !== 'INVALID') {
      effectiveHealth = 'READY';
    }

    var slotNum = idx + 1;
    var masked = String(row.key_masked || '').trim() || maskApiKey_(rawKey);
    var isCurrent = Boolean(activeMeta && activeMeta.keyId === keyId);

    var safeRecord = {
      key_id: keyId,
      label: String(row.label || 'API Key ' + slotNum).trim(),
      key_masked: masked,
      priority: slotNum,
      status: manualStatus,
      health_state: effectiveHealth,
      cooldown_until_ms: cooldownUntilMs,
      cooldown_until_wita: cooldownUntilWita,
      usage_today: usageToday,
      usage_date_wita: today,
      total_requests: Number(row.total_requests) || 0,
      total_429: Number(row.total_429) || 0,
      last_used_wita: String(row.last_used_wita || '').trim(),
      last_error: String(row.last_error || '').trim(),
      notes: String(row.notes || '').trim(),
      updated_at_wita: String(row.updated_at_wita || '').trim(),
      is_env_fallback: false,
      is_currently_active: isCurrent,
    };
    keys.push(safeRecord);

    if (manualStatus === 'ACTIVE' && rawKey && effectiveHealth !== 'INVALID') {
      candidates.push({
        keyId: keyId,
        rowNumber: row._rowNumber,
        slot: slotNum,
        label: safeRecord.label,
        masked: masked,
        rawKey: rawKey,
        isReady: effectiveHealth === 'READY',
        cooldownUntilMs: cooldownUntilMs,
        usageToday: usageToday,
        totalRequests: safeRecord.total_requests,
        total429: safeRecord.total_429,
        isEnvFallback: false,
      });
    }
  });

  // Kunci bawaan GEMINI_API_KEY di Script Properties tetap didukung otomatis sebagai cadangan/utama
  var envKey = (props.getProperty('GEMINI_API_KEY') || '').trim();
  var hasEnvFallback = false;
  if (envKey && !seenHashes[shortHash_(envKey)]) {
    hasEnvFallback = true;
    var envSlot = keys.length + 1;
    var envCooldownUntil = 0;
    try {
      envCooldownUntil = Number(CacheService.getScriptCache().get('duwd_env_key_cd_ms') || '0') || 0;
    } catch (e) {}
    var envIsReady = envCooldownUntil <= nowMs;
    var envMasked = maskApiKey_(envKey);
    var envLabel = keys.length === 0 ? 'Kunci Utama (Script Properties)' : 'Cadangan Bawaan (Script Properties)';
    var envIsCurrent = Boolean(
      (activeMeta && activeMeta.keyId === 'ENV_DEFAULT') || (!activeMeta && keys.length === 0)
    );

    keys.push({
      key_id: 'ENV_DEFAULT',
      label: envLabel,
      key_masked: envMasked,
      priority: envSlot,
      status: 'ACTIVE',
      health_state: envIsReady ? 'READY' : 'COOLDOWN',
      cooldown_until_ms: envIsReady ? 0 : envCooldownUntil,
      cooldown_until_wita: envIsReady ? '' : formatWita_(new Date(envCooldownUntil)),
      usage_today: 0,
      usage_date_wita: today,
      total_requests: 0,
      total_429: 0,
      last_used_wita: activeMeta && activeMeta.keyId === 'ENV_DEFAULT' ? activeMeta.switchedAtWita || '' : '',
      last_error: '',
      notes: 'Tersimpan otomatis di Script Properties (GEMINI_API_KEY)',
      updated_at_wita: '',
      is_env_fallback: true,
      is_currently_active: envIsCurrent,
    });

    candidates.push({
      keyId: 'ENV_DEFAULT',
      rowNumber: 0,
      slot: envSlot,
      label: envLabel,
      masked: envMasked,
      rawKey: envKey,
      isReady: envIsReady,
      cooldownUntilMs: envIsReady ? 0 : envCooldownUntil,
      usageToday: 0,
      totalRequests: 0,
      total429: 0,
      isEnvFallback: true,
    });
  }

  var activeKeys = 0;
  var readyKeys = 0;
  var cooldownKeys = 0;
  var invalidKeys = 0;
  var inactiveKeys = 0;

  keys.forEach(function (k) {
    if (k.status === 'INACTIVE') {
      inactiveKeys++;
    } else {
      activeKeys++;
      if (k.health_state === 'READY') readyKeys++;
      else if (k.health_state === 'COOLDOWN') cooldownKeys++;
      else if (k.health_state === 'INVALID') invalidKeys++;
    }
  });

  // Tentukan kunci aktif yang ditampilkan (ambil dari activeMeta bila masih ada di daftar, atau kunci Ready teratas)
  var currentKeyRecord = null;
  if (activeMeta && activeMeta.keyId) {
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].key_id === activeMeta.keyId && keys[i].status === 'ACTIVE') {
        currentKeyRecord = keys[i];
        break;
      }
    }
  }
  if (!currentKeyRecord) {
    for (var j = 0; j < keys.length; j++) {
      if (keys[j].status === 'ACTIVE' && keys[j].health_state === 'READY') {
        currentKeyRecord = keys[j];
        break;
      }
    }
  }
  if (!currentKeyRecord && keys.length > 0) {
    currentKeyRecord = keys[0];
  }

  if (currentKeyRecord) {
    keys.forEach(function (k) {
      k.is_currently_active = k.key_id === currentKeyRecord.key_id;
    });
  }

  return {
    keys: keys,
    candidates: candidates,
    summary: {
      totalKeys: keys.length,
      activeKeys: activeKeys,
      readyKeys: readyKeys,
      cooldownKeys: cooldownKeys,
      invalidKeys: invalidKeys,
      inactiveKeys: inactiveKeys,
      hasEnvFallback: hasEnvFallback,
      currentActiveKeyId: currentKeyRecord ? currentKeyRecord.key_id : '',
      currentActiveKeySlot: currentKeyRecord ? currentKeyRecord.priority : 0,
      currentActiveKeyLabel: currentKeyRecord
        ? formatApiKeyDisplayTitle_(currentKeyRecord.priority, currentKeyRecord.label)
        : 'Belum ada API Key',
      currentActiveKeyMasked: currentKeyRecord ? currentKeyRecord.key_masked : '',
      currentActiveModel: activeMeta && activeMeta.model ? activeMeta.model : '',
      lastSwitchedWita: activeMeta && activeMeta.switchedAtWita ? activeMeta.switchedAtWita : '',
    },
  };
}

function handleAddApiKey_(ss, payload) {
  return withScriptLock_(10000, function () {
    var rawKey = String(payload.apiKey || '').trim();
    var label = String(payload.label || '').trim();
    var notes = String(payload.notes || '').trim();

    if (rawKey.length < 20 || /\s/.test(rawKey) || !/^[A-Za-z0-9._-]+$/.test(rawKey)) {
      throw new Error(
        'Format Gemini API Key tidak valid. Pastikan salin kunci utuh dari Google AI Studio (AIza... atau AQ....) tanpa spasi.'
      );
    }

    var props = PropertiesService.getScriptProperties();
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.API_KEYS, SHEET_SCHEMAS.ApiKeys);
    var rows = readSheetObjects_(sheet);
    var incomingHash = shortHash_(rawKey);

    // Cek duplikat terhadap seluruh kunci di pool
    for (var i = 0; i < rows.length; i++) {
      var existingId = String(rows[i].key_id || '').trim();
      var existingVal = existingId ? (props.getProperty(API_KEY_PROP_PREFIX + existingId) || '').trim() : '';
      if (existingVal && shortHash_(existingVal) === incomingHash) {
        throw new Error('API Key ini sudah terdaftar di pool dengan label "' + rows[i].label + '".');
      }
    }

    var maxPriority = 0;
    rows.forEach(function (r) {
      var p = Number(r.priority) || 0;
      if (p > maxPriority) maxPriority = p;
    });

    var nextSlot = maxPriority + 1;
    var keyId = 'KEY-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    var finalLabel = label || (nextSlot === 1 ? 'Project Utama' : 'Cadangan ' + (nextSlot - 1));
    var nowWita = formatWita_(new Date());
    var today = formatDateWita_(new Date());

    // Simpan nilai rahasia HANYA di Script Properties
    props.setProperty(API_KEY_PROP_PREFIX + keyId, rawKey);

    var rowObj = {
      key_id: keyId,
      label: finalLabel,
      key_masked: maskApiKey_(rawKey),
      priority: nextSlot,
      status: 'ACTIVE',
      health_state: 'READY',
      cooldown_until_ms: 0,
      cooldown_until_wita: '',
      usage_today: 0,
      usage_date_wita: "'" + today,
      total_requests: 0,
      total_429: 0,
      last_used_wita: '',
      last_error: '',
      notes: notes,
      updated_at_wita: nowWita,
    };
    appendRowByHeader_(sheet, rowObj);
    return {
      key_id: keyId,
      label: finalLabel,
      key_masked: rowObj.key_masked,
      priority: nextSlot,
    };
  });
}

function handleToggleApiKeyStatus_(ss, keyId, nextStatus) {
  return withScriptLock_(10000, function () {
    var cleanId = String(keyId || '').trim();
    if (cleanId === 'ENV_DEFAULT') {
      throw new Error('Kunci bawaan Script Properties dikelola dari menu Script Properties Apps Script.');
    }
    var desired = String(nextStatus || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.API_KEYS, SHEET_SCHEMAS.ApiKeys);
    var rows = readSheetObjects_(sheet);
    var nowWita = formatWita_(new Date());

    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].key_id || '').trim() === cleanId) {
        updateRowByHeader_(sheet, rows[i]._rowNumber, {
          status: desired,
          health_state: desired === 'ACTIVE' ? 'READY' : 'DISABLED',
          cooldown_until_ms: desired === 'ACTIVE' ? 0 : Number(rows[i].cooldown_until_ms) || 0,
          cooldown_until_wita: desired === 'ACTIVE' ? '' : String(rows[i].cooldown_until_wita || ''),
          updated_at_wita: nowWita,
        });
        return { key_id: cleanId, status: desired };
      }
    }
    throw new Error('API Key tidak ditemukan: ' + cleanId);
  });
}

function handleReorderApiKey_(ss, keyId, direction) {
  return withScriptLock_(10000, function () {
    var cleanId = String(keyId || '').trim();
    var dir = String(direction || '').toLowerCase();
    if (cleanId === 'ENV_DEFAULT') {
      throw new Error('Urutan kunci bawaan Script Properties selalu menjadi cadangan terakhir.');
    }
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.API_KEYS, SHEET_SCHEMAS.ApiKeys);
    var rows = readSheetObjects_(sheet);
    rows.sort(function (a, b) {
      return (Number(a.priority) || 9999) - (Number(b.priority) || 9999);
    });

    var idx = -1;
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].key_id || '').trim() === cleanId) {
        idx = i;
        break;
      }
    }
    if (idx === -1) throw new Error('API Key tidak ditemukan.');

    var targetIdx = dir === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= rows.length) {
      return { key_id: cleanId, unchanged: true };
    }

    var temp = rows[idx];
    rows[idx] = rows[targetIdx];
    rows[targetIdx] = temp;

    var nowWita = formatWita_(new Date());
    rows.forEach(function (r, newPos) {
      updateRowByHeader_(sheet, r._rowNumber, {
        priority: newPos + 1,
        updated_at_wita: nowWita,
      });
    });

    return { key_id: cleanId, newPriority: targetIdx + 1 };
  });
}

function handleResetApiKeyCooldown_(ss, keyId) {
  return withScriptLock_(10000, function () {
    var cleanId = String(keyId || '').trim();
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.API_KEYS, SHEET_SCHEMAS.ApiKeys);
    var rows = readSheetObjects_(sheet);
    var nowWita = formatWita_(new Date());

    if (cleanId === '__ALL__' || cleanId === 'ENV_DEFAULT') {
      try {
        CacheService.getScriptCache().remove('duwd_env_key_cd_ms');
      } catch (e) {}
      if (cleanId === 'ENV_DEFAULT') return { reset: 'ENV_DEFAULT' };
    }

    var updatedCount = 0;
    rows.forEach(function (r) {
      var id = String(r.key_id || '').trim();
      if (cleanId === '__ALL__' || id === cleanId) {
        var isActive = String(r.status || 'ACTIVE').toUpperCase() !== 'INACTIVE';
        updateRowByHeader_(sheet, r._rowNumber, {
          health_state: isActive ? 'READY' : 'DISABLED',
          cooldown_until_ms: 0,
          cooldown_until_wita: '',
          last_error: '',
          updated_at_wita: nowWita,
        });
        updatedCount++;
      }
    });

    return { reset: cleanId, updatedCount: updatedCount };
  });
}

function handleDeleteApiKey_(ss, keyId) {
  return withScriptLock_(10000, function () {
    var cleanId = String(keyId || '').trim();
    if (cleanId === 'ENV_DEFAULT') {
      throw new Error('Kunci bawaan Script Properties tidak dapat dihapus dari portal ini.');
    }
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.API_KEYS, SHEET_SCHEMAS.ApiKeys);
    var rows = readSheetObjects_(sheet);
    var targetRow = null;

    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].key_id || '').trim() === cleanId) {
        targetRow = rows[i];
        break;
      }
    }
    if (!targetRow) throw new Error('API Key tidak ditemukan.');

    sheet.deleteRow(targetRow._rowNumber);
    try {
      PropertiesService.getScriptProperties().deleteProperty(API_KEY_PROP_PREFIX + cleanId);
    } catch (e) {}

    // Rapikan ulang nomor prioritas 1..N
    var remaining = readSheetObjects_(sheet);
    remaining.sort(function (a, b) {
      return (Number(a.priority) || 9999) - (Number(b.priority) || 9999);
    });
    var nowWita = formatWita_(new Date());
    remaining.forEach(function (r, idx) {
      updateRowByHeader_(sheet, r._rowNumber, {
        priority: idx + 1,
        updated_at_wita: nowWita,
      });
    });

    return { deleted: cleanId };
  });
}

function markApiKeySuccess_(ss, candidate, modelUsed) {
  var nowWita = formatWita_(new Date());
  var today = formatDateWita_(new Date());

  saveActiveKeyMeta_({
    keyId: candidate.keyId,
    slot: candidate.slot,
    label: candidate.label,
    masked: candidate.masked,
    model: modelUsed,
    switchedAtWita: nowWita,
  });

  if (candidate.isEnvFallback || !candidate.rowNumber) {
    try {
      CacheService.getScriptCache().remove('duwd_env_key_cd_ms');
    } catch (e) {}
    return;
  }

  withScriptLock_(10000, function () {
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.API_KEYS, SHEET_SCHEMAS.ApiKeys);
    var rows = readSheetObjects_(sheet);
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].key_id || '').trim() === candidate.keyId) {
        var storedDate = normalizeDateWitaValue_(rows[i].usage_date_wita);
        var prevToday = storedDate === today ? Number(rows[i].usage_today) || 0 : 0;
        updateRowByHeader_(sheet, rows[i]._rowNumber, {
          health_state: 'READY',
          cooldown_until_ms: 0,
          cooldown_until_wita: '',
          usage_today: prevToday + 1,
          usage_date_wita: "'" + today,
          total_requests: (Number(rows[i].total_requests) || 0) + 1,
          last_used_wita: nowWita,
          last_error: '',
          updated_at_wita: nowWita,
        });
        break;
      }
    }
  });
}

function markApiKeyFailure_(ss, candidate, httpCode, errorBody) {
  var nowMs = Date.now();
  var nowWita = formatWita_(new Date(nowMs));
  var lower = String(errorBody || '').toLowerCase();
  var isQuota =
    httpCode === 429 ||
    lower.indexOf('resource_exhausted') !== -1 ||
    lower.indexOf('quota') !== -1 ||
    lower.indexOf('rate limit') !== -1;
  // Hanya anggap habis kuota HARIAN bila Google eksplisit menyebut PerDay / daily (bukan RPM/TPM per menit!)
  var isDailyExhausted =
    isQuota &&
    (lower.indexOf('perday') !== -1 ||
      lower.indexOf('per_day') !== -1 ||
      lower.indexOf('requests_per_day') !== -1 ||
      lower.indexOf('generaterequestsperday') !== -1 ||
      lower.indexOf('daily') !== -1);
  var isInvalidKey =
    (httpCode === 400 || httpCode === 401 || httpCode === 403) &&
    (lower.indexOf('api_key_invalid') !== -1 ||
      lower.indexOf('api key not valid') !== -1 ||
      lower.indexOf('permission_denied') !== -1 ||
      lower.indexOf('api key expired') !== -1);

  var cooldownUntilMs = 0;
  var nextHealth = 'READY';
  if (isInvalidKey) {
    nextHealth = 'INVALID';
  } else if (isQuota) {
    nextHealth = 'COOLDOWN';
    if (isDailyExhausted) {
      cooldownUntilMs = getNextGeminiResetDate_().getTime();
    } else {
      // Rate limit sementara per menit (RPM/TPM): cukup jeda singkat 35 detik (BUKAN 5 menit / bukan sampai besok!)
      cooldownUntilMs = nowMs + 35 * 1000;
    }
  } else {
    return { isDailyExhausted: false, isTemporaryRateLimit: false, isInvalidKey: false };
  }

  var cooldownWita = cooldownUntilMs > 0 ? formatWita_(new Date(cooldownUntilMs)) : '';
  var cleanErr = sanitizeApiError_('HTTP ' + httpCode + ': ' + String(errorBody || ''));

  if (candidate.isEnvFallback || !candidate.rowNumber) {
    if (cooldownUntilMs > 0) {
      try {
        var ttlSec = Math.max(30, Math.min(21600, Math.round((cooldownUntilMs - nowMs) / 1000)));
        CacheService.getScriptCache().put('duwd_env_key_cd_ms', String(cooldownUntilMs), ttlSec);
      } catch (e) {}
    }
    return {
      isDailyExhausted: isDailyExhausted,
      isTemporaryRateLimit: isQuota && !isDailyExhausted,
      isInvalidKey: isInvalidKey,
    };
  }

  withScriptLock_(10000, function () {
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.API_KEYS, SHEET_SCHEMAS.ApiKeys);
    var rows = readSheetObjects_(sheet);
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].key_id || '').trim() === candidate.keyId) {
        updateRowByHeader_(sheet, rows[i]._rowNumber, {
          health_state: nextHealth,
          cooldown_until_ms: cooldownUntilMs,
          cooldown_until_wita: cooldownWita,
          total_429: (Number(rows[i].total_429) || 0) + (isQuota ? 1 : 0),
          last_error: cleanErr,
          updated_at_wita: nowWita,
        });
        break;
      }
    }
  });

  return {
    isDailyExhausted: isDailyExhausted,
    isTemporaryRateLimit: isQuota && !isDailyExhausted,
    isInvalidKey: isInvalidKey,
  };
}

function notifyAdminGroupKeyFailover_(ss, fromCandidate, toCandidate) {
  try {
    var settings = getSettingsMap_(ss);
    var groupId = String(settings.admin_group_id || '').trim();
    if (!groupId) return;

    var dedupKey = 'duwd_key_sw_' + (fromCandidate ? fromCandidate.keyId : 'prev') + '_' + toCandidate.keyId;
    var cache = CacheService.getScriptCache();
    if (cache.get(dedupKey)) return;
    cache.put(dedupKey, '1', 600); // Maks 1 notifikasi per transisi dalam 10 menit

    var freshPool = getApiKeyPoolState_(ss);
    var fromTitle = fromCandidate
      ? formatApiKeyDisplayTitle_(fromCandidate.slot, fromCandidate.label)
      : 'API Key sebelumnya';
    var toTitle = formatApiKeyDisplayTitle_(toCandidate.slot, toCandidate.label);

    var lines = [
      '*PERPINDAHAN API KEY DUWD - WA BOT*',
      fromTitle + ' mencapai batas kuota / limit.',
      '*Kini aktif menggunakan: ' + toTitle + '* (' + toCandidate.masked + ')',
      'Status Pool: *' +
        freshPool.summary.readyKeys +
        ' dari ' +
        freshPool.summary.activeKeys +
        ' API Key aktif siap pakai (Ready).*',
    ];
    if (freshPool.summary.cooldownKeys > 0) {
      lines.push('Sedang jeda limit: ' + freshPool.summary.cooldownKeys + ' API Key.');
    }

    var isGroup = groupId.indexOf('@g.us') !== -1 || groupId.indexOf('-') !== -1;
    var sendRes = sendMiposMessage_(settings, groupId, lines.join('\n'), isGroup);
    if (sendRes.ok && !sendRes.skippedDuplicate) {
      recordWaSentQuota_(ss, settings.gemini_model || 'gemini-2.5-flash', 1);
    }
  } catch (e) {}
}

function buildModelSpecificPayload_(basePayload, currentModel, optimizeThinking) {
  var copy = JSON.parse(JSON.stringify(basePayload || {}));
  if (!optimizeThinking) return copy;
  copy.generationConfig = copy.generationConfig || {};
  var lowerM = String(currentModel || '').toLowerCase();
  // Matikan/minimalkan thinking tokens pada model Flash 2.5 & 3 agar sangat hemat kuota output
  // dan mencegah jawaban terpotong di tengah kalimat!
  if (lowerM.indexOf('gemini-2.5-') === 0) {
    copy.generationConfig.thinkingConfig = { thinkingBudget: 0 };
  } else if (lowerM.indexOf('gemini-3-') === 0) {
    copy.generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
  }
  return copy;
}

/**
 * Memperkecil payload user prompt secara darurat bila Gemini membalas 429 TPM (token per menit)
 * agar satu pertanyaan tidak meracuni seluruh 10 API Key di pool.
 */
function shrinkGeminiPayloadOnTpm_(payloadObj, maxPromptChars) {
  var copy = JSON.parse(JSON.stringify(payloadObj || {}));
  if (
    copy.contents &&
    copy.contents[0] &&
    copy.contents[0].parts &&
    copy.contents[0].parts[0] &&
    typeof copy.contents[0].parts[0].text === 'string' &&
    copy.contents[0].parts[0].text.length > maxPromptChars
  ) {
    var orig = copy.contents[0].parts[0].text;
    copy.contents[0].parts[0].text =
      orig.slice(0, maxPromptChars) +
      '\n\n[Sebagian konteks dipadatkan otomatis demi kecepatan & hemat kuota. Jawab langsung dan akurat berdasarkan bagian sumber di atas.]';
  }
  return copy;
}

function executeGeminiRequest_(modelName, payloadObj) {
  return executeGeminiRequestDetailed_(modelName, payloadObj, false).text;
}

function executeGeminiRequestDetailed_(modelName, payloadObj, optimizeThinking) {
  var ss = getSpreadsheet_();
  var settings = getSettingsMap_(ss);
  var poolState = getApiKeyPoolState_(ss);
  var allCandidates = poolState.candidates || [];

  if (allCandidates.length === 0) {
    throw new Error(
      'Belum ada Gemini API Key aktif. Tambahkan API Key pada menu Pengaturan > API Key AI atau atur GEMINI_API_KEY di Script Properties.'
    );
  }

  var prevActiveMeta = loadActiveKeyMeta_();

  // Prioritaskan seluruh API Key berstatus READY (#1, #2, ..., #10), mulai dari kunci terakhir yang terbukti lancar
  // agar kunci sebelumnya yang baru limit tidak diulang-ulang setiap pesan (0 detik terbuang!).
  // Jika semua sedang jeda cooldown, tetap uji ulang hingga 5 kunci dengan sisa jeda terpendek agar cepat pulih!
  var readyList = allCandidates.filter(function (c) {
    return c.isReady;
  });
  if (readyList.length > 1 && prevActiveMeta && prevActiveMeta.keyId) {
    var startIdx = -1;
    for (var rIdx = 0; rIdx < readyList.length; rIdx++) {
      if (readyList[rIdx].keyId === prevActiveMeta.keyId) {
        startIdx = rIdx;
        break;
      }
    }
    if (startIdx > 0) {
      readyList = readyList.slice(startIdx).concat(readyList.slice(0, startIdx));
    }
  }
  var cooldownFallback = allCandidates
    .filter(function (c) {
      return !c.isReady;
    })
    .sort(function (a, b) {
      return (a.cooldownUntilMs || 0) - (b.cooldownUntilMs || 0);
    })
    .slice(0, 5);
  var tryKeys = readyList.length > 0 ? readyList : cooldownFallback;

  var modelsToTry = buildModelFallbackChain_(modelName, settings.gemini_fallback_model || '');
  var workingPayload = payloadObj;
  var shrunkOnce = false;
  var lastErr = '';
  var firstFailedCandidate = null;
  var triedKeysMap = {};
  var invalidKeysMap = {};
  var anyTemporaryRateLimit = false;
  var allFailedDaily = true;

  // STRATEGI ROTASI SUPER CERDAS (Model-Tier Pass):
  // Pass 1: Coba model utama (gemini-2.5-flash) di seluruh API Key siap (#1 -> #2 -> ... -> #10).
  // Pass 2+: Jika seluruh API Key sedang padat/limit pada model utama, otomatis pindah ke model cadangan
  //          berkuota terpisah (mis. gemini-2.5-flash-lite) di seluruh API Key!
  for (var mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
    var currentModel = modelsToTry[mIdx];
    var isLastModel = mIdx === modelsToTry.length - 1;

    for (var kIdx = 0; kIdx < tryKeys.length; kIdx++) {
      var cand = tryKeys[kIdx];
      if (invalidKeysMap[cand.keyId]) continue;
      triedKeysMap[cand.keyId] = true;

      var url =
        'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(currentModel) +
        ':generateContent';

      var reqPayload = buildModelSpecificPayload_(workingPayload, currentModel, Boolean(optimizeThinking));
      var resp = UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json',
        headers: {
          'x-goog-api-key': cand.rawKey,
        },
        payload: JSON.stringify(reqPayload),
        muteHttpExceptions: true,
      });

      var code = resp.getResponseCode();
      var body = resp.getContentText();

      // Fallback aman bila model tertentu menolak field thinkingConfig dengan HTTP 400
      if (
        code === 400 &&
        reqPayload.generationConfig &&
        reqPayload.generationConfig.thinkingConfig &&
        String(body || '').toLowerCase().indexOf('thinking') !== -1
      ) {
        delete reqPayload.generationConfig.thinkingConfig;
        resp = UrlFetchApp.fetch(url, {
          method: 'post',
          contentType: 'application/json',
          headers: {
            'x-goog-api-key': cand.rawKey,
          },
          payload: JSON.stringify(reqPayload),
          muteHttpExceptions: true,
        });
        code = resp.getResponseCode();
        body = resp.getContentText();
      }

      if (code >= 200 && code < 300) {
        var parsed = JSON.parse(body);
        var usage = parsed && parsed.usageMetadata ? parsed.usageMetadata : {};
        var promptTok = Number(usage.promptTokenCount) || 0;
        var outputTok = Number(usage.candidatesTokenCount) || 0;
        var totalTok = Number(usage.totalTokenCount) || promptTok + outputTok;

        try {
          recordQuotaUsage_(currentModel, 'success', promptTok, outputTok, totalTok);
        } catch (qErr) {}

        var rawParts =
          parsed &&
          parsed.candidates &&
          parsed.candidates[0] &&
          parsed.candidates[0].content &&
          parsed.candidates[0].content.parts
            ? parsed.candidates[0].content.parts
            : [];

        // Saring hanya teks jawaban aktual (abaikan bagian p.thought === true agar catatan berpikir internal tidak bocor)
        var visibleParts = rawParts.filter(function (p) {
          return p && !p.thought && typeof p.text === 'string' && p.text.length > 0;
        });
        var text = (visibleParts.length > 0 ? visibleParts : rawParts)
          .map(function (p) {
            return p && p.text ? p.text : '';
          })
          .join('')
          .trim();

        if (!text) {
          throw new Error('Gemini mengembalikan respons kosong.');
        }

        try {
          markApiKeySuccess_(ss, cand, currentModel);
        } catch (mErr) {}

        // Kirim notifikasi perpindahan API Key ke Grup Admin jika baru berpindah dari key lain yang limit
        if (
          firstFailedCandidate ||
          (prevActiveMeta && prevActiveMeta.keyId && prevActiveMeta.keyId !== cand.keyId)
        ) {
          var switchedFrom =
            firstFailedCandidate ||
            (prevActiveMeta
              ? {
                  keyId: prevActiveMeta.keyId,
                  slot: prevActiveMeta.slot,
                  label: prevActiveMeta.label,
                }
              : null);
          notifyAdminGroupKeyFailover_(ss, switchedFrom, cand);
        }

        return {
          text: text,
          inputTokens: promptTok,
          outputTokens: outputTok,
          totalTokens: totalTok,
          model: currentModel,
          keyLabel: formatApiKeyDisplayTitle_(cand.slot, cand.label),
          keyMasked: cand.masked,
        };
      }

      try {
        recordQuotaUsage_(currentModel, code === 429 ? '429' : 'error', 0, 0, 0);
      } catch (qErr2) {}

      lastErr =
        '[' +
        formatApiKeyOrdinalId_(cand.slot) +
        ' · ' +
        currentModel +
        '] HTTP ' +
        code +
        ': ' +
        sanitizeApiError_(body);

      var lowerBody = String(body || '').toLowerCase();
      var isQuotaErr =
        code === 429 ||
        lowerBody.indexOf('resource_exhausted') !== -1 ||
        lowerBody.indexOf('quota') !== -1;
      var isInvalidKeyErr =
        (code === 400 || code === 401 || code === 403) &&
        (lowerBody.indexOf('api_key_invalid') !== -1 ||
          lowerBody.indexOf('api key not valid') !== -1 ||
          lowerBody.indexOf('permission_denied') !== -1 ||
          lowerBody.indexOf('api key expired') !== -1);

      // Model tidak ditemukan (404): langsung lompat ke model cadangan berikutnya tanpa menandai API Key rusak!
      if (code === 404) {
        allFailedDaily = false;
        break;
      }

      if (isInvalidKeyErr) {
        invalidKeysMap[cand.keyId] = true;
        markApiKeyFailure_(ss, cand, code, body);
        if (!firstFailedCandidate) firstFailedCandidate = cand;
        continue;
      }

      if (isQuotaErr) {
        if (!firstFailedCandidate) firstFailedCandidate = cand;
        // Jika 429 disebabkan ukuran token/TPM, segera padatkan prompt agar API Key berikutnya langsung berhasil!
        var isTpmHint =
          lowerBody.indexOf('token') !== -1 ||
          lowerBody.indexOf('minute') !== -1 ||
          lowerBody.indexOf('perminute') !== -1 ||
          lowerBody.indexOf('input') !== -1;
        if (isTpmHint && !shrunkOnce) {
          workingPayload = shrinkGeminiPayloadOnTpm_(workingPayload, 10000);
          shrunkOnce = true;
        }

        // Jika masih ada model cadangan (mis. gemini-2.5-flash-lite yang punya kuota terpisah),
        // JANGAN tandai API Key mati permanen di pass pertama—cukup catat di pass terakhir saja!
        if (isLastModel) {
          var failInfo = markApiKeyFailure_(ss, cand, code, body);
          if (failInfo && failInfo.isTemporaryRateLimit) {
            anyTemporaryRateLimit = true;
            allFailedDaily = false;
          } else if (!failInfo || !failInfo.isDailyExhausted) {
            allFailedDaily = false;
          }
        } else {
          // Cek apakah error ini murni sementara (RPM/TPM)
          var looksDaily =
            lowerBody.indexOf('perday') !== -1 ||
            lowerBody.indexOf('per_day') !== -1 ||
            lowerBody.indexOf('daily') !== -1;
          if (!looksDaily) {
            anyTemporaryRateLimit = true;
            allFailedDaily = false;
          }
        }
        continue;
      }

      // Server error sementara (5xx) -> langsung coba key/model berikutnya tanpa lama-lama
      if (code >= 500) {
        allFailedDaily = false;
        Utilities.sleep(300);
        continue;
      }

      // Error request lain (misal payload tidak valid)
      throw new Error(lastErr);
    }
  }

  var triedCount = Object.keys(triedKeysMap).length || tryKeys.length;
  if (anyTemporaryRateLimit && !allFailedDaily) {
    throw new Error(
      '[TEMP_RATE_LIMIT] Lonjakan trafik sementara (RPM/TPM) pada ' +
        triedCount +
        ' API Key. Coba lagi dalam ±30 detik. Detail: ' +
        lastErr
    );
  }

  throw new Error(
    '[DAILY_QUOTA_EXHAUSTED] Seluruh ' +
      triedCount +
      ' API Key Gemini aktif di pool sedang mencapai batas kuota harian (HTTP 429). Detail terakhir: ' +
      lastErr
  );
}

/**
 * ============================================================================
 * 8B. PELACAKAN KUOTA API (QuotaUsage) & NOTIFIKASI GRUP WA ADMIN
 * ============================================================================
 */

function formatDateWita_(dateObj) {
  return Utilities.formatDate(dateObj || new Date(), TIMEZONE_WITA, 'yyyy-MM-dd');
}

/**
 * Menormalkan nilai tanggal yang dibaca dari Google Sheets (bisa berupa objek Date
 * atau string "Sat Nov 28 2026...") kembali ke format string bersih "yyyy-MM-dd".
 */
function normalizeDateWitaValue_(rawVal) {
  if (rawVal instanceof Date && !isNaN(rawVal.getTime())) {
    return formatDateWita_(rawVal);
  }
  var s = String(rawVal === undefined || rawVal === null ? '' : rawVal).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s;
  }
  var parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return formatDateWita_(parsed);
  }
  return s;
}

/**
 * Mencatat pemakaian kuota Gemini API harian per model ke tab QuotaUsage (header dinamis).
 */
function recordQuotaUsage_(modelName, outcome, inputTokens, outputTokens, totalTokens) {
  return withScriptLock_(10000, function () {
    var ss = getSpreadsheet_();
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.QUOTA_USAGE, SHEET_SCHEMAS.QuotaUsage);
    var rows = readSheetObjects_(sheet);
    var today = formatDateWita_(new Date());
    var nowWita = formatWita_(new Date());
    var cleanModel = String(modelName || 'gemini-2.5-flash').trim();

    var found = null;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (
        normalizeDateWitaValue_(rows[i].date_wita) === today &&
        String(rows[i].model_name || '').trim() === cleanModel
      ) {
        found = rows[i];
        break;
      }
    }

    var incSuccess = outcome === 'success' ? 1 : 0;
    var inc429 = outcome === '429' ? 1 : 0;
    var incError = outcome === 'error' ? 1 : 0;
    var inTok = Number(inputTokens) || 0;
    var outTok = Number(outputTokens) || 0;
    var totTok = Number(totalTokens) || inTok + outTok;

    if (!found) {
      appendRowByHeader_(sheet, {
        date_wita: "'" + today,
        model_name: cleanModel,
        requests_total: 1,
        requests_success: incSuccess,
        requests_429: inc429,
        requests_error: incError,
        input_tokens: inTok,
        output_tokens: outTok,
        total_tokens: totTok,
        wa_messages_sent: 0,
        last_updated_wita: nowWita,
      });
    } else {
      updateRowByHeader_(sheet, found._rowNumber, {
        date_wita: "'" + today,
        requests_total: (Number(found.requests_total) || 0) + 1,
        requests_success: (Number(found.requests_success) || 0) + incSuccess,
        requests_429: (Number(found.requests_429) || 0) + inc429,
        requests_error: (Number(found.requests_error) || 0) + incError,
        input_tokens: (Number(found.input_tokens) || 0) + inTok,
        output_tokens: (Number(found.output_tokens) || 0) + outTok,
        total_tokens: (Number(found.total_tokens) || 0) + totTok,
        last_updated_wita: nowWita,
      });
    }
  });
}

/**
 * Mencatat jumlah pesan WhatsApp keluar yang berhasil dikirim via MiPOS.
 */
function recordWaSentQuota_(ss, modelName, count) {
  return withScriptLock_(10000, function () {
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.QUOTA_USAGE, SHEET_SCHEMAS.QuotaUsage);
    var rows = readSheetObjects_(sheet);
    var today = formatDateWita_(new Date());
    var nowWita = formatWita_(new Date());
    var cleanModel = resolveActiveGeminiModel_(modelName || 'gemini-2.5-flash');
    var delta = Math.max(1, Number(count) || 1);

    var found = null;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (
        normalizeDateWitaValue_(rows[i].date_wita) === today &&
        String(rows[i].model_name || '').trim() === cleanModel
      ) {
        found = rows[i];
        break;
      }
    }

    if (!found) {
      appendRowByHeader_(sheet, {
        date_wita: "'" + today,
        model_name: cleanModel,
        requests_total: 0,
        requests_success: 0,
        requests_429: 0,
        requests_error: 0,
        input_tokens: 0,
        output_tokens: 0,
        total_tokens: 0,
        wa_messages_sent: delta,
        last_updated_wita: nowWita,
      });
    } else {
      updateRowByHeader_(sheet, found._rowNumber, {
        date_wita: "'" + today,
        wa_messages_sent: (Number(found.wa_messages_sent) || 0) + delta,
        last_updated_wita: nowWita,
      });
    }
  });
}

var LAST_USAGE_TX_PROP = 'DUWD_LAST_USAGE_TX';

function saveLastUsageTx_(txObj) {
  try {
    PropertiesService.getScriptProperties().setProperty(LAST_USAGE_TX_PROP, JSON.stringify(txObj || {}));
  } catch (e) {}
}

function loadLastUsageTx_() {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(LAST_USAGE_TX_PROP);
    if (raw) {
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.totalTokens !== undefined) {
        return parsed;
      }
    }
  } catch (e) {}
  return null;
}

/**
 * Menyusun ringkasan kuota harian & riwayat lengkap per model untuk dashboard frontend.
 * Otomatis menyesuaikan kapasitas kuota harian berdasarkan jumlah API Key aktif di pool!
 */
function buildQuotaSummaryAndHistory_(ss, settings, poolSummaryOpt) {
  var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.QUOTA_USAGE, SHEET_SCHEMAS.QuotaUsage);
  var rows = readSheetObjects_(sheet);
  var today = formatDateWita_(new Date());

  var poolSummary = poolSummaryOpt || getApiKeyPoolState_(ss).summary;
  var activeKeysMultiplier = Math.max(1, poolSummary ? Number(poolSummary.activeKeys) || 1 : 1);

  var perKeyReqLimit = Math.max(1, parseInt(settings.quota_daily_limit_requests || '250', 10) || 250);
  var rawPerKeyTok = parseInt(settings.quota_daily_limit_tokens || '2000000', 10) || 2000000;
  // Naikkan otomatis target pantau lama yang terlalu kecil (< 250.000/key) agar tidak memicu peringatan 100% palsu
  var perKeyTokLimit = rawPerKeyTok < 250000 ? 2000000 : rawPerKeyTok;
  var dailyReqLimit = perKeyReqLimit * activeKeysMultiplier;
  var dailyTokLimit = perKeyTokLimit * activeKeysMultiplier;

  var todayReqTotal = 0;
  var todayReqSuccess = 0;
  var todayReq429 = 0;
  var todayReqError = 0;
  var todayInTok = 0;
  var todayOutTok = 0;
  var todayTotTok = 0;
  var todayWaSent = 0;
  var allTimeReq = 0;
  var allTimeTok = 0;

  var groupedMap = {};
  var groupedKeys = [];

  rows.forEach(function (r) {
    var normDate = normalizeDateWitaValue_(r.date_wita);
    var model = String(r.model_name || '').trim() || 'gemini-2.5-flash';
    var key = normDate + '|' + model;

    var reqTotal = Number(r.requests_total) || 0;
    var reqSuccess = Number(r.requests_success) || 0;
    var req429 = Number(r.requests_429) || 0;
    var reqError = Number(r.requests_error) || 0;
    var inTok = Number(r.input_tokens) || 0;
    var outTok = Number(r.output_tokens) || 0;
    var totTok = Number(r.total_tokens) || 0;
    var waSent = Number(r.wa_messages_sent) || 0;
    var updatedWita = String(r.last_updated_wita || '').trim();

    if (!groupedMap[key]) {
      groupedMap[key] = {
        date_wita: normDate,
        model_name: model,
        requests_total: 0,
        requests_success: 0,
        requests_429: 0,
        requests_error: 0,
        input_tokens: 0,
        output_tokens: 0,
        total_tokens: 0,
        wa_messages_sent: 0,
        last_updated_wita: updatedWita,
      };
      groupedKeys.push(key);
    }

    var target = groupedMap[key];
    target.requests_total += reqTotal;
    target.requests_success += reqSuccess;
    target.requests_429 += req429;
    target.requests_error += reqError;
    target.input_tokens += inTok;
    target.output_tokens += outTok;
    target.total_tokens += totTok;
    target.wa_messages_sent += waSent;
    if (updatedWita) {
      target.last_updated_wita = updatedWita;
    }

    allTimeReq += reqTotal;
    allTimeTok += totTok;

    if (normDate === today) {
      todayReqTotal += reqTotal;
      todayReqSuccess += reqSuccess;
      todayReq429 += req429;
      todayReqError += reqError;
      todayInTok += inTok;
      todayOutTok += outTok;
      todayTotTok += totTok;
      todayWaSent += waSent;
    }
  });

  var cleanHistory = groupedKeys
    .map(function (k) {
      return groupedMap[k];
    })
    .reverse()
    .slice(0, 90);

  var remainingReq = Math.max(0, dailyReqLimit - todayReqTotal);
  var remainingTok = Math.max(0, dailyTokLimit - todayTotTok);
  var reqPct = Math.min(100, Math.round((todayReqTotal / dailyReqLimit) * 100));
  var tokPct = Math.min(100, Math.round((todayTotTok / dailyTokLimit) * 100));

  return {
    summary: {
      todayWita: today,
      perKeyDailyRequestLimit: perKeyReqLimit,
      perKeyDailyTokenLimit: perKeyTokLimit,
      dailyRequestLimit: dailyReqLimit,
      dailyTokenLimit: dailyTokLimit,
      todayRequestsTotal: todayReqTotal,
      todayRequestsSuccess: todayReqSuccess,
      todayRequests429: todayReq429,
      todayRequestsError: todayReqError,
      todayRemainingRequests: remainingReq,
      todayRequestUsagePct: reqPct,
      todayInputTokens: todayInTok,
      todayOutputTokens: todayOutTok,
      todayTotalTokens: todayTotTok,
      todayRemainingTokens: remainingTok,
      todayTokenUsagePct: tokPct,
      todayWaSent: todayWaSent,
      allTimeRequests: allTimeReq,
      allTimeTokens: allTimeTok,
      adminGroupName: String(settings.admin_group_name || '').trim(),
      adminGroupId: String(settings.admin_group_id || '').trim(),
      quotaNotifyEnabled: String(settings.quota_notify_enabled || 'true').toLowerCase() === 'true',
      quotaNotifyMode: String(settings.quota_notify_mode || 'every_interaction').trim(),
    },
    history: cleanHistory,
  };
}

function formatNumberId_(num) {
  return String(Math.round(Number(num) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Menghitung estimasi waktu reset kuota harian Gemini berikutnya (00:00 Pacific Time)
 * lalu menampilkannya secara akurat dalam hari, tanggal, dan jam WITA (Asia/Makassar).
 */
function getNextGeminiResetDate_() {
  var now = new Date();
  // Cari jam ke depan yang jatuh tepat pada pukul 00:00 di zona waktu America/Los_Angeles
  var candidateMs = Math.ceil(now.getTime() / (60 * 60 * 1000)) * (60 * 60 * 1000);
  var resetDate = new Date(candidateMs + 60 * 60 * 1000);
  for (var h = 1; h <= 26; h++) {
    var d = new Date(candidateMs + h * 60 * 60 * 1000);
    var ptHour = Utilities.formatDate(d, 'America/Los_Angeles', 'HH');
    if (ptHour === '00') {
      resetDate = d;
      break;
    }
  }
  return resetDate;
}

function getNextGeminiResetWita_() {
  var resetDate = getNextGeminiResetDate_();
  var dayNames = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  var monthNames = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  var dayNum = parseInt(Utilities.formatDate(resetDate, TIMEZONE_WITA, 'u'), 10) % 7; // 1=Mon..7=Sun -> 0=Sun
  var dateNum = Utilities.formatDate(resetDate, TIMEZONE_WITA, 'd');
  var monthIdx = parseInt(Utilities.formatDate(resetDate, TIMEZONE_WITA, 'M'), 10) - 1;
  var yearNum = Utilities.formatDate(resetDate, TIMEZONE_WITA, 'yyyy');
  var timeStr = Utilities.formatDate(resetDate, TIMEZONE_WITA, 'HH:mm');
  return dayNames[dayNum] + ', ' + dateNum + ' ' + monthNames[monthIdx] + ' ' + yearNum + ' pukul ' + timeStr + ' WITA';
}

function formatQuotaReportText_(summary, settings, contextLabel, poolSummary, lastTxOpt) {
  var threshold = Math.max(50, Math.min(99, parseInt(settings.quota_low_threshold_pct || '80', 10) || 80));

  var poolReady = poolSummary ? poolSummary.readyKeys : 0;
  var poolActive = poolSummary ? poolSummary.activeKeys : 0;
  var poolCooldown = poolSummary ? poolSummary.cooldownKeys : 0;
  var activeKeyLabel = poolSummary ? poolSummary.currentActiveKeyLabel : 'Kunci Utama';

  var statusLine = 'Status: *Aman*';
  if (poolActive > 0 && poolReady === 0) {
    statusLine = '*Status: Limit — Semua API Key sedang istirahat*';
  } else if (poolActive > 1 && poolReady <= 1) {
    statusLine = '*Status: Menipis — Tersisa 1 API Key siap pakai*';
  } else if (summary.todayRequestUsagePct >= threshold || summary.todayTokenUsagePct >= threshold) {
    statusLine = '*Status: Mendekati batas kuota harian*';
  }

  var tx = lastTxOpt || loadLastUsageTx_();
  var lines = [
    '*Status Kuota DUWD - WA BOT*',
    formatWita_(new Date()),
    '',
    '• *API Key:* ' +
      activeKeyLabel +
      ' (' +
      poolReady +
      '/' +
      poolActive +
      ' siap' +
      (poolCooldown > 0 ? ', ' + poolCooldown + ' jeda' : '') +
      ')',
    '• *Request:* ' +
      formatNumberId_(summary.todayRequestsTotal) +
      ' / ' +
      formatNumberId_(summary.dailyRequestLimit) +
      ' (' +
      summary.todayRequestUsagePct +
      '%) · Sisa ' +
      formatNumberId_(summary.todayRemainingRequests),
    '• *Token:* ' +
      formatNumberId_(summary.todayTotalTokens) +
      ' / ' +
      formatNumberId_(summary.dailyTokenLimit) +
      ' (' +
      summary.todayTokenUsagePct +
      '%)',
  ];

  if (tx && (tx.totalTokens > 0 || tx.inputTokens > 0 || tx.outputTokens > 0)) {
    lines.push(
      '• *Pesan Terakhir:* ' +
        formatNumberId_(tx.inputTokens) +
        ' in + ' +
        formatNumberId_(tx.outputTokens) +
        ' out = ' +
        formatNumberId_(tx.totalTokens) +
        ' tok'
    );
    if (tx.trigger) {
      lines.push('  _Pemicu: ' + tx.trigger + '_');
    }
  } else if (contextLabel) {
    lines.push('• _Pemicu: ' + contextLabel + '_');
  }

  lines.push('');
  lines.push(statusLine);
  return lines.join('\n');
}

function sendQuotaUpdateToAdminGroup_(ss, settings, contextLabel, lastTxOpt) {
  var groupId = String(settings.admin_group_id || '').trim();
  if (!groupId) {
    return {
      ok: false,
      target: '',
      error: 'ID Grup WA Admin belum diisi di menu Pengaturan.',
    };
  }

  var poolState = getApiKeyPoolState_(ss);
  var quotaData = buildQuotaSummaryAndHistory_(ss, settings, poolState.summary);
  var reportText = formatQuotaReportText_(
    quotaData.summary,
    settings,
    contextLabel,
    poolState.summary,
    lastTxOpt
  );
  var isGroup = groupId.indexOf('@g.us') !== -1 || groupId.indexOf('-') !== -1;
  var sendRes = sendMiposMessage_(settings, groupId, reportText, isGroup);

  if (sendRes.ok && !sendRes.skippedDuplicate) {
    try {
      recordWaSentQuota_(ss, settings.gemini_model || 'gemini-2.5-flash', 1);
    } catch (e) {}
  }

  return {
    ok: sendRes.ok,
    target: groupId,
    error: sendRes.error || '',
  };
}

/**
 * Mengirim peringatan singkat & tebal khusus ke Grup WA Admin saat kuota tinggal sedikit.
 * Dibatasi agar tidak berulang/spam pada tingkat ambang yang sama.
 */
function sendLowQuotaShortAlert_(ss, settings, boldText, bucketTag) {
  var groupId = String(settings.admin_group_id || '').trim();
  if (!groupId) return;

  var today = formatDateWita_(new Date());
  var alertKey = 'duwd_low_alert_' + today + '_' + String(bucketTag || 'low');
  try {
    var cache = CacheService.getScriptCache();
    if (cache.get(alertKey)) return;
    cache.put(alertKey, '1', 1800); // Tahan minimal 30 menit per level peringatan
  } catch (e) {}

  var isGroup = groupId.indexOf('@g.us') !== -1 || groupId.indexOf('-') !== -1;
  var sendRes = sendMiposMessage_(settings, groupId, boldText, isGroup);
  if (sendRes.ok && !sendRes.skippedDuplicate) {
    try {
      recordWaSentQuota_(ss, settings.gemini_model || 'gemini-2.5-flash', 1);
    } catch (e2) {}
  }
}

function maybeNotifyAdminGroupQuota_(ss, settings, contextLabel, lastTxOpt) {
  var enabled = String(settings.quota_notify_enabled || 'true').toLowerCase() === 'true';
  var groupId = String(settings.admin_group_id || '').trim();
  if (!groupId) return;

  var poolState = getApiKeyPoolState_(ss);
  var pool = poolState.summary;
  var quotaData = buildQuotaSummaryAndHistory_(ss, settings, pool);
  var s = quotaData.summary;
  var threshold = Math.max(50, Math.min(99, parseInt(settings.quota_low_threshold_pct || '80', 10) || 80));

  // 1. Peringatan singkat & tebal saat API Key ready menipis (tersisa <= 1) atau target harian gabungan menipis
  var maxPct = Math.max(s.todayRequestUsagePct, s.todayTokenUsagePct);
  if (pool.activeKeys > 1 && pool.readyKeys <= 1) {
    var poolAlert =
      '*PERINGATAN POOL API KEY DUWD - WA BOT*\n' +
      '*API Key aktif saat ini: ' +
      pool.currentActiveKeyLabel +
      '*\n' +
      '*Tersisa ' +
      pool.readyKeys +
      ' dari ' +
      pool.activeKeys +
      ' API Key siap pakai (Ready). Siapkan cadangan bila diperlukan.*';
    sendLowQuotaShortAlert_(ss, settings, poolAlert, 'pool_low_' + pool.readyKeys);
  } else if (maxPct >= threshold || (pool.activeKeys <= 1 && s.todayRequests429 > 0)) {
    var remPct = Math.max(0, 100 - maxPct);
    var bucket = maxPct >= 95 ? '95' : maxPct >= 90 ? '90' : String(threshold);
    var shortAlert =
      '*PERINGATAN KUOTA DUWD - WA BOT*\n' +
      '*Aktif: ' +
      pool.currentActiveKeyLabel +
      ' (' +
      pool.readyKeys +
      '/' +
      pool.activeKeys +
      ' Ready)*\n' +
      '*Sisa kuota gabungan hari ini tinggal ' +
      formatNumberId_(s.todayRemainingRequests) +
      ' permintaan (' +
      remPct +
      '% tersisa). Harap pantau penggunaan.*';
    sendLowQuotaShortAlert_(ss, settings, shortAlert, bucket);
  }

  if (!enabled) return;

  var mode = String(settings.quota_notify_mode || 'every_interaction').trim();
  var shouldSend = false;
  if (mode === 'every_interaction') {
    shouldSend = true;
  } else if (mode === 'every_5_requests') {
    shouldSend = s.todayRequestsTotal > 0 && s.todayRequestsTotal % 5 === 0;
  } else if (mode === 'threshold_only') {
    shouldSend = false;
  } else {
    shouldSend = true;
  }

  if (shouldSend) {
    sendQuotaUpdateToAdminGroup_(ss, settings, contextLabel, lastTxOpt);
  }
}

/**
 * Fungsi publik opsional yang bisa dijadwalkan melalui Triggers (Pemicu) Google Apps Script
 * setiap hari (misal pukul 21.00 WITA) untuk mengirim rekap kuota harian ke Grup WA Admin.
 */
function sendDailyQuotaSummaryToAdminGroup() {
  var ss = getSpreadsheet_();
  ensureAllSheets_(ss);
  var settings = getSettingsMap_(ss);
  return sendQuotaUpdateToAdminGroup_(ss, settings, 'Rekap Harian Terjadwal');
}

/**
 * ============================================================================
 * 9. UTILITAS UMUM (LOG WITA, EKSTRAK ID DRIVE, TOKENISASI, JSON RESPONSE)
 * ============================================================================
 */

function logChatInteraction_(ss, entry) {
  var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.CHAT_LOGS, SHEET_SCHEMAS.ChatLogs);
  appendRowByHeader_(sheet, {
    log_id: 'LOG-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
    timestamp_wita: formatWita_(new Date()),
    chat_type: entry.chat_type || 'private',
    sender_id: entry.sender_id || '',
    sender_name: entry.sender_name || '',
    group_id: entry.group_id || '',
    group_name: entry.group_name || '',
    question: String(entry.question || '').slice(0, 4000),
    answer: String(entry.answer || '').slice(0, 12000),
    citations: String(entry.citations || '').slice(0, 2000),
    status: entry.status || 'SENT',
    response_ms: Number(entry.response_ms) || 0,
    error_detail: String(entry.error_detail || '').slice(0, 1000),
  });
}

function formatWita_(dateObj) {
  return Utilities.formatDate(dateObj || new Date(), TIMEZONE_WITA, 'yyyy-MM-dd HH:mm:ss') + ' WITA';
}

function extractDriveId_(raw) {
  var str = String(raw || '').trim();
  if (!str) return '';
  var folderMatch = str.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];
  var docMatch = str.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (docMatch) return docMatch[1];
  var idParam = str.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParam) return idParam[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(str)) return str;
  return '';
}

function getFileExtension_(fileName) {
  var idx = String(fileName || '').lastIndexOf('.');
  if (idx === -1) return '';
  return fileName.slice(idx + 1).toLowerCase();
}

function normalizeText_(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeKeywords_(normalizedStr) {
  var words = normalizedStr.split(' ');
  var seen = {};
  var out = [];
  words.forEach(function (w) {
    if (w.length >= 2 && !INDONESIAN_STOPWORDS[w] && !seen[w]) {
      seen[w] = true;
      out.push(w);
    }
  });
  return out;
}

function buildTopKeywords_(text) {
  var norm = normalizeText_(text);
  var words = norm.split(' ');
  var freq = {};
  words.forEach(function (w) {
    if (w.length >= 3 && !INDONESIAN_STOPWORDS[w]) {
      freq[w] = (freq[w] || 0) + 1;
    }
  });
  return Object.keys(freq)
    .sort(function (a, b) {
      return freq[b] - freq[a];
    })
    .slice(0, 25)
    .join(', ');
}

function countOccurrences_(haystack, needle) {
  if (!needle) return 0;
  var count = 0;
  var pos = 0;
  while (true) {
    pos = haystack.indexOf(needle, pos);
    if (pos === -1) break;
    count++;
    pos += needle.length;
    if (count >= 10) break;
  }
  return count;
}

function tryParseJsonArray_(rawText) {
  try {
    var cleaned = String(rawText || '')
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    var start = cleaned.indexOf('[');
    var end = cleaned.lastIndexOf(']');
    if (start !== -1 && end !== -1 && end > start) {
      var parsed = JSON.parse(cleaned.slice(start, end + 1));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {}
  return null;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
