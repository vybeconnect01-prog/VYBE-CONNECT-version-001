import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-msg-presence-e2e-'));
process.env.NODE_ENV = 'test';
process.env.VYBE_NO_AUTO_START = '1';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'vybe-e2e.sqlite');
process.env.VYBE_ENCRYPTION_KEY = 'vybe-test-master-key-do-not-use-in-prod-2026!';
process.env.VYBE_BACKUP_KEY = 'vybe-test-backup-key-do-not-use-in-prod-2026!';

interface WsFrame {
  type: string;
  ok?: boolean;
  uid?: string;
  roomId?: string;
  payload?: Record<string, unknown>;
  [key: string]: unknown;
}

class WsTestClient {
  ws: WebSocket;
  events: WsFrame[] = [];
  private waiters: Array<{
    predicate: (frame: WsFrame) => boolean;
    resolve: (frame: WsFrame) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('error', () => {
      // Handled via open() or close() cleanup without crashing process
    });
    this.ws.on('message', (raw) => {
      try {
        const frame = JSON.parse(raw.toString()) as WsFrame;
        this.events.push(frame);
        for (let i = this.waiters.length - 1; i >= 0; i -= 1) {
          const w = this.waiters[i];
          if (w.predicate(frame)) {
            clearTimeout(w.timer);
            this.waiters.splice(i, 1);
            w.resolve(frame);
          }
        }
      } catch {
        // Ignore malformed non-JSON frames
      }
    });
  }

