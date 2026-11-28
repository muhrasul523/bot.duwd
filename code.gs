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
};

var SHEET_SCHEMAS = {
  Documents: [
    'doc_id',
    'file_name',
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
    description: 'Model Gemini untuk analisis tanya-jawab (Rekomendasi Free Tier: gemini-2.5-flash, gemini-3-flash-preview, gemini-2.5-flash-lite).',
  },
  {
    key: 'rate_limit_max_requests',
    value: '5',
    description: 'Batas maksimal permintaan per pengirim/grup dalam satu jendela waktu.',
  },
  {
    key: 'rate_limit_window_minutes',
    value: '5',
    description: 'Durasi jendela waktu pembatas request dalam menit.',
  },
  {
    key: 'rate_limit_cooldown_seconds',
    value: '15',
    description: 'Jeda minimal (detik) antar pertanyaan berturut-turut dari pengirim/grup yang sama.',
  },
  {
    key: 'rate_limit_message',
    value: 'Mohon maaf, permintaan Anda terlalu cepat atau melebihi batas sementara. Silakan tunggu beberapa menit sebelum bertanya kembali menggunakan duwd-tanya.',
    description: 'Pesan balasan WhatsApp saat batas frekuensi tercapai.',
  },
  {
    key: 'not_found_message',
    value: 'Mohon maaf, informasi yang Anda tanyakan tidak ditemukan dalam dokumen sumber resmi DUWD yang aktif saat ini.',
    description: 'Pesan standar jika jawaban tidak terdapat pada dokumen sumber.',
  },
  {
    key: 'max_context_chunks',
    value: '18',
    description: 'Jumlah maksimal potongan dokumen relevan yang dikirim ke AI (lintas dokumen).',
  },
  {
    key: 'bot_active',
    value: 'true',
    description: 'Status aktif bot WhatsApp (true/false).',
  },
  {
    key: 'mipos_send_endpoint',
    value: 'https://wa.mipos.id/api/send-message',
    description: 'URL endpoint pengiriman pesan keluar MiPOS / ReChat.',
  },
  {
    key: 'mipos_device_id',
    value: '',
    description: 'Opsional: Device ID / Session ID perangkat WhatsApp pada MiPOS.',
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
];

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
      service: 'DUWD Tanya Bot Backend',
      timeWita: formatWita_(new Date()),
    });
  }
  return jsonResponse_({
    ok: true,
    service: 'DUWD Tanya Bot Webhook & Admin API',
    timeWita: formatWita_(new Date()),
    note: 'Gunakan POST JSON untuk Webhook MiPOS atau Portal Web Admin duwd.web.id.',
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
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
      timeWita: formatWita_(new Date()),
    });
  }
}

function parseIncomingPayload_(rawBody, queryParams) {
  if (!rawBody || !rawBody.trim()) {
    return queryParams || {};
  }
  try {
    return JSON.parse(rawBody);
  } catch (jsonErr) {
    // Fallback jika webhook mengirim x-www-form-urlencoded
    return queryParams || {};
  }
}

