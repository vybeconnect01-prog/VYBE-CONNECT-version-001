import crypto from 'crypto';
import nodemailer from 'nodemailer';
import firebaseConfig from '../firebase-applet-config.json';
import { getSqlDb } from './sqlDb';

export type EmailProviderKind = 'resend' | 'smtp' | 'firebase_auth';

export type EmailEventType =
  | 'password_reset'
  | 'email_verification'
  | 'account_notice'
  | 'support_ticket'
  | 'admin_test';

export type EmailDeliveryStatus =
  | 'accepted'
  | 'rejected'
  | 'failed'
  | 'unconfigured'
  | 'submitted_enumeration_protected';

export interface EmailProviderStatus {
  configured: boolean;
  primaryProvider: 'resend';
  provider: 'resend' | 'smtp' | null;
  requiredEnvVars: string[];
  resendConfigured: boolean;
  smtpConfigured: boolean;
  fromAddress: string | null;
  fromAddressValid: boolean;
  sandboxSenderDetected: boolean;
  replyToAddress: string;
  smtpHost: string | null;
  smtpPort: number | null;
  missingFields: string[];
  firebaseAuthDefaultSender: string;
  note: string;
}

export interface EmailSendRequest {
  to: string;
  subject: string;
  text: string;
  html: string;
  eventType: EmailEventType;
  uid?: string | null;
  replyTo?: string;
}

export interface EmailSendResult {
  ok: boolean;
  status: EmailDeliveryStatus;
  provider: EmailProviderKind;
  messageId?: string;
  accepted?: string[];
  rejected?: string[];
  code?: string;
  error?: string;
}

export interface EmailDeliveryLogEntry {
  id: string;
  eventType: EmailEventType;
  recipientMasked: string;
  recipientDomain: string;
  uid: string | null;
  provider: EmailProviderKind;
  status: EmailDeliveryStatus;
  providerMessageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface EmailServiceDeps {
  fetchImpl?: typeof fetch;
  createTransportImpl?: typeof nodemailer.createTransport;
  env?: NodeJS.ProcessEnv;
}

const DEFAULT_REPLY_TO = 'vybeconnect01@gmail.com';
const MAX_EMAIL_LEN = 160;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const BASE_AUTHORIZED_EMAIL_DOMAINS = new Set<string>([
  `${firebaseConfig.projectId}.firebaseapp.com`,
  `${firebaseConfig.projectId}.web.app`,
  'vybe-connect-version-001-production.up.railway.app',
]);

export function isValidEmailAddress(value: string): boolean {
  const clean = value.trim();
  return clean.length > 3 && clean.length <= MAX_EMAIL_LEN && EMAIL_REGEX.test(clean);
}

export function extractSenderEmail(from: string): string {
  const clean = (from || '').trim();
  const angle = clean.match(/<([^<>]+)>/);
  return (angle ? angle[1] : clean).trim();
}

export function isValidSenderAddress(from: string): boolean {
  const clean = (from || '').trim();
  if (!clean || clean.length > 220 || /[\r\n]/.test(clean)) return false;
  return isValidEmailAddress(extractSenderEmail(clean));
}

export function maskEmailAddress(raw: string): { masked: string; domain: string } {
  const clean = (raw || '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0 || at === clean.length - 1) {
    return { masked: '***', domain: 'unknown' };
  }
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1).slice(0, 100);
  const prefix = local.length <= 2 ? local[0] : local.slice(0, 2);
  return {
    masked: `${prefix}***@${domain}`,
    domain,
  };
}

