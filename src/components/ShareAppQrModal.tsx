import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  QrCode,
  Share2,
  X,
} from 'lucide-react';

export const VYBE_CONNECT_QR_ASSET =
  '/assets/aistudio/vybe_connect_qr_current_logo_5c75a5ec.png';

export function resolveVybeAppShareUrl(): string {
  if (typeof window === 'undefined' || !window.location?.origin) {
    return 'https://vybeconnect.app';
  }
  const { origin, hostname, protocol } = window.location;
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'https://vybeconnect.app';
  }
  if (hostname.startsWith('ais-dev-')) {
    return `${protocol}//${hostname.replace(/^ais-dev-/, 'ais-pre-')}`;
  }
  return origin;
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for restricted clipboard/iframe contexts
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export interface ShareAppQrModalProps {
  open: boolean;
  onClose: () => void;
  shareUrl?: string;
}

export function ShareAppQrModal({
  open,
  onClose,
  shareUrl,
}: ShareAppQrModalProps) {
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusKind, setStatusKind] = useState<'success' | 'info' | 'error'>('info');
  const [sharing, setSharing] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const resolvedUrl = shareUrl?.trim() || resolveVybeAppShareUrl();
  const shareText =
    'Join me on VYBE CONNECT — Watch, Match, Chat, Create & Earn.';

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setStatusMessage(null);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const handleCopyLink = async () => {
    const ok = await copyTextSafely(resolvedUrl);
    if (ok) {
      setCopied(true);
      setStatusKind('success');
      setStatusMessage('App link copied to clipboard.');
      window.setTimeout(() => setCopied(false), 2400);
    } else {
      setStatusKind('error');
      setStatusMessage('Could not copy automatically. Select the link below to copy it.');
    }
  };

  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    setStatusMessage(null);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        // Attempt sharing the official QR card image alongside the link when supported.
        let sharedWithFile = false;
        if (typeof navigator.canShare === 'function') {
          try {
            const response = await fetch(VYBE_CONNECT_QR_ASSET);
            if (response.ok) {
              const blob = await response.blob();
              const file = new File([blob], 'vybe-connect-qr.png', {
                type: blob.type || 'image/png',
              });
              if (navigator.canShare({ files: [file] })) {
                await navigator.share({
                  title: 'VYBE CONNECT',
                  text: `${shareText} ${resolvedUrl}`,
                  files: [file],
                });
                sharedWithFile = true;
              }
            }
          } catch (err) {
            // If user canceled the share sheet, stop cleanly without copying.
            if (err instanceof DOMException && err.name === 'AbortError') {
              return;
            }
          }
        }

        if (!sharedWithFile) {
          await navigator.share({
            title: 'VYBE CONNECT',
            text: shareText,
            url: resolvedUrl,
          });
        }
        setStatusKind('success');
        setStatusMessage('Thanks for sharing VYBE CONNECT.');
        return;
      }

      const copiedOk = await copyTextSafely(`${shareText} ${resolvedUrl}`);
      setStatusKind(copiedOk ? 'success' : 'info');
      setStatusMessage(
        copiedOk
          ? 'Share link copied — paste it into WhatsApp, SMS, or social media.'
          : 'Your browser does not open a share menu here. Copy the link or download the QR code.'
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const copiedOk = await copyTextSafely(resolvedUrl);
      setStatusKind(copiedOk ? 'info' : 'error');
      setStatusMessage(
        copiedOk
          ? 'Share sheet unavailable here, so the app link was copied instead.'
          : 'Could not open share sheet. Use Copy Link or Download QR below.'
      );
    } finally {
      setSharing(false);
    }
  };

  const handleDownloadQr = async () => {
    if (downloading) return;
    setDownloading(true);
    setStatusMessage(null);
    try {
      const response = await fetch(VYBE_CONNECT_QR_ASSET);
      if (!response.ok) {
        throw new Error('QR image unavailable');
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = 'vybe-connect-qr.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      setStatusKind('success');
      setStatusMessage('QR code image saved.');
    } catch {
      const link = document.createElement('a');
      link.href = VYBE_CONNECT_QR_ASSET;
      link.download = 'vybe-connect-qr.png';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setStatusKind('info');
      setStatusMessage('Opening QR code download.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-app-qr-title"
      data-testid="share-app-qr-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="relative w-full max-w-sm max-h-[90vh] overflow-y-auto rounded-3xl bg-[#0D1117] border border-vybeCyan/30 shadow-2xl shadow-black/70">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-[#0D1117]/95 backdrop-blur border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-vybeCyan/15 border border-vybeCyan/35 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4 text-vybeCyan" />
            </div>
            <div className="min-w-0">
              <h2
                id="share-app-qr-title"
                className="font-display font-extrabold text-sm text-white truncate"
              >
                Share Vybe Connect
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                Scan the QR code or send the app link
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share QR dialog"
            data-testid="share-app-qr-close"
            className="w-8 h-8 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Official Vybe Connect QR Card */}
          <div className="rounded-2xl overflow-hidden border border-vybeCyan/35 bg-[#070A0F] p-2 shadow-inner">
            <img
              src={VYBE_CONNECT_QR_ASSET}
              alt="Vybe Connect QR code — scan to open Vybe Connect"
              className="w-full h-auto rounded-xl object-contain bg-white"
              loading="eager"
            />
          </div>

          {/* Shareable URL display */}
          <div className="rounded-2xl bg-black/40 border border-white/10 p-2.5 flex items-center gap-2">
            <ExternalLink className="w-4 h-4 text-vybeCyan shrink-0 ml-1" />
            <input
              type="text"
              readOnly
              value={resolvedUrl}
              aria-label="Vybe Connect share link"
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 min-w-0 bg-transparent text-[11px] font-mono text-zinc-200 focus:outline-none truncate"
            />
            <button
              type="button"
              onClick={handleCopyLink}
              data-testid="share-app-copy-link-btn"
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 transition cursor-pointer shrink-0 ${
                copied
                  ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                  : 'bg-white/10 border border-white/15 text-white hover:bg-white/15'
              }`}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          {/* Action buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleShare}
              disabled={sharing}
              data-testid="share-app-native-btn"
              className="px-4 py-3 min-h-[44px] rounded-2xl bg-vybeCyan text-[#05080D] font-extrabold text-xs flex items-center justify-center gap-1.5 hover:brightness-110 transition cursor-pointer disabled:opacity-60"
            >
              <Share2 className="w-4 h-4" />
              <span>{sharing ? 'Sharing...' : 'Share App'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadQr}
              disabled={downloading}
              data-testid="share-app-download-qr-btn"
              className="px-4 py-3 min-h-[44px] rounded-2xl bg-white/8 border border-white/15 text-white font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-white/15 transition cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4 text-vybeCyan" />
              <span>{downloading ? 'Saving...' : 'Download QR'}</span>
            </button>
          </div>

          {statusMessage && (
            <div
              role="status"
              data-testid="share-app-status"
              className={`px-3 py-2 rounded-xl text-[11px] leading-relaxed border text-center ${
                statusKind === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : statusKind === 'error'
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                  : 'bg-vybeCyan/10 border-vybeCyan/30 text-cyan-100'
              }`}
            >
              {statusMessage}
            </div>
          )}

          <p className="text-[11px] text-zinc-500 text-center leading-relaxed">
            Anyone can scan this QR code with their phone camera to open Vybe Connect.
          </p>
        </div>
      </div>
    </div>
  );
}
