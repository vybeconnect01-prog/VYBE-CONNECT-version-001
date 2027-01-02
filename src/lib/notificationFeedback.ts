import {
  NotificationCategoryId,
  NotificationToneId,
  UserNotificationPreferences,
  VibrationIntensity,
  VibrationPatternId,
  scaleVibrationPattern,
} from '../data/notificationCatalogue';

// Unified Web Audio API notification tone + vibration controller with overlap prevention,
// active-call suppression, active-conversation suppression, dedup/cooldown, and ringtone loops.
class NotificationFeedbackEngine {
  private ctx: AudioContext | null = null;
  private isTonePlaying = false;
  private toneEndTimer: number | null = null;
  private ringtoneTimer: number | null = null;
  private vibrationTimer: number | null = null;
  private activeRingtoneMode: 'video' | 'voice' | null = null;
  private lastPlayedByCategory = new Map<string, number>();
  private seenEventIds = new Set<string>();
  private inCall = false;
  private activeThreadId: string | null = null;
  private currentUserUid: string | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public unlockAudio(): void {
    this.ensureContext();
  }

  public isVibrationSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  public setInActiveCall(active: boolean): void {
    this.inCall = active;
    if (active) {
      this.stopIncomingRingtone();
    }
  }

  public setActiveConversationThread(threadId: string | null): void {
    this.activeThreadId = threadId ? String(threadId).trim() : null;
  }

  public setCurrentUserUid(uid: string | null): void {
    if (this.currentUserUid !== uid) {
      this.currentUserUid = uid;
      this.seenEventIds.clear();
      this.lastPlayedByCategory.clear();
      this.stopIncomingRingtone();
    }
  }

  public resetForTests(): void {
    this.seenEventIds.clear();
    this.lastPlayedByCategory.clear();
    this.inCall = false;
    this.activeThreadId = null;
    this.stopIncomingRingtone();
  }

  public playTone(toneId: NotificationToneId, opts?: { forcePreview?: boolean }): boolean {
    if (toneId === 'silent') return false;
    if (!opts?.forcePreview && (this.isTonePlaying || this.activeRingtoneMode)) {
      return false; // Prevent overlapping tones
    }
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state !== 'running' && !opts?.forcePreview) {
      return false; // Respect browser autoplay restrictions gracefully
    }

