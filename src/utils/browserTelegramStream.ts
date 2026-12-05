import './shims/globals';
import { TelegramClient, Api, Logger } from 'telegram';
import { Raw } from 'telegram/events/index.js';
import { LogLevel } from 'telegram/extensions/Logger.js';
import { StringSession } from 'telegram/sessions/index.js';
import bigInt from 'big-integer';
import { parseTelegramUrl } from './telegramParser';
import {
  inspectMediaHeaderBytes,
  hasCompleteMediaTrackHeaders,
  LocalHeaderProbeResult,
} from './mediaHeaderParser';

const SESSION_STORAGE_KEY = 'tg_browser_bot_session_v2';
const LEGACY_SESSION_STORAGE_KEY = 'tg_browser_bot_session_v1';
const CHANNEL_HASH_STORAGE_KEY = 'tg_known_channel_hashes_v1';
const USERNAME_ENTITY_STORAGE_KEY = 'tg_known_username_entities_v1';

interface BrowserTelegramConfig {
  apiId: number;
  apiHash: string;
  botToken: string;
}

function getBrowserTelegramConfig(): BrowserTelegramConfig {
  if (typeof window !== 'undefined') {
    try {
      const rawBridgeCfg = (window as any).AndroidStreamBridge?.getTelegramConfig?.();
      if (rawBridgeCfg) {
        const parsed = typeof rawBridgeCfg === 'string' ? JSON.parse(rawBridgeCfg) : rawBridgeCfg;
        const apiId = Number(parsed?.apiId) || 0;
        const apiHash = String(parsed?.apiHash || '').trim();
        const botToken = String(parsed?.botToken || '').trim();
        if (apiId && apiHash) {
          return { apiId, apiHash, botToken };
        }
      }
    } catch {}
    try {
      const apiId = Number(sessionStorage.getItem('tg_api_id')) || 0;
      const apiHash = String(sessionStorage.getItem('tg_api_hash') || '').trim();
      const botToken = String(sessionStorage.getItem('tg_bot_token') || '').trim();
      if (apiId && apiHash) {
        return { apiId, apiHash, botToken };
      }
    } catch {}
  }
  return { apiId: 0, apiHash: '', botToken: '' };
}

export function hasBrowserTelegramConfig(): boolean {
  const cfg = getBrowserTelegramConfig();
  return Boolean(cfg.apiId && cfg.apiHash && (cfg.botToken || getSavedBrowserSession()));
}

// Known channel access hashes (same registry used by backend)
const KNOWN_ACCESS_HASHES: Record<string, string> = {
  '2880915492': '-3195596845511190848',
};

const KNOWN_USERNAMES: Record<string, { channelId: string; accessHash: string }> = {
  '@naruto_shippuden_hindiidubb': {
    channelId: '4340768605',
    accessHash: '1132591071925895642',
  },
};

interface CachedBrowserMedia {
  document: Api.Document;
  fileSize: number;
  durationSec: number;
  width: number;
  height: number;
  fileName: string;
  rawMime: string;
  mimeType: string;
  headerProbe?: LocalHeaderProbeResult;
  cachedAt: number;
}

const mediaCache = new Map<string, CachedBrowserMedia>();
const inflightDocResolutions = new Map<string, Promise<CachedBrowserMedia>>();
const MEDIA_CACHE_TTL_MS = 45 * 60 * 1000;

let browserClient: TelegramClient | null = null;
let connectPromise: Promise<TelegramClient> | null = null;
let resettingPromise: Promise<TelegramClient> | null = null;
let clientEpoch = 0;
let keepaliveTimer: ReturnType<typeof setInterval> | null = null;
const attachedPushClients = new WeakSet<TelegramClient>();
const dcSenders = new Map<number, any>();
const dcSenderPromises = new Map<string, Promise<any>>();
const resolvedDcMap = new Map<string, number>();

function attachLiveTelegramUpdateHandler(client: TelegramClient | null) {
  if (!client || typeof window === 'undefined' || attachedPushClients.has(client)) return;
  attachedPushClients.add(client);
  try {
    client.addEventHandler(
      (update: any) => {
        try {
          if (!update) return;
          const isNewChannel = update instanceof Api.UpdateNewChannelMessage;
          const isEditChannel = update instanceof Api.UpdateEditChannelMessage;
          const isNewMsg = update instanceof Api.UpdateNewMessage;
          if (!isNewChannel && !isEditChannel && !isNewMsg) return;

          const msg = (update as any).message;
          const msgId = Number(msg?.id || 0);
          if (!msgId || msgId <= 0) return;

          const rawChannelId =
            msg?.peerId?.channelId?.toString?.() ||
            msg?.chatId?.toString?.()?.replace(/^-100/, '') ||
            '';
          if (!rawChannelId) return;
          const cleanChannelId = String(rawChannelId).replace(/^-100/, '').trim();
          if (!cleanChannelId) return;

          window.dispatchEvent(
            new CustomEvent('tg_channel_new_message', {
              detail: {
                channelId: cleanChannelId,
                msgId,
                edited: Boolean(isEditChannel),
              },
            })
          );
        } catch {}
      },
      new Raw({})
    );
  } catch {}
}

function isAuthSessionFatalError(err: any): boolean {
  const msg = String(err?.errorMessage || err?.message || err || '').toUpperCase();
  return (
    msg.includes('AUTH_KEY_DUPLICATED') ||
    msg.includes('AUTH_KEY_UNREGISTERED') ||
    msg.includes('AUTH_KEY_INVALID') ||
    msg.includes('SESSION_REVOKED') ||
    msg.includes('SESSION_EXPIRED')
  );
}

function isFileRefError(err: any): boolean {
  const msg = String(err?.errorMessage || err?.message || err || '').toUpperCase();
  return msg.includes('FILE_REFERENCE');
}

function ensureKeepaliveLoop() {
  if (keepaliveTimer) return;
  keepaliveTimer = setInterval(async () => {
    if (connectPromise || resettingPromise) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const c = browserClient;
    if (!c || (c as any)._destroyed) return;
    try {
      if (!c.connected) {
        await getBrowserTelegramClient().catch(() => {});
        return;
      }
      await Promise.race([
        c.invoke(new Api.Ping({ pingId: bigInt(Date.now()) })),
        new Promise((_, rej) => setTimeout(() => rej(new Error('PING_TIMEOUT')), 8000)),
      ]);
      // Refresh active DC senders via getSender so GramJS's 30s exportedSenderReleaseTimeout resets cleanly
      for (const [dcId, sender] of Array.from(dcSenders.entries())) {
        try {
          if (!sender || (typeof sender.isConnected === 'function' && !sender.isConnected())) {
            dcSenders.delete(dcId);
            continue;
          }
          const refreshed = await Promise.race([
            c.getSender(dcId as any),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
          ]);
          if (refreshed) {
            dcSenders.set(dcId, refreshed);
          }
        } catch {}
      }
    } catch (err: any) {
      if (c === browserClient && !connectPromise && !resettingPromise) {
        try {
          await resetBrowserTelegramClient({ clearSession: isAuthSessionFatalError(err) });
        } catch {}
      }
    }
  }, 20000);
}

