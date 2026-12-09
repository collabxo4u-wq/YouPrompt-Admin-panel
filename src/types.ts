import type { Timestamp } from 'firebase/firestore';

export type ContentType = 'youtube' | 'image';

export const SCHEMA_LIMITS = {
  PROMPT_TITLE_MIN: 1,
  PROMPT_TITLE_MAX: 500,
  PROMPT_DESC_MAX: 5000,
  PROMPT_CATEGORY_MIN: 1,
  PROMPT_CATEGORY_MAX: 120,
  PROMPT_CATEGORIES_MAX: 20,
  PROMPT_THUMBNAIL_URL_MAX: 10000,
  PROMPT_VIDEO_URL_MAX: 10000,
  PROMPT_REF_VIDEO_URL_MAX: 10000,
  PROMPT_REF_VIDEO_TITLE_MAX: 200,
  PROMPT_REF_VIDEO_THUMBNAIL_URL_MAX: 10000,
  PROMPT_DRAWABLE_KEY_MAX: 120,
  PROMPT_TEXT_MIN: 1,
  PROMPT_TEXT_MAX: 50000,
  CATEGORY_NAME_MIN: 1,
  CATEGORY_NAME_MAX: 120,
  AD_UNIT_ID_MAX: 200,
  URL_MAX: 5000,
  SECTION_TITLE_MAX: 120,
  SEE_ALL_LABEL_MAX: 80,
  PRIVACY_BODY_MAX: 50000,
  SHARE_TEXT_MAX: 5000,
  FEATURED_SCROLL_MIN: 1000,
  FEATURED_SCROLL_MAX: 60000,
  FEATURED_MAX_ITEMS_MIN: 1,
  FEATURED_MAX_ITEMS_MAX: 20,
  HOME_ROW_MAX_ITEMS_MIN: 1,
  HOME_ROW_MAX_ITEMS_MAX: 30,
  TOOL_NAME_MAX: 200,
  TOOL_URL_MAX: 5000,
  ADMIN_EMAIL_MAX: 254,
  ADMIN_LABEL_MAX: 100,
  STUDIO_TITLE_MAX: 120,
  STUDIO_TAGLINE_MAX: 200,
  STUDIO_LOGO_TEXT_MAX: 20,
  STUDIO_BADGE_MAX: 80,
  STUDIO_BIO_MAX: 10000,
  STUDIO_HANDLE_MAX: 120,
  STUDIO_PHONE_MAX: 40,
  STUDIO_MESSAGE_MAX: 5000,
} as const;

export const VIDEO_TOOL_SUGGESTIONS = [
  { name: 'Try in Flow', url: 'https://labs.google/fx/tools/flow' },
  { name: 'Try in ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Try in Gemini', url: 'https://gemini.google.com/' },
] as const;

export const ADMOB_TEST_IDS = {
  nativeAdUnitId: 'ca-app-pub-3940256099942544/2247696110',
  interstitialAdUnitId: 'ca-app-pub-3940256099942544/1033173712',
  rewardedAdUnitId: 'ca-app-pub-3940256099942544/5224354917',
} as const;

