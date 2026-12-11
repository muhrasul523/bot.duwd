import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  PlusCircle,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Square,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  createWapisenderGroup,
  fetchWapisenderDeviceInfo,
  fetchWapisenderGroupDetail,
  fetchWapisenderGroupJoinRequests,
  fetchWapisenderGroups,
  loadCachedGroupsLocally,
  reconnectWapisenderDevice,
  sendWapisenderInviteMessage,
  updateWapisenderGroupJoinRequests,
  updateWapisenderGroupParticipants,
  validateWapisenderNumbersBatch,
  type BotErrorDiagnosis,
} from '../services/gasApi';
import type {
  AppTab,
  ConnectionConfig,
  PhoneCandidate,
  WapisenderGroupDetail,
  WapisenderGroupItem,
  WapisenderJoinRequest,
} from '../types';
import {
  deduplicateCandidates,
  downloadPhoneTemplateExcel,
  exportGroupActivityToExcel,
  exportGroupParticipantsToExcel,
  importPhoneEntriesFromExcel,
  parsePhoneEntriesFromText,
  parseWhatsAppChatExportTxt,
  type GroupMemberActivityRow,
  type ParsedChatExportResult,
} from '../utils/waExcelTools';

interface CreatedGroupHistoryItem {
  id: string;
  name: string;
  jid: string;
  startedAt: string;
  status: 'running' | 'completed' | 'stopped' | 'error';
  totalTargets: number;
  addedCount: number;
  failedCount: number;
  statusNote: string;
}

const CREATED_GROUPS_HISTORY_KEY = 'duwd_created_groups_history_v1';

function loadCreatedGroupsHistory(): CreatedGroupHistoryItem[] {
  try {
    const raw = window.localStorage.getItem(CREATED_GROUPS_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 30);
  } catch {
    return [];
  }
}