function getSavedChannelHash(cleanId: string): string | null {
  if (!cleanId) return null;
  if (KNOWN_ACCESS_HASHES[cleanId]) return KNOWN_ACCESS_HASHES[cleanId];
  try {
    const raw = localStorage.getItem(CHANNEL_HASH_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed[cleanId] === 'string' && parsed[cleanId] !== '0') {
        return parsed[cleanId];
      }
    }
  } catch {}
  return null;
}

function saveChannelHash(cleanId: string, accessHash: string) {
  if (!cleanId || !accessHash || accessHash === '0') return;
  KNOWN_ACCESS_HASHES[cleanId] = accessHash;
  try {
    const raw = localStorage.getItem(CHANNEL_HASH_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    parsed[cleanId] = accessHash;
    localStorage.setItem(CHANNEL_HASH_STORAGE_KEY, JSON.stringify(parsed));
  } catch {}
}

function getSavedUsernamePeer(username: string): { channelId: string; accessHash: string } | null {
  const key = username.trim().toLowerCase();
  if (!key) return null;
  if (KNOWN_USERNAMES[key]) return KNOWN_USERNAMES[key];
  try {
    const raw = localStorage.getItem(USERNAME_ENTITY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const entry = parsed?.[key];
      if (entry && entry.channelId && entry.accessHash) {
        KNOWN_USERNAMES[key] = entry;
        return entry;
      }
    }
  } catch {}
  return null;
}

function saveUsernamePeer(username: string, channelId: string, accessHash: string) {
  const key = username.trim().toLowerCase();
  const cleanId = channelId.replace(/^-100/, '').trim();
  if (!key || !cleanId || !accessHash || accessHash === '0') return;
  const entry = { channelId: cleanId, accessHash };
  KNOWN_USERNAMES[key] = entry;
  saveChannelHash(cleanId, accessHash);
  try {
    const raw = localStorage.getItem(USERNAME_ENTITY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    parsed[key] = entry;
    localStorage.setItem(USERNAME_ENTITY_STORAGE_KEY, JSON.stringify(parsed));
  } catch {}
}

function getSavedBrowserSession(): string {
  try {
    const v2 = (localStorage.getItem(SESSION_STORAGE_KEY) || '').trim();
    if (v2) return v2;
    const v1 = (localStorage.getItem(LEGACY_SESSION_STORAGE_KEY) || '').trim();
    return v1;
  } catch {
    return '';
  }
}

function saveBrowserSession(sess: string) {
  try {
    if (sess && sess.length > 10) {
      localStorage.setItem(SESSION_STORAGE_KEY, sess);
      localStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
    }
  } catch {}
}

function clearSavedBrowserSession() {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
  } catch {}
}

async function destroyTelegramClientSafely(client: TelegramClient | null | undefined) {
  if (!client) return;
  const anyClient = client as any;
  try {
    anyClient._destroyed = true;
    anyClient._lastRequest = Date.now();
    anyClient._errorHandler = undefined;
    if (anyClient._sender) {
      anyClient._sender._userConnected = false;
    }
  } catch {}
  try {
    if (typeof anyClient.destroy === 'function') {
      await anyClient.destroy();
      return;
    }
  } catch {}
  try {
    await client.disconnect();
  } catch {}
}

function configureBrowserClientLifecycle(client: TelegramClient) {
  const anyClient = client as any;
  anyClient._errorHandler = async (err: any) => {
    if (anyClient._destroyed) return;
    // Stop GramJS's internal _updateLoop from throwing TIMEOUT / auto-reconnecting behind our back
    anyClient._destroyed = true;
    anyClient._lastRequest = Date.now();
    try {
      if (anyClient._sender) {
        anyClient._sender._userConnected = false;
      }
    } catch {}
    if (client === browserClient && !resettingPromise && !connectPromise) {
      const clearSession = isAuthSessionFatalError(err);
      setTimeout(() => {
        if (client === browserClient && !resettingPromise && !connectPromise) {
          resetBrowserTelegramClient({ clearSession }).catch(() => {});
        }
      }, 50);
    }
  };
}

export async function resetBrowserTelegramClient(opts?: { clearSession?: boolean }): Promise<TelegramClient> {
  if (resettingPromise) return resettingPromise;
  const clearSession = Boolean(opts?.clearSession);
  clientEpoch += 1;

  resettingPromise = (async () => {
    const inflightConnect = connectPromise;
    if (inflightConnect) {
      await Promise.race([
        inflightConnect.catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, 1500)),
      ]);
    }
    const prev = browserClient;
    browserClient = null;
    connectPromise = null;
    dcSenders.clear();
    dcSenderPromises.clear();
    if (clearSession) {
      clearSavedBrowserSession();
    }
    if (prev) {
      await destroyTelegramClientSafely(prev);
    }
    return await getBrowserTelegramClient(false);
  })().finally(() => {
    resettingPromise = null;
  });

  return resettingPromise;
}

const DC_WEB_DOMAINS: Record<number, string> = {
  1: 'pluto.web.telegram.org',
  2: 'venus.web.telegram.org',
  3: 'aurora.web.telegram.org',
  4: 'vesta.web.telegram.org',
  5: 'flora.web.telegram.org',
};

const BROWSER_TELEGRAM_DCS: Array<{ id: number; ip: string; port: number }> = [
  { id: 5, ip: 'flora.web.telegram.org', port: 443 },
  { id: 4, ip: 'vesta.web.telegram.org', port: 443 },
  { id: 2, ip: 'venus.web.telegram.org', port: 443 },
  { id: 1, ip: 'pluto.web.telegram.org', port: 443 },
  { id: 3, ip: 'aurora.web.telegram.org', port: 443 },
];

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  promise.catch(() => {});
  return Promise.race([
    promise.finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`TIMEOUT: ${label}`)), ms);
    }),
  ]);
}

function buildSanitizedSavedSession(rawSession: string): StringSession | null {
  if (!rawSession) return null;
  try {
    const sess = new StringSession(rawSession);
    const dcId = Number(sess.dcId || 5);
    const webDomain = DC_WEB_DOMAINS[dcId] || 'flora.web.telegram.org';
    const addr = String(sess.serverAddress || '').trim().toLowerCase();
    if (!addr.endsWith('.web.telegram.org') || Number(sess.port) !== 443) {
      sess.setDC(dcId, webDomain, 443);
    }
    return sess;
  } catch {
    return null;
  }
}

