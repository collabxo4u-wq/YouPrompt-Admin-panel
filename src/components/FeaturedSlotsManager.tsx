import React, { useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import {
  Check,
  ExternalLink,
  Film,
  HardDrive,
  Image as ImageIcon,
  Plus,
  Save,
  Search,
  Star,
  Upload,
  X,
} from 'lucide-react';
import {
  handleFirestoreError,
  OperationType,
  parseFirestoreErrorMessage,
  withWriteTimeout,
} from '../firebase';
import {
  type AppConfigSettings,
  type CategoryItem,
  type ContentType,
  DEFAULT_APP_CONFIG,
  type PromptItem,
  SCHEMA_LIMITS,
  VIDEO_TOOL_SUGGESTIONS,
} from '../types';
import { normalizeUrlInput } from '../utils/mediaUrl';
import {
  connectGoogleDrive,
  uploadPhotoToGoogleDrive,
  useDriveAuth,
} from '../utils/googleDrive';
import { DrivePhotoPickerModal } from './DrivePhotoPickerModal';
import { GoogleSignInButton } from './GoogleSignInButton';
import { MediaPreview } from './MediaPreview';

interface FeaturedSlotsManagerProps {
  db: Firestore;
  prompts: PromptItem[];
  categories: CategoryItem[];
  settings: AppConfigSettings;
  loading: boolean;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function FeaturedSlotsManager({
  db,
  prompts,
  categories,
  settings,
  loading,
  onNotify,
}: FeaturedSlotsManagerProps) {
  const [showFeaturedSection, setShowFeaturedSection] = useState<boolean>(
    settings.showFeaturedSection
  );
  const [featuredSectionTitle, setFeaturedSectionTitle] = useState<string>(
    settings.featuredSectionTitle
  );
  const [maxItems, setMaxItems] = useState<number>(settings.featuredMaxItems);
  const [autoScrollMs, setAutoScrollMs] = useState<number>(
    settings.featuredAutoScrollMs
  );
  const [savingConfig, setSavingConfig] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  React.useEffect(() => {
    setShowFeaturedSection(settings.showFeaturedSection);
    setFeaturedSectionTitle(settings.featuredSectionTitle);
    setMaxItems(settings.featuredMaxItems);
    setAutoScrollMs(settings.featuredAutoScrollMs);
  }, [
    settings.showFeaturedSection,
    settings.featuredSectionTitle,
    settings.featuredMaxItems,
    settings.featuredAutoScrollMs,
  ]);

  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerType, setPickerType] = useState<'all' | ContentType>('all');
  const [busyPromptId, setBusyPromptId] = useState<string | null>(null);
  const [editingFeaturedOrder, setEditingFeaturedOrder] = useState<
    Record<string, string>
  >({});

  // Add New Featured Post modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newContentType, setNewContentType] = useState<ContentType>('youtube');
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newThumbnailUrl, setNewThumbnailUrl] = useState('');
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newPromptText, setNewPromptText] = useState('');
  const [newToolName, setNewToolName] = useState('Try in Flow');
  const [newToolUrl, setNewToolUrl] = useState('https://labs.google/fx/tools/flow');
  const [newCategories, setNewCategories] = useState<string[]>([]);
  const [useCustomCategory, setUseCustomCategory] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [newFeaturedOrder, setNewFeaturedOrder] = useState<number>(0);
  const [addError, setAddError] = useState<string | null>(null);
  const [savingNewPost, setSavingNewPost] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const driveAuth = useDriveAuth();
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);

  const featuredPrompts = useMemo(() => {
    return [...prompts]
      .filter((p) => p.featured)
      .sort(
        (a, b) =>
          (b.featuredOrder ?? 0) - (a.featuredOrder ?? 0) ||
          (b.sortOrder ?? 0) - (a.sortOrder ?? 0)
      );
  }, [prompts]);

  const availablePrompts = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return [...prompts]
      .filter((p) => !p.featured)
      .filter((p) => pickerType === 'all' || p.contentType === pickerType)
      .filter((p) => {
        if (!q) return true;
        const pCats = p.categories?.length ? p.categories : p.category ? [p.category] : [];
        return (
          p.title.toLowerCase().includes(q) ||
          pCats.some((c) => c.toLowerCase().includes(q)) ||
          p.promptText.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aTime = a.createdAtMs || a.updatedAtMs || 0;
        const bTime = b.createdAtMs || b.updatedAtMs || 0;
        if (bTime !== aTime) return bTime - aTime;
        return (b.sortOrder ?? 0) - (a.sortOrder ?? 0);
      });
  }, [prompts, pickerSearch, pickerType]);

  const matchingActiveCategories = useMemo(() => {
    return [...categories]
      .filter((c) => c.contentType === newContentType && c.active)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [categories, newContentType]);

  const extraSelectedCategories = useMemo(() => {
    const activeSet = new Set(
      matchingActiveCategories.map((c) => c.name.toLowerCase())
    );
    return newCategories.filter((c) => !activeSet.has(c.toLowerCase()));
  }, [matchingActiveCategories, newCategories]);

  const toggleNewCategory = (name: string) => {
    setNewCategories((prev) => {
      const exists = prev.some((c) => c.toLowerCase() === name.toLowerCase());
      if (exists) {
        return prev.filter((c) => c.toLowerCase() !== name.toLowerCase());
      }
      if (prev.length >= SCHEMA_LIMITS.PROMPT_CATEGORIES_MAX) return prev;
      return [...prev, name];
    });
  };

  const addModalCustomCategory = () => {
    const clean = customCategoryInput.trim();
    if (!clean) return;
    setNewCategories((prev) => {
      if (
        prev.some((c) => c.toLowerCase() === clean.toLowerCase()) ||
        prev.length >= SCHEMA_LIMITS.PROMPT_CATEGORIES_MAX
      ) {
        return prev;
      }
      return [...prev, clean];
    });
    setCustomCategoryInput('');
  };

  const openAddFeaturedModal = () => {
    const defaultType: ContentType = 'youtube';
    const matching = [...categories]
      .filter((c) => c.contentType === defaultType && c.active)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const firstCat = matching[0];

    setNewContentType(defaultType);
    setNewTitle('');
    setNewDescription('');
    setNewThumbnailUrl('');
    setNewVideoUrl('');
    setNewPromptText('');
    setNewToolName('Try in Flow');
    setNewToolUrl('https://labs.google/fx/tools/flow');
    setNewCategories(firstCat ? [firstCat.name] : []);
    setUseCustomCategory(matching.length === 0);
    setCustomCategoryInput('');
    setNewFeaturedOrder(0);
    setAddError(null);
    setUploadError(null);
    setUploadProgress(null);
    setAddModalOpen(true);
  };

  const handleModalTypeChange = (nextType: ContentType) => {
    setNewContentType(nextType);
    const matching = [...categories]
      .filter((c) => c.contentType === nextType && c.active)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const matchingNames = new Set(matching.map((c) => c.name.toLowerCase()));
    const kept = newCategories.filter((c) => matchingNames.has(c.toLowerCase()));
    setUseCustomCategory(matching.length === 0);
    setCustomCategoryInput('');
    setNewCategories(kept.length > 0 ? kept : matching[0] ? [matching[0].name] : []);
    if (nextType === 'youtube') {
      if (!newToolName) setNewToolName('Try in Flow');
      if (!newToolUrl) setNewToolUrl('https://labs.google/fx/tools/flow');
    }
    setAddError(null);
  };

  const handleConnectDrive = async () => {
    setUploadError(null);
    setDriveConnecting(true);
    try {
      const res = await connectGoogleDrive();
      onNotify(
        'success',
        `Connected Google Drive${res.account.email ? ` (${res.account.email})` : ''}.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google Drive sign-in failed.';
      setUploadError(msg);
      onNotify('error', msg);
    } finally {
      setDriveConnecting(false);
    }
  };

  const handleUploadPoster = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);

    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a valid image file (PNG, JPG, WebP, GIF).');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setUploadError('Image must be 25 MB or smaller.');
      return;
    }

    setUploadProgress(0);
    try {
      const uploaded = await uploadPhotoToGoogleDrive(file, (pct) =>
        setUploadProgress(pct)
      );
      setNewThumbnailUrl(uploaded.url);
      setUploadProgress(null);
      onNotify('success', 'Uploaded photo to Google Drive (You Prompt Photos).');
    } catch (err) {
      setUploadProgress(null);
      const msg =
        err instanceof Error
          ? err.message
          : 'Google Drive upload failed. Connect Google Drive or paste a link directly.';
      setUploadError(msg);
      onNotify('error', msg);
    }
  };

  const handleSaveCarouselConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);

    const clampedMs = Math.max(
      SCHEMA_LIMITS.FEATURED_SCROLL_MIN,
      Math.min(
        SCHEMA_LIMITS.FEATURED_SCROLL_MAX,
        Math.round(autoScrollMs || DEFAULT_APP_CONFIG.featuredAutoScrollMs)
      )
    );
    const clampedMax = Math.max(
      SCHEMA_LIMITS.FEATURED_MAX_ITEMS_MIN,
      Math.min(
        SCHEMA_LIMITS.FEATURED_MAX_ITEMS_MAX,
        Math.round(maxItems || DEFAULT_APP_CONFIG.featuredMaxItems)
      )
    );
    const cleanTitle =
      featuredSectionTitle.trim().slice(0, SCHEMA_LIMITS.SECTION_TITLE_MAX) ||
      'Featured';

    const payload: Record<string, unknown> = {
      showFeaturedSection: Boolean(showFeaturedSection),
      featuredSectionTitle: cleanTitle,
      featuredMaxItems: clampedMax,
      featuredAutoScrollMs: clampedMs,
      showHomePhotoSection: Boolean(settings.showHomePhotoSection),
      homePhotoSectionTitle: settings.homePhotoSectionTitle,
      homePhotoMaxItems: settings.homePhotoMaxItems,
      showHomeVideoSection: Boolean(settings.showHomeVideoSection),
      homeVideoSectionTitle: settings.homeVideoSectionTitle,
      homeVideoMaxItems: settings.homeVideoMaxItems,
      homeSeeAllLabel: settings.homeSeeAllLabel,
      adsEnabled: Boolean(settings.adsEnabled),
      interstitialClickInterval: settings.interstitialClickInterval,
      videoInitialPosts: settings.videoInitialPosts,
      videoPostsPerLoad: settings.videoPostsPerLoad,
      videoNativeAdInterval: settings.videoNativeAdInterval,
      imagesInitialPosts: settings.imagesInitialPosts,
      imagesPostsPerLoad: settings.imagesPostsPerLoad,
      imagesNativeAdInterval: settings.imagesNativeAdInterval,
      nativeAdUnitId: settings.nativeAdUnitId ?? '',
      interstitialAdUnitId: settings.interstitialAdUnitId ?? '',
      rewardedAdUnitId: settings.rewardedAdUnitId ?? '',
      flowUrl: settings.flowUrl ?? DEFAULT_APP_CONFIG.flowUrl,
      geminiUrl: settings.geminiUrl ?? DEFAULT_APP_CONFIG.geminiUrl,
      chatgptUrl: settings.chatgptUrl ?? DEFAULT_APP_CONFIG.chatgptUrl,
      whatsappChannelUrl: settings.whatsappChannelUrl ?? '',
      privacyPolicyUrl: settings.privacyPolicyUrl ?? '',
      privacyPolicyBody: settings.privacyPolicyBody ?? '',
      rateUsUrl: settings.rateUsUrl ?? '',
      shareAppText: settings.shareAppText ?? '',
      ...(settings.nativeAdInterval !== undefined
        ? { nativeAdInterval: settings.nativeAdInterval }
        : {}),
      ...(settings.postsPerLoad !== undefined
        ? { postsPerLoad: settings.postsPerLoad }
        : {}),
      updatedAt: serverTimestamp(),
    };

    setSavingConfig(true);
    try {
      try {
        await withWriteTimeout(
          setDoc(doc(db, 'app_config', 'settings'), payload, { merge: true }),
          'Saving Home Featured settings'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'app_config/settings');
      }
      setFeaturedSectionTitle(cleanTitle);
      setMaxItems(clampedMax);
      setAutoScrollMs(clampedMs);
      onNotify('success', 'Saved Home Featured settings to app_config/settings.');
    } catch (err) {
      const msg = parseFirestoreErrorMessage(
        err,
        'Failed to save Home Featured settings.'
      );
      setConfigError(msg);
      onNotify('error', msg);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleFeatured = async (prompt: PromptItem, nextFeatured: boolean) => {
    const docPath = `prompts/${prompt.id}`;
    setBusyPromptId(prompt.id);
    try {
      try {
        await withWriteTimeout(
          updateDoc(doc(db, 'prompts', prompt.id), {
            featured: nextFeatured,
            ...(nextFeatured ? { active: true, showOnHome: true } : {}),
            updatedAt: serverTimestamp(),
            ...(!prompt.createdAt ? { createdAt: serverTimestamp() } : {}),
          }),
          'Updating featured status'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      }
      onNotify(
        'success',
        nextFeatured
          ? `Pinned "${prompt.title}" to Home Featured.`
          : `Removed "${prompt.title}" from Home Featured.`
      );
    } catch (err) {
      onNotify('error', parseFirestoreErrorMessage(err, 'Failed to update featured flag.'));
    } finally {
      setBusyPromptId(null);
    }
  };

  const handleCommitFeaturedOrder = async (prompt: PromptItem) => {
    const raw = editingFeaturedOrder[prompt.id];
    if (raw === undefined) return;
    const nextOrder = Number.isFinite(Number(raw)) ? Math.round(Number(raw)) : 0;
    setEditingFeaturedOrder((prev) => {
      const copy = { ...prev };
      delete copy[prompt.id];
      return copy;
    });

    if (nextOrder === (prompt.featuredOrder ?? 0)) return;

    const docPath = `prompts/${prompt.id}`;
    try {
      try {
        await withWriteTimeout(
          updateDoc(doc(db, 'prompts', prompt.id), {
            featuredOrder: nextOrder,
            updatedAt: serverTimestamp(),
            ...(!prompt.createdAt ? { createdAt: serverTimestamp() } : {}),
          }),
          'Updating featuredOrder'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      }
      onNotify('success', `Saved featuredOrder ${nextOrder} for "${prompt.title}".`);
    } catch (err) {
      onNotify(
        'error',
        parseFirestoreErrorMessage(err, 'Failed to update featuredOrder.')
      );
    }
  };

  const handleCreateFeaturedPost = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);

    const isVideo = newContentType === 'youtube';
    const pendingCustom = customCategoryInput.trim();
    const combinedCategories: string[] = [];
    const seenCats = new Set<string>();
    for (const rawCat of [...newCategories, ...(pendingCustom ? [pendingCustom] : [])]) {
      const clean = rawCat.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seenCats.has(key)) continue;
      seenCats.add(key);
      combinedCategories.push(clean);
    }

    const category = combinedCategories[0] || '';
    const thumbnailUrl = normalizeUrlInput(newThumbnailUrl);
    const videoUrl = isVideo ? normalizeUrlInput(newVideoUrl) : '';
    const promptText = newPromptText.trim();
    const firstPromptLine = promptText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    const derivedPhotoTitle = (firstPromptLine || `${category} Photo Prompt`).slice(0, 64);
    const title = isVideo ? newTitle.trim() : derivedPhotoTitle;
    const description = isVideo ? newDescription.trim() : '';
    const toolName = isVideo ? newToolName.trim() || 'Try in Flow' : '';
    const toolUrl = isVideo ? normalizeUrlInput(newToolUrl) : '';
    const featuredOrder = Number.isFinite(Number(newFeaturedOrder))
      ? Math.round(Number(newFeaturedOrder))
      : 0;

    if (
      isVideo &&
      (title.length < SCHEMA_LIMITS.PROMPT_TITLE_MIN ||
        title.length > SCHEMA_LIMITS.PROMPT_TITLE_MAX)
    ) {
      setAddError(
        `Title is required (1–${SCHEMA_LIMITS.PROMPT_TITLE_MAX} characters).`
      );
      return;
    }
    if (description.length > SCHEMA_LIMITS.PROMPT_DESC_MAX) {
      setAddError(
        `Description cannot exceed ${SCHEMA_LIMITS.PROMPT_DESC_MAX} characters.`
      );
      return;
    }
    if (
      combinedCategories.length === 0 ||
      combinedCategories.some(
        (c) =>
          c.length < SCHEMA_LIMITS.PROMPT_CATEGORY_MIN ||
          c.length > SCHEMA_LIMITS.PROMPT_CATEGORY_MAX
      )
    ) {
      setAddError('Select or add at least one Category.');
      return;
    }
    if (combinedCategories.length > SCHEMA_LIMITS.PROMPT_CATEGORIES_MAX) {
      setAddError(
        `You can select up to ${SCHEMA_LIMITS.PROMPT_CATEGORIES_MAX} categories per post.`
      );
      return;
    }
    if (
      promptText.length < SCHEMA_LIMITS.PROMPT_TEXT_MIN ||
      promptText.length > SCHEMA_LIMITS.PROMPT_TEXT_MAX
    ) {
      setAddError('Prompt text is required.');
      return;
    }

    setSavingNewPost(true);
    try {
      try {
        await withWriteTimeout(
          addDoc(collection(db, 'prompts'), {
            title,
            description,
            contentType: newContentType,
            category,
            categories: combinedCategories,
            thumbnailUrl,
            videoUrl,
            drawableKey: '',
            promptText,
            toolName,
            toolUrl,
            active: true,
            featured: true,
            featuredOrder,
            showOnHome: true,
            sortOrder: Math.floor(Date.now() / 1000),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          'Saving featured post'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'prompts');
      }
      onNotify('success', `Saved "${title}" to Home Featured in Firebase.`);
      setAddModalOpen(false);
    } catch (err) {
      const msg = parseFirestoreErrorMessage(err, 'Failed to save featured post.');
      setAddError(msg);
      onNotify('error', msg);
    } finally {
      setSavingNewPost(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Featured Slider Controls (app_config/settings) */}
      <form
        onSubmit={handleSaveCarouselConfig}
        className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Home Top Featured Slider Controls
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Synced directly to{' '}
              <span className="font-mono text-slate-300">app_config/settings</span>.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingConfig}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {savingConfig ? 'Saving to Firebase...' : 'Save to Firebase'}
          </button>
        </div>

        {configError && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
            {configError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-slate-800 bg-[#0B0F17] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showFeaturedSection}
              onChange={(e) => setShowFeaturedSection(e.target.checked)}
              className="w-4 h-4 rounded border-slate-600 bg-[#111827] text-blue-600 focus:ring-blue-500"
            />
            <span className="text-xs font-medium text-slate-200">
              showFeaturedSection
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              featuredSectionTitle
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.SECTION_TITLE_MAX}
              value={featuredSectionTitle}
              onChange={(e) => setFeaturedSectionTitle(e.target.value)}
              placeholder="Featured"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              featuredMaxItems (1–20)
            </label>
            <input
              type="number"
              min={SCHEMA_LIMITS.FEATURED_MAX_ITEMS_MIN}
              max={SCHEMA_LIMITS.FEATURED_MAX_ITEMS_MAX}
              value={maxItems}
              onChange={(e) => setMaxItems(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              featuredAutoScrollMs (min 1000)
            </label>
            <input
              type="number"
              min={SCHEMA_LIMITS.FEATURED_SCROLL_MIN}
              max={SCHEMA_LIMITS.FEATURED_SCROLL_MAX}
              value={autoScrollMs}
              onChange={(e) => setAutoScrollMs(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
      </form>

      {/* Active Home Featured Slides */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Active Home Featured Slides ({featuredPrompts.length} / {maxItems} max)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Ordered descending by <span className="font-mono text-slate-300">featuredOrder</span> (higher number shown first).
            </p>
          </div>
          <button
            type="button"
            onClick={openAddFeaturedModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Featured Post
          </button>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-800">
            {[1, 2, 3].map((n) => (
              <div key={n} className="px-6 py-4 flex items-center gap-4 animate-pulse">
                <div className="w-20 h-14 rounded-lg bg-slate-800" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-48 rounded bg-slate-800" />
                  <div className="h-3 w-64 rounded bg-slate-800/70" />
                </div>
              </div>
            ))}
          </div>
        ) : featuredPrompts.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Star className="w-6 h-6 text-slate-600 mx-auto" />
            <h3 className="text-sm font-medium text-slate-200">
              No posts pinned to Home Featured yet
            </h3>
            <p className="text-xs text-slate-400">
              Click &ldquo;Add Featured Post&rdquo; above or &ldquo;Pin to Carousel&rdquo; below to add slides to Firebase.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {featuredPrompts.map((prompt, index) => {
              const withinCap =
                index < maxItems && prompt.active && prompt.showOnHome !== false;
              const isBusy = busyPromptId === prompt.id;
              const draftOrder =
                editingFeaturedOrder[prompt.id] ?? String(prompt.featuredOrder ?? 0);

              return (
                <div
                  key={prompt.id}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <span className="w-7 text-center font-mono text-xs font-semibold text-slate-400 tabular-nums shrink-0">
                      #{index + 1}
                    </span>
                    <MediaPreview
                      url={prompt.thumbnailUrl}
                      videoUrl={prompt.videoUrl}
                      title={prompt.title}
                      contentType={prompt.contentType}
                      className="w-20 h-14"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-medium text-slate-100 truncate">
                          {prompt.title}
                        </span>
                        {prompt.contentType === 'youtube' &&
                          Boolean(prompt.referenceVideoUrl?.trim()) && (
                            <span
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tracking-wider uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0"
                              title={
                                prompt.referenceVideoTitle ||
                                'Includes reference video'
                              }
                            >
                              REF
                            </span>
                          )}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span>
                          {prompt.contentType === 'youtube' ? 'Video' : 'Photo'} ·{' '}
                          {(prompt.categories?.length
                            ? prompt.categories
                            : [prompt.category].filter(Boolean)
                          ).join(', ')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            !prompt.active || prompt.showOnHome === false
                              ? 'text-slate-500'
                              : withinCap
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }
                        >
                          {!prompt.active
                            ? 'Hidden (active: false)'
                            : prompt.showOnHome === false
                            ? 'Hidden from Home (showOnHome: false)'
                            : withinCap
                            ? 'Live in Carousel'
                            : `Exceeds max (${maxItems})`}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                    <label className="text-[11px] font-mono text-slate-400">
                      featuredOrder
                    </label>
                    <input
                      type="number"
                      value={draftOrder}
                      onChange={(e) =>
                        setEditingFeaturedOrder((prev) => ({
                          ...prev,
                          [prompt.id]: e.target.value,
                        }))
                      }
                      onBlur={() => void handleCommitFeaturedOrder(prompt)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleCommitFeaturedOrder(prompt);
                        }
                      }}
                      aria-label={`featuredOrder for ${prompt.title}`}
                      className="w-20 rounded-md border border-slate-700 bg-[#0B0F17] px-2.5 py-1 text-xs font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleFeatured(prompt, false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700 hover:border-red-500/40 hover:bg-red-500/10 disabled:opacity-50 text-xs font-medium text-slate-300 hover:text-red-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                      {isBusy ? 'Removing...' : 'Remove'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Available Posts Picker to Pin */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Add Posts to Home Featured
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              One-click pin any existing Video or Photo prompt into the Home top slider.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Search unfeatured posts..."
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="inline-flex items-center p-1 rounded-lg bg-[#0B0F17] border border-slate-800">
              {(['all', 'youtube', 'image'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPickerType(t)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    pickerType === t
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t === 'all' ? 'All' : t === 'youtube' ? 'Video' : 'Images'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {availablePrompts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No additional unfeatured prompts match your filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 max-h-96 overflow-y-auto">
            {availablePrompts.map((prompt) => {
              const isBusy = busyPromptId === prompt.id;
              return (
                <div
                  key={prompt.id}
                  className="px-6 py-3 flex items-center justify-between gap-4 hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <MediaPreview
                      url={prompt.thumbnailUrl}
                      videoUrl={prompt.videoUrl}
                      title={prompt.title}
                      contentType={prompt.contentType}
                      className="w-20 h-14"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-medium text-slate-100 truncate">
                          {prompt.title}
                        </span>
                        {prompt.contentType === 'youtube' &&
                          Boolean(prompt.referenceVideoUrl?.trim()) && (
                            <span
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold tracking-wider uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0"
                              title={
                                prompt.referenceVideoTitle ||
                                'Includes reference video'
                              }
                            >
                              REF
                            </span>
                          )}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {prompt.contentType === 'youtube' ? 'Video' : 'Photo'} ·{' '}
                        {(prompt.categories?.length
                          ? prompt.categories
                          : [prompt.category].filter(Boolean)
                        ).join(', ')}
                        {!prompt.active ? ' · Hidden' : ''}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleFeatured(prompt, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/15 border border-blue-500/30 hover:bg-blue-600/25 disabled:opacity-50 text-xs font-medium text-blue-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {isBusy ? 'Saving...' : 'Pin to Carousel'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Add New Featured Post Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl rounded-xl border border-slate-800 bg-[#111827] overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <h2 className="text-base font-semibold text-slate-100">
                Add Featured Post to Firebase
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateFeaturedPost} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-2 p-1 rounded-lg border border-slate-800 bg-[#0B0F17]">
                <button
                  type="button"
                  onClick={() => handleModalTypeChange('youtube')}
                  className={`flex items-center justify-center gap-2 px-3 py-2 rounded-md text-xs font-semibold transition-colors ${
                    newContentType === 'youtube'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  Video Prompt (youtube)
                </button>
                <button
                  type="button"
                  onClick={() => handleModalTypeChange('image')}
                  className={`flex items-center justify-center gap-2 px-3 py-2 rounded-md text-xs font-semibold transition-colors ${
                    newContentType === 'image'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Photo Prompt (image)
                </button>
              </div>

              {addError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
                  {addError}
                </div>
              )}

              {newContentType === 'youtube' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Title <span className="text-red-400">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={SCHEMA_LIMITS.PROMPT_TITLE_MAX}
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="Featured post title"
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Description
                    </label>
                    <input
                      type="text"
                      maxLength={SCHEMA_LIMITS.PROMPT_DESC_MAX}
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                      placeholder="Short description (optional)"
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </>
              )}

              {/* Thumbnail / Photo + videoUrl */}
              <div className="space-y-2.5 rounded-lg border border-slate-800 bg-[#0B0F17]/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-300 flex items-center gap-2">
                    <span>Thumbnail URL &amp; Google Drive Upload</span>
                    {driveAuth.connected && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
                        <HardDrive className="w-3 h-3" />
                        {driveAuth.account?.email || 'Drive'}
                      </span>
                    )}
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadPoster}
                    className="hidden"
                  />
                  {driveAuth.connected ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDrivePickerOpen(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors"
                      >
                        <HardDrive className="w-3.5 h-3.5 text-blue-400" />
                        Browse Drive
                      </button>
                      <button
                        type="button"
                        disabled={uploadProgress !== null}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 border border-blue-500/30 hover:bg-blue-600/30 text-xs font-medium text-blue-200 transition-colors disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploadProgress !== null ? `Uploading ${uploadProgress}%` : 'Upload to Drive'}
                      </button>
                    </div>
                  ) : (
                    <GoogleSignInButton
                      onClick={() => void handleConnectDrive()}
                      disabled={driveConnecting}
                      label={driveConnecting ? 'Connecting...' : 'Sign in with Google'}
                    />
                  )}
                </div>

                <div className="flex items-start gap-3">
                  <MediaPreview
                    url={newThumbnailUrl}
                    videoUrl={newVideoUrl}
                    title={newTitle}
                    contentType={newContentType}
                    className="w-24 h-24"
                  />
                  <div className="flex-1 space-y-2">
                    <input
                      type="text"
                      maxLength={SCHEMA_LIMITS.PROMPT_THUMBNAIL_URL_MAX}
                      value={newThumbnailUrl}
                      onChange={(e) => setNewThumbnailUrl(e.target.value)}
                      placeholder="https://... paste any image, video, Drive, Dropbox, GitHub, or Pinterest URL"
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                    />
                    {newContentType === 'youtube' && (
                      <input
                        type="text"
                        maxLength={SCHEMA_LIMITS.PROMPT_VIDEO_URL_MAX}
                        value={newVideoUrl}
                        onChange={(e) => setNewVideoUrl(e.target.value)}
                        placeholder="videoUrl (optional — YouTube link if thumbnailUrl is blank)"
                        className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                      />
                    )}
                    {uploadProgress !== null && (
                      <div className="space-y-1">
                        <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-blue-500 transition-all duration-150"
                            style={{ width: `${uploadProgress}%` }}
                          />
                        </div>
                        <p className="text-[11px] font-mono text-blue-300">
                          Uploading photo to Google Drive... {uploadProgress}%
                        </p>
                      </div>
                    )}
                    {uploadError && <p className="text-xs text-red-400">{uploadError}</p>}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Prompt Text <span className="text-red-400">*</span>
                </label>
                <textarea
                  required
                  rows={4}
                  maxLength={SCHEMA_LIMITS.PROMPT_TEXT_MAX}
                  value={newPromptText}
                  onChange={(e) => setNewPromptText(e.target.value)}
                  placeholder="Enter full prompt template..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {newContentType === 'youtube' && (
                <div className="space-y-2.5 rounded-lg border border-slate-800 bg-[#0B0F17]/70 p-3.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Tool Name &amp; Link
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {VIDEO_TOOL_SUGGESTIONS.map((s) => {
                      const selected = newToolName === s.name && newToolUrl === s.url;
                      return (
                        <button
                          key={s.name}
                          type="button"
                          onClick={() => {
                            setNewToolName(s.name);
                            setNewToolUrl(s.url);
                          }}
                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                            selected
                              ? 'border-blue-500 bg-blue-600/20 text-white'
                              : 'border-slate-800 bg-[#111827] text-slate-300 hover:border-slate-600'
                          }`}
                        >
                          <span className="truncate">{s.name}</span>
                          {selected ? (
                            <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          ) : (
                            <ExternalLink className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      maxLength={SCHEMA_LIMITS.TOOL_NAME_MAX}
                      value={newToolName}
                      onChange={(e) => setNewToolName(e.target.value)}
                      placeholder="Try in Flow"
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      maxLength={SCHEMA_LIMITS.TOOL_URL_MAX}
                      value={newToolUrl}
                      onChange={(e) => setNewToolUrl(e.target.value)}
                      placeholder="https://labs.google/fx/tools/flow"
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="block text-xs font-medium text-slate-300">
                        Select Categories <span className="text-red-400">*</span>
                      </label>
                      <span className="text-[11px] text-slate-500">
                        Select 1, 2, or more ({newCategories.length} selected)
                      </span>
                    </div>
                    {matchingActiveCategories.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setUseCustomCategory((v) => !v)}
                        className="text-[11px] text-blue-400 hover:text-blue-300 transition-colors"
                      >
                        {useCustomCategory ? 'Hide custom input' : '+ Add custom category'}
                      </button>
                    )}
                  </div>

                  {(matchingActiveCategories.length > 0 || extraSelectedCategories.length > 0) && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {matchingActiveCategories.map((cat) => {
                        const selected = newCategories.some(
                          (c) => c.toLowerCase() === cat.name.toLowerCase()
                        );
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => toggleNewCategory(cat.name)}
                            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                              selected
                                ? 'border-blue-500 bg-blue-600/20 text-white'
                                : 'border-slate-800 bg-[#0B0F17] text-slate-300 hover:border-slate-600'
                            }`}
                          >
                            <span className="truncate">{cat.name}</span>
                            {selected && (
                              <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                      {extraSelectedCategories.map((extraCat) => (
                        <button
                          key={`modal-extra-${extraCat}`}
                          type="button"
                          onClick={() => toggleNewCategory(extraCat)}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-blue-500 bg-blue-600/20 text-white text-xs font-medium text-left transition-colors"
                        >
                          <span className="truncate">{extraCat}</span>
                          <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}

                  {(useCustomCategory || matchingActiveCategories.length === 0) && (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={SCHEMA_LIMITS.PROMPT_CATEGORY_MAX}
                        value={customCategoryInput}
                        onChange={(e) => setCustomCategoryInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addModalCustomCategory();
                          }
                        }}
                        placeholder="Enter custom category name"
                        className="flex-1 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={addModalCustomCategory}
                        className="px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0"
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-2">
                    featuredOrder (higher shown first)
                  </label>
                  <input
                    type="number"
                    value={newFeaturedOrder}
                    onChange={(e) =>
                      setNewFeaturedOrder(
                        Number.isFinite(Number(e.target.value))
                          ? Math.round(Number(e.target.value))
                          : 0
                      )
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm font-mono tabular-nums text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-sm font-medium text-slate-300 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingNewPost}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-medium text-white transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingNewPost ? 'Saving to Firebase...' : 'Save Featured Post'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DrivePhotoPickerModal
        open={drivePickerOpen}
        onClose={() => setDrivePickerOpen(false)}
        onSelect={(url) => {
          setNewThumbnailUrl(url);
          onNotify('success', 'Selected photo from Google Drive.');
        }}
      />
    </div>
  );
}