function isAdminAction_(action) {
  var allowed = {
    getDashboard: 1,
    initSheets: 1,
    uploadDocument: 1,
    linkGoogleSheet: 1,
    syncGoogleSheet: 1,
    toggleDocumentStatus: 1,
    deleteDocument: 1,
    saveSettings: 1,
    resetRateLimit: 1,
    testQuery: 1,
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

function handleMiposWebhook_(payload, queryParams, startMs) {
  if (!verifyWebhookSecret_(payload, queryParams)) {
    return jsonResponse_({ ok: false, error: 'Webhook secret tidak valid.' });
  }

  var ss = getSpreadsheet_();
  ensureAllSheets_(ss);
  var settings = getSettingsMap_(ss);

  var msg = normalizeMiposMessage_(payload);

  // Abaikan pesan dari bot sendiri atau pesan kosong
  if (msg.fromMe || !msg.text) {
    return jsonResponse_({ ok: true, ignored: true, reason: 'fromMe atau pesan kosong' });
  }

  // Cek kata kode pemicu (default: duwd-tanya)
  var trigger = (settings.trigger_keyword || 'duwd-tanya').trim();
  var extracted = extractTriggeredQuestion_(msg.text, trigger);
  if (!extracted.matched) {
    return jsonResponse_({ ok: true, ignored: true, reason: 'tidak memuat pemicu ' + trigger });
  }

  // Cek apakah bot aktif
  if (String(settings.bot_active || 'true').toLowerCase() !== 'true') {
    return jsonResponse_({ ok: true, ignored: true, reason: 'bot sedang nonaktif' });
  }

  var targetDestination = msg.isGroup ? msg.groupId : msg.senderId;

  // Jika pengguna hanya mengetik "duwd-tanya" tanpa pertanyaan
  if (!extracted.question) {
    var helpReply =
      'Halo! Untuk bertanya berdasarkan dokumen resmi DUWD, silakan ketik:\n\n' +
      '*' + trigger + ' [pertanyaan Anda]*\n\n' +
      'Contoh:\n' +
      '• ' + trigger + ' Apa isi Pasal 12 tentang pembinaan wilayah?\n' +
      '• ' + trigger + ' Jelaskan keterkaitan makna penguatan kelembagaan dengan rekomendasi program tahun berjalan.';
    sendMiposMessage_(settings, targetDestination, helpReply, msg.isGroup);
    return jsonResponse_({ ok: true, replied: 'help' });
  }

  // Cek Rate Limiter per pengirim atau grup
  var actorKey = msg.isGroup ? 'group:' + msg.groupId : 'user:' + msg.senderId;
  var rateCheck = checkAndRecordRateLimit_(ss, actorKey, msg.isGroup ? 'group' : 'private', settings);

  if (!rateCheck.allowed) {
    var waitMsg =
      settings.rate_limit_message ||
      'Mohon maaf, permintaan Anda terlalu cepat. Silakan tunggu beberapa menit sebelum bertanya kembali.';
    var rlSend = sendMiposMessage_(settings, targetDestination, waitMsg, msg.isGroup);
    logChatInteraction_(ss, {
      chat_type: msg.isGroup ? 'group' : 'private',
      sender_id: msg.senderId,
      sender_name: msg.senderName,
      group_id: msg.groupId,
      group_name: msg.groupName,
      question: extracted.question,
      answer: waitMsg,
      citations: '',
      status: 'RATE_LIMITED',
      response_ms: Date.now() - startMs,
      error_detail: rlSend.ok ? rateCheck.reason : rlSend.error,
    });
    return jsonResponse_({ ok: true, status: 'RATE_LIMITED', reason: rateCheck.reason });
  }

  // Jawab pertanyaan dengan analisis AI ketat berbasis dokumen sumber
  var aiResult = answerFromKnowledgeBase_(ss, extracted.question, settings);

  // Kirim balasan ke WhatsApp via MiPOS
  var sendResult = sendMiposMessage_(settings, targetDestination, aiResult.answer, msg.isGroup);

  // Catat log ke tab ChatLogs (WITA)
  logChatInteraction_(ss, {
    chat_type: msg.isGroup ? 'group' : 'private',
    sender_id: msg.senderId,
    sender_name: msg.senderName,
    group_id: msg.groupId,
    group_name: msg.groupName,
    question: extracted.question,
    answer: aiResult.answer,
    citations: aiResult.citations.join('; '),
    status: sendResult.ok ? aiResult.status : 'ERROR',
    response_ms: Date.now() - startMs,
    error_detail: sendResult.ok ? '' : sendResult.error,
  });

  return jsonResponse_({
    ok: sendResult.ok,
    status: sendResult.ok ? aiResult.status : 'ERROR',
    citations: aiResult.citations,
    error: sendResult.ok ? '' : sendResult.error,
  });
}

/**
 * Menormalkan berbagai variasi struktur JSON Webhook MiPOS / ReChat.
 */
function normalizeMiposMessage_(payload) {
  var data = payload.data && typeof payload.data === 'object' ? payload.data : payload;

  var text =
    data.message ||
    data.text ||
    data.body ||
    data.pesan ||
    (data.messageData && data.messageData.text) ||
    (payload.message && typeof payload.message === 'string' ? payload.message : '') ||
    '';

  var senderRaw =
    data.sender ||
    data.from ||
    data.phone ||
    data.number ||
    data.participant ||
    payload.sender ||
    payload.from ||
    '';

  var groupRaw =
    data.group_id ||
    data.groupId ||
    data.chat_id ||
    data.chatId ||
    data.remoteJid ||
    payload.group_id ||
    payload.groupId ||
    '';

  var senderStr = String(senderRaw || '').trim();
  var groupStr = String(groupRaw || '').trim();

  var isGroup =
    Boolean(data.isGroup || data.is_group || payload.isGroup || payload.is_group) ||
    groupStr.indexOf('@g.us') !== -1 ||
    senderStr.indexOf('@g.us') !== -1;

  var finalGroupId = isGroup
    ? groupStr.indexOf('@g.us') !== -1
      ? groupStr
      : senderStr.indexOf('@g.us') !== -1
      ? senderStr
      : groupStr || senderStr
    : '';

  var finalSenderId = senderStr.replace(/@s\.whatsapp\.net$/i, '').replace(/@c\.us$/i, '');

  var senderName = String(
    data.senderName ||
      data.sender_name ||
      data.pushName ||
      data.push_name ||
      data.name ||
      payload.senderName ||
      finalSenderId ||
      'Pengguna WhatsApp'
  ).trim();

  var groupName = String(
    data.groupName || data.group_name || data.subject || payload.groupName || ''
  ).trim();

  var fromMe = Boolean(data.fromMe || data.from_me || payload.fromMe || payload.from_me);

  return {
    text: String(text || '').trim(),
    senderId: finalSenderId,
    senderName: senderName,
    groupId: finalGroupId,
    groupName: groupName,
    isGroup: isGroup,
    fromMe: fromMe,
  };
}

/**
 * Mendeteksi kata pemicu "duwd-tanya" (case-insensitive) baik di awal pesan
 * maupun di dalam teks (mendukung prefix opsional / atau !).
 */
function extractTriggeredQuestion_(messageText, triggerKeyword) {
  var escaped = triggerKeyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  var regex = new RegExp('(?:^|\\s)[\\/!]?' + escaped + '(?:[:\\-\\s,]+([\\s\\S]*)|$)', 'i');
  var match = messageText.match(regex);
  if (!match) {
    return { matched: false, question: '' };
  }
  return {
    matched: true,
    question: String(match[1] || '').trim(),
  };
}

/**
 * Pembatas Request (Rate Limiter) berbasis Google Sheets + LockService.
 */
function checkAndRecordRateLimit_(ss, actorKey, chatType, settings) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sheet = ensureSheetHeaders_(ss, SHEET_NAMES.RATE_LIMIT, SHEET_SCHEMAS.RateLimit);
    var rows = readSheetObjects_(sheet);

    var maxReq = Math.max(1, parseInt(settings.rate_limit_max_requests || '5', 10) || 5);
    var windowMin = Math.max(1, parseInt(settings.rate_limit_window_minutes || '5', 10) || 5);
    var cooldownSec = Math.max(0, parseInt(settings.rate_limit_cooldown_seconds || '15', 10) || 15);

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
      return { allowed: true, reason: '' };
    }

    var windowStart = Number(found.window_start_ms) || 0;
    var reqCount = Number(found.request_count) || 0;
    var lastReq = Number(found.last_request_ms) || 0;
    var blockedCount = Number(found.blocked_count) || 0;

    // 1. Cek jeda minimum antar request (anti-spam cepat)
    if (cooldownMs > 0 && nowMs - lastReq < cooldownMs) {
      updateRowByHeader_(sheet, found._rowNumber, {
        blocked_count: blockedCount + 1,
        last_request_wita: nowWita,
      });
      return {
        allowed: false,
        reason: 'Jeda minimal ' + cooldownSec + ' detik belum tercapai.',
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
      return { allowed: true, reason: '' };
    }

    // 3. Cek apakah jumlah request dalam jendela waktu melebihi batas
    if (reqCount >= maxReq) {
      updateRowByHeader_(sheet, found._rowNumber, {
        blocked_count: blockedCount + 1,
        last_request_wita: nowWita,
      });
      return {
        allowed: false,
        reason: 'Melebihi ' + maxReq + ' permintaan dalam ' + windowMin + ' menit.',
      };
    }

    // Izinkan dan tambah counter
    updateRowByHeader_(sheet, found._rowNumber, {
      request_count: reqCount + 1,
      last_request_ms: nowMs,
      last_request_wita: nowWita,
    });
    return { allowed: true, reason: '' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mengirim balasan pesan ke WhatsApp melalui API MiPOS (wa.mipos.id / ReChat).
 */
function sendMiposMessage_(settings, target, messageText, isGroup) {
  var props = PropertiesService.getScriptProperties();
  var apiKey = (props.getProperty('MIPOS_API_KEY') || '').trim();
  var endpoint = (settings.mipos_send_endpoint || 'https://wa.mipos.id/api/send-message').trim();
  var deviceId = (settings.mipos_device_id || '').trim();

  if (!apiKey) {
    return { ok: false, error: 'MIPOS_API_KEY belum diisi di Script Properties.' };
  }
  if (!endpoint) {
    return { ok: false, error: 'mipos_send_endpoint belum dikonfigurasi di Settings.' };
  }

  var bodyObj = {
    api_key: apiKey,
    target: target,
    number: target,
    to: target,
    message: messageText,
    is_group: Boolean(isGroup),
  };
  if (deviceId) {
    bodyObj.device_id = deviceId;
    bodyObj.sender = deviceId;
  }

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
    if (code >= 200 && code < 300) {
      return { ok: true, error: '' };
    }
    return {
      ok: false,
      error: 'MiPOS HTTP ' + code + ': ' + resp.getContentText().slice(0, 300),
    };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

/**
 * ============================================================================
 * 4. RETRIEVAL LINTAS DOKUMEN & ANALISIS GEMINI KETAT ANTI-HALUSINASI
 * ============================================================================
 */

function answerFromKnowledgeBase_(ss, question, settings) {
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
    'Mohon maaf, informasi yang Anda tanyakan tidak ditemukan dalam dokumen sumber resmi DUWD yang tersedia saat ini.';

  if (allChunks.length === 0) {
    return {
      answer: notFoundMsg + '\n\n(Belum ada dokumen sumber berstatus aktif di indeks DUWD.)',
      citations: [],
      matchedChunks: 0,
      status: 'NOT_FOUND',
    };
  }

  var maxChunks = Math.max(4, Math.min(35, parseInt(settings.max_context_chunks || '18', 10) || 18));
  var selectedChunks = selectRelevantCrossDocumentChunks_(allChunks, question, maxChunks);

  if (selectedChunks.length === 0) {
    return {
      answer: notFoundMsg,
      citations: [],
      matchedChunks: 0,
      status: 'NOT_FOUND',
    };
  }

  var contextBlocks = selectedChunks
    .map(function (c, idx) {
      return (
        '--- SUMBER #' +
        (idx + 1) +
        ' ---\n' +
        'Nama Dokumen: ' +
        c.file_name +
        '\n' +
        'Lokasi/Bagian: ' +
        (c.location_label || 'Bagian ' + (c.chunk_order || 1)) +
        '\n' +
        'Isi Teks:\n' +
        String(c.content_text || '').trim()
      );
    })
    .join('\n\n');

  var extraInstruction = String(settings.system_instruction_extra || '').trim();
  var systemPrompt = [
    'Anda adalah "DUWD Tanya Bot", asisten analisis dokumen resmi milik Departemen Urusan Wilayah dan Daerah (DUWD).',
    '',
    'ATURAN MUTLAK (TIDAK BOLEH DILANGGAR):',
    '1. SUMBER TUNGGAL: Jawab HANYA berdasarkan teks "SUMBER DOKUMEN RESMI DUWD" yang diberikan pada prompt ini.',
    '2. ANTI-HALUSINASI KETAT: DILARANG KERAS menggunakan pengetahuan umum di luar dokumen, menebak, mengarang bunyi pasal, angka, tanggal, atau program yang tidak tertulis secara eksplisit pada sumber.',
    '3. ANALISIS LINTAS DOKUMEN & DATA SPESIFIK: Anda MAMPU dan WAJIB:',
    '   - Menjawab pertanyaan faktual/spesifik secara presisi (misal bunyi pasal, ayat, angka, tabel, tanggal).',
    '   - Menyusun narasi analitis lintas dokumen bila pertanyaan meminta keterkaitan (misalnya mengaitkan makna/definisi dari Dokumen A dengan rekomendasi program/kegiatan dari Dokumen B), selama setiap klaim dan tautan logisnya berakar langsung pada isi dokumen yang tersedia.',
    '4. JIKA TIDAK DITEMUKAN: Jika informasi yang ditanyakan tidak ada atau tidak cukup didukung oleh dokumen sumber yang diberikan, JANGAN mengarang. Jawab dengan tegas menggunakan pesan berikut:',
    '   "' + notFoundMsg + '"',
    '5. WAJIB SITASI SUMBER: Setiap informasi penting wajib disertai rujukan dokumen, dan di bagian paling bawah jawaban WAJIB mencantumkan bagian:',
    '   *Sumber Referensi:*',
    '   - [Nama Dokumen] — [Halaman/Slide/Sheet/Bagian]',
    '6. FORMAT WHATSAPP: Gunakan bahasa Indonesia formal yang jelas, terstruktur rapi, memakai *tebal* secukupnya untuk judul/poin penting, tanpa markdown heading (#) berlebihan.',
  ];
  if (extraInstruction) {
    systemPrompt.push('');
    systemPrompt.push('CATATAN TAMBAHAN ADMIN DUWD: ' + extraInstruction);
  }

  var userPrompt =
    'PERTANYAAN PENGGUNA:\n' +
    question +
    '\n\n' +
    'SUMBER DOKUMEN RESMI DUWD:\n' +
    contextBlocks +
    '\n\n' +
    'Susun jawaban yang akurat, analitis sesuai kebutuhan pertanyaan, 100% setia pada sumber di atas, dan sertakan *Sumber Referensi:* di akhir jawaban.';

  var modelName = (settings.gemini_model || 'gemini-2.5-flash').trim();
  var answerText = callGeminiText_(modelName, systemPrompt.join('\n'), userPrompt);

  var uniqueCitations = [];
  var seenCit = {};
  selectedChunks.forEach(function (c) {
    var label = c.file_name + ' — ' + (c.location_label || 'Bagian ' + (c.chunk_order || 1));
    if (!seenCit[label] && answerText.indexOf(c.file_name) !== -1) {
      seenCit[label] = true;
      uniqueCitations.push(label);
    }
  });
  if (uniqueCitations.length === 0) {
    selectedChunks.slice(0, 5).forEach(function (c) {
      var label = c.file_name + ' — ' + (c.location_label || 'Bagian ' + (c.chunk_order || 1));
      if (!seenCit[label]) {
        seenCit[label] = true;
        uniqueCitations.push(label);
      }
    });
  }

  var isNotFound =
    answerText.toLowerCase().indexOf('tidak ditemukan dalam dokumen sumber') !== -1 ||
    answerText.toLowerCase().indexOf('tidak terdapat dalam dokumen') !== -1;

  return {
    answer: answerText,
    citations: isNotFound ? [] : uniqueCitations,
    matchedChunks: selectedChunks.length,
    status: isNotFound ? 'NOT_FOUND' : 'SENT',
  };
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
    return jsonResponse_({ ok: true, data: docRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'linkGoogleSheet') {
    var linkRes = handleLinkGoogleSheet_(ss, payload);
    return jsonResponse_({ ok: true, data: linkRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'syncGoogleSheet') {
    var syncRes = handleSyncGoogleSheet_(ss, payload.doc_id);
    return jsonResponse_({ ok: true, data: syncRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'toggleDocumentStatus') {
    var toggleRes = handleToggleDocumentStatus_(ss, payload.doc_id, payload.status);
    return jsonResponse_({ ok: true, data: toggleRes, dashboard: buildDashboardPayload_(ss) });
  }

  if (action === 'deleteDocument') {
    var delRes = handleDeleteDocument_(ss, payload.doc_id, Boolean(payload.trashDriveFile));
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

  throw new Error('Aksi tidak dikenali: ' + action);
}

function buildDashboardPayload_(ss) {
  var settings = getSettingsMap_(ss);
  var docs = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.DOCUMENTS));
  var chunks = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.INDEX));
  var logs = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.CHAT_LOGS));
  var rateLimits = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.RATE_LIMIT));

  var activeDocs = docs.filter(function (d) {
    return String(d.status || '').toUpperCase() === 'ACTIVE';
  }).length;

  var activeChunks = chunks.filter(function (c) {
    return String(c.status || '').toUpperCase() === 'ACTIVE';
  }).length;

  var rateLimitedCount = logs.filter(function (l) {
    return String(l.status || '') === 'RATE_LIMITED';
  }).length;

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
    },
    documents: cleanDocs,
    logs: cleanLogs,
    rateLimits: cleanRateLimits,
    settings: settings,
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

  return getSettingsMap_(ss);
}

/**
 * ============================================================================
 * 6. PENYIMPANAN DRIVE & EKSTRAKSI DOKUMEN MULTI-FORMAT KE GOOGLE SHEETS
 * ============================================================================
 */

function handleDocumentUpload_(ss, payload) {
  var settings = getSettingsMap_(ss);
  var folderId = extractDriveId_(payload.folderId || settings.drive_folder_id || settings.drive_folder_url);
  if (!folderId) {
    throw new Error(
      'Folder Google Drive target belum diatur. Silakan masukkan Tautan/ID Folder Google Drive pada menu Pengaturan terlebih dahulu.'
    );
  }

  var fileName = String(payload.fileName || '').trim();
  var mimeType = String(payload.mimeType || 'application/octet-stream').trim();
  var base64Data = String(payload.base64Data || '').trim();
  var notes = String(payload.notes || '').trim();
  var uploadedBy = String(payload.uploadedBy || 'Admin DUWD').trim();

  if (!fileName || !base64Data) {
    throw new Error('Nama berkas atau konten berkas kosong.');
  }

  // Simpan berkas asli ke folder Google Drive yang ditentukan
  var folder = DriveApp.getFolderById(folderId);
  var bytes = Utilities.base64Decode(base64Data);
  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var savedFile = folder.createFile(blob);

  var ext = getFileExtension_(fileName);
  var docId = 'DOC-' + Utilities.getUuid().slice(0, 8).toUpperCase();
  var nowWita = formatWita_(new Date());

  // Ekstraksi isi dokumen per halaman/slide/sheet/baris
  var extractedChunks;
  try {
    extractedChunks = extractFileToChunks_(savedFile, bytes, mimeType, ext, fileName, settings);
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
      file_name: fileName,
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
    file_name: fileName,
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

function handleLinkGoogleSheet_(ss, payload) {
  var rawUrlOrId = String(payload.sheetUrlOrId || '').trim();
  var sheetId = extractDriveId_(rawUrlOrId);
  if (!sheetId) {
    throw new Error('Tautan atau ID Google Sheets tidak valid.');
  }

  var targetSs = SpreadsheetApp.openById(sheetId);
  var customTitle = String(payload.title || '').trim() || targetSs.getName();
  var notes = String(payload.notes || '').trim();
  var uploadedBy = String(payload.uploadedBy || 'Admin DUWD').trim();

  var chunks = extractSpreadsheetToChunks_(targetSs);
  var docId = 'GSHEET-' + Utilities.getUuid().slice(0, 8).toUpperCase();
  var nowWita = formatWita_(new Date());

  var indexSheet = ensureSheetHeaders_(ss, SHEET_NAMES.INDEX, SHEET_SCHEMAS.DocumentsIndex);
  var indexRecords = chunks.map(function (ch, idx) {
    return {
      chunk_id: docId + '-C' + (idx + 1),
      doc_id: docId,
      file_name: customTitle,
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
    file_name: customTitle,
    file_type: 'GSHEET',
    source_mode: 'google_sheet_link',
    drive_file_id: sheetId,
    drive_url: targetSs.getUrl(),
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
  if (targetDoc.source_mode !== 'google_sheet_link') {
    throw new Error('Sinkronisasi ulang hanya berlaku untuk sumber tautan Google Sheets.');
  }

  var targetSs = SpreadsheetApp.openById(targetDoc.drive_file_id);
  var chunks = extractSpreadsheetToChunks_(targetSs);
  var nowWita = formatWita_(new Date());

  // Hapus potongan lama untuk doc_id ini
  deleteChunksByDocId_(ss, docId);

  // Masukkan potongan terbaru
  var indexSheet = ensureSheetHeaders_(ss, SHEET_NAMES.INDEX, SHEET_SCHEMAS.DocumentsIndex);
  var currentStatus = String(targetDoc.status || 'ACTIVE').toUpperCase();
  var indexRecords = chunks.map(function (ch, idx) {
    return {
      chunk_id: docId + '-C' + (idx + 1),
      doc_id: docId,
      file_name: targetDoc.file_name,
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

function callGeminiText_(modelName, systemInstruction, userPrompt) {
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
    generationConfig: {
      temperature: 0.15,
    },
  };
  return executeGeminiRequest_(modelName, payload);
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

function buildModelFallbackChain_(primaryModel) {
  var candidates = [
    resolveActiveGeminiModel_(primaryModel),
    'gemini-2.5-flash',
    'gemini-3-flash-preview',
    'gemini-2.5-flash-lite',
  ];
  var unique = [];
  candidates.forEach(function (m) {
    if (m && unique.indexOf(m) === -1) {
      unique.push(m);
    }
  });
  return unique;
}

function executeGeminiRequest_(modelName, payloadObj) {
  var props = PropertiesService.getScriptProperties();
  var apiKey = (props.getProperty('GEMINI_API_KEY') || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum diatur pada Script Properties di Google Apps Script.');
  }

  var modelsToTry = buildModelFallbackChain_(modelName);
  var lastErr = '';

  for (var mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
    var currentModel = modelsToTry[mIdx];
    var url =
      'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(currentModel) +
      ':generateContent';

    for (var attempt = 1; attempt <= 2; attempt++) {
      var resp = UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json',
        headers: {
          'x-goog-api-key': apiKey,
        },
        payload: JSON.stringify(payloadObj),
        muteHttpExceptions: true,
      });

      var code = resp.getResponseCode();
      var body = resp.getContentText();

      if (code >= 200 && code < 300) {
        var parsed = JSON.parse(body);
        var text =
          parsed &&
          parsed.candidates &&
          parsed.candidates[0] &&
          parsed.candidates[0].content &&
          parsed.candidates[0].content.parts
            ? parsed.candidates[0].content.parts
                .map(function (p) {
                  return p.text || '';
                })
                .join('')
                .trim()
            : '';
        if (!text) {
          throw new Error('Gemini mengembalikan respons kosong.');
        }
        return text;
      }

      lastErr = 'Gemini API (' + currentModel + ') HTTP ' + code + ': ' + body.slice(0, 320);

      // Jika model tidak tersedia (404) atau kuota free tier model = 0 (429), langsung coba model cadangan berikutnya
      if (code === 404 || (code === 429 && body.indexOf('limit: 0') !== -1)) {
        break;
      }

      if (code === 429 || code >= 500) {
        Utilities.sleep(attempt * 1200);
        continue;
      }

      // Error autentikasi (400/401/403) langsung hentikan
      throw new Error(lastErr);
    }
  }

  throw new Error(
    'Kuota Gemini API pada kunci Anda sedang habis atau dibatasi (HTTP 429). Silakan tunggu 1 menit, pilih model gemini-2.5-flash di Pengaturan, atau periksa kuota di https://ai.dev/rate-limit. Detail: ' +
      lastErr
  );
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