export async function getBrowserTelegramClient(forceReconnect = false): Promise<TelegramClient> {
  if (forceReconnect) {
    return resetBrowserTelegramClient({ clearSession: false });
  }
  if (resettingPromise) {
    return resettingPromise;
  }
  if (browserClient?.connected) {
    attachLiveTelegramUpdateHandler(browserClient);
    ensureKeepaliveLoop();
    return browserClient;
  }
  // Always coalesce concurrent callers BEFORE touching or connecting any socket
  if (connectPromise) {
    return connectPromise;
  }

  const myEpoch = clientEpoch;
  connectPromise = (async () => {
    // Discard any disconnected stale client completely (destroy sets _destroyed = true to stop _updateLoop)
    if (browserClient && !browserClient.connected) {
      const stale = browserClient;
      browserClient = null;
      dcSenders.clear();
      dcSenderPromises.clear();
      await destroyTelegramClientSafely(stale);
    }

    const tgConfig = getBrowserTelegramConfig();
    if (!tgConfig.apiId || !tgConfig.apiHash) {
      throw new Error('Browser Telegram credentials not configured');
    }

    const saved = getSavedBrowserSession();
    const savedSess = buildSanitizedSavedSession(saved);
    if (savedSess) {
      const client = new TelegramClient(savedSess, tgConfig.apiId, tgConfig.apiHash, {
        connectionRetries: 1,
        requestRetries: 3,
        retryDelay: 800,
        autoReconnect: false,
        useWSS: true,
        floodSleepThreshold: 60,
        maxConcurrentDownloads: 8,
        baseLogger: new Logger(LogLevel.NONE),
      });
      configureBrowserClientLifecycle(client);
      try {
        await withTimeout(client.connect(), 9000, 'saved session connect');
        if (myEpoch !== clientEpoch) {
          await destroyTelegramClientSafely(client);
          throw new Error('Telegram client reset superseded connection');
        }
        if (client.connected) {
          saveBrowserSession(client.session.save() as unknown as string);
          browserClient = client;
          attachLiveTelegramUpdateHandler(client);
          ensureKeepaliveLoop();
          return client;
        }
        await destroyTelegramClientSafely(client);
      } catch (err: any) {
        await destroyTelegramClientSafely(client);
        if (isAuthSessionFatalError(err)) {
          clearSavedBrowserSession();
        }
      }
    }

    if (!tgConfig.botToken) {
      throw new Error('Browser Telegram bot token not configured');
    }

    let lastErr: any = null;
    for (const dc of BROWSER_TELEGRAM_DCS) {
      if (myEpoch !== clientEpoch) {
        throw new Error('Telegram client reset superseded connection');
      }
      const sess = new StringSession('');
      sess.setDC(dc.id, dc.ip, dc.port);
      const freshClient = new TelegramClient(sess, tgConfig.apiId, tgConfig.apiHash, {
        connectionRetries: 1,
        requestRetries: 3,
        retryDelay: 600,
        autoReconnect: false,
        useWSS: true,
        floodSleepThreshold: 60,
        maxConcurrentDownloads: 8,
        baseLogger: new Logger(LogLevel.NONE),
      });
      configureBrowserClientLifecycle(freshClient);
      try {
        await withTimeout(
          freshClient.start({ botAuthToken: tgConfig.botToken }),
          10000,
          `fresh WSS start DC${dc.id}`
        );
        if (myEpoch !== clientEpoch) {
          await destroyTelegramClientSafely(freshClient);
          throw new Error('Telegram client reset superseded connection');
        }
        const exported = freshClient.session.save() as unknown as string;
        saveBrowserSession(exported);
        browserClient = freshClient;
        attachLiveTelegramUpdateHandler(freshClient);
        ensureKeepaliveLoop();
        return freshClient;
      } catch (dcErr: any) {
        lastErr = dcErr;
        await destroyTelegramClientSafely(freshClient);
      }
    }
    throw lastErr || new Error('Failed to start browser Telegram client');
  })()
    .catch((err) => {
      if (myEpoch === clientEpoch) {
        browserClient = null;
      }
      throw err;
    })
    .finally(() => {
      if (myEpoch === clientEpoch) {
        connectPromise = null;
      }
    });

  return connectPromise;
}

async function getBrowserDcSenderSafe(client: TelegramClient, dcId: number | undefined): Promise<any> {
  const numericDc = typeof dcId === 'number' && Number.isFinite(dcId) ? dcId : undefined;
  const key = numericDc !== undefined ? String(numericDc) : 'default';
  const existing = dcSenderPromises.get(key);
  if (existing) return existing;

  // Always borrow via client.getSender(numericDc) so GramJS's 30s _exportedSenderReleaseTimeouts resets
  // and disconnected senders are automatically re-established instead of returning a dead cached socket.
  const p = withTimeout(
    client.getSender(numericDc as any),
    12000,
    `getSender DC${numericDc ?? 'main'}`
  )
    .then((sender) => {
      if (numericDc !== undefined && sender) {
        dcSenders.set(numericDc, sender);
      }
      return sender;
    })
    .finally(() => {
      dcSenderPromises.delete(key);
    });
  dcSenderPromises.set(key, p);
  return p;
}

function isRecoverableClientError(err: any): boolean {
  const msg = String(err?.message || err?.errorMessage || err?.name || err || '').toUpperCase();
  return (
    msg.includes('AUTH_KEY_DUPLICATED') ||
    msg.includes('AUTH_KEY_UNREGISTERED') ||
    msg.includes('AUTH_KEY_INVALID') ||
    msg.includes('SESSION_REVOKED') ||
    msg.includes('SESSION_EXPIRED') ||
    msg.includes('INVALIDSTATEERROR') ||
    msg.includes('STILL IN CONNECTING') ||
    msg.includes('CONNECTING STATE') ||
    msg.includes('READYSTATE') ||
    msg.includes('WEBSOCKET') ||
    msg.includes('CONNECTION') ||
    msg.includes('NOT CONNECTED') ||
    msg.includes('TIMEOUT') ||
    msg.includes('TIMED OUT') ||
    msg.includes('ABORT') ||
    msg.includes('ECONNRESET') ||
    msg.includes('PING_TIMEOUT') ||
    msg.includes('SOCKET') ||
    msg.includes('CLOSED')
  );
}

