import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  type Firestore,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Award,
  Database,
  HardDrive,
  Layers,
  LogOut,
  Menu,
  Sliders,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { LoginScreen, UnauthorizedScreen } from './components/AuthGate';
import { AppSettingsManager } from './components/AppSettingsManager';
import { CategoriesManager } from './components/CategoriesManager';
import { FeaturedSlotsManager } from './components/FeaturedSlotsManager';
import { GoogleDriveManager } from './components/GoogleDriveManager';
import { PromptsManager } from './components/PromptsManager';
import { StudioSettingsManager } from './components/StudioSettingsManager';
import { ToastContainer, type ToastMessage } from './components/Toast';
import { clearDriveAuthSession, useDriveAuth } from './utils/googleDrive';
import {
  auth,
  db,
  FIREBASE_PROJECT_ID,
  OperationType,
  PROVISIONED_DATABASE_ID,
} from './firebase';
import {
  type AppConfigSettings,
  BOOTSTRAPPED_ADMIN_EMAIL,
  type CategoryItem,
  type ContentType,
  DEFAULT_APP_CONFIG,
  type PromptItem,
} from './types';

type NavTab = 'prompts' | 'featured' | 'categories' | 'drive' | 'settings' | 'studio';

function normalizeContentType(raw: unknown): ContentType {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'image' || val === 'images' || val === 'photo' || val === 'photos') {
    return 'image';
  }
  return 'youtube';
}

function parseBool(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'true' || lower === '1' || lower === 'yes') return true;
    if (lower === 'false' || lower === '0' || lower === 'no') return false;
  }
  if (typeof raw === 'number') {
    if (raw === 1) return true;
    if (raw === 0) return false;
  }
  return fallback;
}

function parseIntSafe(raw: unknown, fallback: number): number {
  if (raw === null || raw === undefined || raw === '') return fallback;
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(num) ? Math.round(num) : fallback;
}

