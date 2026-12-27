import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vybe-stage2-webrtc-'));
process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'test';
process.env.VYBE_DB_PATH = path.join(tmpDir, 'stage2_webrtc.test.sqlite');
process.env.VYBE_NO_AUTO_START = '1';
process.env.TURN_URLS = 'turn:turn.test.example:3478,turns:turn.test.example:5349';
process.env.TURN_STATIC_AUTH_SECRET = 'super-secret-turn-hmac-key-for-tests-only';
process.env.TURN_CREDENTIAL_TTL_SECONDS = '1800';

type WsEvent = {
  type: string;
  callId?: string;
  code?: string;
  error?: string;
  ok?: boolean;
  payload?: Record<string, any>;
};

async function waitFor<T>(
  fn: () => T | undefined | false,
  label: string,
  timeoutMs = 3500
): Promise<T> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const val = fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function openWs(wsUrl: string, token?: string): Promise<{
  ws: WebSocket;
  events: WsEvent[];
  send: (msg: Record<string, unknown>) => void;
  close: () => Promise<void>;
}> {
  const events: WsEvent[] = [];
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  ws.on('message', (raw) => {
    try {
      const parsed = JSON.parse(String(raw)) as WsEvent;
      if (parsed && typeof parsed.type === 'string') {
        events.push(parsed);
      }
    } catch {
      // ignore non-json
    }
  });
  if (token) {
    ws.send(
      JSON.stringify({
        type: 'chat:register',
        payload: { token, sessionId: `sess_${token}_${Date.now()}` },
      })
    );
    await waitFor(
      () => events.find((e) => e.type === 'chat:registered' && e.ok === true),
      `chat:registered for ${token}`
    );
  }
  return {
    ws,
    events,
    send: (msg) => ws.send(JSON.stringify(msg)),
    close: async () => {
      if (ws.readyState === WebSocket.CLOSED) return;
      await new Promise<void>((resolve) => {
        ws.once('close', () => resolve());
        ws.close();
      });
    },
  };
}