async function resolveTelegramDocument(telegramUrl: string, allowRetry = true): Promise<CachedBrowserMedia> {
  const parsed = parseTelegramUrl(telegramUrl);
  if (!parsed.isValid || parsed.isInviteLink || !parsed.messageId) {
    throw new Error('Invalid Telegram post URL');
  }

  const cacheKey = `${parsed.chatId}:${parsed.messageId}`;
  const existing = mediaCache.get(cacheKey);
  if (existing && Date.now() - existing.cachedAt < MEDIA_CACHE_TTL_MS) {
    return existing;
  }

  if (allowRetry) {
    const inflight = inflightDocResolutions.get(cacheKey);
    if (inflight) return inflight;
  }

  const resolvePromise = (async (): Promise<CachedBrowserMedia> => {
    let client: TelegramClient;
    try {
      client = await getBrowserTelegramClient();
    } catch (connErr: any) {
      if (allowRetry && isRecoverableClientError(connErr)) {
        await resetBrowserTelegramClient({ clearSession: isAuthSessionFatalError(connErr) });
        return resolveTelegramDocument(telegramUrl, false);
      }
      throw connErr;
    }
    const messageId = parseInt(parsed.messageId!, 10);
    const rawToken = parsed.rawChannelId ? parsed.rawChannelId.replace(/^-100/, '').trim() : '';
    const cleanId = /^\d+$/.test(rawToken) ? rawToken : '';
    const cachedHash = cleanId ? getSavedChannelHash(cleanId) : null;

    const candidates: any[] = [];
    if (cleanId && cachedHash) {
      candidates.push(
        new Api.InputPeerChannel({
          channelId: bigInt(cleanId),
          accessHash: bigInt(cachedHash),
        })
      );
      candidates.push(
        new Api.InputChannel({
          channelId: bigInt(cleanId),
          accessHash: bigInt(cachedHash),
        })
      );
    }
    if (parsed.chatId && parsed.chatId.startsWith('@')) {
      const savedUsernamePeer = getSavedUsernamePeer(parsed.chatId);
      if (savedUsernamePeer) {
        candidates.push(
          new Api.InputPeerChannel({
            channelId: bigInt(savedUsernamePeer.channelId),
            accessHash: bigInt(savedUsernamePeer.accessHash),
          })
        );
      } else {
        try {
          const ent: any = await client.getEntity(parsed.chatId);
          if (ent) {
            if (ent.accessHash && ent.id) {
              saveUsernamePeer(parsed.chatId, ent.id.toString(), ent.accessHash.toString());
            }
            candidates.push(ent);
          }
        } catch {}
      }
    }
    if (cleanId && !cachedHash) {
      try {
        const ent: any = await client.getEntity(`-100${cleanId}`);
        if (ent && ent.accessHash) {
          saveChannelHash(cleanId, ent.accessHash.toString());
          candidates.unshift(
            new Api.InputPeerChannel({
              channelId: bigInt(cleanId),
              accessHash: bigInt(ent.accessHash.toString()),
            })
          );
        }
      } catch {}
    }
    if (parsed.chatId) candidates.push(parsed.chatId);
    if (cleanId) {
      candidates.push(bigInt(cleanId));
      const prefixed = `-100${cleanId}`;
      if (!candidates.includes(prefixed)) candidates.push(prefixed);
      if (!candidates.includes(cleanId)) candidates.push(cleanId);
    }

    let foundMsg: any = null;
    let lastErr: any = null;
    let sawValidPeerEmptyResponse = false;
    for (const peer of candidates) {
      if (foundMsg || sawValidPeerEmptyResponse) break;
      try {
        const msgs = await client.getMessages(peer, { ids: [messageId] });
        if (msgs && msgs.length > 0 && msgs[0]) {
          foundMsg = msgs[0];
          break;
        }
        // Valid peer returned [undefined] / empty for this specific ID -> post is deleted/missing
        if (Array.isArray(msgs)) {
          sawValidPeerEmptyResponse = true;
        }
      } catch (e: any) {
        lastErr = e;
        if (allowRetry && isRecoverableClientError(e)) {
          await resetBrowserTelegramClient({ clearSession: isAuthSessionFatalError(e) });
          return resolveTelegramDocument(telegramUrl, false);
        }
      }
    }

    if (!foundMsg || !foundMsg.media) {
      throw new Error(
        sawValidPeerEmptyResponse
          ? `Telegram message #${messageId} not found or removed`
          : lastErr?.message || `Telegram message #${messageId} not found`
      );
    }

    let document: Api.Document | null = null;
    if (foundMsg.media instanceof Api.MessageMediaDocument && foundMsg.media.document instanceof Api.Document) {
      document = foundMsg.media.document;
    } else if (
      foundMsg.media instanceof Api.MessageMediaWebPage &&
      (foundMsg.media as any).webpage?.document instanceof Api.Document
    ) {
      document = (foundMsg.media as any).webpage.document;
    }

    if (!document) {
      throw new Error(`No playable video document in post #${messageId}`);
    }

    const fileSize = Number(document.size);
    let durationSec = 0;
    let width = 0;
    let height = 0;
    const videoAttr = document.attributes.find((a) => a instanceof Api.DocumentAttributeVideo);
    if (videoAttr) {
      const v = videoAttr as Api.DocumentAttributeVideo;
      durationSec = v.duration || 0;
      width = v.w || 0;
      height = v.h || 0;
    }

    let fileName = '';
    const fnAttr = document.attributes.find(
      (a) => (a as any).className === 'DocumentAttributeFilename' || a instanceof Api.DocumentAttributeFilename
    );
    if (fnAttr && (fnAttr as Api.DocumentAttributeFilename).fileName) {
      fileName = (fnAttr as Api.DocumentAttributeFilename).fileName;
    }

    const rawMime = (document.mimeType || '').toLowerCase();
    const lowerName = fileName.toLowerCase();
    const isMkv = lowerName.endsWith('.mkv') || rawMime.includes('matroska') || rawMime.includes('mkv');
    const isWebm = lowerName.endsWith('.webm') || rawMime.includes('webm');
    const isAvi = lowerName.endsWith('.avi') || rawMime.includes('x-msvideo');
    const mimeType = isMkv
      ? 'video/x-matroska'
      : isWebm
        ? 'video/webm'
        : isAvi
          ? 'video/x-msvideo'
          : 'video/mp4';

    const entry: CachedBrowserMedia = {
      document,
      fileSize,
      durationSec,
      width,
      height,
      fileName,
      rawMime,
      mimeType,
      cachedAt: Date.now(),
    };
    mediaCache.set(cacheKey, entry);
    return entry;
  })();

  if (allowRetry) {
    inflightDocResolutions.set(cacheKey, resolvePromise);
    resolvePromise.finally(() => {
      inflightDocResolutions.delete(cacheKey);
    });
  }
  return resolvePromise;
}

export async function testDownloadChunk(
  telegramUrl: string,
  offset = 0,
  length = 65536
): Promise<{ fileSize: number; durationSec: number; mimeType: string; bytes: Uint8Array }> {
  const entry = await resolveTelegramDocument(telegramUrl);
  const client = await getBrowserTelegramClient();
  const alignedStart = Math.floor(offset / 4096) * 4096;
  let skip = offset - alignedStart;
  const loc = new Api.InputDocumentFileLocation({
    id: entry.document.id,
    accessHash: entry.document.accessHash,
    fileReference: entry.document.fileReference,
    thumbSize: '',
  });

  const collected: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of client.iterDownload({
    file: loc,
    offset: bigInt(alignedStart) as any,
    requestSize: 65536,
  })) {
    let data = new Uint8Array(chunk);
    if (skip > 0) {
      if (data.length <= skip) {
        skip -= data.length;
        continue;
      }
      data = data.slice(skip);
      skip = 0;
    }
    const need = length - total;
    if (data.length > need) data = data.slice(0, need);
    collected.push(data);
    total += data.length;
    if (total >= length) break;
  }

  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of collected) {
    out.set(c, pos);
    pos += c.length;
  }

  return {
    fileSize: entry.fileSize,
    durationSec: entry.durationSec,
    mimeType: entry.mimeType,
    bytes: out,
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x4000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK))));
  }
  return btoa(parts.join(''));
}

let bridgeInstalled = false;