export interface PromptItem {
  id: string;
  title: string;
  description: string;
  category: string;
  categories: string[];
  contentType: ContentType;
  promptText: string;
  thumbnailUrl: string;
  videoUrl: string;
  drawableKey: string;
  toolName: string;
  toolUrl: string;
  referenceVideoUrl: string;
  referenceVideoTitle: string;
  referenceVideoThumbnailUrl: string;
  active: boolean;
  featured: boolean;
  featuredOrder: number;
  showOnHome: boolean;
  sortOrder: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PromptFormData {
  title: string;
  description: string;
  category: string;
  categories: string[];
  contentType: ContentType;
  promptText: string;
  thumbnailUrl: string;
  videoUrl: string;
  drawableKey: string;
  toolName: string;
  toolUrl: string;
  referenceVideoUrl: string;
  referenceVideoTitle: string;
  referenceVideoThumbnailUrl: string;
  active: boolean;
  featured: boolean;
  featuredOrder: number;
  showOnHome: boolean;
  sortOrder: number;
}

export interface CategoryItem {
  id: string;
  name: string;
  contentType: ContentType;
  sortOrder: number;
  active: boolean;
}

export interface CategoryFormData {
  name: string;
  contentType: ContentType;
  sortOrder: number;
  active: boolean;
}

export interface AppConfigSettings {
  // Home Page & Top Featured Controls
  showFeaturedSection: boolean;
  featuredSectionTitle: string;
  featuredMaxItems: number;
  featuredAutoScrollMs: number;
  showHomePhotoSection: boolean;
  homePhotoSectionTitle: string;
  homePhotoMaxItems: number;
  showHomeVideoSection: boolean;
  homeVideoSectionTitle: string;
  homeVideoMaxItems: number;
  homeSeeAllLabel: string;
  // Video & Images Feed Pagination & Ad Rules
  adsEnabled: boolean;
  interstitialClickInterval: number;
  videoInitialPosts: number;
  videoPostsPerLoad: number;
  videoNativeAdInterval: number;
  imagesInitialPosts: number;
  imagesPostsPerLoad: number;
  imagesNativeAdInterval: number;
  // AdMob Unit IDs
  nativeAdUnitId: string;
  interstitialAdUnitId: string;
  rewardedAdUnitId: string;
  // Tool & 3-Dot Overflow Menu Links
  flowUrl: string;
  geminiUrl: string;
  chatgptUrl: string;
  whatsappChannelUrl: string;
  privacyPolicyUrl: string;
  privacyPolicyBody: string;
  rateUsUrl: string;
  shareAppText: string;
  // Optional legacy fields preserved silently if present in Firestore
  nativeAdInterval?: number;
  postsPerLoad?: number;
  // Made by Xo Studio settings (app_config/settings)
  studioMenuTitle: string;
  studioPageTitle: string;
  studioName: string;
  studioTagline: string;
  studioLogoUrl: string;
  studioLogoText: string;
  studioBadgeText: string;
  showStudioBadge: boolean;
  studioAboutHeading: string;
  studioBio: string;
  studioSocialHeading: string;
  studioSocialSubtitle: string;
  instagramUrl: string;
  instagramHandle: string;
  instagramIconUrl: string;
  tiktokUrl: string;
  tiktokHandle: string;
  tiktokIconUrl: string;
  websiteUrl: string;
  websiteHandle: string;
  websiteIconUrl: string;
  studioContactHeading: string;
  studioContactTitle: string;
  studioContactMessage: string;
  studioContactIconUrl: string;
  studioWhatsappLabel: string;
  studioWhatsappNumber: string;
  studioContactButtonText: string;
  studioContactButtonUrl: string;
}

export const DEFAULT_APP_CONFIG: AppConfigSettings = {
  showFeaturedSection: true,
  featuredSectionTitle: 'Featured',
  featuredMaxItems: 5,
  featuredAutoScrollMs: 2800,
  showHomePhotoSection: true,
  homePhotoSectionTitle: 'Photo Prompts',
  homePhotoMaxItems: 8,
  showHomeVideoSection: true,
  homeVideoSectionTitle: 'Video Prompts',
  homeVideoMaxItems: 8,
  homeSeeAllLabel: 'See All >',
  adsEnabled: true,
  interstitialClickInterval: 2,
  videoInitialPosts: 5,
  videoPostsPerLoad: 3,
  videoNativeAdInterval: 2,
  imagesInitialPosts: 8,
  imagesPostsPerLoad: 8,
  imagesNativeAdInterval: 4,
  nativeAdUnitId: '',
  interstitialAdUnitId: '',
  rewardedAdUnitId: '',
  flowUrl: 'https://labs.google/fx/tools/flow',
  geminiUrl: 'https://gemini.google.com/',
  chatgptUrl: 'https://chatgpt.com/',
  whatsappChannelUrl: '',
  privacyPolicyUrl: '',
  privacyPolicyBody: '',
  rateUsUrl: '',
  shareAppText: '',
  studioMenuTitle: 'Made by Xo Studio',
  studioPageTitle: 'Made by Xo Studio',
  studioName: 'Xo Studio',
  studioTagline: 'Creator of You Prompt',
  studioLogoUrl: '',
  studioLogoText: 'XO',
  studioBadgeText: 'Official Studio',
  showStudioBadge: true,
  studioAboutHeading: 'About the Creator',
  studioBio: '',
  studioSocialHeading: 'Social Media',
  studioSocialSubtitle: 'Connect & follow Xo Studio platforms',
  instagramUrl: '',
  instagramHandle: '',
  instagramIconUrl: '',
  tiktokUrl: '',
  tiktokHandle: '',
  tiktokIconUrl: '',
  websiteUrl: '',
  websiteHandle: '',
  websiteIconUrl: '',
  studioContactHeading: 'Contact Us',
  studioContactTitle: 'Want to Build an App?',
  studioContactMessage:
    'If you want to make an app, contact us! Reach out directly on WhatsApp to discuss your project.',
  studioContactIconUrl: '',
  studioWhatsappLabel: 'WhatsApp',
  studioWhatsappNumber: '',
  studioContactButtonText: 'Contact Us',
  studioContactButtonUrl: '',
};

export interface AdminUserRecord {
  id: string;
  email: string;
  label: string;
  addedAt?: Timestamp | null;
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'collabxo4u@gmail.com';
