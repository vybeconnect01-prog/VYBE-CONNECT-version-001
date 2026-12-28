# Vybe Connect — Scalable Storage Capacity Plan (200 TB → 1 PB)

**Status:** Technical Proposal & Local Zero-Cost Optimizations Only (No Production Changes or Deployments Applied)  
**Infrastructure Preserved:** Firebase Auth, Cloud Firestore (`ai-studio-vybeconnect-0f1ebdcb-9084-441c-b173-e24a4d541e79`), Firebase Storage (`gen-lang-client-0003053036.firebasestorage.app`), Express/WebSocket backend on Railway.  
**Initial Expansion Target:** **200 TB** (200,000 GB SI)  
**Future Expansion Target:** **1 PB** (1,000 TB / 1,000,000 GB SI)

---

## 1. Existing Storage Audit Snapshot (Read-Only)

Measured directly from the current workspace and staging SQLite database (`.vybe-data/vybe.staging.sqlite`):

| Metric | Observed Value | Notes |
| --- | ---: | --- |
| Registered accounts (`user_accounts`) | 1 | Staging environment snapshot |
| Social posts (`social_posts`) | 0 | No production feed media in local DB |
| Cataloged `media_assets` | 0 (0 B) | No active Firebase/local catalog rows |
| Durability blobs (`media_blobs`) | 0 (0 B) | Empty |
| Private encrypted files (`private_media_files`) | 0 (0 B) | Empty |
| Audio catalog (`platform_sounds`) | 0 (0 B) | Empty |
| Local upload files (`.vybe-data/uploads/`) | 9 test files (~7.9 KB raw / 11 KB on disk) | 3 MP4s (2,309 B each), 3 JPG thumbs (246 B each), 3 PNGs (67 B each) |
| Private upload dir (`.vybe-data/private-uploads/`) | 0 B | Empty |
| SQLite staging DB + WAL + SHM | ~3.7 MB | Schema + indexes + diagnostics |
| Current Firebase Storage alert baseline | 5 GB | Retained in `getAdminStorageSummary()` for immediate Spark/baseline safety |

**Audit Gap:** Because this workspace contains only staging test fixtures (no live production Firebase Storage usage or multi-month user upload history), exact calendar projections to 200 TB and 1 PB cannot be derived from current staging volume alone. Both the live `capacityPlan` telemetry and the scenario table below calculate runway dynamically from real activity once production traffic accumulates.

---

## 2. Activity-Based Growth Scenarios (Planning Estimates)

Assumptions for a short-form vertical video platform (after existing image compression and H.264/AAC encoding, average creator post + thumbnail + renditions ≈ **18 MB** blended; 1080p/4K creators higher, 360p/photo posts lower):

| Scenario | Monthly Active Creators Uploading | Avg Uploads / Creator / Mo | Monthly New Media | Time to 200 TB | Time to 1 PB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Early Growth | 2,000 | 8 | ~288 GB / mo | ~57 yrs | ~289 yrs |
| Scaling | 25,000 | 12 | ~5.4 TB / mo | ~3.1 yrs | ~15.4 yrs |
| Viral / Regional Scale | 100,000 | 15 | ~27 TB / mo | ~7.4 mos | ~3.1 yrs |
| High-Volume 4K Mix (avg ~45 MB/post) | 100,000 | 15 | ~67.5 TB / mo | ~3.0 mos | ~1.2 yrs |

*Actual time-to-target will be computed live from the rolling 7-day average upload rate in `GET /api/admin/storage/summary` (`summary.capacityPlan.estimatedDaysToInitialTarget` and `estimatedDaysToFutureTarget`).*

---

## 3. Zero-Cost Optimizations Applied Locally (Ready Today)

No paid infrastructure was added and zero existing media was migrated:

1. **Immutable `Cache-Control` Metadata (`src/lib/mediaUpload.ts`)**:
   - Content-addressed public media (`videos`, `images`, `avatars`, `covers`, `thumbnails`, `audio`, `artwork`, `models3d`) now upload with `public, max-age=31536000, immutable` to stop repeat conditional revalidation requests against Firebase Storage.
   - Sensitive `documents` and `private` visibility uploads now strictly receive `private, max-age=0, no-store`.