export function installAndroidStreamBridge(localBaseUrl: string) {
  if (bridgeInstalled || typeof window === 'undefined' || !localBaseUrl) return;
  bridgeInstalled = true;

  const base = localBaseUrl.replace(/\/+$/, '');
  const abortedReqs = new Set<string>();
  const activeReqIds = new Set<string>();
  const localBlockCache = ((window as any).__tgBlockCache ||= new Map<string, Uint8Array>());
  const nativeBridge = () => (window as any).AndroidStreamBridge;

  const postBridge = async (path: string, body: BodyInit, contentType: string, timeoutMs = 4000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': contentType },
        body,
        signal: controller.signal,
      });
      return res.status;
    } catch {
      return 0;
    } finally {
      clearTimeout(timer);
    }
  };

  let loopbackTransport: 'pending' | 'http' | 'jni' = 'pending';
  let loopbackProbePromise: Promise<'http' | 'jni'> | null = null;

  const resolveLoopbackTransport = async (): Promise<'http' | 'jni'> => {
    if (loopbackTransport !== 'pending') return loopbackTransport;
    if (loopbackProbePromise) return loopbackProbePromise;
    loopbackProbePromise = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      try {
        const res = await fetch(`${base}/api/health`, { method: 'GET', cache: 'no-store', signal: controller.signal });
        loopbackTransport = res.ok ? 'http' : 'jni';
      } catch {
        loopbackTransport = 'jni';
      } finally {
        clearTimeout(timer);
      }
      return loopbackTransport;
    })();
    return loopbackProbePromise;
  };

  const sendMeta = async (reqId: string, payload: Record<string, any>) => {
    const json = JSON.stringify(payload);
    const nb = nativeBridge();
    if (nb && typeof nb.postMeta === 'function') {
      try {
        nb.postMeta(reqId, json);
        return;
      } catch {}
    }
    await postBridge(`/__bridge/meta?id=${encodeURIComponent(reqId)}`, json, 'application/json', 4000);
  };

  const sendEnd = async (reqId: string, error?: string) => {
    const nb = nativeBridge();
    if (nb && typeof nb.postEnd === 'function') {
      try {
        nb.postEnd(reqId, error || '');
        return;
      } catch {}
    }
    const qs = error
      ? `/__bridge/end?id=${encodeURIComponent(reqId)}&error=${encodeURIComponent(error)}`
      : `/__bridge/end?id=${encodeURIComponent(reqId)}`;
    await postBridge(qs, '', 'text/plain', 4000);
  };

  // Probe once whether raw HTTP loopback works (avoids ever duplicating a slow/backpressured 512KB chunk via JNI fallback)
  const sendChunk = async (reqId: string, data: Uint8Array): Promise<number> => {
    const postViaJni = (): number => {
      const nb = nativeBridge();
      if (nb && typeof nb.postChunkBase64 === 'function') {
        try {
          const code = Number(nb.postChunkBase64(reqId, uint8ToBase64(data)));
          return Number.isFinite(code) && code > 0 ? code : 200;
        } catch {}
      }
      return 0;
    };

    const transport = await resolveLoopbackTransport();
    if (transport === 'jni') {
      return postViaJni();
    }

    const copyForFetch = data.buffer.byteLength === data.byteLength && data.byteOffset === 0
      ? data
      : data.slice();
    const status = await postBridge(
      `/__bridge/chunk?id=${encodeURIComponent(reqId)}`,
      copyForFetch as unknown as BodyInit,
      'application/octet-stream',
      35000
    );
    return status;
  };

  const BLOCK = 512 * 1024;
  const inflightBlocks = new Map<string, Promise<Uint8Array>>();
  const inflightStreamInfoMap = new Map<string, Promise<Record<string, any>>>();

  const fetchOneBlockRaw = async (
    clientRef: { current: TelegramClient },
    doc: Api.Document,
    blockIdx: number,
    isAborted?: () => boolean
  ): Promise<Uint8Array> => {
    const docIdStr = doc.id.toString();
    const fileLocation = new Api.InputDocumentFileLocation({
      id: doc.id,
      accessHash: doc.accessHash,
      fileReference: doc.fileReference,
      thumbSize: '',
    });
    const request = new Api.upload.GetFile({
      location: fileLocation,
      offset: bigInt(blockIdx * BLOCK) as any,
      limit: BLOCK,
    });

    if (!clientRef.current?.connected) {
      clientRef.current = await getBrowserTelegramClient();
    }

    let dcId: number | undefined = resolvedDcMap.get(docIdStr) ?? (doc as any).dcId;
    let lastErr: any = null;
    let authResetDone = false;

    for (let attempt = 1; attempt <= 6; attempt++) {
      if (isAborted?.()) {
        throw new Error('ABORTED');
      }
      let timerId: ReturnType<typeof setTimeout> | undefined;
      try {
        if (!clientRef.current?.connected) {
          clientRef.current = await getBrowserTelegramClient();
        }
        const sender = await getBrowserDcSenderSafe(clientRef.current, dcId);
        if (isAborted?.()) {
          throw new Error('ABORTED');
        }
        const invokePromise = clientRef.current.invokeWithSender(request, sender);
        const timeoutPromise = new Promise<never>((_, reject) => {
          timerId = setTimeout(() => reject(new Error('TIMEOUT: Telegram GetFile timed out')), 14000);
        });
        const result: any = await Promise.race([invokePromise, timeoutPromise]);
        if (result instanceof Api.upload.FileCdnRedirect) {
          throw new Error('CDN redirect not supported for GetFile');
        }
        if (dcId !== undefined) {
          resolvedDcMap.set(docIdStr, dcId);
        }
        const bytes = result?.bytes ? new Uint8Array(result.bytes) : new Uint8Array(0);
        if (bytes.length > 0) {
          if (localBlockCache.size >= 96) {
            const oldest = localBlockCache.keys().next().value;
            if (oldest !== undefined) localBlockCache.delete(oldest);
          }
          localBlockCache.set(`${docIdStr}:${blockIdx}`, bytes);
        }
        return bytes;
      } catch (err: any) {
        if (isAborted?.()) {
          throw new Error('ABORTED');
        }
        lastErr = err;
        const msg = String(err?.errorMessage || err?.message || '');
        if (isFileRefError(err)) {
          throw err;
        }
        if (isAuthSessionFatalError(err) && !authResetDone) {
          authResetDone = true;
          clientRef.current = await resetBrowserTelegramClient({ clearSession: true });
          continue;
        }
        if (err?.newDc) {
          dcId = Number(err.newDc);
          resolvedDcMap.set(docIdStr, dcId);
          continue;
        }
        const migrateMatch = msg.match(/FILE_MIGRATE_(\d+)/i);
        if (migrateMatch) {
          dcId = Number(migrateMatch[1]);
          resolvedDcMap.set(docIdStr, dcId);
          continue;
        }
        const floodMatch = msg.match(/FLOOD_WAIT_(\d+)/i);
        if (floodMatch && Number(floodMatch[1]) <= 12 && attempt < 6) {
          await new Promise((r) => setTimeout(r, (Number(floodMatch[1]) + 1) * 1000));
          continue;
        }
        if (attempt < 6) {
          await new Promise((r) => setTimeout(r, Math.min(2000, 350 * attempt)));
          if (isAborted?.()) {
            throw new Error('ABORTED');
          }
          try {
            if (dcId !== undefined) {
              const s = dcSenders.get(dcId);
              if (s && typeof s.isConnected === 'function' && !s.isConnected()) {
                dcSenders.delete(dcId);
              }
            }
            if (!clientRef.current?.connected) {
              if (attempt >= 4) {
                clientRef.current = await resetBrowserTelegramClient({ clearSession: false });
              } else {
                clientRef.current = await getBrowserTelegramClient();
              }
            }
          } catch {}
        }
      } finally {
        if (timerId !== undefined) clearTimeout(timerId);
      }
    }
    throw lastErr || new Error('Failed to fetch Telegram block');
  };

  const fetchOneBlockWithRetry = (
    clientRef: { current: TelegramClient },
    doc: Api.Document,
    blockIdx: number,
    isAborted?: () => boolean
  ): Promise<Uint8Array> => {
    const cacheKey = `${doc.id.toString()}:${blockIdx}`;
    const cached = localBlockCache.get(cacheKey);
    if (cached) {
      localBlockCache.delete(cacheKey);
      localBlockCache.set(cacheKey, cached);
      return Promise.resolve(cached);
    }
    const existing = inflightBlocks.get(cacheKey);
    if (existing) return existing;

    const p = fetchOneBlockRaw(clientRef, doc, blockIdx, isAborted).finally(() => {
      inflightBlocks.delete(cacheKey);
    });
    inflightBlocks.set(cacheKey, p);
    return p;
  };

  const computeStreamInfo = async (telegramUrl: string): Promise<Record<string, any>> => {
    const cleanUrl = String(telegramUrl || '').trim();
    const existing = inflightStreamInfoMap.get(cleanUrl);
    if (existing) return existing;

    const promise = (async (): Promise<Record<string, any>> => {
      const meta = await resolveTelegramDocument(cleanUrl);
      if (!meta.headerProbe) {
        try {
          const client = await getBrowserTelegramClient();
          const clientRef = { current: client };
          const concatChunks = (parts: Uint8Array[]): Uint8Array => {
            const total = parts.reduce((acc, p) => acc + p.length, 0);
            const merged = new Uint8Array(total);
            let offset = 0;
            for (const part of parts) {
              merged.set(part, offset);
              offset += part.length;
            }
            return merged;
          };

          const block0 = await fetchOneBlockWithRetry(clientRef, meta.document, 0);
          let headerBytes = block0;

          if (block0.length >= 12 && !hasCompleteMediaTrackHeaders(block0)) {
            const isEbml =
              block0[0] === 0x1a &&
              block0[1] === 0x45 &&
              block0[2] === 0xdf &&
              block0[3] === 0xa3;
            const isFtyp =
              block0[4] === 0x66 &&
              block0[5] === 0x74 &&
              block0[6] === 0x79 &&
              block0[7] === 0x70;

            if (isEbml) {
              const parts: Uint8Array[] = [block0];
              const maxHeaderBlock = Math.min(7, Math.floor(Math.max(0, meta.fileSize - 1) / BLOCK));
              for (let idx = 1; idx <= maxHeaderBlock; idx++) {
                const nextBlk = await fetchOneBlockWithRetry(clientRef, meta.document, idx);
                if (!nextBlk || nextBlk.length === 0) break;
                parts.push(nextBlk);
                headerBytes = concatChunks(parts);
                if (hasCompleteMediaTrackHeaders(headerBytes)) break;
              }
            } else if (isFtyp && meta.fileSize > BLOCK) {
              const lastIdx = Math.floor(Math.max(0, meta.fileSize - 1) / BLOCK);
              const tailStart = Math.max(1, lastIdx - 2);
              const parts: Uint8Array[] = [block0];
              for (let idx = tailStart; idx <= lastIdx; idx++) {
                const tailBlk = await fetchOneBlockWithRetry(clientRef, meta.document, idx);
                if (tailBlk && tailBlk.length > 0) {
                  parts.push(tailBlk);
                }
              }
              headerBytes = concatChunks(parts);
            }
          }

          meta.headerProbe = inspectMediaHeaderBytes(
            headerBytes,
            meta.fileName,
            meta.rawMime,
            meta.durationSec,
            meta.width,
            meta.height
          );
          if (meta.headerProbe.durationSec > 0 && meta.durationSec <= 0) {
            meta.durationSec = meta.headerProbe.durationSec;
          }
        } catch {
          meta.headerProbe = inspectMediaHeaderBytes(
            new Uint8Array(0),
            meta.fileName,
            meta.rawMime,
            meta.durationSec,
            meta.width,
            meta.height
          );
        }
      }
      const p = meta.headerProbe;
      return {
        ok: true,
        status: 'ok',
        isTelegram: true,
        fileName: meta.fileName,
        fileSize: meta.fileSize,
        durationSec: p.durationSec || meta.durationSec || 0,
        container: p.container,
        videoCodec: p.videoCodec,
        is10Bit: p.is10Bit,
        isHi10P: Boolean(p.isHi10P),
        width: p.width || meta.width,
        height: p.height || meta.height,
        audioCodec: p.audioCodec,
        hasUnsupportedAudio: p.hasUnsupportedAudio,
        probedByFfprobe: false,
        mimeType: meta.mimeType,
      };
    })().finally(() => {
      inflightStreamInfoMap.delete(cleanUrl);
    });

    inflightStreamInfoMap.set(cleanUrl, promise);
    return promise;
  };

  (window as any).__tgStreamBridge = {
    abort(reqId: string) {
      abortedReqs.add(reqId);
    },

    abortAll() {
      for (const id of activeReqIds) {
        abortedReqs.add(id);
      }
    },

    getCachedMeta(telegramUrl: string) {
      const parsed = parseTelegramUrl(telegramUrl);
      if (!parsed.isValid || !parsed.messageId) return null;
      const entry = mediaCache.get(`${parsed.chatId}:${parsed.messageId}`);
      if (!entry) return null;
      return {
        fileSize: entry.fileSize,
        durationSec: entry.headerProbe?.durationSec || entry.durationSec,
        mimeType: entry.mimeType,
        headerProbe: entry.headerProbe,
      };
    },

    async getStreamInfoDirect(telegramUrl: string) {
      if (!hasBrowserTelegramConfig()) {
        return {
          ok: false,
          status: 'error',
          missingCredentials: true,
          notFound: false,
          error: 'Telegram direct credentials not configured on device',
        };
      }
      try {
        return await computeStreamInfo(telegramUrl);
      } catch (err: any) {
        const msg = err?.message || 'Failed to inspect local Telegram stream';
        const missingCredentials = /credentials not configured/i.test(msg);
        const notFound = !missingCredentials && /not found|no playable video|invalid telegram/i.test(msg);
        return {
          ok: false,
          status: 'error',
          missingCredentials,
          notFound,
          error: msg,
        };
      }
    },

    resolveMeta(reqId: string, telegramUrl: string): boolean {
      if (!hasBrowserTelegramConfig()) {
        void sendMeta(reqId, {
          ok: false,
          missingCredentials: true,
          notFound: false,
          error: 'Telegram direct credentials not configured on device',
        });
        return true;
      }
      (async () => {
        try {
          const meta = await resolveTelegramDocument(telegramUrl);
          await sendMeta(reqId, {
            ok: true,
            fileSize: meta.fileSize,
            durationSec: meta.headerProbe?.durationSec || meta.durationSec,
            mimeType: meta.mimeType,
            fileName: meta.fileName,
            width: meta.width,
            height: meta.height,
          });
        } catch (err: any) {
          const msg = err?.message || 'Failed to resolve Telegram video';
          const missingCredentials = /credentials not configured/i.test(msg);
          await sendMeta(reqId, {
            ok: false,
            missingCredentials,
            notFound: !missingCredentials && /not found|no playable video|invalid telegram/i.test(msg),
            error: msg,
          });
        }
      })();
      return true;
    },

    resolveStreamInfo(reqId: string, telegramUrl: string): boolean {
      if (!hasBrowserTelegramConfig()) {
        void sendMeta(reqId, {
          ok: false,
          missingCredentials: true,
          notFound: false,
          error: 'Telegram direct credentials not configured on device',
        });
        return true;
      }
      (async () => {
        try {
          const payload = await computeStreamInfo(telegramUrl);
          await sendMeta(reqId, payload);
        } catch (err: any) {
          const msg = err?.message || 'Failed to inspect local Telegram stream';
          const missingCredentials = /credentials not configured/i.test(msg);
          await sendMeta(reqId, {
            ok: false,
            missingCredentials,
            notFound: !missingCredentials && /not found|no playable video|invalid telegram/i.test(msg),
            error: msg,
          });
        }
      })();
      return true;
    },

    async pumpRange(reqId: string, telegramUrl: string, startByte: number, endByte: number) {
      const INITIAL_CONCURRENCY = 2;
      const STEADY_CONCURRENCY = 4;
      activeReqIds.add(reqId);
      const isAborted = () => abortedReqs.has(reqId);

      try {
        let entry = await resolveTelegramDocument(telegramUrl);
        if (isAborted()) {
          await sendEnd(reqId);
          return;
        }
        const clientRef = { current: await getBrowserTelegramClient() };
        const initialFirstBlock = Math.floor(startByte / BLOCK);
        const lastBlock = Math.floor(endByte / BLOCK);
        let resumeFromBlock = initialFirstBlock;

        const runPump = async (doc: Api.Document, fromBlock: number) => {
          const pending = new Map<number, Promise<Uint8Array>>();
          let nextQueue = fromBlock;

          const queueAhead = (upTo: number) => {
            const cap = Math.min(lastBlock, upTo);
            while (nextQueue <= cap && !isAborted()) {
              const idx = nextQueue++;
              if (!pending.has(idx)) {
                const p = fetchOneBlockWithRetry(clientRef, doc, idx, isAborted);
                p.catch(() => {});
                pending.set(idx, p);
              }
            }
          };

          queueAhead(fromBlock + INITIAL_CONCURRENCY - 1);

          for (let blockIdx = fromBlock; blockIdx <= lastBlock; blockIdx++) {
            if (isAborted()) break;

            const blockData = await (pending.get(blockIdx) || fetchOneBlockWithRetry(clientRef, doc, blockIdx, isAborted));
            pending.delete(blockIdx);

            if (isAborted() || blockData.length === 0) break;

            const blockStart = blockIdx * BLOCK;
            const sliceStart = Math.max(0, startByte - blockStart);
            const sliceEnd = Math.min(blockData.length, endByte - blockStart + 1);

            if (sliceEnd > sliceStart) {
              const slice = blockData.subarray(sliceStart, sliceEnd);
              let status = await sendChunk(reqId, slice);
              while (status === 202 && !isAborted()) {
                for (let waitStep = 0; waitStep < 4 && !isAborted(); waitStep++) {
                  await new Promise((r) => setTimeout(r, 250));
                }
                if (isAborted()) break;
                status = await sendChunk(reqId, slice);
              }
              if (status !== 200) {
                abortedReqs.add(reqId);
                break;
              }
            }
            // Advance resume checkpoint & pipeline next block only after downstream confirmed receipt
            resumeFromBlock = blockIdx + 1;
            if (blockData.length < BLOCK) break;
            const aheadWindow = blockIdx === fromBlock ? INITIAL_CONCURRENCY : STEADY_CONCURRENCY;
            queueAhead(blockIdx + aheadWindow);
          }
          pending.clear();
        };

        let consecutiveFailuresAtSameBlock = 0;
        while (resumeFromBlock <= lastBlock && !isAborted()) {
          const prevBlock = resumeFromBlock;
          try {
            await runPump(entry.document, resumeFromBlock);
            break;
          } catch (err: any) {
            if (isAborted() || String(err?.message || '') === 'ABORTED') {
              break;
            }
            if (resumeFromBlock > prevBlock) {
              consecutiveFailuresAtSameBlock = 0;
            }
            consecutiveFailuresAtSameBlock += 1;
            if (consecutiveFailuresAtSameBlock > 5) {
              throw err;
            }
            if (isFileRefError(err)) {
              const parsed = parseTelegramUrl(telegramUrl);
              mediaCache.delete(`${parsed.chatId}:${parsed.messageId}`);
              entry = await resolveTelegramDocument(telegramUrl);
              continue;
            }
            if (isRecoverableClientError(err)) {
              clientRef.current = await resetBrowserTelegramClient({ clearSession: isAuthSessionFatalError(err) });
              continue;
            }
            throw err;
          }
        }

        await sendEnd(reqId);
      } catch (err: any) {
        await sendEnd(reqId, isAborted() ? undefined : err?.message || 'stream_failed');
      } finally {
        activeReqIds.delete(reqId);
        abortedReqs.delete(reqId);
      }
    },
  };

  // Pre-warm Telegram WSS connection quietly in background on native app start
  getBrowserTelegramClient().catch(() => {});
}

