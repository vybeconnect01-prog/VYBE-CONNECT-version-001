import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function run() {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  const shellSrc = fs.readFileSync(path.join(root, 'src/components/VybeRefreshSystem.tsx'), 'utf8');
  const firestoreSrc = fs.readFileSync(path.join(root, 'src/lib/vybeFirestore.ts'), 'utf8');
  const pwaSrc = fs.readFileSync(path.join(root, 'src/components/PWAInstallBanner.tsx'), 'utf8');
  const profileSrc = fs.readFileSync(path.join(root, 'src/components/ProfileView.tsx'), 'utf8');
  const inboxSrc = fs.readFileSync(path.join(root, 'src/components/InboxView.tsx'), 'utf8');
  const creatorProfileSrc = fs.readFileSync(path.join(root, 'src/components/CreatorProfileView.tsx'), 'utf8');
  const soundsSrc = fs.readFileSync(path.join(root, 'src/components/SoundsDiscoverView.tsx'), 'utf8');

  // 1. Firestore published videos must load automatically on boot/reload/auth-settle, not only on manual refresh
  assert(
    !appSrc.includes('if (isManual && activeUid) {\n          firestoreVideosPromise = loadLatestPublishedVideosFromFirestore'),
    'App.tsx must not restrict Firestore video hydration to manual refreshes while signed in'
  );
  assert(
    !appSrc.includes('const firestoreVideos = isManual ? await firestoreVideosPromise : [];'),
    'App.tsx must await Firestore videos on automatic hydration passes as well as manual refreshes'
  );
  assert(
    appSrc.includes('loadLatestPublishedVideosWithStatus(activeUid, 100)') ||
      appSrc.includes('loadLatestPublishedVideosFromFirestore(activeUid, 100)'),
    'App.tsx must call loadLatestPublishedVideosWithStatus or loadLatestPublishedVideosFromFirestore'
  );

  // 2. mapFirestoreVideoDoc must preserve 4K resolution and maxQuality fields across app updates
  for (const field of ['width:', 'height:', 'sourceWidth:', 'sourceHeight:', 'maxQuality:']) {
    const idx = firestoreSrc.indexOf('function mapFirestoreVideoDoc');
    assert(idx !== -1, 'mapFirestoreVideoDoc must exist');
    const slice = firestoreSrc.slice(idx, idx + 2500);
    assert(slice.includes(field), `mapFirestoreVideoDoc must restore ${field}`);
  }

  // 3. VybeRefreshSystem implements top-edge sync bar, elastic radial ring, haptic threshold, and retry notice
  assert(shellSrc.includes('data-testid="vybe-top-sync-bar"'), 'VybeRefreshSystem must render top-edge sync bar');
  assert(shellSrc.includes('data-testid="vybe-elastic-refresh-indicator"'), 'VybeRefreshSystem must render elastic radial pull ring');
  assert(shellSrc.includes('VYBE_REFRESH_THRESHOLD_PX = 72'), 'VybeRefreshSystem must define elastic pull threshold');
  assert(shellSrc.includes('navigator.vibrate'), 'VybeRefreshSystem must support optional Android haptic tick');
  assert(shellSrc.includes('Updated'), 'VybeRefreshSystem must show brief Updated confirmation');
  assert(shellSrc.includes('Retry'), 'VybeRefreshSystem must include Retry action on error');

  // 4. App.tsx wraps non-Feed views in VybeRefreshSurface backed by handleRefreshSection + background resume sync
  assert(appSrc.includes('<VybeRefreshSurface'), 'App.tsx must wrap non-home sections in VybeRefreshSurface');
  assert(appSrc.includes('handleRefreshSection(activeSection)'), 'App.tsx must wire handleRefreshSection');
  assert(appSrc.includes('getSectionLabel(activeSection)'), 'App.tsx must pass section labels');
  assert(appSrc.includes('visibilitychange'), 'App.tsx must silently refresh stale content on app resume');

  // 5. Header refresh buttons preserved where requested; removed from Profile and restored clean Inbox headers
  assert(!profileSrc.includes('<VybeRefreshButton'), 'ProfileView header must not render refresh icon button');
  assert(!inboxSrc.includes('<VybeRefreshButton'), 'InboxView header must match restored clean layout without refresh icon button');
  assert(creatorProfileSrc.includes('<VybeRefreshButton'), 'CreatorProfileView must include VybeRefreshButton');
  assert(soundsSrc.includes('<VybeRefreshButton'), 'SoundsDiscoverView must include VybeRefreshButton');

  // 6. PWA Update Ready pill remains intact
  assert(pwaSrc.includes('text-vybeCyan'), 'PWA update pill must use cyan RefreshCw');

  console.log('ALL APP REFRESH & FIRESTORE RESTORE TESTS PASSED (6/6)');
}

run();