  async open(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('WS open timeout')), 4000);
      this.ws.once('open', () => {
        clearTimeout(t);
        resolve();
      });
      this.ws.once('error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });
  }

  send(msg: unknown) {
    this.ws.send(JSON.stringify(msg));
  }

  waitFor(predicate: (frame: WsFrame) => boolean, timeoutMs = 4000, fromIndex = 0): Promise<WsFrame> {
    for (let i = fromIndex; i < this.events.length; i += 1) {
      if (predicate(this.events[i])) {
        return Promise.resolve(this.events[i]);
      }
    }
    return new Promise<WsFrame>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for WS event after ${timeoutMs}ms`));
      }, timeoutMs);
      this.waiters.push({ predicate, resolve, reject, timer });
    });
  }

  async close(): Promise<void> {
    for (const w of this.waiters) {
      clearTimeout(w.timer);
    }
    this.waiters = [];
    if (this.ws.readyState === WebSocket.CLOSED) return;
    if (this.ws.readyState === WebSocket.CONNECTING) {
      this.ws.terminate();
      return;
    }
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 1000);
      this.ws.once('close', () => {
        clearTimeout(t);
        resolve();
      });
      this.ws.close();
    });
  }
}

async function runE2eTests() {
  const { resetSqlDbForTest } = await import('../server/sqlDb');
  const { upsertServerUserAccount } = await import('../server/store');
  const { startServer } = await import('../server');

  resetSqlDbForTest();

  const tokens: Record<
    string,
    { uid: string; email: string; email_verified: boolean; handle: string; name: string }
  > = {
    token_acc_a: {
      uid: 'uid_e2e_account_a',
      email: 'accounta@vybe.test',
      email_verified: true,
      handle: '@account_a',
      name: 'Account A',
    },
    token_acc_b: {
      uid: 'uid_e2e_account_b',
      email: 'accountb@vybe.test',
      email_verified: true,
      handle: '@account_b',
      name: 'Account B',
    },
    token_acc_c: {
      uid: 'uid_e2e_account_c',
      email: 'accountc@vybe.test',
      email_verified: true,
      handle: '@account_c',
      name: 'Account C',
    },
  };

  for (const user of Object.values(tokens)) {
    upsertServerUserAccount({
      uid: user.uid,
      handle: user.handle,
      displayName: user.name,
      email: user.email,
      avatarUrl: `https://cdn.vybe.test/avatars/${user.uid}.jpg`,
    });
  }

  // Inactive seeded user that has an account row but NEVER connected
  upsertServerUserAccount({
    uid: 'uid_e2e_inactive',
    handle: '@inactive_user',
    displayName: 'Inactive User',
    email: 'inactive@vybe.test',
  });

  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    skipStatic: true,
    presenceTtlMs: 550,
    presenceReapIntervalMs: 100,
    verifyIdTokenOverride: async (token: string) => {
      const entry = tokens[token];
      if (!entry) {
        throw new Error('INVALID_TEST_TOKEN');
      }
      return {
        uid: entry.uid,
        email: entry.email,
        email_verified: entry.email_verified,
      } as never;
    },
  });

  const addr = srv.server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
  const socketsToCleanup: WsTestClient[] = [];

  async function apiJson<T>(
    route: string,
    token: string,
    init: RequestInit = {}
  ): Promise<{ status: number; data: T }> {
    const res = await fetch(`${baseUrl}${route}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers || {}),
      },
    });
    const data = (await res.json()) as T;
    return { status: res.status, data };
  }

  let passed = 0;
  async function test(name: string, fn: () => Promise<void>) {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  }

  const threadAB = 'dm-account_b';
  let canonicalThreadAB = threadAB;

  try {
    await test('1. Inactive / seeded accounts never show online without live connection', async () => {
      const res = await apiJson<{
        presence: Record<string, { online: boolean; activeSessions: number }>;
      }>(`/api/presence?uids=uid_e2e_inactive,uid_e2e_account_b`, 'token_acc_a');
      assert.equal(res.status, 200);
      assert.equal(res.data.presence.uid_e2e_inactive.online, false);
      assert.equal(res.data.presence.uid_e2e_account_b.online, false);
    });

    await test('2. Blue dot presence turns true when Account B connects & preserves multi-device session', async () => {
      const wsA = new WsTestClient(wsUrl);
      const wsB1 = new WsTestClient(wsUrl);
      const wsB2 = new WsTestClient(wsUrl);
      socketsToCleanup.push(wsA, wsB1, wsB2);

      await wsA.open();
      wsA.send({
        type: 'chat:register',
        payload: {
          token: 'token_acc_a',
          sessionId: 'sess_a_1',
          watchUids: ['uid_e2e_account_b', 'uid_e2e_inactive'],
        },
      });
      await wsA.waitFor((f) => f.type === 'chat:registered' && f.ok === true);
      const initPresence = await wsA.waitFor((f) => f.type === 'presence:state');
      const mapInit = initPresence.payload?.presence as Record<string, { online: boolean }>;
      assert.equal(mapInit.uid_e2e_account_b.online, false);
      assert.equal(mapInit.uid_e2e_inactive.online, false);

      // Account B Device 1 connects -> Account A receives real-time presence:update (online: true)
      const beforeBConnectIdx = wsA.events.length;
      await wsB1.open();
      wsB1.send({
        type: 'chat:register',
        payload: { token: 'token_acc_b', sessionId: 'sess_b_dev1', watchUids: ['uid_e2e_account_a'] },
      });
      await wsB1.waitFor((f) => f.type === 'chat:registered' && f.ok === true);

      const updateOnline = await wsA.waitFor(
        (f) => f.type === 'presence:update' && f.payload?.uid === 'uid_e2e_account_b',
        4000,
        beforeBConnectIdx
      );
      assert.equal(updateOnline.payload?.online, true);

      // Account B Device 2 also connects -> closing Device 1 keeps B online (activeSessions: 1)
      await wsB2.open();
      wsB2.send({
        type: 'chat:register',
        payload: { token: 'token_acc_b', sessionId: 'sess_b_dev2', watchUids: ['uid_e2e_account_a'] },
      });
      await wsB2.waitFor((f) => f.type === 'chat:registered' && f.ok === true);

      await wsB1.close();
      await new Promise((r) => setTimeout(r, 150));

      const stillOnlineRes = await apiJson<{
        presence: Record<string, { online: boolean; activeSessions: number }>;
      }>(`/api/presence?uids=uid_e2e_account_b`, 'token_acc_a');
      assert.equal(stillOnlineRes.data.presence.uid_e2e_account_b.online, true);

      // Closing remaining Device 2 -> Account A receives offline transition via reaper / offline beacon
      const beforeB2CloseIdx = wsA.events.length;
      await apiJson('/api/presence/offline', 'token_acc_b', {
        method: 'POST',
        body: JSON.stringify({ sessionId: 'sess_b_dev2' }),
      });
      await wsB2.close();

      const updateOffline = await wsA.waitFor(
        (f) =>
          f.type === 'presence:update' &&
          f.payload?.uid === 'uid_e2e_account_b' &&
          f.payload?.online === false,
        4000,
        beforeB2CloseIdx
      );
      assert.equal(updateOffline.payload?.online, false);

      // Heartbeat expiration: HTTP session expires automatically after presenceTtlMs (550ms)
      await apiJson('/api/presence/heartbeat', 'token_acc_b', {
        method: 'POST',
        body: JSON.stringify({ sessionId: 'sess_b_http_stale' }),
      });
      const onlineNow = await apiJson<{ presence: Record<string, { online: boolean }> }>(
        `/api/presence?uids=uid_e2e_account_b`,
        'token_acc_a'
      );
      assert.equal(onlineNow.data.presence.uid_e2e_account_b.online, true);

      await new Promise((r) => setTimeout(r, 800));
      const expiredRes = await apiJson<{ presence: Record<string, { online: boolean }> }>(
        `/api/presence?uids=uid_e2e_account_b`,
        'token_acc_a'
      );
      assert.equal(expiredRes.data.presence.uid_e2e_account_b.online, false);
    });

    await test('3. Account A sends text, image, video & voice to B; B receives live message + single notification without duplicates', async () => {
      const wsA = new WsTestClient(wsUrl);
      const wsB1 = new WsTestClient(wsUrl);
      const wsB2 = new WsTestClient(wsUrl);
      socketsToCleanup.push(wsA, wsB1, wsB2);

      await Promise.all([wsA.open(), wsB1.open(), wsB2.open()]);
      wsA.send({
        type: 'chat:register',
        payload: { token: 'token_acc_a', sessionId: 'sess_a_msg', watchUids: ['uid_e2e_account_b'] },
      });
      wsB1.send({
        type: 'chat:register',
        payload: { token: 'token_acc_b', sessionId: 'sess_b_msg_1', watchUids: ['uid_e2e_account_a'] },
      });
      wsB2.send({
        type: 'chat:register',
        payload: { token: 'token_acc_b', sessionId: 'sess_b_msg_2', watchUids: ['uid_e2e_account_a'] },
      });
      await Promise.all([
        wsA.waitFor((f) => f.type === 'chat:registered'),
        wsB1.waitFor((f) => f.type === 'chat:registered'),
        wsB2.waitFor((f) => f.type === 'chat:registered'),
      ]);

      // Send text with clientRequestId and duplicate retry
      const send1 = await apiJson<{ message: { id: string; text: string }; duplicate: boolean }>(
        '/api/social/messages',
        'token_acc_a',
        {
          method: 'POST',
          body: JSON.stringify({
            threadId: threadAB,
            recipientUid: 'uid_e2e_account_b',
            recipientHandle: '@account_b',
            text: 'Hey B! Ready for the studio stream?',
            messageType: 'text',
            clientRequestId: 'e2e_msg_req_1',
          }),
        }
      );
      assert.equal(send1.status, 201);
      assert.equal(send1.data.duplicate, false);

      const send1Dup = await apiJson<{ message: { id: string }; duplicate: boolean }>(
        '/api/social/messages',
        'token_acc_a',
        {
          method: 'POST',
          body: JSON.stringify({
            threadId: threadAB,
            recipientUid: 'uid_e2e_account_b',
            recipientHandle: '@account_b',
            text: 'Hey B! Ready for the studio stream?',
            messageType: 'text',
            clientRequestId: 'e2e_msg_req_1',
          }),
        }
      );
      assert.equal(send1Dup.status, 200);
      assert.equal(send1Dup.data.duplicate, true);
      assert.equal(send1Dup.data.message.id, send1.data.message.id);

      // Account B Device 1 receives WS chat:message & notification:new with sender metadata
      const bChat1 = await wsB1.waitFor(
        (f) => f.type === 'chat:message' && (f.payload as { id?: string })?.id === send1.data.message.id
      );
      assert.equal((bChat1.payload as { text?: string }).text, 'Hey B! Ready for the studio stream?');

      const bNotif1 = await wsB1.waitFor(
        (f) =>
          f.type === 'notification:new' &&
          (f.payload?.notification as { sourceMessageId?: string })?.sourceMessageId === send1.data.message.id
      );
      const notifObj = bNotif1.payload?.notification as Record<string, unknown>;
      assert.equal(notifObj.senderName, 'Account A');
      assert.equal(notifObj.senderHandle, '@account_a');
      assert.ok(String(notifObj.senderAvatarUrl || '').includes('uid_e2e_account_a'));
      assert.equal(bNotif1.payload?.unreadTotal, 1);

      // Send image, video, and voice attachments
      const mediaPayloads = [
        {
          messageType: 'image',
          text: '[image]',
          mediaUrl: 'https://cdn.vybe.test/img/beat.jpg',
          mimeType: 'image/jpeg',
          fileName: 'beat.jpg',
          fileSize: 12000,
          clientRequestId: 'e2e_msg_req_img',
        },
        {
          messageType: 'video',
          text: '[video]',
          mediaUrl: 'https://cdn.vybe.test/vid/clip.mp4',
          mimeType: 'video/mp4',
          fileName: 'clip.mp4',
          fileSize: 950000,
          clientRequestId: 'e2e_msg_req_vid',
        },
        {
          messageType: 'voice',
          text: 'Voice note',
          mediaUrl: 'https://cdn.vybe.test/aud/vn.webm',
          mimeType: 'audio/webm',
          fileName: 'vn.webm',
          fileSize: 22000,
          durationSec: 14,
          clientRequestId: 'e2e_msg_req_voice',
        },
      ];

      for (const mp of mediaPayloads) {
        const res = await apiJson<{ message: { id: string; messageType: string } }>(
          '/api/social/messages',
          'token_acc_a',
          {
            method: 'POST',
            body: JSON.stringify({
              threadId: threadAB,
              recipientUid: 'uid_e2e_account_b',
              recipientHandle: '@account_b',
              ...mp,
            }),
          }
        );
        assert.equal(res.status, 201);
        await wsB2.waitFor(
          (f) => f.type === 'chat:message' && (f.payload as { id?: string })?.id === res.data.message.id
        );
      }

      // Verify exactly 4 unread notifications on B (text deduplicated + image + video + voice)
      const notifsB = await apiJson<{
        notifications: Array<{ id: string; read: boolean; sourceMessageId?: string }>;
        unreadTotal: number;
      }>('/api/notifications', 'token_acc_b');
      assert.equal(notifsB.status, 200);
      assert.equal(notifsB.data.unreadTotal, 4);
      assert.equal(
        notifsB.data.notifications.filter((n) => n.sourceMessageId === send1.data.message.id).length,
        1
      );

      // Opening conversation on B Device 1 clears unread across BOTH Device 1 & Device 2 and marks A's messages read
      const beforeMarkReadA = wsA.events.length;
      const beforeMarkReadB2 = wsB2.events.length;

      canonicalThreadAB =
        String((bChat1.payload as { threadId?: string })?.threadId || threadAB);
      const readRes = await apiJson<{
        updates: Array<{ id: string; deliveryStatus: string; readStatus: boolean }>;
        unreadTotal: number;
      }>('/api/social/messages/mark-read', 'token_acc_b', {
        method: 'POST',
        body: JSON.stringify({ threadId: canonicalThreadAB }),
      });
      assert.equal(readRes.status, 200);
      assert.equal(readRes.data.unreadTotal, 0);
      assert.equal(readRes.data.updates.length, 4);
      assert.ok(readRes.data.updates.every((u) => u.readStatus === true && u.deliveryStatus === 'read'));

      // Device 2 receives notification:read with unreadTotal: 0
      const b2ReadSync = await wsB2.waitFor(
        (f) => f.type === 'notification:read' && f.payload?.unreadTotal === 0,
        4000,
        beforeMarkReadB2
      );
      assert.equal(b2ReadSync.payload?.unreadTotal, 0);

      // Account A receives live chat:status 'read' receipt
      const aReadReceipt = await wsA.waitFor(
        (f) =>
          f.type === 'chat:status' &&
          Array.isArray(f.payload?.updates) &&
          (f.payload.updates as Array<{ readStatus?: boolean }>).some((u) => u.readStatus === true),
        4000,
        beforeMarkReadA
      );
      assert.ok(aReadReceipt);

      // Already-read messages stay read (0 unread notifications) on re-fetch / re-login
      const afterReadNotifs = await apiJson<{
        notifications: Array<{ read: boolean }>;
        unreadTotal: number;
      }>('/api/notifications', 'token_acc_b');
      assert.equal(afterReadNotifs.data.unreadTotal, 0);
      assert.ok(afterReadNotifs.data.notifications.every((n) => n.read === true));
    });

    await test('4. Persistence after logout/login & Reconnect status restoration', async () => {
      // Simulate fresh login session fetching history via REST
      const historyA = await apiJson<{
        messages: Array<{ threadId: string; messageType: string; readStatus: boolean }>;
      }>('/api/social/messages', 'token_acc_a');
      const historyB = await apiJson<{
        messages: Array<{ threadId: string; messageType: string; readStatus: boolean }>;
      }>('/api/social/messages', 'token_acc_b');

      assert.equal(historyA.status, 200);
      assert.equal(historyB.status, 200);
      const abMsgs = historyB.data.messages.filter(
        (m) => m.threadId === canonicalThreadAB || m.threadId === threadAB
      );
      assert.equal(abMsgs.length, 4);
      assert.ok(abMsgs.some((m) => m.messageType === 'text'));
      assert.ok(abMsgs.some((m) => m.messageType === 'image'));
      assert.ok(abMsgs.some((m) => m.messageType === 'video'));
      assert.ok(abMsgs.some((m) => m.messageType === 'voice'));
      assert.ok(abMsgs.every((m) => m.readStatus === true));

      // Account B drops offline then reconnects -> status flips false -> true cleanly
      await apiJson('/api/presence/offline', 'token_acc_b', {
        method: 'POST',
        body: JSON.stringify({ allSessions: true }),
      });
      for (const s of socketsToCleanup.filter((c) => c.ws.readyState === WebSocket.OPEN)) {
        await s.close();
      }
      await new Promise((r) => setTimeout(r, 150));

      const offlineCheck = await apiJson<{ presence: Record<string, { online: boolean }> }>(
        '/api/presence?uids=uid_e2e_account_b',
        'token_acc_a'
      );
      assert.equal(offlineCheck.data.presence.uid_e2e_account_b.online, false);

      const wsBReconnect = new WsTestClient(wsUrl);
      socketsToCleanup.push(wsBReconnect);
      await wsBReconnect.open();
      wsBReconnect.send({
        type: 'chat:register',
        payload: { token: 'token_acc_b', sessionId: 'sess_b_reconnected' },
      });
      await wsBReconnect.waitFor((f) => f.type === 'chat:registered' && f.ok === true);

      const restoredCheck = await apiJson<{ presence: Record<string, { online: boolean }> }>(
        '/api/presence?uids=uid_e2e_account_b',
        'token_acc_a'
      );
      assert.equal(restoredCheck.data.presence.uid_e2e_account_b.online, true);
    });

    await test('5. Security isolation: Account C cannot read A↔B messages or notifications', async () => {
      const cMsgs = await apiJson<{ messages: Array<{ threadId: string }> }>(
        '/api/social/messages',
        'token_acc_c'
      );
      assert.equal(cMsgs.status, 200);
      assert.equal(
        cMsgs.data.messages.filter((m) => m.threadId === canonicalThreadAB || m.threadId === threadAB).length,
        0
      );

      const cNotifs = await apiJson<{ notifications: Array<{ threadId?: string }>; unreadTotal: number }>(
        '/api/notifications',
        'token_acc_c'
      );
      assert.equal(cNotifs.status, 200);
      assert.equal(cNotifs.data.notifications.length, 0);
      assert.equal(cNotifs.data.unreadTotal, 0);

      // Account C also cannot hijack WS to read A↔B messages
      const wsC = new WsTestClient(wsUrl);
      socketsToCleanup.push(wsC);
      await wsC.open();
      wsC.send({
        type: 'chat:register',
        payload: {
          token: 'token_acc_c',
          sessionId: 'sess_c_1',
          threadIds: [canonicalThreadAB, threadAB],
        },
      });
      await wsC.waitFor((f) => f.type === 'chat:registered' && f.ok === true);

      const beforeSecretSend = wsC.events.length;
      await apiJson('/api/social/messages', 'token_acc_a', {
        method: 'POST',
        body: JSON.stringify({
          threadId: threadAB,
          recipientUid: 'uid_e2e_account_b',
          recipientHandle: '@account_b',
          text: 'Private secret between A and B',
          messageType: 'text',
        }),
      });
      await new Promise((r) => setTimeout(r, 200));
      const leaked = wsC.events
        .slice(beforeSecretSend)
        .some((f) => f.type === 'chat:message' || f.type === 'notification:new');
      assert.equal(leaked, false, 'Account C must NEVER receive A↔B private messages or notifications');
    });

    console.log(`\nALL ${passed} E2E MESSAGING, NOTIFICATIONS & PRESENCE TESTS PASSED.`);
  } finally {
    await Promise.all(socketsToCleanup.map((c) => c.close().catch(() => undefined)));
    await srv.close().catch(() => undefined);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runE2eTests().catch((err) => {
  console.error('E2E test failure:', err);
  process.exit(1);
});