2. **Firebase Download URL Caching & Request Deduplication (`src/lib/mediaUpload.ts`)**:
   - `resolveFirebaseStorageDownloadUrl(storagePath)` now caches resolved HTTPS download URLs (30-min TTL, bounded 300 entries) and deduplicates concurrent in-flight `getDownloadURL` lookups. Exported `clearFirebaseDownloadUrlCache()` for clean reset on logout/maintenance.
3. **Service Worker Image/Poster Caching (`vite.config.ts`)**:
   - Fixed `vybe-poster-cache` regex to match URL-encoded Firebase Storage paths (`%2Fthumbnails%2F`, `%2Favatars%2F`, `%2Fcovers%2F`, `%2Fimages%2F`) and switched from `StaleWhileRevalidate` to **`CacheFirst`** (200 entries, 30-day TTL), eliminating redundant background downloads on feed scrolls.
   - Added `vybe-local-thumbs-cache` (`CacheFirst`, 150 entries, 30-day TTL) for `/uploads/thumbs/*`.
4. **Immutable Audio Streaming Headers (`server.ts`)**:
   - Updated `/api/sounds/file/:id` from `public, max-age=604800` to `public, max-age=604800, immutable` to match `/uploads/*`.
5. **Capacity & Cost Telemetry (`src/lib/storageCapacity.ts`, `server/store.ts`)**:
   - Added `capacityPlan` (additive, non-breaking) to `GET /api/admin/storage/summary`, defaulting to **200 TB** initial target and **1 PB** future target (configurable via `STORAGE_TARGET_INITIAL_TB` and `STORAGE_TARGET_FUTURE_PB`). Existing 5 GB alert baseline remains intact.
   - Prepared `buildPartitionedObjectPath(..., { version: 'v2' })` (`vybe-uploads/v2/{folder}/{yyyy}/{mm}/{uid}/{timestamp}_{sha10}_{file}`) without changing existing v1 uploads or breaking `storage.rules`.

---

## 4. Future-Compatible Gradual Expansion Architecture (No Replacements)

Firebase Storage runs on **Google Cloud Storage (GCS)** under the hood, which scales natively to exabytes with **zero physical servers** and **zero migration** of existing media:

- **Phase 1 — Foundation (0 → 10 TB, Current Cost: Free / Usage-Only)**
  - Keep the single default bucket `gen-lang-client-0003053036.firebasestorage.app`.
  - Rely on existing client image compression, SHA-256 deduplication (`<=48 MB`), adaptive playback (`360p`–`2160p`), `immutable` headers, URL-cache dedupe, and orphan cleanup.
  - Monitor `summary.capacityPlan` in the Admin Dashboard.
- **Phase 2 — Gradual Scale (10 TB → 200 TB, Approval Required)**
  - Enable **GCS Object Lifecycle Management** rules on the same bucket (no file moves required):
    - `0–30 days` (hot feeds, avatars, thumbnails, active sounds) → **Standard**
    - `31–90 days` → **Nearline**
    - `91–365 days` → **Coldline**
    - `>365 days` (original 4K masters / rarely viewed clips) → **Archive**
  - Switch new uploads to `version: 'v2'` UTC date-partitioned prefixes (`vybe-uploads/v2/{folder}/{yyyy}/{mm}/...`) after updating `storage.rules` (v1 reads remain untouched forever).
  - Add a **Google Cloud CDN** front end over a GCS backend bucket for public video/poster playback to drop egress from `~$0.12/GB` to `~$0.08/GB` on cached hits.
  - Stop storing large public blobs in Railway SQLite durability mirror (`media_blobs`) above configurable size threshold so Railway disk stays lean and inexpensive.