export interface BrowserTelegramScannedMessage {
  msgId: number;
  channelId: string;
  dateMs: number;
  caption: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
}

async function resolveBrowserChannelPeerCandidates(client: TelegramClient, rawChannelId: string): Promise<{ cleanId: string; peers: any[] }> {
  const token = String(rawChannelId || '').trim();
  const cleanNumeric = token.replace(/^-100/, '').trim();
  const isNumeric = /^\d+$/.test(cleanNumeric);
  const cleanId = isNumeric ? cleanNumeric : token;
  const peers: any[] = [];

  if (isNumeric) {
    const cachedHash = getSavedChannelHash(cleanNumeric);
    if (cachedHash) {
      peers.push(
        new Api.InputPeerChannel({
          channelId: bigInt(cleanNumeric),
          accessHash: bigInt(cachedHash),
        })
      );
    } else {
      try {
        const ent: any = await client.getEntity(`-100${cleanNumeric}`);
        if (ent && ent.accessHash) {
          saveChannelHash(cleanNumeric, ent.accessHash.toString());
          peers.push(
            new Api.InputPeerChannel({
              channelId: bigInt(cleanNumeric),
              accessHash: bigInt(ent.accessHash.toString()),
            })
          );
        }
      } catch {}
    }
    peers.push(bigInt(cleanNumeric), `-100${cleanNumeric}`);
  } else if (token) {
    const saved = getSavedUsernamePeer(token);
    if (saved) {
      peers.push(
        new Api.InputPeerChannel({
          channelId: bigInt(saved.channelId),
          accessHash: bigInt(saved.accessHash),
        })
      );
    }
    try {
      const ent: any = await client.getEntity(token);
      if (ent) {
        if (ent.id && ent.accessHash) {
          saveUsernamePeer(token, ent.id.toString(), ent.accessHash.toString());
        }
        peers.push(ent);
      }
    } catch {}
    peers.push(token);
  }

  return { cleanId, peers };
}