async function run() {
  const { startServer } = await import('../server');
  const {
    upsertServerUserAccount,
    ensureServerWallet,
    getCallSessionById,
  } = await import('../server/store');
  const { getSqlDb } = await import('../server/sqlDb');

  const TOKENS: Record<string, { uid: string; email: string }> = {
    tok_alice: { uid: 'uid_rtc_alice', email: 'alice.rtc@example.com' },
    tok_bob: { uid: 'uid_rtc_bob', email: 'bob.rtc@example.com' },
    tok_carol: { uid: 'uid_rtc_carol', email: 'carol.rtc@example.com' },
    tok_suspended: { uid: 'uid_rtc_suspended', email: 'suspended.rtc@example.com' },
  };

  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    skipStatic: true,
    verifyIdTokenOverride: async (token: string) => {
      const m = TOKENS[token];
      if (!m) throw new Error('Invalid token');
      return { uid: m.uid, email: m.email, email_verified: true } as any;
    },
  });

  const addr = srv.server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

  const req = async (
    urlPath: string,
    token: string | null,
    init: RequestInit = {}
  ): Promise<{ status: number; headers: Headers; body: any }> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${urlPath}`, { ...init, headers });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, headers: res.headers, body };
  };

  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`PASS ${name}`);
  };

  const clientsToClose: Array<{ close: () => Promise<void> }> = [];

  try {
    // Seed test accounts & wallets
    upsertServerUserAccount({ uid: 'uid_rtc_alice', handle: '@rtc_alice', displayName: 'Alice RTC', email: 'alice.rtc@example.com' });
    upsertServerUserAccount({ uid: 'uid_rtc_bob', handle: '@rtc_bob', displayName: 'Bob RTC', email: 'bob.rtc@example.com' });
    upsertServerUserAccount({ uid: 'uid_rtc_carol', handle: '@rtc_carol', displayName: 'Carol RTC', email: 'carol.rtc@example.com' });
    upsertServerUserAccount({ uid: 'uid_rtc_suspended', handle: '@rtc_susp', displayName: 'Suspended User', email: 'suspended.rtc@example.com' });
    ensureServerWallet('uid_rtc_alice', '@rtc_alice');
    ensureServerWallet('uid_rtc_bob', '@rtc_bob');
    ensureServerWallet('uid_rtc_carol', '@rtc_carol');
    const db = getSqlDb();
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE user_accounts SET account_status = ?, updated_at = ? WHERE uid = ?').run('suspended', nowIso, 'uid_rtc_suspended');
    db.prepare('UPDATE wallets SET purchased_coins = ?, updated_at = ? WHERE uid IN (?, ?)').run(100, nowIso, 'uid_rtc_alice', 'uid_rtc_bob');

    const alice = await openWs(wsUrl, 'tok_alice');
    const bob = await openWs(wsUrl, 'tok_bob');
    const carol = await openWs(wsUrl, 'tok_carol');
    const suspended = await openWs(wsUrl, 'tok_suspended');
    const unauth = await openWs(wsUrl);
    clientsToClose.push(alice, bob, carol, suspended, unauth);

    await test('1. Unauthenticated HTTP & WS call attempts are blocked', async () => {
      const iceUnauth = await req('/api/rtc/ice-servers', null);
      assert.equal(iceUnauth.status, 401);

      const startUnauth = await req('/api/calls/start', null, {
        method: 'POST',
        body: JSON.stringify({ callType: 'video_standard', recipientHandle: '@rtc_bob' }),
      });
      assert.equal(startUnauth.status, 401);

      unauth.send({ type: 'call:offer', callId: 'call_fake', payload: { sdp: { type: 'offer', sdp: 'v=0\r\n' } } });
      unauth.send({ type: 'call:accept', callId: 'call_fake' });
      unauth.send({ type: 'discover:queue-join', payload: {} });

      await waitFor(
        () => unauth.events.filter((e) => e.type === 'call:error' && e.code === 'UNAUTHORIZED').length >= 3,
        '3 UNAUTHORIZED WS errors'
      );
    });

    await test('2. Server-side TURN ephemeral HMAC credentials issued securely without exposing secret', async () => {
      const iceRes = await req('/api/rtc/ice-servers', 'tok_alice');
      assert.equal(iceRes.status, 200);
      assert.equal(iceRes.headers.get('cache-control'), 'no-store');
      assert.equal(iceRes.body.turnConfigured, true);
      assert.equal(iceRes.body.authMode, 'ephemeral_hmac');
      assert.equal(iceRes.body.ttlSeconds, 1800);

      const serialized = JSON.stringify(iceRes.body);
      assert.equal(serialized.includes(process.env.TURN_STATIC_AUTH_SECRET!), false, 'TURN secret must never leak');

      const turnEntry = (iceRes.body.iceServers as Array<any>).find(
        (s) => Array.isArray(s.urls) && s.urls.some((u: string) => u.startsWith('turn:'))
      );
      assert(turnEntry, 'Expected TURN server entry');
      assert.match(String(turnEntry.username), /^\d+:[0-9a-f]{12}$/);
      const expectedCred = crypto
        .createHmac('sha1', process.env.TURN_STATIC_AUTH_SECRET!)
        .update(String(turnEntry.username))
        .digest('base64');
      assert.equal(turnEntry.credential, expectedCred);
    });

    await test('3. Invalid recipients, self-call spoofing, and suspended accounts rejected', async () => {
      const badType = await req('/api/calls/start', 'tok_alice', {
        method: 'POST',
        body: JSON.stringify({ callType: 'invalid_mode', recipientHandle: '@rtc_bob' }),
      });
      assert.equal(badType.status, 400);

      const missingRecipient = await req('/api/calls/start', 'tok_alice', {
        method: 'POST',
        body: JSON.stringify({ callType: 'voice', recipientHandle: '   ' }),
      });
      assert.equal(missingRecipient.status, 400);

      const selfByHandle = await req('/api/calls/start', 'tok_alice', {
        method: 'POST',
        body: JSON.stringify({ callType: 'voice', recipientHandle: '@rtc_alice' }),
      });
      assert.equal(selfByHandle.status, 400);

      // Spoof recipientHandle=@rtc_bob while setting recipientUid to caller's own UID
      const selfByUidSpoof = await req('/api/calls/start', 'tok_alice', {
        method: 'POST',
        body: JSON.stringify({
          callType: 'voice',
          recipientUid: 'uid_rtc_alice',
          recipientHandle: '@rtc_bob',
        }),
      });
      assert.equal(selfByUidSpoof.status, 400);

      const toSuspended = await req('/api/calls/start', 'tok_alice', {
        method: 'POST',
        body: JSON.stringify({
          callType: 'voice',
          recipientUid: 'uid_rtc_suspended',
          recipientHandle: '@rtc_susp',
        }),
      });
      assert.equal(toSuspended.status, 403);
    });

    await test('4. Incoming call delivery works with no prior Inbox thread and excludes third parties', async () => {
      const dmCount = db.prepare('SELECT COUNT(*) AS n FROM direct_messages WHERE sender_uid = ? OR recipient_uid = ?').get('uid_rtc_bob', 'uid_rtc_bob') as { n: number };
      assert.equal(Number(dmCount.n), 0, 'Bob starts with zero DM threads');

      const startRes = await req('/api/calls/start', 'tok_alice', {
        method: 'POST',
        body: JSON.stringify({
          callType: 'video_standard',
          recipientUid: 'uid_rtc_bob',
          recipientHandle: '@rtc_bob',
          consentConfirmed: true,
        }),
      });
      assert.equal(startRes.status, 200);
      const callId = String(startRes.body.session.id);

      const bobIncoming = await waitFor(
        () => bob.events.find((e) => e.type === 'call:incoming' && e.callId === callId),
        'Bob receives call:incoming'
      );
      assert.equal(bobIncoming.payload?.caller?.uid, 'uid_rtc_alice');
      assert.equal(bobIncoming.payload?.mode, 'video');
      assert.equal(
        carol.events.some((e) => e.callId === callId),
        false,
        'Carol must not receive A->B call:incoming'
      );

      // Third-party Carol blocked from accept/reject/cancel/hangup/offer/answer/ice
      carol.send({ type: 'call:accept', callId });
      carol.send({ type: 'call:reject', callId });
      carol.send({ type: 'call:cancel', callId });
      carol.send({ type: 'call:hangup', callId });
      carol.send({ type: 'call:offer', callId, payload: { sdp: { type: 'offer', sdp: 'v=0\r\n' } } });
      carol.send({ type: 'call:answer', callId, payload: { sdp: { type: 'answer', sdp: 'v=0\r\n' } } });
      carol.send({ type: 'call:ice-candidate', callId, payload: { candidate: { candidate: 'candidate:1' } } });
      await waitFor(
        () => carol.events.filter((e) => e.callId === callId && e.type === 'call:error' && e.code === 'FORBIDDEN').length >= 7,
        'Carol receives 7 FORBIDDEN errors'
      );

      // Caller cannot accept or reject own outgoing call; recipient cannot cancel
      const callerAcceptCountBefore = alice.events.filter((e) => e.type === 'call:error').length;
      alice.send({ type: 'call:accept', callId });
      alice.send({ type: 'call:reject', callId });
      await waitFor(
        () =>
          alice.events.filter((e) => e.type === 'call:error' && e.code === 'FORBIDDEN').length >=
          callerAcceptCountBefore + 2,
        'Caller forbidden from accept/reject'
      );

      bob.send({ type: 'call:cancel', callId });
      await waitFor(
        () => bob.events.some((e) => e.callId === callId && e.type === 'call:error' && e.code === 'FORBIDDEN'),
        'Recipient forbidden from cancel'
      );

      // Invalid SDP & ICE payloads rejected
      alice.send({ type: 'call:offer', callId, payload: { sdp: { type: 'answer', sdp: 'v=0\r\n' } } });
      alice.send({ type: 'call:offer', callId, payload: { sdp: { type: 'offer', sdp: '   ' } } });
      alice.send({ type: 'call:answer', callId, payload: { sdp: { type: 'offer', sdp: 'v=0\r\n' } } });
      alice.send({ type: 'call:ice-candidate', callId, payload: { candidate: { candidate: 'x'.repeat(5000) } } });
      await waitFor(
        () => alice.events.filter((e) => e.callId === callId && e.code === 'INVALID_SDP').length >= 3,
        '3 INVALID_SDP errors'
      );
      await waitFor(
        () => alice.events.some((e) => e.callId === callId && e.code === 'INVALID_ICE'),
        '1 INVALID_ICE error'
      );

      // Recipient accepts -> real offer/answer/ICE relay with server-stamped fromUid (ignoring spoofed fromUid)
      bob.send({ type: 'call:accept', callId });
      await waitFor(() => alice.events.find((e) => e.type === 'call:accepted' && e.callId === callId), 'Alice call:accepted');
      await waitFor(() => bob.events.find((e) => e.type === 'call:accepted' && e.callId === callId), 'Bob call:accepted');

      // Cannot reject or cancel once active
      bob.send({ type: 'call:reject', callId });
      alice.send({ type: 'call:cancel', callId });
      await waitFor(
        () => bob.events.some((e) => e.callId === callId && e.code === 'INVALID_STATE'),
        'Reject rejected on active call'
      );
      await waitFor(
        () => alice.events.some((e) => e.callId === callId && e.code === 'INVALID_STATE'),
        'Cancel rejected on active call'
      );

      alice.send({
        type: 'call:offer',
        callId,
        payload: { fromUid: 'spoofed_uid', sdp: { type: 'offer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n' } },
      });
      const relayedOffer = await waitFor(
        () => bob.events.find((e) => e.type === 'call:offer' && e.callId === callId),
        'Bob receives call:offer'
      );
      assert.equal(relayedOffer.payload?.fromUid, 'uid_rtc_alice', 'Server must stamp true caller UID');

      bob.send({
        type: 'call:answer',
        callId,
        payload: { fromUid: 'spoofed_uid', sdp: { type: 'answer', sdp: 'v=0\r\no=- 2 2 IN IP4 127.0.0.1\r\n' } },
      });
      const relayedAnswer = await waitFor(
        () => alice.events.find((e) => e.type === 'call:answer' && e.callId === callId),
        'Alice receives call:answer'
      );
      assert.equal(relayedAnswer.payload?.fromUid, 'uid_rtc_bob', 'Server must stamp true callee UID');

      alice.send({
        type: 'call:ice-candidate',
        callId,
        payload: { candidate: { candidate: 'candidate:1 1 UDP 2122252543 192.0.2.1 54321 typ host', sdpMid: '0', sdpMLineIndex: 0 } },
      });
      const relayedIce = await waitFor(
        () => bob.events.find((e) => e.type === 'call:ice-candidate' && e.callId === callId),
        'Bob receives ICE candidate'
      );
      assert.equal(relayedIce.payload?.fromUid, 'uid_rtc_alice');
      assert.equal(relayedIce.payload?.candidate?.sdpMid, '0');

      // Hang up & post-end signaling rejection
      alice.send({ type: 'call:hangup', callId, payload: { elapsedSeconds: 0 } });
      await waitFor(() => bob.events.find((e) => e.type === 'call:ended' && e.callId === callId), 'Bob receives call:ended');
      assert.equal(getCallSessionById(callId)?.status, 'ended');

      bob.send({ type: 'call:ice-candidate', callId, payload: { candidate: { candidate: 'candidate:2' } } });
      await waitFor(
        () => bob.events.some((e) => e.callId === callId && e.code === 'CALL_ENDED'),
        'Post-end signaling blocked with CALL_ENDED'
      );
    });

    await test('5. Rejection and cancellation end ringing calls with 0 VC charged', async () => {
      // Rejection
      const r1 = await req('/api/calls/start', 'tok_alice', {
        method: 'POST',
        body: JSON.stringify({ callType: 'voice', recipientUid: 'uid_rtc_bob', recipientHandle: '@rtc_bob', consentConfirmed: true }),
      });
      const rejCallId = String(r1.body.session.id);
      await waitFor(() => bob.events.find((e) => e.type === 'call:incoming' && e.callId === rejCallId), 'Bob ringing for reject');
      bob.send({ type: 'call:reject', callId: rejCallId });
      const rejEnd = await waitFor(() => alice.events.find((e) => e.type === 'call:ended' && e.callId === rejCallId), 'Alice sees rejected');
      assert.equal(rejEnd.payload?.status, 'rejected');
      assert.equal(getCallSessionById(rejCallId)?.totalChargedVc, 0);

      // Cancellation
      const r2 = await req('/api/calls/start', 'tok_alice', {
        method: 'POST',
        body: JSON.stringify({ callType: 'voice', recipientUid: 'uid_rtc_bob', recipientHandle: '@rtc_bob', consentConfirmed: true }),
      });
      const canCallId = String(r2.body.session.id);
      await waitFor(() => bob.events.find((e) => e.type === 'call:incoming' && e.callId === canCallId), 'Bob ringing for cancel');
      alice.send({ type: 'call:cancel', callId: canCallId });
      const canEnd = await waitFor(() => bob.events.find((e) => e.type === 'call:ended' && e.callId === canCallId), 'Bob sees cancelled');
      assert.equal(canEnd.payload?.status, 'unanswered');
      assert.equal(getCallSessionById(canCallId)?.totalChargedVc, 0);
    });

    await test('6. Discover live queue matching pairs two distinct authenticated users & blocks suspended', async () => {
      suspended.send({ type: 'discover:queue-join', payload: {} });
      await waitFor(
        () => suspended.events.some((e) => e.type === 'call:error' && e.code === 'FORBIDDEN'),
        'Suspended user blocked from Discover queue'
      );

      // Join & leave queue
      carol.send({ type: 'discover:queue-join', payload: { country: 'Global', language: 'All' } });
      await waitFor(() => carol.events.find((e) => e.type === 'discover:queued'), 'Carol queued');
      carol.send({ type: 'discover:queue-leave' });
      await new Promise((r) => setTimeout(r, 40));

      // Alice queues, Bob joins -> matched with opposite roles
      alice.send({ type: 'discover:queue-join', payload: { country: 'Global', language: 'All' } });
      await waitFor(() => alice.events.find((e) => e.type === 'discover:queued'), 'Alice queued');
      bob.send({ type: 'discover:queue-join', payload: { country: 'Global', language: 'All' } });

      const aliceMatch = await waitFor(() => alice.events.find((e) => e.type === 'discover:matched'), 'Alice matched');
      const bobMatch = await waitFor(() => bob.events.find((e) => e.type === 'discover:matched'), 'Bob matched');
      assert.equal(aliceMatch.callId, bobMatch.callId);
      assert.notEqual(aliceMatch.payload?.role, bobMatch.payload?.role);
      assert.equal(aliceMatch.payload?.peer?.uid, 'uid_rtc_bob');
      assert.equal(bobMatch.payload?.peer?.uid, 'uid_rtc_alice');

      // Peer disconnect emits call:peer-disconnected to remaining participant
      const tempBob = bob;
      await tempBob.close();
      await waitFor(
        () => alice.events.find((e) => e.type === 'call:peer-disconnected' && e.callId === aliceMatch.callId),
        'Alice receives call:peer-disconnected when Bob disconnects'
      );
    });

    await test('7. InboxView mounts cleanly with zero threads and incomingInboxCall prop', async () => {
      const { InboxView } = await import('../src/components/InboxView');
      const markup = renderToStaticMarkup(
        React.createElement(InboxView, {
          user: {
            name: 'Bob RTC',
            handle: '@rtc_bob',
            email: 'bob.rtc@example.com',
            bio: '',
            avatarUrl: '',
            avatarInitials: 'BR',
            isVerified: false,
            followersCount: 0,
            followingCount: 0,
            likesCount: 0,
          } as any,
          uid: 'uid_rtc_bob',
          notifications: [],
          threads: [],
          incomingInboxCall: {
            callId: 'call_no_thread_1',
            mode: 'video',
            callType: 'video_standard',
            caller: {
              uid: 'uid_rtc_alice',
              handle: '@rtc_alice',
              name: 'Alice RTC',
            },
            autoAccept: false,
          },
          onSendDirectMessage: () => {},
          onMarkAllRead: () => {},
          onMarkNotificationRead: () => {},
          onDeleteNotification: () => {},
          onClearReadNotifications: () => {},
          onOpenNotificationTarget: () => {},
          onMarkThreadRead: () => {},
          onBlockThread: () => {},
          onDeleteThread: () => {},
          onReportThread: () => {},
          onOpenCreate: () => {},
          onOpenMatch: () => {},
        })
      );
      assert.ok(markup.includes('Inbox'), 'InboxView should render cleanly with zero open threads');
    });

    console.log(`Stage 2 WebRTC signaling suite PASSED (${passed}/7 checks).`);
  } finally {
    for (const c of clientsToClose) {
      await c.close().catch(() => {});
    }
    await srv.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