    const now = ctx.currentTime;
    const playNote = (
      freq: number,
      delay: number,
      dur: number,
      type: OscillatorType,
      vol: number,
      endFreq?: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);
      if (endFreq) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + delay + dur);
      }
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(vol, now + delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    let durationMs = 350;
    try {
      switch (toneId) {
        case 'vybe_signature':
          playNote(523.25, 0, 0.16, 'sine', 0.1);
          playNote(659.25, 0.09, 0.18, 'triangle', 0.09);
          playNote(783.99, 0.18, 0.28, 'sine', 0.11);
          playNote(1046.5, 0.28, 0.34, 'sine', 0.07);
          durationMs = 640;
          break;
        case 'soft_chat':
          playNote(587.33, 0, 0.12, 'sine', 0.09);
          playNote(783.99, 0.08, 0.18, 'sine', 0.08);
          durationMs = 320;
          break;
        case 'welcome_chime':
          playNote(440, 0, 0.18, 'sine', 0.09);
          playNote(659.25, 0.12, 0.26, 'triangle', 0.09);
          durationMs = 420;
          break;
        case 'subtle_pop':
          playNote(420, 0, 0.09, 'sine', 0.08, 690);
          durationMs = 180;
          break;
        case 'soft_tap':
          playNote(320, 0, 0.06, 'sine', 0.06, 200);
          durationMs = 140;
          break;
        case 'sparkle_chime':
          [659.25, 880, 1046.5, 1318.5].forEach((f, i) =>
            playNote(f, i * 0.055, 0.24, 'triangle', 0.09)
          );
          durationMs = 520;
          break;
        case 'live_alert':
          playNote(523.25, 0, 0.12, 'triangle', 0.1);
          playNote(783.99, 0.14, 0.12, 'triangle', 0.1);
          playNote(1046.5, 0.28, 0.24, 'sine', 0.1);
          durationMs = 560;
          break;
        case 'ringtone_video':
          [587.33, 783.99, 987.77, 783.99].forEach((f, i) =>
            playNote(f, i * 0.11, 0.14, 'triangle', 0.1)
          );
          durationMs = 580;
          break;
        case 'ringtone_voice':
          playNote(440, 0, 0.22, 'sine', 0.11);
          playNote(554.37, 0.04, 0.22, 'sine', 0.06);
          playNote(440, 0.28, 0.22, 'sine', 0.11);
          playNote(554.37, 0.32, 0.22, 'sine', 0.06);
          durationMs = 600;
          break;
        case 'short_ping':
          playNote(880, 0, 0.14, 'sine', 0.08);
          durationMs = 220;
          break;
        case 'gentle_pop':
          playNote(500, 0, 0.08, 'sine', 0.06, 760);
          durationMs = 160;
          break;
        case 'confirm_tone':
          playNote(523.25, 0, 0.14, 'sine', 0.09);
          playNote(659.25, 0.12, 0.22, 'sine', 0.09);
          durationMs = 400;
          break;
        case 'system_alert':
          playNote(698.46, 0, 0.16, 'triangle', 0.1);
          playNote(523.25, 0.18, 0.24, 'triangle', 0.09);
          durationMs = 480;
          break;
      }
    } catch {
      return false;
    }

    this.isTonePlaying = true;
    if (this.toneEndTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.toneEndTimer);
    }
    if (typeof window !== 'undefined') {
      this.toneEndTimer = window.setTimeout(() => {
        this.isTonePlaying = false;
        this.toneEndTimer = null;
      }, durationMs);
    } else {
      this.isTonePlaying = false;
    }
    return true;
  }

  public triggerVibration(patternId: VibrationPatternId, intensity: VibrationIntensity): boolean {
    if (patternId === 'none' || !this.isVibrationSupported()) return false;
    const scaled = scaleVibrationPattern(patternId, intensity);
    if (scaled.length === 0) return false;
    try {
      return Boolean(navigator.vibrate(scaled));
    } catch {
      return false;
    }
  }

  public startIncomingRingtone(
    mode: 'video' | 'voice',
    prefs: UserNotificationPreferences
  ): void {
    if (this.inCall || prefs.doNotDisturb) return;
    this.stopIncomingRingtone();
    this.activeRingtoneMode = mode;

    const categoryId: NotificationCategoryId =
      mode === 'video' ? 'incoming_video_call' : 'incoming_voice_call';
    const catPref = prefs.categories[categoryId];

    const ringOnce = () => {
      if (this.activeRingtoneMode !== mode || this.inCall || prefs.doNotDisturb) return;
      if (prefs.masterSoundEnabled && catPref.soundEnabled) {
        this.playTone(catPref.tone, { forcePreview: false });
      }
      if (prefs.masterVibrationEnabled && prefs.callVibrationEnabled && catPref.vibrationEnabled) {
        this.triggerVibration(catPref.vibrationPattern, prefs.vibrationIntensity);
      }
    };

    ringOnce();
    if (typeof window !== 'undefined') {
      this.ringtoneTimer = window.setInterval(ringOnce, 2200);
    }
  }

  public stopIncomingRingtone(): void {
    this.activeRingtoneMode = null;
    if (this.ringtoneTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.ringtoneTimer);
      this.ringtoneTimer = null;
    }
    if (this.vibrationTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.vibrationTimer);
      this.vibrationTimer = null;
    }
    if (this.isVibrationSupported()) {
      try {
        navigator.vibrate(0);
      } catch {
        // ignore cancel failure
      }
    }
  }

  /**
   * Smart event dispatcher enforcing:
   * - Duplicate prevention (eventId cache)
   * - Self-action suppression (actorUid === currentUserUid)
   * - Do Not Disturb & Master toggles
   * - Active-call suppression (never interrupt active calls)
   * - Active-conversation & per-thread mute suppression
   * - Anti-spam cooldown per category (750ms)
   */
  public notify(params: {
    category: NotificationCategoryId;
    eventId?: string;
    actorUid?: string | null;
    threadId?: string | null;
    prefs: UserNotificationPreferences;
  }): { playedSound: boolean; vibrated: boolean; suppressedReason?: string } {
    const { category, eventId, actorUid, threadId, prefs } = params;

    if (eventId) {
      if (this.seenEventIds.has(eventId)) {
        return { playedSound: false, vibrated: false, suppressedReason: 'duplicate' };
      }
      this.seenEventIds.add(eventId);
      if (this.seenEventIds.size > 400) {
        const oldest = this.seenEventIds.values().next().value;
        if (oldest) this.seenEventIds.delete(oldest);
      }
    }

    if (actorUid && this.currentUserUid && actorUid === this.currentUserUid) {
      return { playedSound: false, vibrated: false, suppressedReason: 'self_action' };
    }

    if (prefs.doNotDisturb) {
      return { playedSound: false, vibrated: false, suppressedReason: 'dnd' };
    }

    if (this.inCall && category !== 'incoming_video_call' && category !== 'incoming_voice_call') {
      return { playedSound: false, vibrated: false, suppressedReason: 'active_call' };
    }

    if (category === 'direct_message' && threadId) {
      if (this.activeThreadId && this.activeThreadId === threadId) {
        return { playedSound: false, vibrated: false, suppressedReason: 'active_conversation' };
      }
      if (prefs.mutedConversations[threadId]) {
        return { playedSound: false, vibrated: false, suppressedReason: 'conversation_muted' };
      }
    }

    const nowMs = Date.now();
    const lastMs = this.lastPlayedByCategory.get(category) || 0;
    if (nowMs - lastMs < 750) {
      return { playedSound: false, vibrated: false, suppressedReason: 'cooldown' };
    }
    this.lastPlayedByCategory.set(category, nowMs);

    const catPref = prefs.categories[category];
    const isCall = category === 'incoming_video_call' || category === 'incoming_voice_call';

    let playedSound = false;
    let vibrated = false;

    if (prefs.masterSoundEnabled && catPref.soundEnabled && catPref.tone !== 'silent') {
      playedSound = this.playTone(catPref.tone);
    }

    if (
      prefs.masterVibrationEnabled &&
      catPref.vibrationEnabled &&
      (!isCall || prefs.callVibrationEnabled)
    ) {
      vibrated = this.triggerVibration(catPref.vibrationPattern, prefs.vibrationIntensity);
    }

    return { playedSound, vibrated };
  }
}

export const notificationFeedback = new NotificationFeedbackEngine();
