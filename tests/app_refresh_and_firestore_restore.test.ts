import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function run() {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  const shellSrc = fs.readFileSync(path.join(root, 'src/components/AppRefreshShell.tsx'), 'utf8');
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

  // 3. AppRefreshShell matches FeedView pull-to-refresh pill, cyan spinner, and retry error banner
  assert(shellSrc.includes('Pull to refresh'), 'AppRefreshShell must show Pull to refresh');
  assert(shellSrc.includes('Release to refresh'), 'AppRefreshShell must show Release to refresh');
  assert(shellSrc.includes('Refreshing ${label}...'), 'AppRefreshShell must show Refreshing state');
  assert(shellSrc.includes('bg-obsidian/90 border border-white/15 backdrop-blur-md'), 'AppRefreshShell must match Feed glass pill style');
  assert(shellSrc.includes('text-vybeCyan'), 'AppRefreshShell must use cyan RefreshCw icon');
  assert(shellSrc.includes('Retry'), 'AppRefreshShell must include Retry action on error');
  assert(shellSrc.includes('APP_REFRESH_PULL_TRIGGER_PX = 68'), 'AppRefreshShell must match Feed pull threshold');

  // 4. App.tsx wraps all non-Feed views in AppRefreshShell backed by handleRefreshAppSection
  assert(appSrc.includes('<AppRefreshShell'), 'App.tsx must wrap non-home sections in AppRefreshShell');
  assert(appSrc.includes('handleRefreshAppSection(activeSection)'), 'App.tsx must wire handleRefreshAppSection');
  assert(appSrc.includes('getSectionRefreshLabel(activeSection)'), 'App.tsx must display section-specific refresh labels');

  // 5. Key section headers include FeedStyleRefreshButton
  assert(profileSrc.includes('<FeedStyleRefreshButton'), 'ProfileView must include FeedStyleRefreshButton');
  assert(inboxSrc.includes('<FeedStyleRefreshButton'), 'InboxView must include FeedStyleRefreshButton');
  assert(creatorProfileSrc.includes('<FeedStyleRefreshButton'), 'CreatorProfileView must include FeedStyleRefreshButton');
  assert(soundsSrc.includes('<FeedStyleRefreshButton'), 'SoundsDiscoverView must include FeedStyleRefreshButton');

  // 6. PWA Update Ready pill matches Feed refresh glass pill style
  assert(pwaSrc.includes('bg-obsidian/90 border border-white/15 backdrop-blur-md'), 'PWA update pill must match Feed refresh glass pill');
  assert(pwaSrc.includes('text-vybeCyan'), 'PWA update pill must use cyan RefreshCw');

  console.log('ALL APP REFRESH & FIRESTORE RESTORE TESTS PASSED (6/6)');
}

run();