- **Phase 3 — Multi-Bucket Petabyte Scale (200 TB → 1 PB, Approval Required)**
  - Attach additional regional GCS buckets inside the **same Firebase project** (no Firebase replacement, no data migration of old objects) partitioned by region/year/tier (e.g., `vybe-media-hot-2027`, `vybe-media-archive-2027`).
  - Route uploads using a `bucketId` column in `media_assets` / Firestore post metadata while keeping older objects served from their original bucket.
  - Evaluate **committed-use/volume agreements** with Google Cloud and regional **HLS/DASH segmented streaming** for popular videos (`>1,000` views) to cut redundant 4K full-file egress.

---

## 5. Monthly Cost Estimate (Google Cloud Storage / Firebase Baseline, USD)

Representative US regional rates (actual billing varies by bucket region, dual/multi-region choice, Class A/B operations, minimum retention windows, and retrieval fees for Nearline/Coldline/Archive):

- **Standard (Regional GCS):** `$0.020 / GB / mo` (Firebase multi-region default: `~$0.026 / GB / mo`)
- **Nearline (30d min):** `$0.010 / GB / mo`
- **Coldline (90d min):** `$0.004 / GB / mo`
- **Archive (365d min):** `$0.0012 / GB / mo`
- **Lifecycle Target Mix:** 25% Standard · 30% Nearline · 30% Coldline · 15% Archive

### Storage-Only Monthly Cost

| Capacity | All-Standard (Firebase Default `$0.026/GB`) | All-Standard (Regional `$0.020/GB`) | Lifecycle-Tiered Mix | Monthly Savings vs Default | Annualized Tiered |
| --- | ---: | ---: | ---: | ---: | ---: |
| **200 TB** (Initial) | $5,200 / mo | $4,000 / mo | **$1,876 / mo** | **$3,324 / mo (63.9%)** | **$22,512 / yr** |
| **1 PB** (1,000 TB Future) | $26,000 / mo | $20,000 / mo | **$9,380 / mo** | **$16,620 / mo (63.9%)** | **$112,560 / yr** |

*Breakdown at 200 TB (Tiered):* Standard 50 TB ($1,000) · Nearline 60 TB ($600) · Coldline 60 TB ($240) · Archive 30 TB ($36).  
*Breakdown at 1 PB (Tiered):* Standard 250 TB ($5,000) · Nearline 300 TB ($3,000) · Coldline 300 TB ($1,200) · Archive 150 TB ($180).

### Bandwidth / Egress Estimate (Illustrative 80% CDN Cache Hit Ratio)

| Monthly Video Egress | Direct GCS (`$0.12/GB`) | With Cloud CDN (80% hit @ `$0.08/GB`, 20% origin @ `$0.12/GB`) | Estimated Savings |
| --- | ---: | ---: | ---: |
| **200 TB / mo** | $24,000 / mo | **$17,600 / mo** | **$6,400 / mo (26.7%)** |
| **1,000 TB (1 PB) / mo** | $120,000 / mo | **$88,000 / mo** | **$32,000 / mo (26.7%)** |

*Important Cost Caveat:* At short-video scale, **egress dominates storage cost by 5×–10×**. Prioritizing aggressive caching (`immutable`, `CacheFirst`), adaptive bitrate step-downs (`360p`/`480p` on slow/mobile connections), smart next-video preload gating, and Cloud CDN yields the single largest real-world cost reduction.

*Additional Line Items Not Included Above:* Nearline/Coldline/Archive per-GB retrieval fees (only charged on reads of older tiers), GCS Class A/B API ops, optional Cloud CDN cache-fill/request charges, and any Firebase/Railway base plans.

---

## 6. Approval-Gated Next Steps (Nothing Applied in Production Yet)

1. Review live production Firebase Storage usage in Google Cloud Console (`gen-lang-client-0003053036`) to replace staging's 0 MB baseline with actual GB/month growth and egress data.
2. When approaching **>1 TB** live storage: approve GCS Object Lifecycle policies on a non-production test prefix first.
3. When approaching **>10 TB** live storage or significant video egress: approve Google Cloud CDN setup + optional v2 partitioned `storage.rules` update (preserving v1 read access).
4. When approaching **>100–200 TB**: approve secondary regional buckets inside the same Firebase project for smooth scaling toward 1 PB.