function saveCreatedGroupsHistory(items: CreatedGroupHistoryItem[]) {
  try {
    window.localStorage.setItem(CREATED_GROUPS_HISTORY_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    // Abaikan jika storage penuh
  }
}

interface GroupsTabProps {
  connection: ConnectionConfig;
  savedAdminGroupId?: string;
  savedAdminGroupName?: string;
  prefillCreateCandidates?: PhoneCandidate[] | null;
  onClearPrefillCreateCandidates?: () => void;
  onSendParticipantsToValidator: (candidates: PhoneCandidate[]) => void;
  onBackgroundJobChange?: (
    job: { running: boolean; groupName: string; progressText: string } | null
  ) => void;
  onNavigate: (tab: AppTab) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

type GroupViewMode = 'list' | 'create';
type DetailSubTab = 'participants' | 'requests' | 'activity';

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function randomBetween(minSec: number, maxSec: number): number {
  const lo = Math.max(1, Math.min(minSec, maxSec));
  const hi = Math.max(lo, maxSec);
  return Math.floor((lo + Math.random() * (hi - lo)) * 1000);
}

export function GroupsTab({
  connection,
  savedAdminGroupId,
  savedAdminGroupName,
  prefillCreateCandidates,
  onClearPrefillCreateCandidates,
  onSendParticipantsToValidator,
  onBackgroundJobChange,
  onNavigate,
  onNotify,
}: GroupsTabProps) {
  const [viewMode, setViewMode] = useState<GroupViewMode>('list');
  const [createdHistory, setCreatedHistory] = useState<CreatedGroupHistoryItem[]>(() =>
    loadCreatedGroupsHistory()
  );

  // --- List & Detail State ---
  const [groups, setGroups] = useState<WapisenderGroupItem[]>(() => loadCachedGroupsLocally());
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [groupsError, setGroupsError] = useState('');
  const [groupsDiagnosis, setGroupsDiagnosis] = useState<BotErrorDiagnosis | null>(null);
  const [groupsFromCacheAt, setGroupsFromCacheAt] = useState('');
  const [reconnectingDevice, setReconnectingDevice] = useState(false);
  const [checkingDevice, setCheckingDevice] = useState(false);
  const [deviceStatusLabel, setDeviceStatusLabel] = useState('');
  const [manualGroupJid, setManualGroupJid] = useState('');
  const [groupSearch, setGroupSearch] = useState('');
  const [selectedJid, setSelectedJid] = useState('');
  const [groupDetail, setGroupDetail] = useState<WapisenderGroupDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailSubTab>('participants');
  const [participantSearch, setParticipantSearch] = useState('');
  const [copiedId, setCopiedId] = useState('');

  // Manage participants on existing group
  const [addMembersText, setAddMembersText] = useState('');
  const [showAddDrawer, setShowAddDrawer] = useState(false);
  const [updatingMemberKey, setUpdatingMemberKey] = useState('');
  const [batchAddingExisting, setBatchAddingExisting] = useState(false);
  const [existingAddProgress, setExistingAddProgress] = useState('');

  // Join requests
  const [joinRequests, setJoinRequests] = useState<WapisenderJoinRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [processingReqJid, setProcessingReqJid] = useState('');

  // Activity analyzer (webhook + .txt chat export)
  const [chatExport, setChatExport] = useState<ParsedChatExportResult | null>(null);
  const [chatExportFileName, setChatExportFileName] = useState('');
  const [activityFilter, setActivityFilter] = useState<'all' | 'active' | 'silent'>('all');
  const txtInputRef = useRef<HTMLInputElement | null>(null);

  // --- Create Group State (with Anti-Ban Safety Controls) ---
  const [newGroupName, setNewGroupName] = useState('');
  const [createText, setCreateText] = useState('');
  const [createCandidates, setCreateCandidates] = useState<PhoneCandidate[]>([]);
  const [initialCount, setInitialCount] = useState(5);
  const [batchAddSize, setBatchAddSize] = useState(5);
  const [delayMinSec, setDelayMinSec] = useState(8);
  const [delayMaxSec, setDelayMaxSec] = useState(15);
  const [preValidateActive, setPreValidateActive] = useState(true);
  const [inviteFallbackEnabled, setInviteFallbackEnabled] = useState(false);
  const [inviteLinkUrl, setInviteLinkUrl] = useState('');
  const [inviteMessageTemplate, setInviteMessageTemplate] = useState(
    'Assalamualaikum, silakan bergabung ke grup WhatsApp *{nama_grup}* melalui tautan berikut:\n{link_grup}'
  );

  const [creatingGroup, setCreatingGroup] = useState(false);
  const [createLogs, setCreateLogs] = useState<string[]>([]);
  const [createdGroupJid, setCreatedGroupJid] = useState('');
  const stopCreateRef = useRef(false);
  const createExcelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (prefillCreateCandidates && prefillCreateCandidates.length > 0) {
      setViewMode('create');
      setCreateCandidates((prev) => deduplicateCandidates([...prev, ...prefillCreateCandidates]));
      onNotify(
        'info',
        `${prefillCreateCandidates.length} nomor aktif siap dibuatkan grup`,
        'Isi Nama Grup lalu atur pengaman batch sesuai kebutuhan.'
      );
      onClearPrefillCreateCandidates?.();
    }
  }, [prefillCreateCandidates, onClearPrefillCreateCandidates, onNotify]);

  useEffect(() => {
    if (connection.connected && groups.length === 0 && !loadingGroups) {
      void handleFetchGroups();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection.connected]);

  async function handleFetchGroups(silent = false) {
    if (!connection.connected) {
      if (!silent) onNotify('info', 'Hubungkan portal di tab Pengaturan terlebih dahulu');
      return [] as WapisenderGroupItem[];
    }
    setLoadingGroups(true);
    setGroupsError('');
    setGroupsDiagnosis(null);
    setGroupsFromCacheAt('');
    try {
      const res = await fetchWapisenderGroups(connection.webAppUrl, connection.adminToken);
      setGroups(res.groups);
      if (res.fromCache) {
        setGroupsFromCacheAt(res.cachedAtWita || 'terakhir berhasil');
        setGroupsError(
          res.liveError || 'Server Wapisender sementara HTTP 500 — menampilkan daftar grup dari cache.'
        );
        if (res.diagnosis) setGroupsDiagnosis(res.diagnosis);
        if (!silent) {
          onNotify(
            'info',
            `Menampilkan ${res.total} grup dari cache`,
            'Wapisender sedang HTTP 500. Notifikasi error sudah dikirim/diantrekan ke Grup Admin.'
          );
        }
      } else if (!silent) {
        onNotify('success', `${res.total} grup WhatsApp ditemukan`);
      }
      return res.groups;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const localCached = loadCachedGroupsLocally();
      if (localCached.length > 0 && groups.length === 0) {
        setGroups(localCached);
        setGroupsFromCacheAt('cache lokal perangkat');
      }
      setGroupsError(msg || 'Gagal memuat daftar grup Wapisender.');
      if (!silent) {
        onNotify('error', 'Gagal memuat daftar grup Wapisender', msg);
      }
      return localCached;
    } finally {
      setLoadingGroups(false);
    }
  }

  async function handleReconnectWapisender() {
    if (!connection.connected) return;
    setReconnectingDevice(true);
    try {
      const res = await reconnectWapisenderDevice(connection.webAppUrl, connection.adminToken);
      const h = res.health;
      if (h.healthy) {
        setGroupsError('');
        setGroupsDiagnosis(null);
        setDeviceStatusLabel(
          `${h.deviceName || 'Wapisender'} (${h.devicePhone || '-'}) · Mesin WA: AKTIF (${h.liveGroupsCount} grup)`
        );
        onNotify(
          'success',
          'Koneksi WhatsApp berhasil dipulihkan!',
          `Bot aktif, ${h.liveGroupsCount} grup terbaca, ${h.aiReadyKeys} API Key AI siap.`
        );
        await handleFetchGroups(true);
      } else {
        setGroupsDiagnosis(h.diagnosis);
        setGroupsError(h.issues.join(' '));
        setDeviceStatusLabel(
          `${h.deviceName || 'Wapisender'} · Status DB: ${h.deviceStatus} · Mesin Live: ${h.liveEngineOk ? 'OK' : 'HTTP 500 / Macet'}`
        );
        onNotify(
          'error',
          'Mesin Wapisender masih membutuhkan Scan QR ulang',
          h.diagnosis?.solution || h.issues[0] || 'Buka dashboard Wapisender → Disconnect lalu Scan QR ulang.'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      onNotify('error', 'Gagal memulihkan koneksi Wapisender', msg);
    } finally {
      setReconnectingDevice(false);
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

  function handleOpenManualGroupJid(jidOverride?: string) {
    const raw = String(jidOverride !== undefined ? jidOverride : manualGroupJid).trim();
    if (!raw) {
      onNotify('info', 'Masukkan ID Grup WhatsApp (format 120363...@g.us)');
      return;
    }
    const normalizedJid = raw.includes('@') ? raw : `${raw}@g.us`;
    setManualGroupJid(normalizedJid);
    void handleSelectGroup(normalizedJid);
  }

  async function handleSelectGroup(jid: string) {
    setSelectedJid(jid);
    setDetailTab('participants');
    setChatExport(null);
    setChatExportFileName('');
    setJoinRequests([]);
    setShowAddDrawer(false);
    setLoadingDetail(true);
    try {
      const detail = await fetchWapisenderGroupDetail(
        connection.webAppUrl,
        connection.adminToken,
        jid
      );
      const listMatch = groups.find((g) => g.jid === jid);
      const resolvedName =
        detail.name && detail.name !== detail.jid
          ? detail.name
          : listMatch?.name || detail.name || jid;
      setGroupDetail({
        ...detail,
        name: resolvedName,
      });
    } catch (err) {
      setGroupDetail(null);
      onNotify(
        'error',
        'Gagal memuat detail & peserta grup',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleLoadJoinRequests(jid: string) {
    setLoadingRequests(true);
    try {
      const res = await fetchWapisenderGroupJoinRequests(
        connection.webAppUrl,
        connection.adminToken,
        jid
      );
      setJoinRequests(res.requests);
    } catch (err) {
      onNotify(
        'error',
        'Gagal memuat permintaan gabung',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setLoadingRequests(false);
    }
  }

  async function handleParticipantAction(
    participantJid: string,
    action: 'remove' | 'promote' | 'demote'
  ) {
    if (!groupDetail) return;
    setUpdatingMemberKey(`${action}:${participantJid}`);
    try {
      const res = await updateWapisenderGroupParticipants(
        connection.webAppUrl,
        connection.adminToken,
        groupDetail.jid,
        action,
        [participantJid]
      );
      onNotify('success', 'Permintaan pembaruan peserta dikirim', res.message);
      await sleepMs(1200);
      await handleSelectGroup(groupDetail.jid);
    } catch (err) {
      onNotify(
        'error',
        'Gagal memperbarui peserta grup',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setUpdatingMemberKey('');
    }
  }

  async function handleBatchAddToExistingGroup() {
    if (!groupDetail) return;
    const parsed = parsePhoneEntriesFromText(addMembersText, 'Tambah Peserta');
    if (parsed.length === 0) {
      onNotify('info', 'Masukkan minimal 1 nomor WA yang valid');
      return;
    }
    setBatchAddingExisting(true);
    const safeBatch = Math.max(1, Math.min(10, batchAddSize || 5));
    try {
      for (let i = 0; i < parsed.length; i += safeBatch) {
        const chunk = parsed.slice(i, i + safeBatch).map((p) => p.normalizedPhone);
        setExistingAddProgress(
          `Menambahkan batch ${Math.floor(i / safeBatch) + 1} (${chunk.length} nomor)...`
        );
        await updateWapisenderGroupParticipants(
          connection.webAppUrl,
          connection.adminToken,
          groupDetail.jid,
          'add',
          chunk
        );
        if (i + safeBatch < parsed.length) {
          const wait = randomBetween(delayMinSec, delayMaxSec);
          setExistingAddProgress(
            `Jeda aman anti-ban ${Math.round(wait / 1000)} detik sebelum batch berikutnya...`
          );
          await sleepMs(wait);
        }
      }
      setAddMembersText('');
      setShowAddDrawer(false);
      onNotify('success', `${parsed.length} nomor diproses masuk ke grup "${groupDetail.name}"`);
      await sleepMs(1500);
      await handleSelectGroup(groupDetail.jid);
    } catch (err) {
      onNotify(
        'error',
        'Gagal menambahkan peserta ke grup',
        err instanceof Error ? err.message : ''
      );
    } finally {
      setBatchAddingExisting(false);
      setExistingAddProgress('');
    }
  }

  async function handleJoinRequestDecision(jid: string, decision: 'approve' | 'reject') {
    if (!groupDetail) return;
    setProcessingReqJid(jid);
    try {
      const res = await updateWapisenderGroupJoinRequests(
        connection.webAppUrl,
        connection.adminToken,
        groupDetail.jid,
        decision,
        [jid]
      );
      onNotify('success', decision === 'approve' ? 'Permintaan disetujui' : 'Permintaan ditolak', res.message);
      setJoinRequests((prev) => prev.filter((r) => r.jid !== jid));
    } catch (err) {
      onNotify('error', 'Gagal memproses join request', err instanceof Error ? err.message : '');
    } finally {
      setProcessingReqJid('');
    }
  }

  async function handleCopyText(value: string, key: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(key);
      onNotify('success', `${label} disalin ke clipboard`);
      window.setTimeout(() => setCopiedId(''), 2000);
    } catch {
      onNotify('error', 'Gagal menyalin ke clipboard');
    }
  }

  async function handleImportChatExportTxt(file: File | null) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseWhatsAppChatExportTxt(text);
      if (parsed.totalMessages === 0) {
        onNotify(
          'error',
          'Format ekspor chat tidak dikenali',
          'Pastikan mengunggah file .txt dari menu "Ekspor Chat Tanpa Media" di WhatsApp.'
        );
        return;
      }
      setChatExport(parsed);
      setChatExportFileName(file.name);
      onNotify(
        'success',
        `${parsed.totalMessages.toLocaleString('id-ID')} pesan dari ${parsed.uniqueSenders} pengirim dianalisis`,
        '100% diproses di browser tanpa mengunggah isi percakapan ke server.'
      );
    } catch (err) {
      onNotify('error', 'Gagal membaca file ekspor chat', err instanceof Error ? err.message : '');
    } finally {
      if (txtInputRef.current) txtInputRef.current.value = '';
    }
  }

  // Merge Group Participants with Activity (either imported .txt OR webhook counter)
  const activityRows = useMemo<GroupMemberActivityRow[]>(() => {
    if (!groupDetail) return [];

    if (chatExport) {
      // Cocokkan pengirim .txt dengan daftar peserta resmi grup
      const matchedKeys = new Set<string>();
      const rows: GroupMemberActivityRow[] = groupDetail.participants.map((p) => {
        const match = chatExport.senders.find(
          (s) =>
            (s.normalizedPhone && s.normalizedPhone === p.phone) ||
            (p.name && s.senderLabel.toLowerCase().includes(p.name.toLowerCase()))
        );
        if (match) {
          matchedKeys.add(match.normalizedPhone || match.senderLabel.toLowerCase());
        }
        const count = match ? match.messageCount : 0;
        return {
          rank: 0,
          name: p.name || (match ? match.senderLabel : ''),
          phone: p.phone,
          role: p.isSuperAdmin ? 'Super Admin' : p.isAdmin ? 'Admin' : 'Anggota',
          messageCount: count,
          status: count > 0 ? 'Aktif' : 'Pasif (0 Pesan)',
          lastActive: match ? match.lastDateLabel : '-',
          source: `Ekspor Chat (${chatExportFileName})`,
        };
      });

      // Tambahkan juga pengirim di .txt yang mungkin memakai nama tersimpan di HP (belum cocok nomor)
      for (const s of chatExport.senders) {
        const key = s.normalizedPhone || s.senderLabel.toLowerCase();
        if (matchedKeys.has(key)) continue;
        rows.push({
          rank: 0,
          name: s.senderLabel,
          phone: s.normalizedPhone || '-',
          role: 'Pengirim di Chat',
          messageCount: s.messageCount,
          status: 'Aktif',
          lastActive: s.lastDateLabel,
          source: `Ekspor Chat (${chatExportFileName})`,
        });
      }

      rows.sort((a, b) => b.messageCount - a.messageCount);
      return rows.map((r, i) => ({ ...r, rank: i + 1 }));
    }

    // Default: gunakan data penghitung otomatis webhook
    const webhookRows: GroupMemberActivityRow[] = groupDetail.participants
      .map((p) => ({
        rank: 0,
        name: p.name || '',
        phone: p.phone,
        role: p.isSuperAdmin ? 'Super Admin' : p.isAdmin ? 'Admin' : 'Anggota',
        messageCount: p.messageCount || 0,
        status: (p.messageCount || 0) > 0 ? ('Aktif' as const) : ('Pasif (0 Pesan)' as const),
        lastActive: p.lastActiveWita || '-',
        source: 'Pelacakan Webhook',
      }))
      .sort((a, b) => b.messageCount - a.messageCount);
    return webhookRows.map((r, i) => ({ ...r, rank: i + 1 }));
  }, [groupDetail, chatExport, chatExportFileName]);

  const filteredActivityRows = useMemo(() => {
    if (activityFilter === 'active') return activityRows.filter((r) => r.messageCount > 0);
    if (activityFilter === 'silent') return activityRows.filter((r) => r.messageCount === 0);
    return activityRows;
  }, [activityRows, activityFilter]);

  // --- Create Group Handlers ---
  function handleAddCreateManual() {
    const parsed = parsePhoneEntriesFromText(createText, 'Input Manual');
    if (parsed.length === 0) {
      onNotify('info', 'Tidak ada nomor valid ditemukan');
      return;
    }
    setCreateCandidates((prev) => deduplicateCandidates([...prev, ...parsed]));
    setCreateText('');
    onNotify('success', `${parsed.length} calon peserta ditambahkan`);
  }

  async function handleImportCreateExcel(file: File | null) {
    if (!file) return;
    try {
      const imported = await importPhoneEntriesFromExcel(file);
      setCreateCandidates((prev) => deduplicateCandidates([...prev, ...imported]));
      onNotify('success', `${imported.length} calon peserta diimpor dari ${file.name}`);
    } catch (err) {
      onNotify('error', 'Gagal mengimpor Excel', err instanceof Error ? err.message : '');
    } finally {
      if (createExcelInputRef.current) createExcelInputRef.current.value = '';
    }
  }

  async function handleExecuteSafeCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!connection.connected) {
      onNotify('info', 'Hubungkan portal di tab Pengaturan terlebih dahulu');
      return;
    }
    const cleanName = newGroupName.trim();
    if (!cleanName) {
      onNotify('info', 'Nama grup baru wajib diisi');
      return;
    }

    let list = createCandidates;
    if (createText.trim()) {
      const parsed = parsePhoneEntriesFromText(createText, 'Input Manual');
      if (parsed.length > 0) {
        list = deduplicateCandidates([...createCandidates, ...parsed]);
        setCreateCandidates(list);
        setCreateText('');
      }
    }

    if (list.length === 0) {
      onNotify('info', 'Tambahkan minimal 1 nomor peserta untuk membuat grup');
      return;
    }

    stopCreateRef.current = false;
    setCreatingGroup(true);
    setCreatedGroupJid('');
    const jobId = `grp-job-${Date.now()}`;
    const startedAt = new Date().toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    const upsertHistory = (patch: Partial<CreatedGroupHistoryItem>) => {
      setCreatedHistory((prev) => {
        const exists = prev.some((item) => item.id === jobId);
        const next = exists
          ? prev.map((item) => (item.id === jobId ? { ...item, ...patch } : item))
          : [
              {
                id: jobId,
                name: cleanName,
                jid: '',
                startedAt,
                status: 'running' as const,
                totalTargets: list.length,
                addedCount: 0,
                failedCount: 0,
                statusNote: 'Memulai proses pembuatan grup...',
                ...patch,
              },
              ...prev,
            ];
        saveCreatedGroupsHistory(next);
        return next;
      });
    };

    const updateBgStatus = (progressText: string) => {
      onBackgroundJobChange?.({ running: true, groupName: cleanName, progressText });
    };

    upsertHistory({
      status: 'running',
      totalTargets: list.length,
      statusNote: 'Menyiapkan daftar peserta...',
    });
    updateBgStatus(`Menyiapkan ${list.length} peserta...`);

    const logs: string[] = [];
    const pushLog = (msg: string) => {
      const ts = new Date().toLocaleTimeString('id-ID', { hour12: false });
      logs.push(`[${ts}] ${msg}`);
      setCreateLogs([...logs]);
    };

    let addedSoFar = 0;
    let failedSoFar = 0;

    try {
      let targetPhones = list.map((c) => c.normalizedPhone);

      // Langkah 1 (Opsional): Validasi nomor WA aktif terlebih dahulu agar aman & hemat.
      // Jika Wapisender mengembalikan HTTP 500/503 saat validasi, JANGAN batalkan pembuatan grup —
      // lewati validasi dan lanjut langsung ke pembuatan grup agar tidak mandek!
      if (preValidateActive) {
        pushLog(`Memvalidasi ${targetPhones.length} nomor WA aktif sebelum membuat grup...`);
        upsertHistory({ statusNote: `Memvalidasi ${targetPhones.length} nomor WA aktif...` });
        updateBgStatus(`Memvalidasi ${targetPhones.length} nomor WA aktif...`);
        const validPhones: string[] = [];
        let validationFailedWith5xx = false;
        for (let i = 0; i < targetPhones.length; i += 25) {
          if (stopCreateRef.current) break;
          const chunk = targetPhones.slice(i, i + 25);
          try {
            const vRes = await validateWapisenderNumbersBatch(
              connection.webAppUrl,
              connection.adminToken,
              chunk
            );
            for (const item of vRes.results) {
              if (item.valid) validPhones.push(item.phone.replace(/\D/g, ''));
            }
          } catch (valErr) {
            const vMsg = valErr instanceof Error ? valErr.message : String(valErr);
            if (/500|502|503|504|timeout|service returned error/i.test(vMsg)) {
              validationFailedWith5xx = true;
              pushLog(
                `Peringatan: Validasi nomor terkena gangguan sementara (${vMsg}). Melewati tahap validasi dan langsung melanjutkan pembuatan grup...`
              );
              break;
            }
            throw valErr;
          }
        }
        if (!validationFailedWith5xx) {
          const skipped = targetPhones.length - validPhones.length;
          pushLog(
            `Hasil validasi: ${validPhones.length} nomor aktif${skipped > 0 ? `, ${skipped} nomor tidak aktif dilewati` : ''}.`
          );
          targetPhones = validPhones;
          upsertHistory({ totalTargets: targetPhones.length });
          if (targetPhones.length === 0) {
            throw new Error('Tidak ada satu pun nomor WA aktif dari daftar peserta.');
          }
        }
      }

      if (stopCreateRef.current) {
        pushLog('Proses dihentikan oleh admin.');
        upsertHistory({ status: 'stopped', statusNote: 'Dihentikan sebelum grup dibuat.' });
        return;
      }

      // Langkah 2: Buat grup dengan batch peserta awal (dengan 1x retry otomatis bila HTTP 500/503)
      const initSize = Math.max(1, Math.min(20, initialCount || 5));
      const initialBatch = targetPhones.slice(0, initSize);
      const remaining = targetPhones.slice(initSize);

      pushLog(`Membuat grup "${cleanName}" dengan ${initialBatch.length} peserta awal...`);
      upsertHistory({ statusNote: `Membuat grup (${initialBatch.length} peserta awal)...` });
      updateBgStatus(`Membuat grup dengan ${initialBatch.length} peserta awal...`);
      let created: { jid: string; name: string; message: string };
      try {
        created = await createWapisenderGroup(
          connection.webAppUrl,
          connection.adminToken,
          cleanName,
          initialBatch
        );
      } catch (createErr1) {
        const cMsg = createErr1 instanceof Error ? createErr1.message : String(createErr1);
        if (/500|502|503|504|service returned error/i.test(cMsg) && !stopCreateRef.current) {
          pushLog(`Server Wapisender sementara sibuk (${cMsg}). Mencoba ulang otomatis dalam 4 detik...`);
          await sleepMs(4000);
          created = await createWapisenderGroup(
            connection.webAppUrl,
            connection.adminToken,
            cleanName,
            initialBatch
          );
        } else {
          throw createErr1;
        }
      }
      let newJid = created.jid;
      addedSoFar = initialBatch.length;
      setCreatedGroupJid(newJid);
      upsertHistory({
        jid: newJid,
        addedCount: addedSoFar,
        statusNote: remaining.length > 0
          ? `Grup dibuat (${addedSoFar}/${targetPhones.length} peserta), menyiapkan sisa peserta...`
          : `Grup selesai dibuat (${addedSoFar} peserta).`,
      });
      pushLog(
        `Grup "${cleanName}" berhasil diproses${newJid ? ` (ID: ${newJid})` : ''}. ${created.message}`
      );

      // Jika Wapisender mengantrekan pembuatan grup tanpa langsung memberi JID,
      // tunggu bertahap (maks 2x10 detik) lalu cari JID grup baru tersebut secara otomatis agar batch lanjutan bisa berjalan.
      if (remaining.length > 0 && !newJid && !stopCreateRef.current) {
        for (let pollAttempt = 1; pollAttempt <= 2 && !newJid && !stopCreateRef.current; pollAttempt++) {
          const pollMsg = `Menunggu 10 detik (percobaan ${pollAttempt}/2) untuk mengambil Group JID otomatis...`;
          pushLog(pollMsg);
          upsertHistory({ statusNote: pollMsg });
          updateBgStatus(pollMsg);
          await sleepMs(10000);
          if (stopCreateRef.current) break;
          const latestGroups = await handleFetchGroups(true);
          const matched = latestGroups.find(
            (g) => g.name.trim().toLowerCase() === cleanName.toLowerCase()
          );
          if (matched && matched.jid) {
            newJid = matched.jid;
            setCreatedGroupJid(newJid);
            upsertHistory({ jid: newJid });
            pushLog(`Group JID ditemukan otomatis: ${newJid}. Melanjutkan penambahan sisa peserta...`);
          }
        }
      }

      // Langkah 3: Tambahkan sisa peserta secara bertahap dengan jeda aman anti-ban
      if (remaining.length > 0 && newJid) {
        const safeBatch = Math.max(1, Math.min(15, batchAddSize || 5));
        const failedNumbers: string[] = [];
        for (let i = 0; i < remaining.length; i += safeBatch) {
          if (stopCreateRef.current) {
            pushLog('Penambahan peserta lanjutan dihentikan oleh admin.');
            break;
          }
          const waitMs = randomBetween(delayMinSec, delayMaxSec);
          const waitNote = `Jeda aman ${Math.round(waitMs / 1000)} dtk (${addedSoFar}/${targetPhones.length} peserta)...`;
          pushLog(
            `Jeda aman anti-ban ${Math.round(waitMs / 1000)} detik sebelum batch tambahan berikutnya...`
          );
          upsertHistory({ statusNote: waitNote });
          updateBgStatus(waitNote);
          await sleepMs(waitMs);
          if (stopCreateRef.current) break;

          const chunk = remaining.slice(i, i + safeBatch);
          const batchNo = Math.floor(i / safeBatch) + 1;
          pushLog(`Menambahkan batch #${batchNo} (${chunk.length} peserta)...`);
          updateBgStatus(`Menambahkan batch #${batchNo} (${addedSoFar}/${targetPhones.length})...`);
          try {
            await updateWapisenderGroupParticipants(
              connection.webAppUrl,
              connection.adminToken,
              newJid,
              'add',
              chunk
            );
            addedSoFar += chunk.length;
            upsertHistory({
              addedCount: addedSoFar,
              statusNote: `Batch #${batchNo} terkirim (${addedSoFar}/${targetPhones.length} peserta).`,
            });
            pushLog(`Batch #${batchNo} berhasil diantrekan (${chunk.length} peserta).`);
          } catch (batchErr) {
            failedSoFar += chunk.length;
            upsertHistory({ failedCount: failedSoFar });
            pushLog(
              `Batch #${batchNo} gagal: ${batchErr instanceof Error ? batchErr.message : String(batchErr)}`
            );
            failedNumbers.push(...chunk);
          }
        }

        // Langkah 4 (Opsional): Fallback kirim pesan undangan untuk nomor gagal
        if (
          inviteFallbackEnabled &&
          inviteLinkUrl.trim() &&
          failedNumbers.length > 0 &&
          !stopCreateRef.current
        ) {
          pushLog(
            `Mengirim pesan undangan cadangan ke ${failedNumbers.length} nomor yang gagal ditambahkan langsung...`
          );
          for (const phone of failedNumbers) {
            if (stopCreateRef.current) break;
            const text = inviteMessageTemplate
              .replace(/\{nama_grup\}/gi, cleanName)
              .replace(/\{link_grup\}/gi, inviteLinkUrl.trim());
            try {
              await sendWapisenderInviteMessage(
                connection.webAppUrl,
                connection.adminToken,
                phone,
                text
              );
              pushLog(`Undangan terkirim ke ${phone}.`);
            } catch {
              pushLog(`Gagal mengirim undangan ke ${phone}.`);
            }
            await sleepMs(randomBetween(4, 8));
          }
        }
      } else if (remaining.length > 0 && !newJid) {
        pushLog(
          'Catatan: Wapisender mengantrekan pembuatan grup tanpa mengembalikan Group JID langsung. Buka tab Daftar Grup beberapa detik lagi lalu tambahkan sisa peserta melalui menu Tambah Peserta.'
        );
      }

      if (stopCreateRef.current) {
        upsertHistory({
          status: 'stopped',
          addedCount: addedSoFar,
          failedCount: failedSoFar,
          statusNote: `Dihentikan oleh admin (${addedSoFar}/${targetPhones.length} peserta).`,
        });
      } else {
        upsertHistory({
          status: 'completed',
          jid: newJid,
          addedCount: addedSoFar,
          failedCount: failedSoFar,
          statusNote:
            remaining.length > 0 && !newJid
              ? `Grup diantrekan (${addedSoFar} peserta awal). Tambahkan sisa ${remaining.length} peserta via Daftar Grup.`
              : `Selesai (${addedSoFar}/${targetPhones.length} peserta${failedSoFar > 0 ? `, ${failedSoFar} gagal` : ''}).`,
        });
      }

      onNotify('success', `Pembuatan grup "${cleanName}" selesai diproses`);
      void handleFetchGroups(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pushLog(`ERROR: ${msg}`);
      upsertHistory({
        status: 'error',
        addedCount: addedSoFar,
        failedCount: failedSoFar,
        statusNote: msg,
      });
      onNotify('error', 'Pembuatan grup gagal', msg);
    } finally {
      setCreatingGroup(false);
      onBackgroundJobChange?.(null);
    }
  }

  const filteredGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) => g.name.toLowerCase().includes(q) || g.jid.toLowerCase().includes(q)
    );
  }, [groups, groupSearch]);

  const filteredParticipants = useMemo(() => {
    if (!groupDetail) return [];
    const q = participantSearch.trim().toLowerCase();
    if (!q) return groupDetail.participants;
    return groupDetail.participants.filter(
      (p) =>
        p.phone.includes(q) ||
        p.jid.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.role.includes(q)
    );
  }, [groupDetail, participantSearch]);

  const activeMembersCount = useMemo(
    () => activityRows.filter((r) => r.messageCount > 0).length,
    [activityRows]
  );
  const silentMembersCount = useMemo(
    () => activityRows.filter((r) => r.messageCount === 0).length,
    [activityRows]
  );

  return (
    <div className="space-y-6">
      {/* Header + Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Manajemen Grup WhatsApp
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Lihat seluruh daftar grup beserta ID &amp; peserta, buat grup baru secara aman
            anti-ban, serta analisis keaktifan anggota grup.
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-2xl bg-white/85 border border-slate-200/80 shadow-xs self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              viewMode === 'list'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Daftar Grup ({groups.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('create')}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              viewMode === 'create'
                ? 'bg-[#0071E3] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5" />
            Buat Grup Baru
          </button>
        </div>
      </div>

      {!connection.connected && (
        <div className="ios-surface rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-slate-700">
            Hubungkan portal ke Google Apps Script dan pastikan Device Key Wapisender sudah aktif
            di Pengaturan.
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

      {/* VIEW 1: DAFTAR GRUP & DETAIL PESERTA */}
      {viewMode === 'list' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Panel: Group Directory */}
          <section className="lg:col-span-5 ios-surface rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900">
                Daftar Grup Terhubung
              </h2>
              <button
                type="button"
                disabled={loadingGroups}
                onClick={() => handleFetchGroups(false)}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                {loadingGroups ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0071E3]" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-[#0071E3]" />
                )}
                {loadingGroups ? 'Memuat...' : 'Muat Grup'}
              </button>
            </div>

            {groupsError && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 space-y-2.5 text-xs text-amber-950">
                <p className="font-semibold">
                  {groupsDiagnosis?.title || 'Daftar grup belum bisa diambil live'}
                </p>
                {groupsFromCacheAt && (
                  <p className="text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-lg px-2.5 py-1.5">
                    Menampilkan {groups.length} grup dari cache ({groupsFromCacheAt}) agar Anda tetap bisa bekerja.
                  </p>
                )}
                {groupsDiagnosis ? (
                  <div className="space-y-1.5 text-[11px] leading-relaxed text-amber-900">
                    <p>
                      <strong>Penyebab:</strong> {groupsDiagnosis.cause}
                    </p>
                    <p className="whitespace-pre-line">
                      <strong>Solusi:</strong>{'\n'}
                      {groupsDiagnosis.solution}
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] leading-relaxed text-amber-800">{groupsError}</p>
                )}
                {deviceStatusLabel && (
                  <p className="text-[11px] font-mono bg-white/80 rounded-lg px-2.5 py-1.5 text-slate-700 border border-amber-200/80">
                    {deviceStatusLabel}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={reconnectingDevice}
                    onClick={handleReconnectWapisender}
                    className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-lg bg-[#0071E3] text-white text-[11px] font-semibold hover:bg-[#0062C4] disabled:opacity-50 cursor-pointer"
                  >
                    {reconnectingDevice ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3 h-3" />
                    )}
                    {reconnectingDevice ? 'Memulihkan...' : 'Pulihkan Koneksi (Reconnect)'}
                  </button>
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
                    Cek Status Device
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFetchGroups(false)}
                    className="inline-flex items-center gap-1 min-h-[32px] px-3 py-1 rounded-lg border border-amber-300 bg-white text-amber-900 text-[11px] font-semibold hover:bg-amber-100/60 cursor-pointer"
                  >
                    Coba Muat Ulang
                  </button>
                </div>
              </div>
            )}

            {/* Direct Group ID Lookup Fallback */}
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 space-y-2">
              <p className="text-[11px] font-semibold text-slate-700">
                Buka Grup Langsung via ID (@g.us)
              </p>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={manualGroupJid}
                  onChange={(e) => setManualGroupJid(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleOpenManualGroupJid();
                  }}
                  placeholder="120363412892674930@g.us"
                  className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-[11px] text-slate-900 placeholder:text-slate-400"
                />
                <button
                  type="button"
                  disabled={loadingDetail}
                  onClick={() => handleOpenManualGroupJid()}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  Buka
                </button>
              </div>
              {savedAdminGroupId && (
                <button
                  type="button"
                  onClick={() => handleOpenManualGroupJid(savedAdminGroupId)}
                  className="text-[11px] text-[#0071E3] hover:underline font-medium cursor-pointer"
                >
                  Pakai Grup Admin tersimpan ({savedAdminGroupName || savedAdminGroupId})
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                placeholder="Cari nama grup atau ID @g.us..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white/95 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              />
            </div>

            {loadingGroups && groups.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-[#0071E3]" />
                Mengambil daftar grup dari perangkat Wapisender...
              </div>
            ) : filteredGroups.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 space-y-2">
                <p>Belum ada grup ditampilkan.</p>
                {connection.connected && (
                  <button
                    type="button"
                    onClick={() => handleFetchGroups(false)}
                    className="text-[#0071E3] font-semibold hover:underline cursor-pointer"
                  >
                    Klik Muat Grup dari Wapisender
                  </button>
                )}
              </div>
            ) : (
              <div className="max-h-[580px] overflow-y-auto divide-y divide-slate-200/70 rounded-2xl border border-slate-200/80 bg-white/90">
                {filteredGroups.map((g) => {
                  const active = selectedJid === g.jid;
                  return (
                    <div
                      key={g.jid}
                      onClick={() => handleSelectGroup(g.jid)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') handleSelectGroup(g.jid);
                      }}
                      className={`p-3.5 transition-colors cursor-pointer ${
                        active ? 'bg-[#0071E3]/[0.07]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p
                            className={`text-xs sm:text-sm font-semibold truncate ${
                              active ? 'text-[#0071E3]' : 'text-slate-900'
                            }`}
                          >
                            {g.name}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">
                            {g.jid}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {g.participantsCount > 0 && (
                            <span className="text-[11px] font-mono text-slate-600 tabular-nums">
                              {g.participantsCount} org
                            </span>
                          )}
                          <button
                            type="button"
                            title="Salin ID Grup"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleCopyText(g.jid, g.jid, 'ID Grup');
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                          >
                            {copiedId === g.jid ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right Panel: Selected Group Detail, Participants, Join Requests & Activity */}
          <section className="lg:col-span-7 ios-surface rounded-3xl p-5 sm:p-7 space-y-5">
            {!selectedJid ? (
              <div className="py-16 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">
                  Pilih salah satu grup di sebelah kiri
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Anda akan melihat ID grup, seluruh nomor peserta &amp; status adminnya,
                  mengelola anggota, mengecek keaktifan nomor, hingga menganalisis anggota paling
                  aktif vs pasif.
                </p>
              </div>
            ) : loadingDetail ? (
              <div className="py-16 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                <Loader2 className="w-6 h-6 animate-spin text-[#0071E3]" />
                Memuat detail &amp; seluruh daftar peserta grup...
              </div>
            ) : !groupDetail ? (
              <div className="py-12 text-center text-xs text-rose-600">
                Gagal memuat detail grup. Pastikan perangkat Wapisender sedang terhubung (connected).
              </div>
            ) : (
              <>
                {/* Group Header Summary */}
                <div className="space-y-3 pb-4 border-b border-slate-200/75">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 break-words">
                        {groupDetail.name}
                      </h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <span className="font-mono text-[11px] bg-slate-100 px-2 py-0.5 rounded-lg break-all">
                          {groupDetail.jid}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyText(groupDetail.jid, 'detail-jid', 'ID Grup')}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0071E3] hover:underline cursor-pointer"
                        >
                          {copiedId === 'detail-jid' ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          Salin ID
                        </button>
                        <span className="text-slate-300">·</span>
                        <span className="font-semibold tabular-nums">
                          {groupDetail.participantsCount} Peserta
                        </span>
                      </div>
                      {groupDetail.topic && (
                        <p className="mt-2 text-xs text-slate-600 line-clamp-2">
                          {groupDetail.topic}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Quick Group Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => exportGroupParticipantsToExcel(groupDetail)}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Excel Peserta
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const mapped: PhoneCandidate[] = groupDetail.participants
                          .filter((p) => p.phone)
                          .map((p, idx) => ({
                            id: `gcheck-${Date.now()}-${idx}`,
                            name: p.name || '',
                            rawPhone: p.phone,
                            normalizedPhone: p.phone,
                            note: p.isSuperAdmin
                              ? 'Super Admin'
                              : p.isAdmin
                              ? 'Admin Grup'
                              : 'Anggota',
                            source: `Grup: ${groupDetail.name}`,
                          }));
                        onSendParticipantsToValidator(mapped);
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl border border-[#0071E3]/30 bg-[#0071E3]/[0.06] text-xs font-semibold text-[#0071E3] hover:bg-[#0071E3]/[0.12] cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Cek Keaktifan Nomor Peserta
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyText(
                          groupDetail.participants.map((p) => p.phone).join('\n'),
                          'all-phones',
                          `${groupDetail.participants.length} nomor peserta`
                        )
                      }
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {copiedId === 'all-phones' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      Salin Semua Nomor
                    </button>
                  </div>
                </div>

                {/* Inner Sub-Tabs */}
                <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100/90">
                  <button
                    type="button"
                    onClick={() => setDetailTab('participants')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      detailTab === 'participants'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Daftar Peserta ({groupDetail.participantsCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailTab('requests');
                      void handleLoadJoinRequests(groupDetail.jid);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      detailTab === 'requests'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Permintaan Gabung
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('activity')}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      detailTab === 'activity'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    Analisis Keaktifan
                  </button>
                </div>

                {/* Sub-Tab A: Participants */}
                {detailTab === 'participants' && (
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={participantSearch}
                          onChange={(e) => setParticipantSearch(e.target.value)}
                          placeholder="Cari nomor atau nama peserta..."
                          className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAddDrawer((v) => !v)}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        {showAddDrawer ? 'Tutup Form Tambah' : 'Tambah Peserta'}
                      </button>
                    </div>

                    {showAddDrawer && (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
                        <p className="text-xs font-semibold text-slate-900">
                          Tambahkan Peserta Baru (Otomatis Bertahap per {batchAddSize} Nomor · Jeda{' '}
                          {delayMinSec}–{delayMaxSec} dtk)
                        </p>
                        <textarea
                          rows={3}
                          value={addMembersText}
                          onChange={(e) => setAddMembersText(e.target.value)}
                          placeholder={'6281234567890\n085298765432'}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-xs text-slate-900"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-500">
                            {existingAddProgress || 'Hanya berfungsi bila nomor bot adalah Admin grup.'}
                          </span>
                          <button
                            type="button"
                            disabled={batchAddingExisting}
                            onClick={handleBatchAddToExistingGroup}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] disabled:opacity-50 cursor-pointer"
                          >
                            {batchAddingExisting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <UserPlus className="w-3.5 h-3.5" />
                            )}
                            {batchAddingExisting ? 'Menambahkan...' : 'Mulai Tambah Peserta'}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="overflow-x-auto max-h-[460px] overflow-y-auto border border-slate-200/75 rounded-2xl bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50/95 border-b border-slate-200/80 text-slate-500">
                          <tr>
                            <th className="py-2.5 pl-3.5 pr-2 font-semibold">#</th>
                            <th className="py-2.5 px-2 font-semibold">Nomor WA / Device</th>
                            <th className="py-2.5 px-2 font-semibold">Nama (Direktori / WA)</th>
                            <th className="py-2.5 px-2 font-semibold">Peran</th>
                            <th className="py-2.5 pl-2 pr-3.5 font-semibold text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60">
                          {filteredParticipants.map((p, idx) => (
                            <tr key={p.jid} className="hover:bg-slate-50/60">
                              <td className="py-2.5 pl-3.5 pr-2 font-mono text-slate-400 tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-2 font-mono text-slate-900 tabular-nums whitespace-nowrap">
                                {p.phone}
                              </td>
                              <td className="py-2.5 px-2 text-slate-700">
                                {p.name || <span className="text-slate-400">-</span>}
                              </td>
                              <td className="py-2.5 px-2 whitespace-nowrap">
                                {p.isSuperAdmin ? (
                                  <span className="font-semibold text-[#0071E3]">Super Admin</span>
                                ) : p.isAdmin ? (
                                  <span className="font-semibold text-emerald-700">Admin</span>
                                ) : (
                                  <span className="text-slate-500">Anggota</span>
                                )}
                              </td>
                              <td className="py-2.5 pl-2 pr-3.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  {!p.isSuperAdmin && (
                                    <>
                                      <button
                                        type="button"
                                        title={p.isAdmin ? 'Turunkan dari Admin' : 'Jadikan Admin'}
                                        disabled={Boolean(updatingMemberKey)}
                                        onClick={() =>
                                          handleParticipantAction(
                                            p.jid,
                                            p.isAdmin ? 'demote' : 'promote'
                                          )
                                        }
                                        className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                                      >
                                        {p.isAdmin ? 'Turunkan' : 'Admin'}
                                      </button>
                                      <button
                                        type="button"
                                        title="Keluarkan dari Grup"
                                        disabled={Boolean(updatingMemberKey)}
                                        onClick={() => handleParticipantAction(p.jid, 'remove')}
                                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                                      >
                                        <UserMinus className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Sub-Tab B: Join Requests */}
                {detailTab === 'requests' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-600">
                        Daftar calon peserta yang menunggu persetujuan admin grup.
                      </p>
                      <button
                        type="button"
                        disabled={loadingRequests}
                        onClick={() => handleLoadJoinRequests(groupDetail.jid)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#0071E3] hover:underline cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${loadingRequests ? 'animate-spin' : ''}`}
                        />
                        Segarkan
                      </button>
                    </div>
                    {loadingRequests ? (
                      <div className="py-8 text-center text-xs text-slate-500">
                        Memuat permintaan bergabung...
                      </div>
                    ) : joinRequests.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-500 rounded-2xl border border-slate-200/75 bg-slate-50/60">
                        Tidak ada permintaan bergabung yang tertunda.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200/70 rounded-2xl border border-slate-200 bg-white">
                        {joinRequests.map((req) => (
                          <div
                            key={req.jid}
                            className="p-3.5 flex items-center justify-between gap-3"
                          >
                            <div className="font-mono text-xs text-slate-900">{req.phone}</div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={processingReqJid === req.jid}
                                onClick={() => handleJoinRequestDecision(req.jid, 'approve')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                              >
                                Setujui
                              </button>
                              <button
                                type="button"
                                disabled={processingReqJid === req.jid}
                                onClick={() => handleJoinRequestDecision(req.jid, 'reject')}
                                className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                              >
                                Tolak
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Sub-Tab C: Group Activity Analyzer (Webhook + WhatsApp .txt Export) */}
                {detailTab === 'activity' && (
                  <div className="space-y-4">
                    <div className="rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-slate-900">
                          {chatExport
                            ? `Sumber Aktif: Ekspor Chat "${chatExportFileName}" (${chatExport.totalMessages.toLocaleString('id-ID')} pesan)`
                            : 'Sumber Aktif: Pelacakan Webhook Otomatis'}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          Unggah file <span className="font-mono">.txt</span> hasil{' '}
                          <strong>Ekspor Chat Tanpa Media</strong> dari HP untuk menganalisis
                          histori lama secara instan di browser (100% privat).
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <input
                          ref={txtInputRef}
                          type="file"
                          accept=".txt"
                          className="hidden"
                          onChange={(e) => handleImportChatExportTxt(e.target.files?.[0] || null)}
                        />
                        <button
                          type="button"
                          onClick={() => txtInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0071E3] text-white text-xs font-semibold hover:bg-[#0062C4] cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Impor Chat (.txt)
                        </button>
                        {chatExport && (
                          <button
                            type="button"
                            onClick={() => {
                              setChatExport(null);
                              setChatExportFileName('');
                            }}
                            className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            Reset
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Activity Summary Counters */}
                    <div className="grid grid-cols-3 gap-3">
                      <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5">
                        <p className="text-[11px] text-slate-500">Total Anggota</p>
                        <p className="font-display text-xl font-bold text-slate-900 tabular-nums">
                          {activityRows.length}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-3.5">
                        <p className="text-[11px] text-emerald-800">Aktif (≥ 1 Pesan)</p>
                        <p className="font-display text-xl font-bold text-emerald-700 tabular-nums">
                          {activeMembersCount}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-3.5">
                        <p className="text-[11px] text-amber-800">Pasif (0 Pesan)</p>
                        <p className="font-display text-xl font-bold text-amber-700 tabular-nums">
                          {silentMembersCount}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center p-1 rounded-xl bg-slate-100/90">
                        {(
                          [
                            { id: 'all', label: `Semua (${activityRows.length})` },
                            { id: 'active', label: `Teraktif (${activeMembersCount})` },
                            { id: 'silent', label: `Pasif 0 Pesan (${silentMembersCount})` },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setActivityFilter(f.id)}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold tabular-nums cursor-pointer ${
                              activityFilter === f.id
                                ? 'bg-white text-slate-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          exportGroupActivityToExcel(
                            groupDetail.name,
                            filteredActivityRows.length > 0 ? filteredActivityRows : activityRows
                          )
                        }
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download Excel Keaktifan
                      </button>
                    </div>

                    <div className="overflow-x-auto max-h-[400px] overflow-y-auto border border-slate-200/75 rounded-2xl bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50/95 border-b border-slate-200/80 text-slate-500">
                          <tr>
                            <th className="py-2.5 pl-3.5 pr-2 font-semibold">#</th>
                            <th className="py-2.5 px-2 font-semibold">Nama / Label</th>
                            <th className="py-2.5 px-2 font-semibold">Nomor WA</th>
                            <th className="py-2.5 px-2 font-semibold text-right">Pesan</th>
                            <th className="py-2.5 pl-2 pr-3.5 font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60">
                          {filteredActivityRows.map((r) => (
                            <tr key={`${r.rank}-${r.phone}-${r.name}`}>
                              <td className="py-2.5 pl-3.5 pr-2 font-mono text-slate-400 tabular-nums">
                                {r.rank}
                              </td>
                              <td className="py-2.5 px-2 font-medium text-slate-900">
                                {r.name || <span className="text-slate-400">-</span>}
                              </td>
                              <td className="py-2.5 px-2 font-mono text-slate-700 tabular-nums">
                                {r.phone}
                              </td>
                              <td className="py-2.5 px-2 font-mono font-bold text-slate-900 text-right tabular-nums">
                                {r.messageCount.toLocaleString('id-ID')}
                              </td>
                              <td className="py-2.5 pl-2 pr-3.5 whitespace-nowrap">
                                <span
                                  className={`font-semibold ${
                                    r.messageCount > 0 ? 'text-emerald-700' : 'text-amber-700'
                                  }`}
                                >
                                  {r.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* VIEW 2: BUAT GRUP WA BARU DENGAN PENGAMAN ANTI-BAN */}
      {viewMode === 'create' && (
        <form onSubmit={handleExecuteSafeCreateGroup} noValidate className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Group Name & Participants Input */}
            <section className="lg:col-span-7 ios-surface rounded-3xl p-6 sm:p-8 space-y-5">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Buat Grup WhatsApp Baru
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Mendukung penambahan kontak tersimpan maupun nomor belum tersimpan secara
                  bertahap agar akun tetap aman dari pembatasan WhatsApp.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nama Grup Baru
                </label>
                <input
                  type="text"
                  required
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="Contoh: Koordinasi Wilayah DUWD 2027"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white/95 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">
                    Daftar Calon Peserta (Manual atau Impor Excel)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={createExcelInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => handleImportCreateExcel(e.target.files?.[0] || null)}
                    />
                    <button
                      type="button"
                      onClick={() => downloadPhoneTemplateExcel('Template_Peserta_Grup_DUWD.xlsx')}
                      className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                    >
                      Template Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => createExcelInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                      Impor Excel
                    </button>
                  </div>
                </div>

                <textarea
                  rows={4}
                  value={createText}
                  onChange={(e) => setCreateText(e.target.value)}
                  placeholder={
                    'Tempel nomor peserta (08... / 628...) per baris atau "Nama, Nomor":\nUstadz Ahmad, 6281234567890\n085298765432'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white/95 font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30 focus:border-[#0071E3]"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0071E3] tabular-nums">
                    Calon peserta di daftar: {createCandidates.length} nomor
                  </span>
                  <div className="flex items-center gap-2">
                    {createCandidates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCreateCandidates([])}
                        className="text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                      >
                        Hapus Semua
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleAddCreateManual}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                    >
                      + Tambah ke Daftar
                    </button>
                  </div>
                </div>
              </div>

              {createCandidates.length > 0 && (
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-200/70 rounded-2xl border border-slate-200 bg-white">
                  {createCandidates.map((c, idx) => (
                    <div
                      key={c.id}
                      className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-slate-400 mr-2 tabular-nums">
                          {idx + 1}.
                        </span>
                        <span className="font-mono font-semibold text-slate-900">
                          {c.normalizedPhone}
                        </span>
                        {c.name && <span className="text-slate-600 ml-2">· {c.name}</span>}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setCreateCandidates((prev) => prev.filter((item) => item.id !== c.id))
                        }
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Right: Anti-Ban Safety Controls */}
            <section className="lg:col-span-5 ios-surface rounded-3xl p-6 sm:p-8 space-y-5">
              <div className="flex items-start gap-2.5">
                <Shield className="w-5 h-5 text-[#0071E3] mt-0.5 shrink-0" />
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Pengaman Anti-Ban (Dapat Diatur)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Menambahkan banyak nomor belum tersimpan sekaligus berisiko dibatasi WhatsApp.
                    Atur ritme aman di bawah ini.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Peserta Awal Buat Grup
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={initialCount}
                    onChange={(e) => setInitialCount(Number(e.target.value))}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Peserta per Batch Lanjutan
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={batchAddSize}
                    onChange={(e) => setBatchAddSize(Number(e.target.value))}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Jeda Min Antar Batch (Dtk)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={300}
                    value={delayMinSec}
                    onChange={(e) => setDelayMinSec(Number(e.target.value))}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">
                    Jeda Maks Antar Batch (Dtk)
                  </label>
                  <input
                    type="number"
                    min={3}
                    max={300}
                    value={delayMaxSec}
                    onChange={(e) => setDelayMaxSec(Number(e.target.value))}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-200/75">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={preValidateActive}
                    onChange={(e) => setPreValidateActive(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0071E3]"
                  />
                  <span className="text-xs text-slate-700 leading-relaxed">
                    <strong>Validasi nomor WA aktif dulu</strong> — otomatis lewati nomor mati agar
                    tidak memicu error massal saat membuat grup.
                  </span>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inviteFallbackEnabled}
                    onChange={(e) => setInviteFallbackEnabled(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0071E3]"
                  />
                  <span className="text-xs text-slate-700 leading-relaxed">
                    <strong>Fallback kirim pesan undangan</strong> bila batch gagal ditambahkan
                    karena pengaturan privasi peserta.
                  </span>
                </label>

                {inviteFallbackEnabled && (
                  <div className="space-y-2 pt-1 pl-6">
                    <input
                      type="text"
                      value={inviteLinkUrl}
                      onChange={(e) => setInviteLinkUrl(e.target.value)}
                      placeholder="https://chat.whatsapp.com/..."
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-mono text-xs"
                    />
                    <textarea
                      rows={2}
                      value={inviteMessageTemplate}
                      onChange={(e) => setInviteMessageTemplate(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-amber-50/80 border border-amber-200/70 px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-amber-900">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  Tip keamanan: untuk nomor yang belum tersimpan di kontak HP bot, disarankan
                  maksimal 3–5 peserta per batch dengan jeda acak 8–15 detik.
                </span>
              </div>

              <div className="pt-2">
                {creatingGroup ? (
                  <button
                    type="button"
                    onClick={() => {
                      stopCreateRef.current = true;
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 cursor-pointer"
                  >
                    <Square className="w-4 h-4" />
                    Hentikan Proses
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#0071E3] text-white text-sm font-semibold hover:bg-[#0062C4] cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    Mulai Buat Grup Sekarang
                  </button>
                )}
              </div>
            </section>
          </div>

          {/* Live Execution Log */}
          {createLogs.length > 0 && (
            <section className="ios-surface rounded-3xl p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Progres Pembuatan Grup {creatingGroup ? '(Berjalan — aman pindah tab)' : ''}
                </h3>
                {createdGroupJid && (
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('list');
                      void handleSelectGroup(createdGroupJid);
                    }}
                    className="text-xs font-semibold text-[#0071E3] hover:underline cursor-pointer"
                  >
                    Buka Detail Grup Baru ({createdGroupJid})
                  </button>
                )}
              </div>
              <div className="rounded-2xl bg-slate-950 text-slate-100 p-4 font-mono text-xs space-y-1 max-h-60 overflow-y-auto">
                {createLogs.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            </section>
          )}

          {/* Persistent Created Groups History (always visible during & after creation) */}
          {createdHistory.length > 0 && (
            <section className="ios-surface rounded-3xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Riwayat Grup yang Dibuat ({createdHistory.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tetap tampil dan terus berjalan di latar meskipun Anda berpindah ke tab lain.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const onlyRunning = createdHistory.filter((h) => h.status === 'running');
                    setCreatedHistory(onlyRunning);
                    saveCreatedGroupsHistory(onlyRunning);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-rose-700 cursor-pointer"
                >
                  Bersihkan Riwayat Selesai
                </button>
              </div>

              <div className="divide-y divide-slate-200/75 rounded-2xl border border-slate-200/80 bg-white/95 overflow-hidden">
                {createdHistory.map((item) => (
                  <div
                    key={item.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900 truncate">{item.name}</p>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                            item.status === 'running'
                              ? 'bg-[#0071E3]/10 text-[#0071E3]'
                              : item.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : item.status === 'stopped'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {item.status === 'running' && (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          )}
                          {item.status === 'running'
                            ? 'Berjalan'
                            : item.status === 'completed'
                            ? 'Selesai'
                            : item.status === 'stopped'
                            ? 'Dihentikan'
                            : 'Gagal'}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {item.startedAt}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{item.statusNote}</p>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 tabular-nums">
                        <span>
                          Peserta diproses:{' '}
                          <strong className="text-slate-800">
                            {item.addedCount}/{item.totalTargets}
                          </strong>
                        </span>
                        {item.failedCount > 0 && (
                          <span className="text-rose-700">Gagal: {item.failedCount}</span>
                        )}
                        {item.jid && (
                          <span className="font-mono text-slate-500 truncate">{item.jid}</span>
                        )}
                      </div>
                    </div>

                    {item.jid && (
                      <button
                        type="button"
                        onClick={() => {
                          setViewMode('list');
                          void handleSelectGroup(item.jid);
                        }}
                        className="inline-flex items-center justify-center min-h-[34px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap self-start sm:self-center cursor-pointer"
                      >
                        Lihat Peserta
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </form>
      )}
    </div>
  );
}