export function sanitizeEmailError(raw: unknown): string {
  const str =
    raw instanceof Error
      ? raw.message
      : typeof raw === 'string'
      ? raw
      : raw && typeof raw === 'object' && 'message' in raw
      ? String((raw as { message?: unknown }).message || '')
      : String(raw || 'Unknown email error');

  return str
    .replace(/oobCode=[^\s&"']+/gi, 'oobCode=[REDACTED]')
    .replace(/apiKey=[^\s&"']+/gi, 'apiKey=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/re_[A-Za-z0-9_]{12,}/g, 're_[REDACTED]')
    .replace(/SG\.[A-Za-z0-9\-_.]{12,}/g, 'SG.[REDACTED]')
    .replace(/https?:\/\/[^\s"'<>]+/gi, (url) => {
      try {
        const parsed = new URL(url);
        return `${parsed.origin}${parsed.pathname}`;
      } catch {
        return '[URL]';
      }
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

export function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveAuthorizedActionUrl(
  candidateOrigin: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): string | undefined {
  const extraDomains = String(env.FIREBASE_AUTHORIZED_EMAIL_DOMAINS || '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const allowed = new Set<string>([...BASE_AUTHORIZED_EMAIL_DOMAINS, ...extraDomains]);
  const origins = [candidateOrigin, env.APP_URL].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );
  for (const raw of origins) {
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') continue;
      if (allowed.has(parsed.hostname.toLowerCase())) {
        return parsed.origin;
      }
    } catch {
      // ignore invalid origin
    }
  }
  return undefined;
}

export function getEmailProviderStatus(
  env: NodeJS.ProcessEnv = process.env
): EmailProviderStatus {
  const preferred = String(env.EMAIL_PROVIDER || 'resend').trim().toLowerCase();
  const resendKey = String(env.RESEND_API_KEY || '').trim();
  const smtpHost = String(env.SMTP_HOST || '').trim();
  const smtpUser = String(env.SMTP_USER || '').trim();
  const smtpPass = String(env.SMTP_PASS || '').trim();
  const rawPort = Number.parseInt(String(env.SMTP_PORT || '587'), 10);
  const smtpPort = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 587;
  const fromAddress = String(
    env.EMAIL_FROM || env.RESEND_FROM || env.SMTP_FROM || ''
  ).trim();
  const fromAddressValid = Boolean(fromAddress && isValidSenderAddress(fromAddress));
  const senderEmail = extractSenderEmail(fromAddress).toLowerCase();
  const sandboxSenderDetected = senderEmail === 'onboarding@resend.dev';
  const replyToAddress = String(env.EMAIL_REPLY_TO || DEFAULT_REPLY_TO).trim() || DEFAULT_REPLY_TO;

  const resendConfigured = Boolean(resendKey && fromAddressValid);
  const smtpConfigured = Boolean(smtpHost && smtpUser && smtpPass && fromAddressValid);

  let activeProvider: 'resend' | 'smtp' | null = null;
  if (preferred === 'smtp') {
    activeProvider = smtpConfigured ? 'smtp' : null;
  } else if (preferred === 'auto') {
    activeProvider = resendConfigured ? 'resend' : smtpConfigured ? 'smtp' : null;
  } else {
    // Default production path: Resend is primary
    activeProvider = resendConfigured ? 'resend' : null;
  }

  const requiredEnvVars =
    preferred === 'smtp'
      ? ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM']
      : ['RESEND_API_KEY', 'EMAIL_FROM'];

  const missingFields: string[] = [];
  if (!activeProvider) {
    if (!fromAddress) {
      missingFields.push('EMAIL_FROM');
    } else if (!fromAddressValid) {
      missingFields.push('EMAIL_FROM (invalid sender address format)');
    }
    if (preferred === 'smtp') {
      if (!smtpHost) missingFields.push('SMTP_HOST');
      if (!smtpUser) missingFields.push('SMTP_USER');
      if (!smtpPass) missingFields.push('SMTP_PASS');
    } else {
      if (!resendKey) missingFields.push('RESEND_API_KEY');
    }
  }

  const firebaseAuthDefaultSender = `noreply@${firebaseConfig.projectId}.firebaseapp.com`;

  let note: string;
  if (activeProvider === 'resend' && sandboxSenderDetected) {
    note =
      'Resend is configured with sandbox sender onboarding@resend.dev, which only delivers to your Resend account email. Verify your own domain in Resend and update EMAIL_FROM for production delivery to all users.';
  } else if (activeProvider) {
    note = `Transactional emails are routed through ${activeProvider.toUpperCase()} using ${fromAddress}.`;
  } else {
    note = `Resend email delivery is not ready. Missing/invalid: ${missingFields.join(
      ', '
    )}. Until configured, password reset and verification fall back to Firebase Auth's default sender (${firebaseAuthDefaultSender}).`;
  }

  return {
    configured: activeProvider !== null,
    primaryProvider: 'resend',
    provider: activeProvider,
    requiredEnvVars,
    resendConfigured,
    smtpConfigured,
    fromAddress: fromAddress || null,
    fromAddressValid,
    sandboxSenderDetected,
    replyToAddress,
    smtpHost: smtpHost || null,
    smtpPort: smtpHost ? smtpPort : null,
    missingFields,
    firebaseAuthDefaultSender,
    note,
  };
}

export function recordEmailDeliveryLog(params: {
  eventType: EmailEventType;
  recipientEmail: string;
  uid?: string | null;
  provider: EmailProviderKind;
  status: EmailDeliveryStatus;
  providerMessageId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}): EmailDeliveryLogEntry {
  const { masked, domain } = maskEmailAddress(params.recipientEmail);
  const id = `eml_${crypto.randomBytes(10).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const safeErrorCode = params.errorCode
    ? String(params.errorCode).replace(/[^a-zA-Z0-9/_.:-]/g, '').slice(0, 80)
    : null;
  const safeErrorMsg = params.errorMessage ? sanitizeEmailError(params.errorMessage) : null;
  const safeMsgId = params.providerMessageId
    ? String(params.providerMessageId).replace(/[\r\n]/g, '').slice(0, 140)
    : null;

  try {
    const db = getSqlDb();
    db.prepare(
      `INSERT INTO email_delivery_logs (
        id, event_type, recipient_masked, recipient_domain, uid, provider,
        status, provider_message_id, error_code, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.eventType,
      masked,
      domain,
      params.uid ? String(params.uid).slice(0, 128) : null,
      params.provider,
      params.status,
      safeMsgId,
      safeErrorCode,
      safeErrorMsg,
      createdAt
    );
  } catch (err) {
    console.error('[EmailLog][PersistFailed]', sanitizeEmailError(err));
  }

  const logPayload = {
    id,
    eventType: params.eventType,
    recipient: masked,
    provider: params.provider,
    status: params.status,
    ...(safeMsgId ? { messageId: safeMsgId } : {}),
    ...(safeErrorCode ? { errorCode: safeErrorCode } : {}),
    ...(safeErrorMsg ? { error: safeErrorMsg } : {}),
  };
  const isExpectedFallback =
    params.status === 'unconfigured' && params.provider === 'firebase_auth';
  if (
    params.status === 'accepted' ||
    params.status === 'submitted_enumeration_protected' ||
    isExpectedFallback
  ) {
    console.log('[EmailDelivery]', JSON.stringify(logPayload));
  } else {
    console.warn('[EmailDelivery]', JSON.stringify(logPayload));
  }

  return {
    id,
    eventType: params.eventType,
    recipientMasked: masked,
    recipientDomain: domain,
    uid: params.uid || null,
    provider: params.provider,
    status: params.status,
    providerMessageId: safeMsgId,
    errorCode: safeErrorCode,
    errorMessage: safeErrorMsg,
    createdAt,
  };
}

export function listEmailDeliveryLogs(limit = 50): EmailDeliveryLogEntry[] {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const db = getSqlDb();
  const rows = db
    .prepare(
      `SELECT id, event_type, recipient_masked, recipient_domain, uid, provider,
              status, provider_message_id, error_code, error_message, created_at
       FROM email_delivery_logs
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(safeLimit) as Array<{
    id: string;
    event_type: EmailEventType;
    recipient_masked: string;
    recipient_domain: string;
    uid: string | null;
    provider: EmailProviderKind;
    status: EmailDeliveryStatus;
    provider_message_id: string | null;
    error_code: string | null;
    error_message: string | null;
    created_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    eventType: row.event_type,
    recipientMasked: row.recipient_masked,
    recipientDomain: row.recipient_domain,
    uid: row.uid,
    provider: row.provider,
    status: row.status,
    providerMessageId: row.provider_message_id,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    createdAt: row.created_at,
  }));
}

export async function sendTransactionalEmail(
  request: EmailSendRequest,
  deps: EmailServiceDeps = {}
): Promise<EmailSendResult> {
  const env = deps.env ?? process.env;
  const to = request.to.trim();
  if (!isValidEmailAddress(to)) {
    const error = 'Invalid recipient email address.';
    recordEmailDeliveryLog({
      eventType: request.eventType,
      recipientEmail: to,
      uid: request.uid,
      provider: 'resend',
      status: 'failed',
      errorCode: 'INVALID_EMAIL',
      errorMessage: error,
    });
    return { ok: false, status: 'failed', provider: 'resend', code: 'INVALID_EMAIL', error };
  }

  const status = getEmailProviderStatus(env);
  if (!status.configured || !status.provider || !status.fromAddress || !status.fromAddressValid) {
    const errorCode =
      status.fromAddress && !status.fromAddressValid
        ? 'INVALID_EMAIL_FROM'
        : 'EMAIL_PROVIDER_NOT_CONFIGURED';
    const error = `Resend email delivery is not configured on this server. Missing/invalid: ${status.missingFields.join(', ')}.`;
    recordEmailDeliveryLog({
      eventType: request.eventType,
      recipientEmail: to,
      uid: request.uid,
      provider: status.provider ?? 'resend',
      status: 'unconfigured',
      errorCode,
      errorMessage: error,
    });
    return {
      ok: false,
      status: 'unconfigured',
      provider: status.provider ?? 'resend',
      code: errorCode,
      error,
    };
  }

  const replyTo = (request.replyTo || status.replyToAddress || DEFAULT_REPLY_TO).trim();

  if (status.provider === 'resend') {
    const fetchImpl = deps.fetchImpl ?? fetch;
    const apiKey = String(env.RESEND_API_KEY || '').trim();
    try {
      const response = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: status.fromAddress,
          to: [to],
          reply_to: replyTo,
          subject: request.subject,
          text: request.text,
          html: request.html,
        }),
      });
      const rawText = await response.text();
      let parsed: { id?: string; message?: string; name?: string; error?: string } = {};
      try {
        parsed = rawText ? (JSON.parse(rawText) as typeof parsed) : {};
      } catch {
        parsed = {};
      }

      if (!response.ok || !parsed.id) {
        const errorCode = parsed.name || `RESEND_HTTP_${response.status}`;
        const errorMsg = sanitizeEmailError(
          parsed.message || parsed.error || `Resend API rejected request (HTTP ${response.status}).`
        );
        recordEmailDeliveryLog({
          eventType: request.eventType,
          recipientEmail: to,
          uid: request.uid,
          provider: 'resend',
          status: response.status >= 400 && response.status < 500 ? 'rejected' : 'failed',
          errorCode,
          errorMessage: errorMsg,
        });
        return {
          ok: false,
          status: response.status >= 400 && response.status < 500 ? 'rejected' : 'failed',
          provider: 'resend',
          code: errorCode,
          error: errorMsg,
        };
      }

      recordEmailDeliveryLog({
        eventType: request.eventType,
        recipientEmail: to,
        uid: request.uid,
        provider: 'resend',
        status: 'accepted',
        providerMessageId: parsed.id,
      });
      return {
        ok: true,
        status: 'accepted',
        provider: 'resend',
        messageId: parsed.id,
        accepted: [to],
        rejected: [],
      };
    } catch (err) {
      const errorMsg = sanitizeEmailError(err);
      recordEmailDeliveryLog({
        eventType: request.eventType,
        recipientEmail: to,
        uid: request.uid,
        provider: 'resend',
        status: 'failed',
        errorCode: 'RESEND_NETWORK_ERROR',
        errorMessage: errorMsg,
      });
      return {
        ok: false,
        status: 'failed',
        provider: 'resend',
        code: 'RESEND_NETWORK_ERROR',
        error: `Unable to reach email provider (Resend): ${errorMsg}`,
      };
    }
  }

  // SMTP transport via nodemailer
  const createTransportImpl = deps.createTransportImpl ?? nodemailer.createTransport;
  const host = String(env.SMTP_HOST || '').trim();
  const port = status.smtpPort ?? 587;
  const secureEnv = String(env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv === 'true' || secureEnv === '1' || port === 465;

  const transporter = createTransportImpl({
    host,
    port,
    secure,
    auth: {
      user: String(env.SMTP_USER || '').trim(),
      pass: String(env.SMTP_PASS || '').trim(),
    },
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 15_000,
  });

  try {
    const info = await transporter.sendMail({
      from: status.fromAddress,
      to,
      replyTo,
      subject: request.subject,
      text: request.text,
      html: request.html,
    });
    const accepted = Array.isArray(info.accepted) ? info.accepted.map(String) : [];
    const rejected = Array.isArray(info.rejected) ? info.rejected.map(String) : [];
    const lowerTo = to.toLowerCase();
    const wasAccepted =
      accepted.some((addr) => addr.toLowerCase().includes(lowerTo)) &&
      !rejected.some((addr) => addr.toLowerCase().includes(lowerTo));

    if (!wasAccepted) {
      const errorMsg =
        rejected.length > 0
          ? `SMTP server rejected recipient (${maskEmailAddress(to).masked}).`
          : 'SMTP server did not confirm recipient acceptance.';
      recordEmailDeliveryLog({
        eventType: request.eventType,
        recipientEmail: to,
        uid: request.uid,
        provider: 'smtp',
        status: 'rejected',
        providerMessageId: info.messageId || null,
        errorCode: 'SMTP_RECIPIENT_REJECTED',
        errorMessage: errorMsg,
      });
      return {
        ok: false,
        status: 'rejected',
        provider: 'smtp',
        messageId: info.messageId,
        accepted,
        rejected,
        code: 'SMTP_RECIPIENT_REJECTED',
        error: errorMsg,
      };
    }

    recordEmailDeliveryLog({
      eventType: request.eventType,
      recipientEmail: to,
      uid: request.uid,
      provider: 'smtp',
      status: 'accepted',
      providerMessageId: info.messageId || null,
    });
    return {
      ok: true,
      status: 'accepted',
      provider: 'smtp',
      messageId: info.messageId,
      accepted,
      rejected,
    };
  } catch (err) {
    const rawCode =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || 'SMTP_SEND_FAILED')
        : 'SMTP_SEND_FAILED';
    const errorMsg = sanitizeEmailError(err);
    recordEmailDeliveryLog({
      eventType: request.eventType,
      recipientEmail: to,
      uid: request.uid,
      provider: 'smtp',
      status: 'failed',
      errorCode: rawCode,
      errorMessage: errorMsg,
    });
    return {
      ok: false,
      status: 'failed',
      provider: 'smtp',
      code: rawCode,
      error: `SMTP delivery failed (${rawCode}): ${errorMsg}`,
    };
  } finally {
    if (typeof transporter.close === 'function') {
      try {
        transporter.close();
      } catch {
        // ignore close error
      }
    }
  }
}

export function buildPasswordResetEmailContent(actionLink: string): {
  subject: string;
  text: string;
  html: string;
} {
  const safeLink = escapeHtml(actionLink);
  return {
    subject: 'Reset your VYBE CONNECT password',
    text: [
      'We received a request to reset the password for your VYBE CONNECT account.',
      '',
      'Open this secure link to choose a new password:',
      actionLink,
      '',
      'If you did not request this reset, you can safely ignore this email.',
      'Need help? Contact vybeconnect01@gmail.com',
    ].join('\n'),
    html: `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#0d0d16;color:#ffffff;font-family:Arial,Helvetica,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;margin:0 auto;background:#191928;border:1px solid #2d2d44;border-radius:16px;padding:28px;">
      <tr><td>
        <div style="font-size:20px;font-weight:800;letter-spacing:0.5px;margin-bottom:16px;">
          <span style="color:#ffffff;font-style:italic;">VYBE</span>
          <span style="color:#00e5ff;"> CONNECT</span>
        </div>
        <h1 style="font-size:18px;margin:0 0 12px;color:#ffffff;">Reset your password</h1>
        <p style="font-size:14px;line-height:1.5;color:#d4d4d8;margin:0 0 20px;">
          We received a request to reset the password for your VYBE CONNECT account. Click the button below to choose a new password.
        </p>
        <a href="${safeLink}" style="display:inline-block;padding:12px 22px;background:#7c3aed;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px;">
          Reset Password
        </a>
        <p style="font-size:12px;line-height:1.5;color:#a1a1aa;margin:20px 0 0;">
          If the button does not work, copy and paste this link into your browser:<br />
          <span style="word-break:break-all;color:#00e5ff;">${safeLink}</span>
        </p>
        <p style="font-size:12px;line-height:1.5;color:#71717a;margin:20px 0 0;">
          If you did not request a password reset, you can safely ignore this email. For support, email vybeconnect01@gmail.com.
        </p>
      </td></tr>
    </table>
  </body>
</html>`,
  };
}

export function buildVerificationEmailContent(
  actionLink: string,
  displayName?: string | null
): {
  subject: string;
  text: string;
  html: string;
} {
  const cleanName = (displayName || '').trim().slice(0, 60);
  const greeting = cleanName ? `Hi ${cleanName},` : 'Hello,';
  const safeGreeting = escapeHtml(greeting);
  const safeLink = escapeHtml(actionLink);
  return {
    subject: 'Verify your VYBE CONNECT email address',
    text: [
      greeting,
      '',
      'Please verify your email address to activate full cloud sync on your VYBE CONNECT account.',
      '',
      actionLink,
      '',
      'If you did not create this account, you can safely ignore this email.',
      'Need help? Contact vybeconnect01@gmail.com',
    ].join('\n'),
    html: `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#0d0d16;color:#ffffff;font-family:Arial,Helvetica,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;margin:0 auto;background:#191928;border:1px solid #2d2d44;border-radius:16px;padding:28px;">
      <tr><td>
        <div style="font-size:20px;font-weight:800;letter-spacing:0.5px;margin-bottom:16px;">
          <span style="color:#ffffff;font-style:italic;">VYBE</span>
          <span style="color:#00e5ff;"> CONNECT</span>
        </div>
        <h1 style="font-size:18px;margin:0 0 12px;color:#ffffff;">Verify your email address</h1>
        <p style="font-size:14px;line-height:1.5;color:#d4d4d8;margin:0 0 20px;">
          ${safeGreeting} Confirm your email address to unlock full cloud sync across devices on VYBE CONNECT.
        </p>
        <a href="${safeLink}" style="display:inline-block;padding:12px 22px;background:#7c3aed;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px;">
          Verify Email Address
        </a>
        <p style="font-size:12px;line-height:1.5;color:#a1a1aa;margin:20px 0 0;">
          If the button does not work, copy and paste this link into your browser:<br />
          <span style="word-break:break-all;color:#00e5ff;">${safeLink}</span>
        </p>
        <p style="font-size:12px;line-height:1.5;color:#71717a;margin:20px 0 0;">
          If you did not create a VYBE CONNECT account, you can safely ignore this email.
        </p>
      </td></tr>
    </table>
  </body>
</html>`,
  };
}

export function buildTestEmailContent(requestedBy: string): {
  subject: string;
  text: string;
  html: string;
} {
  const safeRequestedBy = escapeHtml(requestedBy);
  const timestamp = new Date().toISOString();
  return {
    subject: 'VYBE CONNECT — Email Delivery Test',
    text: `This is a live email delivery test from VYBE CONNECT requested by ${requestedBy} at ${timestamp}. If you received this email, transactional delivery is working.`,
    html: `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#0d0d16;color:#ffffff;font-family:Arial,Helvetica,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#191928;border:1px solid #2d2d44;border-radius:16px;padding:24px;">
      <tr><td>
        <h1 style="font-size:18px;margin:0 0 10px;color:#00e5ff;">VYBE CONNECT Email Test</h1>
        <p style="font-size:14px;line-height:1.5;color:#d4d4d8;margin:0 0 8px;">
          This confirms real transactional email delivery is active and accepted by your configured provider.
        </p>
        <p style="font-size:12px;color:#a1a1aa;margin:0;">
          Requested by: ${safeRequestedBy}<br />
          Timestamp (UTC): ${escapeHtml(timestamp)}
        </p>
      </td></tr>
    </table>
  </body>
</html>`,
  };
}