function extractDocumentFromMessage(msg: any): Api.Document | null {
  if (!msg || !msg.media) return null;
  if (msg.media instanceof Api.MessageMediaDocument && msg.media.document instanceof Api.Document) {
    return msg.media.document;
  }
  if (
    msg.media instanceof Api.MessageMediaWebPage &&
    (msg.media as any).webpage?.document instanceof Api.Document
  ) {
    return (msg.media as any).webpage.document;
  }
  return null;
}

export async function fetchBrowserTelegramMessagesByIds(
  channelId: string,
  msgIds: number[],
  allowRetry = true
): Promise<{ cleanId: string; messages: BrowserTelegramScannedMessage[]; peerReachable: boolean; highestAnyMsgId: number }> {
  const fallbackCleanId = String(channelId || '').replace(/^-100/, '').trim();
  if (!Array.isArray(msgIds) || msgIds.length === 0) {
    return { cleanId: fallbackCleanId, messages: [], peerReachable: true, highestAnyMsgId: 0 };
  }

  let cleanId = fallbackCleanId;
  let rawMsgs: any[] | null = null;
  let lastErr: any = null;

  try {
    const client = await getBrowserTelegramClient();
    const resolved = await resolveBrowserChannelPeerCandidates(client, channelId);
    cleanId = resolved.cleanId;

    for (const peer of resolved.peers) {
      try {
        const res = await withTimeout(
          client.getMessages(peer, { ids: msgIds }),
          12000,
          'browser channel scan'
        );
        if (Array.isArray(res)) {
          rawMsgs = res;
          break;
        }
      } catch (err: any) {
        lastErr = err;
        if (allowRetry && isRecoverableClientError(err)) {
          await resetBrowserTelegramClient({ clearSession: isAuthSessionFatalError(err) });
          return fetchBrowserTelegramMessagesByIds(channelId, msgIds, false);
        }
      }
    }
  } catch (err: any) {
    lastErr = err;
    if (allowRetry && isRecoverableClientError(err)) {
      try {
        await resetBrowserTelegramClient({ clearSession: isAuthSessionFatalError(err) });
        return fetchBrowserTelegramMessagesByIds(channelId, msgIds, false);
      } catch (retryErr: any) {
        lastErr = retryErr;
      }
    }
  }

  if (!rawMsgs) {
    if (lastErr) {
      console.warn('[BrowserTgScan] Peer scan error:', lastErr?.message || lastErr);
    }
    return { cleanId, messages: [], peerReachable: false, highestAnyMsgId: 0 };
  }

  let highestAnyMsgId = 0;
  const out: BrowserTelegramScannedMessage[] = [];
  for (const m of rawMsgs) {
    if (!m || !m.id) continue;
    const rawId = Number(m.id);
    if (Number.isFinite(rawId) && rawId > highestAnyMsgId) {
      highestAnyMsgId = rawId;
    }
    const doc = extractDocumentFromMessage(m);
    if (!doc) continue;

    let fileName = '';
    let durationSec = 0;
    let width = 0;
    let height = 0;
    for (const attr of doc.attributes || []) {
      const cls = String((attr as any)?.className || '');
      if ((attr instanceof Api.DocumentAttributeFilename || cls === 'DocumentAttributeFilename') && (attr as any).fileName) {
        fileName = String((attr as any).fileName);
      } else if (attr instanceof Api.DocumentAttributeVideo || cls === 'DocumentAttributeVideo') {
        durationSec = Number((attr as any).duration || 0);
        width = Number((attr as any).w || 0);
        height = Number((attr as any).h || 0);
      }
    }

    const mimeLower = String(doc.mimeType || '').toLowerCase();
    const isVideoDoc =
      mimeLower.startsWith('video/') ||
      /\.(mkv|mp4|avi|mov|webm|m4v|ts|flv|wmv|mpg|mpeg)$/i.test(fileName);
    if (!isVideoDoc) continue;

    const sizeBytes = Number(doc.size || 0);
    if (sizeBytes < 200 * 1024) continue;

    const dateMs = Number(m.date || 0) > 0 ? Number(m.date) * 1000 : Date.now();
    const caption = String(m.message || '').trim();

    out.push({
      msgId: rawId,
      channelId: cleanId,
      dateMs,
      caption,
      fileName: fileName || `telegram_${m.id}.mp4`,
      mimeType: mimeLower || 'video/mp4',
      sizeBytes,
      durationSec: Math.round(durationSec),
      width,
      height,
    });
  }

  out.sort((a, b) => a.msgId - b.msgId);
  return { cleanId, messages: out, peerReachable: true, highestAnyMsgId };
}

