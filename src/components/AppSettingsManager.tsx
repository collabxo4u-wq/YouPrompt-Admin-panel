import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';
import { RotateCcw, Save, Sparkles } from 'lucide-react';
import {
  handleFirestoreError,
  OperationType,
  parseFirestoreErrorMessage,
  withWriteTimeout,
} from '../firebase';
import {
  ADMOB_TEST_IDS,
  type AppConfigSettings,
  DEFAULT_APP_CONFIG,
  SCHEMA_LIMITS,
} from '../types';
import { normalizeUrlInput } from '../utils/mediaUrl';

interface AppSettingsManagerProps {
  db: Firestore;
  settings: AppConfigSettings;
  hasRemoteDoc: boolean;
  loading: boolean;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function AppSettingsManager({
  db,
  settings,
  hasRemoteDoc,
  loading,
  onNotify,
}: AppSettingsManagerProps) {
  const [form, setForm] = useState<AppConfigSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const isDirty = JSON.stringify(form) !== JSON.stringify(settings);

  const clampNum = (val: string, fallback: number) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.round(n) : fallback;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const payload = {
      // Home Page & Top Featured Controls
      showFeaturedSection: Boolean(form.showFeaturedSection),
      featuredSectionTitle:
        form.featuredSectionTitle.trim() || DEFAULT_APP_CONFIG.featuredSectionTitle,
      featuredMaxItems: Math.max(
        SCHEMA_LIMITS.FEATURED_MAX_ITEMS_MIN,
        Math.min(
          SCHEMA_LIMITS.FEATURED_MAX_ITEMS_MAX,
          Math.round(form.featuredMaxItems || DEFAULT_APP_CONFIG.featuredMaxItems)
        )
      ),
      featuredAutoScrollMs: Math.max(
        SCHEMA_LIMITS.FEATURED_SCROLL_MIN,
        Math.min(
          SCHEMA_LIMITS.FEATURED_SCROLL_MAX,
          Math.round(form.featuredAutoScrollMs || DEFAULT_APP_CONFIG.featuredAutoScrollMs)
        )
      ),
      showHomePhotoSection: Boolean(form.showHomePhotoSection),
      homePhotoSectionTitle:
        form.homePhotoSectionTitle.trim() || DEFAULT_APP_CONFIG.homePhotoSectionTitle,
      homePhotoMaxItems: Math.max(
        SCHEMA_LIMITS.HOME_ROW_MAX_ITEMS_MIN,
        Math.min(
          SCHEMA_LIMITS.HOME_ROW_MAX_ITEMS_MAX,
          Math.round(form.homePhotoMaxItems)
        )
      ),
      showHomeVideoSection: Boolean(form.showHomeVideoSection),
      homeVideoSectionTitle:
        form.homeVideoSectionTitle.trim() || DEFAULT_APP_CONFIG.homeVideoSectionTitle,
      homeVideoMaxItems: Math.max(
        SCHEMA_LIMITS.HOME_ROW_MAX_ITEMS_MIN,
        Math.min(
          SCHEMA_LIMITS.HOME_ROW_MAX_ITEMS_MAX,
          Math.round(form.homeVideoMaxItems)
        )
      ),
      homeSeeAllLabel: form.homeSeeAllLabel.trim() || DEFAULT_APP_CONFIG.homeSeeAllLabel,
      // Video & Images Feed Pagination & Ad Rules
      adsEnabled: Boolean(form.adsEnabled),
      interstitialClickInterval: Math.max(
        0,
        Math.min(100, Math.round(form.interstitialClickInterval))
      ),
      videoInitialPosts: Math.max(1, Math.min(200, Math.round(form.videoInitialPosts))),
      videoPostsPerLoad: Math.max(1, Math.min(200, Math.round(form.videoPostsPerLoad))),
      videoNativeAdInterval: Math.max(
        0,
        Math.min(100, Math.round(form.videoNativeAdInterval))
      ),
      imagesInitialPosts: Math.max(1, Math.min(200, Math.round(form.imagesInitialPosts))),
      imagesPostsPerLoad: Math.max(1, Math.min(200, Math.round(form.imagesPostsPerLoad))),
      imagesNativeAdInterval: Math.max(
        0,
        Math.min(100, Math.round(form.imagesNativeAdInterval))
      ),
      // AdMob Unit IDs
      nativeAdUnitId: form.nativeAdUnitId.trim(),
      interstitialAdUnitId: form.interstitialAdUnitId.trim(),
      rewardedAdUnitId: form.rewardedAdUnitId.trim(),
      // Tool & 3-Dot Overflow Menu Links
      flowUrl: normalizeUrlInput(form.flowUrl),
      geminiUrl: normalizeUrlInput(form.geminiUrl),
      chatgptUrl: normalizeUrlInput(form.chatgptUrl),
      whatsappChannelUrl: normalizeUrlInput(form.whatsappChannelUrl),
      privacyPolicyUrl: normalizeUrlInput(form.privacyPolicyUrl),
      privacyPolicyBody: form.privacyPolicyBody,
      rateUsUrl: normalizeUrlInput(form.rateUsUrl),
      shareAppText: form.shareAppText,
      ...(settings.nativeAdInterval !== undefined
        ? { nativeAdInterval: settings.nativeAdInterval }
        : {}),
      ...(settings.postsPerLoad !== undefined
        ? { postsPerLoad: settings.postsPerLoad }
        : {}),
    };

    if (
      payload.featuredSectionTitle.length > SCHEMA_LIMITS.SECTION_TITLE_MAX ||
      payload.homePhotoSectionTitle.length > SCHEMA_LIMITS.SECTION_TITLE_MAX ||
      payload.homeVideoSectionTitle.length > SCHEMA_LIMITS.SECTION_TITLE_MAX
    ) {
      setError(`Section titles cannot exceed ${SCHEMA_LIMITS.SECTION_TITLE_MAX} characters.`);
      return;
    }
    if (payload.homeSeeAllLabel.length > SCHEMA_LIMITS.SEE_ALL_LABEL_MAX) {
      setError(`See All label cannot exceed ${SCHEMA_LIMITS.SEE_ALL_LABEL_MAX} characters.`);
      return;
    }
    if (
      payload.nativeAdUnitId.length > SCHEMA_LIMITS.AD_UNIT_ID_MAX ||
      payload.interstitialAdUnitId.length > SCHEMA_LIMITS.AD_UNIT_ID_MAX ||
      payload.rewardedAdUnitId.length > SCHEMA_LIMITS.AD_UNIT_ID_MAX
    ) {
      setError(`Ad Unit IDs cannot exceed ${SCHEMA_LIMITS.AD_UNIT_ID_MAX} characters.`);
      return;
    }

    const urls = [
      { label: 'Flow URL', val: payload.flowUrl },
      { label: 'Gemini URL', val: payload.geminiUrl },
      { label: 'ChatGPT URL', val: payload.chatgptUrl },
      { label: 'WhatsApp Channel URL', val: payload.whatsappChannelUrl },
      { label: 'Privacy Policy URL', val: payload.privacyPolicyUrl },
      { label: 'Rate Us URL', val: payload.rateUsUrl },
    ];
    for (const u of urls) {
      if (u.val.length > SCHEMA_LIMITS.URL_MAX) {
        setError(`${u.label} cannot exceed ${SCHEMA_LIMITS.URL_MAX} characters.`);
        return;
      }
    }

    if (payload.privacyPolicyBody.length > SCHEMA_LIMITS.PRIVACY_BODY_MAX) {
      setError(`Privacy Policy body cannot exceed ${SCHEMA_LIMITS.PRIVACY_BODY_MAX} characters.`);
      return;
    }
    if (payload.shareAppText.length > SCHEMA_LIMITS.SHARE_TEXT_MAX) {
      setError(`Share App text cannot exceed ${SCHEMA_LIMITS.SHARE_TEXT_MAX} characters.`);
      return;
    }

    setSaving(true);
    const docPath = 'app_config/settings';
    try {
      try {
        await withWriteTimeout(
          setDoc(
            doc(db, 'app_config', 'settings'),
            {
              ...payload,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          ),
          'Saving settings'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, docPath);
      }
      setForm((prev) => ({ ...prev, ...payload }));
      onNotify('success', 'Saved settings to app_config/settings.');
    } catch (err) {
      const msg = parseFirestoreErrorMessage(err, 'Failed to save app settings.');
      setError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        {[1, 2, 3, 4].map((s) => (
          <div
            key={s}
            className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-4 animate-pulse"
          >
            <div className="h-5 w-48 rounded bg-slate-800" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-10 rounded bg-slate-800/70" />
              <div className="h-10 rounded bg-slate-800/70" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6 pb-20">
      {!hasRemoteDoc && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-5 py-3.5 text-xs text-amber-200 leading-relaxed">
          Document <span className="font-mono font-medium">app_config/settings</span> does not exist yet in this database. Saving below will create it with your configured values.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-3.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* 1. Home Page & Top Featured Controls */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
        <div className="pb-4 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            1. Home Page &amp; Top Featured Controls
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Section toggles, headings, item caps, auto-scroll speed, and &ldquo;See All &gt;&rdquo; label on the Android Home screen.
          </p>
        </div>

        {/* Top Featured Slider row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-slate-800 bg-[#0B0F17] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.showFeaturedSection}
              onChange={(e) =>
                setForm((p) => ({ ...p, showFeaturedSection: e.target.checked }))
              }
              className="w-4 h-4 rounded border-slate-600 bg-[#111827] text-blue-600 focus:ring-blue-500"
            />
            <span className="text-xs font-medium text-slate-200">
              showFeaturedSection
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              featuredSectionTitle
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.SECTION_TITLE_MAX}
              value={form.featuredSectionTitle}
              onChange={(e) =>
                setForm((p) => ({ ...p, featuredSectionTitle: e.target.value }))
              }
              placeholder="Featured"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              featuredMaxItems (1–20)
            </label>
            <input
              type="number"
              min={SCHEMA_LIMITS.FEATURED_MAX_ITEMS_MIN}
              max={SCHEMA_LIMITS.FEATURED_MAX_ITEMS_MAX}
              value={form.featuredMaxItems}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  featuredMaxItems: clampNum(
                    e.target.value,
                    DEFAULT_APP_CONFIG.featuredMaxItems
                  ),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              featuredAutoScrollMs (min 1000)
            </label>
            <input
              type="number"
              min={SCHEMA_LIMITS.FEATURED_SCROLL_MIN}
              max={SCHEMA_LIMITS.FEATURED_SCROLL_MAX}
              value={form.featuredAutoScrollMs}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  featuredAutoScrollMs: clampNum(
                    e.target.value,
                    DEFAULT_APP_CONFIG.featuredAutoScrollMs
                  ),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Home Photo Prompts row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-800/70">
          <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-slate-800 bg-[#0B0F17] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.showHomePhotoSection}
              onChange={(e) =>
                setForm((p) => ({ ...p, showHomePhotoSection: e.target.checked }))
              }
              className="w-4 h-4 rounded border-slate-600 bg-[#111827] text-blue-600 focus:ring-blue-500"
            />
            <span className="text-xs font-medium text-slate-200">
              showHomePhotoSection
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              homePhotoSectionTitle
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.SECTION_TITLE_MAX}
              value={form.homePhotoSectionTitle}
              onChange={(e) =>
                setForm((p) => ({ ...p, homePhotoSectionTitle: e.target.value }))
              }
              placeholder="Photo Prompts"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              homePhotoMaxItems (1–30)
            </label>
            <input
              type="number"
              min={SCHEMA_LIMITS.HOME_ROW_MAX_ITEMS_MIN}
              max={SCHEMA_LIMITS.HOME_ROW_MAX_ITEMS_MAX}
              value={form.homePhotoMaxItems}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  homePhotoMaxItems: clampNum(
                    e.target.value,
                    DEFAULT_APP_CONFIG.homePhotoMaxItems
                  ),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Home Video Prompts row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-800/70">
          <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-slate-800 bg-[#0B0F17] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.showHomeVideoSection}
              onChange={(e) =>
                setForm((p) => ({ ...p, showHomeVideoSection: e.target.checked }))
              }
              className="w-4 h-4 rounded border-slate-600 bg-[#111827] text-blue-600 focus:ring-blue-500"
            />
            <span className="text-xs font-medium text-slate-200">
              showHomeVideoSection
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              homeVideoSectionTitle
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.SECTION_TITLE_MAX}
              value={form.homeVideoSectionTitle}
              onChange={(e) =>
                setForm((p) => ({ ...p, homeVideoSectionTitle: e.target.value }))
              }
              placeholder="Video Prompts"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              homeVideoMaxItems (1–30)
            </label>
            <input
              type="number"
              min={SCHEMA_LIMITS.HOME_ROW_MAX_ITEMS_MIN}
              max={SCHEMA_LIMITS.HOME_ROW_MAX_ITEMS_MAX}
              value={form.homeVideoMaxItems}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  homeVideoMaxItems: clampNum(
                    e.target.value,
                    DEFAULT_APP_CONFIG.homeVideoMaxItems
                  ),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="max-w-xs pt-2 border-t border-slate-800/70">
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            homeSeeAllLabel
          </label>
          <input
            type="text"
            maxLength={SCHEMA_LIMITS.SEE_ALL_LABEL_MAX}
            value={form.homeSeeAllLabel}
            onChange={(e) =>
              setForm((p) => ({ ...p, homeSeeAllLabel: e.target.value }))
            }
            placeholder="See All >"
            className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </section>

      {/* 2. Video & Images Feed Pagination & Ad Rules */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              2. Video &amp; Images Feed Pagination &amp; Ad Rules
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Master ads toggle, interstitial click cadence, feed batch sizes, and native ad intervals.
            </p>
          </div>
          <label className="inline-flex items-center gap-3 px-3.5 py-2 rounded-lg border border-slate-800 bg-[#0B0F17] cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={form.adsEnabled}
              onChange={(e) =>
                setForm((p) => ({ ...p, adsEnabled: e.target.checked }))
              }
              className="w-4 h-4 rounded border-slate-600 bg-[#111827] text-blue-600 focus:ring-blue-500"
            />
            <span className="text-xs font-medium text-slate-200 whitespace-nowrap">
              adsEnabled ({form.adsEnabled ? 'Enabled' : 'Disabled'})
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              interstitialClickInterval
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={form.interstitialClickInterval}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  interstitialClickInterval: clampNum(e.target.value, 2),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-500">Every Nth post click</p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              videoInitialPosts
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={form.videoInitialPosts}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  videoInitialPosts: clampNum(e.target.value, 5),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              videoPostsPerLoad
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={form.videoPostsPerLoad}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  videoPostsPerLoad: clampNum(e.target.value, 3),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              videoNativeAdInterval
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={form.videoNativeAdInterval}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  videoNativeAdInterval: clampNum(e.target.value, 2),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              imagesInitialPosts
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={form.imagesInitialPosts}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  imagesInitialPosts: clampNum(e.target.value, 8),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              imagesPostsPerLoad
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={form.imagesPostsPerLoad}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  imagesPostsPerLoad: clampNum(e.target.value, 8),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              imagesNativeAdInterval
            </label>
            <input
              type="number"
              min={0}
              max={100}
              value={form.imagesNativeAdInterval}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  imagesNativeAdInterval: clampNum(e.target.value, 4),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* 3. AdMob Unit IDs */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              3. AdMob Unit IDs
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Live Google AdMob unit identifiers synced to the Android app.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              setForm((p) => ({
                ...p,
                nativeAdUnitId: ADMOB_TEST_IDS.nativeAdUnitId,
                interstitialAdUnitId: ADMOB_TEST_IDS.interstitialAdUnitId,
                rewardedAdUnitId: ADMOB_TEST_IDS.rewardedAdUnitId,
              }))
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-400" />
            Fill Google Test IDs
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              nativeAdUnitId
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.AD_UNIT_ID_MAX}
              value={form.nativeAdUnitId}
              onChange={(e) =>
                setForm((p) => ({ ...p, nativeAdUnitId: e.target.value }))
              }
              placeholder="ca-app-pub-xxxxxxxxxxxxxxxx/xxxxxxxxxx"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              interstitialAdUnitId
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.AD_UNIT_ID_MAX}
              value={form.interstitialAdUnitId}
              onChange={(e) =>
                setForm((p) => ({ ...p, interstitialAdUnitId: e.target.value }))
              }
              placeholder="ca-app-pub-xxxxxxxxxxxxxxxx/xxxxxxxxxx"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              rewardedAdUnitId
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.AD_UNIT_ID_MAX}
              value={form.rewardedAdUnitId}
              onChange={(e) =>
                setForm((p) => ({ ...p, rewardedAdUnitId: e.target.value }))
              }
              placeholder="ca-app-pub-xxxxxxxxxxxxxxxx/xxxxxxxxxx"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* 4. Tool & 3-Dot Overflow Menu Links */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
        <div className="pb-4 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            4. Tool &amp; 3-Dot Overflow Menu Links
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Default AI tool URLs and 3-dot overflow menu links in the Android app.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              flowUrl
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.URL_MAX}
              value={form.flowUrl}
              onChange={(e) => setForm((p) => ({ ...p, flowUrl: e.target.value }))}
              placeholder="https://labs.google/fx/tools/flow"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              geminiUrl
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.URL_MAX}
              value={form.geminiUrl}
              onChange={(e) => setForm((p) => ({ ...p, geminiUrl: e.target.value }))}
              placeholder="https://gemini.google.com/"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              chatgptUrl
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.URL_MAX}
              value={form.chatgptUrl}
              onChange={(e) => setForm((p) => ({ ...p, chatgptUrl: e.target.value }))}
              placeholder="https://chatgpt.com/"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              whatsappChannelUrl
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.URL_MAX}
              value={form.whatsappChannelUrl}
              onChange={(e) =>
                setForm((p) => ({ ...p, whatsappChannelUrl: e.target.value }))
              }
              placeholder="https://whatsapp.com/channel/..."
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              rateUsUrl
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.URL_MAX}
              value={form.rateUsUrl}
              onChange={(e) => setForm((p) => ({ ...p, rateUsUrl: e.target.value }))}
              placeholder="Leave blank to open Play Store listing"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              privacyPolicyUrl
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.URL_MAX}
              value={form.privacyPolicyUrl}
              onChange={(e) =>
                setForm((p) => ({ ...p, privacyPolicyUrl: e.target.value }))
              }
              placeholder="Leave blank to use privacyPolicyBody dialog below"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              privacyPolicyBody (Fallback dialog text)
            </label>
            <textarea
              rows={4}
              maxLength={SCHEMA_LIMITS.PRIVACY_BODY_MAX}
              value={form.privacyPolicyBody}
              onChange={(e) =>
                setForm((p) => ({ ...p, privacyPolicyBody: e.target.value }))
              }
              placeholder="Used for in-app Privacy Policy dialog if privacyPolicyUrl is blank..."
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              shareAppText
            </label>
            <textarea
              rows={2}
              maxLength={SCHEMA_LIMITS.SHARE_TEXT_MAX}
              value={form.shareAppText}
              onChange={(e) =>
                setForm((p) => ({ ...p, shareAppText: e.target.value }))
              }
              placeholder="Custom text shared via Share the App..."
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Save Footer Bar */}
      <div className="sticky bottom-4 z-20 flex items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#111827]/95 backdrop-blur px-5 py-3.5 shadow-xl">
        <div className="text-xs text-slate-400">
          Target document:{' '}
          <span className="font-mono text-slate-200">app_config/settings</span>
          {isDirty && (
            <span className="ml-2 text-amber-400 font-medium">· Unsaved changes</span>
          )}
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={() => setForm(settings)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 disabled:opacity-40 text-xs font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Discard
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </form>
  );
}