function parseTimestampMs(raw: unknown, pendingFallbackMs: number): number {
  if (!raw) return pendingFallbackMs;
  if (
    typeof raw === 'object' &&
    raw !== null &&
    'toMillis' in raw &&
    typeof (raw as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return (raw as { toMillis: () => number }).toMillis();
  }
  if (
    typeof raw === 'object' &&
    raw !== null &&
    'seconds' in raw &&
    typeof (raw as { seconds?: unknown }).seconds === 'number'
  ) {
    const secs = (raw as { seconds: number }).seconds;
    const nanos =
      'nanoseconds' in raw &&
      typeof (raw as { nanoseconds?: unknown }).nanoseconds === 'number'
        ? (raw as { nanoseconds: number }).nanoseconds
        : 0;
    return Math.round(secs * 1000 + nanos / 1e6);
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return pendingFallbackMs;
}

function parsePromptCategories(rawList: unknown, rawPrimary: unknown): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushUnique = (val: string) => {
    const clean = val.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (typeof item === 'string') {
        pushUnique(item);
      }
    }
  }

  if (typeof rawPrimary === 'string' && rawPrimary.trim()) {
    pushUnique(rawPrimary);
  }

  return result;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [adminCheckDone, setAdminCheckDone] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  // Connected directly to the active Firestore database in youprompt-f7c41
  const activeDb: Firestore = db;

  const [activeTab, setActiveTab] = useState<NavTab>('prompts');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Firestore synced state
  const [prompts, setPrompts] = useState<PromptItem[]>([]);
  const [promptsLoading, setPromptsLoading] = useState(true);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [appSettings, setAppSettings] = useState<AppConfigSettings>(DEFAULT_APP_CONFIG);
  const [hasSettingsDoc, setHasSettingsDoc] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastIdRef = useRef(1);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Google Drive in-memory connection state
  const driveAuthState = useDriveAuth();

  // 1. Auth state listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        if (!nextUser) {
          clearDriveAuthSession();
        }
        setUser(nextUser);
        setAuthReady(true);
        setAuthError(null);
      },
      (err) => {
        setAuthError(err.message);
        setAuthReady(true);
      }
    );
    return unsubscribe;
  }, []);

  const userUid = user?.uid ?? null;
  const userEmail = user?.email ?? null;
  const userEmailVerified = Boolean(user?.emailVerified);

  // 2. Verify Admin authorization whenever user identity changes
  useEffect(() => {
    let cancelled = false;
    async function verifyAdmin() {
      if (!authReady) return;
      if (!userUid) {
        setIsAdmin(false);
        setAdminCheckDone(true);
        return;
      }

      if (userEmail === BOOTSTRAPPED_ADMIN_EMAIL && userEmailVerified) {
        if (!cancelled) {
          setIsAdmin(true);
          setAdminCheckDone(true);
        }
        return;
      }

      setAdminCheckDone(false);
      try {
        const adminDoc = await getDoc(doc(activeDb, 'admins', userUid));
        if (!cancelled) {
          setIsAdmin(adminDoc.exists());
        }
      } catch {
        if (!cancelled) {
          setIsAdmin(false);
        }
      } finally {
        if (!cancelled) {
          setAdminCheckDone(true);
        }
      }
    }
    void verifyAdmin();
    return () => {
      cancelled = true;
    };
  }, [authReady, userUid, userEmail, userEmailVerified, activeDb]);

  // 3. Attach live Firestore listeners ONLY when authenticated & authorized
  useEffect(() => {
    if (!authReady || !userUid || !isAdmin) {
      setPrompts([]);
      setCategories([]);
      setPromptsLoading(false);
      setCategoriesLoading(false);
      setSettingsLoading(false);
      return;
    }

    setPromptsLoading(true);
    setCategoriesLoading(true);
    setSettingsLoading(true);
    setDbError(null);

    const handleReadError = (error: unknown, op: OperationType, path: string) => {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore Error [${op} ${path} on ${PROVISIONED_DATABASE_ID}]:`, msg);
      setDbError(msg);
    };

    void getDocFromServer(doc(activeDb, 'app_config', 'settings')).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg && !msg.toLowerCase().includes('not-found')) {
        handleReadError(err, OperationType.GET, 'app_config/settings');
      }
    });

    const unsubPrompts = onSnapshot(
      collection(activeDb, 'prompts'),
      (snap) => {
        const list: PromptItem[] = snap.docs.map((d) => {
          const data = d.data();
          const contentType = normalizeContentType(
            data.contentType ?? data.content_type ?? data.type
          );
          const normalizedCategories = parsePromptCategories(
            data.categories,
            data.category
          );
          const pendingFallback = d.metadata.hasPendingWrites ? Date.now() : 0;
          const createdAtMs = parseTimestampMs(
            data.createdAt ?? data.created_at,
            pendingFallback
          );
          const updatedAtMs = parseTimestampMs(
            data.updatedAt ?? data.updated_at,
            pendingFallback || createdAtMs
          );
          return {
            id: d.id,
            title: String(data.title ?? data.name ?? ''),
            description: String(data.description ?? ''),
            contentType,
            category: normalizedCategories[0] ?? String(data.category ?? ''),
            categories: normalizedCategories,
            thumbnailUrl: String(
              data.thumbnailUrl ??
                data.imageUrl ??
                data.photoUrl ??
                data.thumbnail ??
                data.posterUrl ??
                data.image ??
                ''
            ),
            videoUrl: String(
              data.videoUrl ?? data.youtubeUrl ?? data.videoLink ?? ''
            ),
            drawableKey: data.drawableKey ? String(data.drawableKey) : '',
            promptText: String(
              data.promptText ?? data.prompt ?? data.prompt_text ?? data.text ?? ''
            ),
            toolName: String(data.toolName ?? data.tool_name ?? data.ctaLabel ?? ''),
            toolUrl: String(data.toolUrl ?? data.tool_url ?? data.ctaUrl ?? ''),
            referenceVideoUrl: String(data.referenceVideoUrl ?? ''),
            referenceVideoTitle: String(data.referenceVideoTitle ?? ''),
            referenceVideoThumbnailUrl: String(data.referenceVideoThumbnailUrl ?? ''),
            active: parseBool(
              data.active ?? data.isActive ?? data.is_active ?? data.published,
              true
            ),
            featured: parseBool(
              data.featured ?? data.isFeatured ?? data.is_featured,
              false
            ),
            featuredOrder: parseIntSafe(
              data.featuredOrder ?? data.featured_order ?? data.featuredPriority,
              0
            ),
            showOnHome: parseBool(
              data.showOnHome ?? data.show_on_home ?? data.homeVisible,
              true
            ),
            sortOrder: parseIntSafe(
              data.sortOrder ?? data.sort_order ?? data.order ?? data.priority,
              0
            ),
            createdAt: data.createdAt ?? null,
            updatedAt: data.updatedAt ?? null,
            createdAtMs,
            updatedAtMs,
          };
        });
        setPrompts(list);
        setPromptsLoading(false);
        setDbError(null);
      },
      (error) => {
        setPromptsLoading(false);
        handleReadError(error, OperationType.LIST, 'prompts');
      }
    );

    const unsubCategories = onSnapshot(
      collection(activeDb, 'categories'),
      (snap) => {
        const list: CategoryItem[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? data.title ?? data.label ?? ''),
            contentType: normalizeContentType(
              data.contentType ?? data.content_type ?? data.type
            ),
            sortOrder: parseIntSafe(data.sortOrder ?? data.sort_order ?? data.order, 0),
            active: parseBool(data.active ?? data.isActive ?? data.is_active, true),
          };
        });
        setCategories(list);
        setCategoriesLoading(false);
        setDbError(null);
      },
      (error) => {
        setCategoriesLoading(false);
        handleReadError(error, OperationType.LIST, 'categories');
      }
    );

    const unsubSettings = onSnapshot(
      doc(activeDb, 'app_config', 'settings'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const legacyPostsPerLoad =
            data.postsPerLoad !== undefined
              ? parseIntSafe(data.postsPerLoad, DEFAULT_APP_CONFIG.imagesPostsPerLoad)
              : undefined;
          const legacyNativeAdInterval =
            data.nativeAdInterval !== undefined
              ? parseIntSafe(
                  data.nativeAdInterval,
                  DEFAULT_APP_CONFIG.imagesNativeAdInterval
                )
              : undefined;

          setAppSettings({
            showFeaturedSection: parseBool(
              data.showFeaturedSection,
              DEFAULT_APP_CONFIG.showFeaturedSection
            ),
            featuredSectionTitle:
              data.featuredSectionTitle !== undefined
                ? String(data.featuredSectionTitle)
                : DEFAULT_APP_CONFIG.featuredSectionTitle,
            featuredMaxItems: parseIntSafe(
              data.featuredMaxItems,
              DEFAULT_APP_CONFIG.featuredMaxItems
            ),
            featuredAutoScrollMs: parseIntSafe(
              data.featuredAutoScrollMs,
              DEFAULT_APP_CONFIG.featuredAutoScrollMs
            ),
            showHomePhotoSection: parseBool(
              data.showHomePhotoSection,
              DEFAULT_APP_CONFIG.showHomePhotoSection
            ),
            homePhotoSectionTitle:
              data.homePhotoSectionTitle !== undefined
                ? String(data.homePhotoSectionTitle)
                : DEFAULT_APP_CONFIG.homePhotoSectionTitle,
            homePhotoMaxItems: parseIntSafe(
              data.homePhotoMaxItems,
              DEFAULT_APP_CONFIG.homePhotoMaxItems
            ),
            showHomeVideoSection: parseBool(
              data.showHomeVideoSection,
              DEFAULT_APP_CONFIG.showHomeVideoSection
            ),
            homeVideoSectionTitle:
              data.homeVideoSectionTitle !== undefined
                ? String(data.homeVideoSectionTitle)
                : DEFAULT_APP_CONFIG.homeVideoSectionTitle,
            homeVideoMaxItems: parseIntSafe(
              data.homeVideoMaxItems,
              DEFAULT_APP_CONFIG.homeVideoMaxItems
            ),
            homeSeeAllLabel:
              data.homeSeeAllLabel !== undefined
                ? String(data.homeSeeAllLabel)
                : DEFAULT_APP_CONFIG.homeSeeAllLabel,
            adsEnabled: parseBool(data.adsEnabled, DEFAULT_APP_CONFIG.adsEnabled),
            interstitialClickInterval: parseIntSafe(
              data.interstitialClickInterval,
              DEFAULT_APP_CONFIG.interstitialClickInterval
            ),
            videoInitialPosts: parseIntSafe(
              data.videoInitialPosts,
              DEFAULT_APP_CONFIG.videoInitialPosts
            ),
            videoPostsPerLoad: parseIntSafe(
              data.videoPostsPerLoad ?? legacyPostsPerLoad,
              DEFAULT_APP_CONFIG.videoPostsPerLoad
            ),
            videoNativeAdInterval: parseIntSafe(
              data.videoNativeAdInterval ?? legacyNativeAdInterval,
              DEFAULT_APP_CONFIG.videoNativeAdInterval
            ),
            imagesInitialPosts: parseIntSafe(
              data.imagesInitialPosts,
              DEFAULT_APP_CONFIG.imagesInitialPosts
            ),
            imagesPostsPerLoad: parseIntSafe(
              data.imagesPostsPerLoad ?? legacyPostsPerLoad,
              DEFAULT_APP_CONFIG.imagesPostsPerLoad
            ),
            imagesNativeAdInterval: parseIntSafe(
              data.imagesNativeAdInterval ?? legacyNativeAdInterval,
              DEFAULT_APP_CONFIG.imagesNativeAdInterval
            ),
            nativeAdUnitId:
              data.nativeAdUnitId !== undefined ? String(data.nativeAdUnitId) : '',
            interstitialAdUnitId:
              data.interstitialAdUnitId !== undefined
                ? String(data.interstitialAdUnitId)
                : '',
            rewardedAdUnitId:
              data.rewardedAdUnitId !== undefined ? String(data.rewardedAdUnitId) : '',
            flowUrl:
              data.flowUrl !== undefined
                ? String(data.flowUrl)
                : DEFAULT_APP_CONFIG.flowUrl,
            geminiUrl:
              data.geminiUrl !== undefined
                ? String(data.geminiUrl)
                : DEFAULT_APP_CONFIG.geminiUrl,
            chatgptUrl:
              data.chatgptUrl !== undefined
                ? String(data.chatgptUrl)
                : DEFAULT_APP_CONFIG.chatgptUrl,
            whatsappChannelUrl: String(data.whatsappChannelUrl ?? ''),
            privacyPolicyUrl: String(data.privacyPolicyUrl ?? ''),
            privacyPolicyBody: String(
              data.privacyPolicyBody ?? DEFAULT_APP_CONFIG.privacyPolicyBody
            ),
            rateUsUrl: String(data.rateUsUrl ?? ''),
            shareAppText: String(
              data.shareAppText ?? DEFAULT_APP_CONFIG.shareAppText
            ),
            studioMenuTitle:
              data.studioMenuTitle !== undefined
                ? String(data.studioMenuTitle)
                : DEFAULT_APP_CONFIG.studioMenuTitle,
            studioPageTitle:
              data.studioPageTitle !== undefined
                ? String(data.studioPageTitle)
                : DEFAULT_APP_CONFIG.studioPageTitle,
            studioName:
              data.studioName !== undefined
                ? String(data.studioName)
                : DEFAULT_APP_CONFIG.studioName,
            studioTagline:
              data.studioTagline !== undefined
                ? String(data.studioTagline)
                : DEFAULT_APP_CONFIG.studioTagline,
            studioLogoUrl: String(data.studioLogoUrl ?? ''),
            studioLogoText:
              data.studioLogoText !== undefined
                ? String(data.studioLogoText)
                : DEFAULT_APP_CONFIG.studioLogoText,
            studioBadgeText:
              data.studioBadgeText !== undefined
                ? String(data.studioBadgeText)
                : DEFAULT_APP_CONFIG.studioBadgeText,
            showStudioBadge: parseBool(
              data.showStudioBadge,
              DEFAULT_APP_CONFIG.showStudioBadge
            ),
            studioAboutHeading:
              data.studioAboutHeading !== undefined
                ? String(data.studioAboutHeading)
                : DEFAULT_APP_CONFIG.studioAboutHeading,
            studioBio: String(data.studioBio ?? DEFAULT_APP_CONFIG.studioBio),
            studioSocialHeading:
              data.studioSocialHeading !== undefined
                ? String(data.studioSocialHeading)
                : DEFAULT_APP_CONFIG.studioSocialHeading,
            studioSocialSubtitle:
              data.studioSocialSubtitle !== undefined
                ? String(data.studioSocialSubtitle)
                : DEFAULT_APP_CONFIG.studioSocialSubtitle,
            instagramUrl: String(data.instagramUrl ?? ''),
            instagramHandle: String(data.instagramHandle ?? ''),
            instagramIconUrl: String(data.instagramIconUrl ?? ''),
            tiktokUrl: String(data.tiktokUrl ?? ''),
            tiktokHandle: String(data.tiktokHandle ?? ''),
            tiktokIconUrl: String(data.tiktokIconUrl ?? ''),
            websiteUrl: String(data.websiteUrl ?? ''),
            websiteHandle: String(data.websiteHandle ?? ''),
            websiteIconUrl: String(data.websiteIconUrl ?? ''),
            studioContactHeading:
              data.studioContactHeading !== undefined
                ? String(data.studioContactHeading)
                : DEFAULT_APP_CONFIG.studioContactHeading,
            studioContactTitle:
              data.studioContactTitle !== undefined
                ? String(data.studioContactTitle)
                : DEFAULT_APP_CONFIG.studioContactTitle,
            studioContactMessage:
              data.studioContactMessage !== undefined
                ? String(data.studioContactMessage)
                : DEFAULT_APP_CONFIG.studioContactMessage,
            studioContactIconUrl: String(data.studioContactIconUrl ?? ''),
            studioWhatsappLabel:
              data.studioWhatsappLabel !== undefined
                ? String(data.studioWhatsappLabel)
                : DEFAULT_APP_CONFIG.studioWhatsappLabel,
            studioWhatsappNumber: String(data.studioWhatsappNumber ?? ''),
            studioContactButtonText:
              data.studioContactButtonText !== undefined
                ? String(data.studioContactButtonText)
                : DEFAULT_APP_CONFIG.studioContactButtonText,
            studioContactButtonUrl: String(data.studioContactButtonUrl ?? ''),
            ...(legacyNativeAdInterval !== undefined
              ? { nativeAdInterval: legacyNativeAdInterval }
              : {}),
            ...(legacyPostsPerLoad !== undefined
              ? { postsPerLoad: legacyPostsPerLoad }
              : {}),
          });
          setHasSettingsDoc(true);
        } else {
          setAppSettings(DEFAULT_APP_CONFIG);
          setHasSettingsDoc(false);
        }
        setSettingsLoading(false);
      },
      (error) => {
        setSettingsLoading(false);
        handleReadError(error, OperationType.GET, 'app_config/settings');
      }
    );

    return () => {
      unsubPrompts();
      unsubCategories();
      unsubSettings();
    };
  }, [authReady, userUid, isAdmin, activeDb]);

  // Loading Splash
  if (!authReady || (user && !adminCheckDone)) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-300 flex items-center justify-center p-6">
        <div className="text-sm text-slate-400">Verifying admin session...</div>
      </div>
    );
  }

  // Auth Gate
  if (!user) {
    return <LoginScreen authError={authError} />;
  }

  if (!isAdmin) {
    return <UnauthorizedScreen user={user} />;
  }

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: typeof Sparkles;
  }> = [
    { id: 'prompts', label: 'Prompts & Posters', icon: Sparkles },
    { id: 'featured', label: 'Home Featured Slots', icon: Star },
    { id: 'categories', label: 'Categories', icon: Layers },
    { id: 'drive', label: 'Google Drive Storage', icon: HardDrive },
    { id: 'settings', label: 'App Settings & AdMob', icon: Sliders },
    { id: 'studio', label: 'Made by Xo Studio', icon: Award },
  ];

  const activeTabLabel =
    navItems.find((item) => item.id === activeTab)?.label || 'Prompts & Posters';

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-slate-800 bg-[#0E1420]">
        <div className="px-5 h-16 flex items-center border-b border-slate-800">
          <span className="text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            You Prompt Admin
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Admin sections">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600/15 text-blue-400 border border-blue-500/20'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="text-xs space-y-1">
            <div className="text-slate-500">Project · Database</div>
            <div className="font-mono text-slate-300 truncate">
              {FIREBASE_PROJECT_ID}
            </div>
            <div className="font-mono text-[11px] text-slate-500 truncate flex items-center gap-1.5">
              <Database className="w-3 h-3 shrink-0" />
              <span className="truncate" title={PROVISIONED_DATABASE_ID}>
                {PROVISIONED_DATABASE_ID}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-200 truncate">
                {user.displayName || 'Administrator'}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors shrink-0"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-64 bg-[#0E1420] border-r border-slate-800 flex flex-col">
            <div className="px-5 h-16 flex items-center justify-between border-b border-slate-800">
              <span className="text-base font-semibold text-slate-100">
                You Prompt Admin
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-blue-600/15 text-blue-400 border border-blue-500/20'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800 flex items-center justify-between gap-2">
              <div className="text-xs text-slate-400 truncate">{user.email}</div>
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-800 bg-[#0B0F17] flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-800 text-slate-300 hover:bg-slate-800"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 hidden sm:inline">You Prompt</span>
              <span className="text-slate-600 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-100 truncate">
                {activeTabLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectTab('drive')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                driveAuthState.connected
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-200 hover:bg-amber-500/20'
              }`}
              title={
                driveAuthState.connected
                  ? `Google Drive connected: ${driveAuthState.account?.email || 'Ready'}`
                  : 'Connect Google Drive account for photo storage'
              }
            >
              <HardDrive className="w-3.5 h-3.5 shrink-0" />
              <span className="max-w-[160px] truncate">
                {driveAuthState.connected
                  ? driveAuthState.account?.email || 'Drive Connected'
                  : 'Connect Google Drive'}
              </span>
            </button>
            <div
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111827] border border-slate-800 text-xs font-mono text-slate-300 whitespace-nowrap shrink-0"
              title={`${FIREBASE_PROJECT_ID} · ${PROVISIONED_DATABASE_ID}`}
            >
              <Database className="w-3.5 h-3.5 text-emerald-400" />
              <span>{FIREBASE_PROJECT_ID} · {PROVISIONED_DATABASE_ID}</span>
            </div>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="px-3 py-1.5 rounded-lg border border-slate-800 hover:bg-slate-800 text-xs font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0 lg:hidden"
            >
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {dbError && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-5 py-4 flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-medium text-amber-200">
                  Firestore connection issue on <span className="font-mono">{PROVISIONED_DATABASE_ID}</span>: {dbError}
                </p>
                <p className="text-xs text-amber-200/80">
                  Ensure you are signed in as an authorized administrator ({BOOTSTRAPPED_ADMIN_EMAIL}) and your Firestore rules allow access.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'prompts' && (
            <PromptsManager
              db={activeDb}
              prompts={prompts}
              categories={categories}
              loading={promptsLoading}
              onNotify={notify}
            />
          )}

          {activeTab === 'featured' && (
            <FeaturedSlotsManager
              db={activeDb}
              prompts={prompts}
              categories={categories}
              settings={appSettings}
              loading={promptsLoading || settingsLoading}
              onNotify={notify}
            />
          )}

          {activeTab === 'categories' && (
            <CategoriesManager
              db={activeDb}
              categories={categories}
              prompts={prompts}
              loading={categoriesLoading}
              onNotify={notify}
            />
          )}

          {activeTab === 'drive' && <GoogleDriveManager onNotify={notify} />}

          {activeTab === 'settings' && (
            <AppSettingsManager
              db={activeDb}
              settings={appSettings}
              hasRemoteDoc={hasSettingsDoc}
              loading={settingsLoading}
              onNotify={notify}
            />
          )}

          {activeTab === 'studio' && (
            <StudioSettingsManager
              db={activeDb}
              settings={appSettings}
              hasRemoteDoc={hasSettingsDoc}
              loading={settingsLoading}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