/**
 * Probes ahead of a known floor message ID in a single batched getMessages request
 * (then refines if a far jump hits) so direct APK sync never stalls behind deleted-message gaps.
 */
export async function discoverBrowserChannelLatestMsgId(
  channelId: string,
  knownFloor: number,
  allowRetry = true
): Promise<number> {
  const floor = Math.max(0, Math.floor(Number(knownFloor) || 0));
  try {
    const client = await getBrowserTelegramClient();
    const resolved = await resolveBrowserChannelPeerCandidates(client, channelId);
    let workingPeer: any = null;

    const offsets = [10, 30, 60, 120, 250, 500, 1000, 2000, 4000, 8000];
    const probeIds = offsets.map((off) => floor + off);

    let maxHit = floor;
    for (const peer of resolved.peers) {
      try {
        const res = await withTimeout(
          client.getMessages(peer, { ids: probeIds }),
          9000,
          'channel tip probe'
        );
        if (Array.isArray(res)) {
          workingPeer = peer;
          for (const m of res) {
            const id = Number(m?.id || 0);
            if (id > maxHit) maxHit = id;
          }
          break;
        }
      } catch (err: any) {
        if (allowRetry && isRecoverableClientError(err)) {
          await resetBrowserTelegramClient({ clearSession: isAuthSessionFatalError(err) });
          return discoverBrowserChannelLatestMsgId(channelId, floor, false);
        }
      }
    }

    if (!workingPeer || maxHit <= floor) {
      return floor;
    }

    // Refine exact tip within [maxHit, nextBucket] if a big jump succeeded
    const hitOffsetIdx = offsets.findIndex((off) => floor + off === maxHit);
    const upperBound =
      hitOffsetIdx >= 0 && hitOffsetIdx + 1 < offsets.length
        ? floor + offsets[hitOffsetIdx + 1]
        : maxHit + 250;
    if (upperBound > maxHit + 1) {
      const step = Math.max(1, Math.floor((upperBound - maxHit) / 20));
      const refineIds: number[] = [];
      for (let id = maxHit + step; id <= upperBound; id += step) {
        refineIds.push(id);
      }
      if (refineIds.length > 0) {
        const refRes = await withTimeout(
          client.getMessages(workingPeer, { ids: refineIds }),
          7000,
          'channel tip refine'
        ).catch(() => []);
        for (const m of refRes || []) {
          const id = Number(m?.id || 0);
          if (id > maxHit) maxHit = id;
        }
      }
    }
    return maxHit;
  } catch {
    return floor;
  }
}


