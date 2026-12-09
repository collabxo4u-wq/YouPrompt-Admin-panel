export type MediaSourceKind =
  | 'empty'
  | 'firebase'
  | 'youtube'
  | 'gdrive'
  | 'dropbox'
  | 'github'
  | 'pinterest'
  | 'direct';

export interface ResolvedMediaPreview {
  previewUrl: string;
  sourceKind: MediaSourceKind;
  sourceLabel: string;
}

export interface ExternalMediaResolution {
  imageUrl: string;
  proxiedUrl: string | null;
  isDirectImage: boolean;
}

export function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$|\?)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  const normalized = normalizeUrlInput(rawUrl);
  if (!normalized) return null;
  try {
    const u = new URL(normalized);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      return seg && /^[a-zA-Z0-9_-]{6,20}$/.test(seg) ? seg : null;
    }
    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      const vParam = u.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{6,20}$/.test(vParam)) {
        return vParam;
      }
      const parts = u.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live')
      ) {
        return /^[a-zA-Z0-9_-]{6,20}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function extractGoogleDriveFileId(rawUrl: string): string | null {
  const normalized = normalizeUrlInput(rawUrl);
  if (!normalized) return null;
  try {
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase();
    if (!host.includes('drive.google.com')) return null;

    const fileMatch = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch?.[1]) return fileMatch[1];

    const dMatch = u.pathname.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (dMatch?.[1]) return dMatch[1];

    const idParam = u.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) return idParam;
  } catch {
    return null;
  }
  return null;
}

export function isPinterestPageUrl(rawUrl: string): boolean {
  const normalized = normalizeUrlInput(rawUrl);
  if (!normalized) return false;
  try {
    const u = new URL(normalized);
    const host = u.hostname.toLowerCase();
    return (
      (host.includes('pinterest.') && !host.includes('pinimg.com')) ||
      host === 'pin.it'
    );
  } catch {
    return false;
  }
}

export function buildImageProxyUrl(rawUrl: string): string {
  return `/api/image-proxy?url=${encodeURIComponent(rawUrl)}`;
}

const resolvedPageImageCache = new Map<string, ExternalMediaResolution>();

export async function resolveExternalPagePreviewImage(
  rawUrl: string,
  signal?: AbortSignal
): Promise<ExternalMediaResolution | null> {
  const normalized = normalizeUrlInput(rawUrl);
  if (!normalized) return null;

  const cached = resolvedPageImageCache.get(normalized);
  if (cached) return cached;

  // 1. Try local Express media resolver first (follows pin.it redirects, reads og:image, no rate limits)
  try {
    const res = await fetch(
      `/api/resolve-media?url=${encodeURIComponent(normalized)}`,
      { signal }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        imageUrl?: string | null;
        proxiedUrl?: string | null;
        isDirectImage?: boolean;
      };
      if (json?.imageUrl && /^https?:\/\//i.test(json.imageUrl)) {
        const entry: ExternalMediaResolution = {
          imageUrl: json.imageUrl,
          proxiedUrl: json.proxiedUrl || buildImageProxyUrl(json.imageUrl),
          isDirectImage: Boolean(json.isDirectImage),
        };
        resolvedPageImageCache.set(normalized, entry);
        return entry;
      }
    }
  } catch {
    // Fall through to Microlink fallback if backend endpoint isn't reachable
  }

  // 2. Fallback to Microlink if backend resolver didn't return an image
  try {
    const res = await fetch(
      `https://api.microlink.io/?url=${encodeURIComponent(normalized)}`,
      { signal }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      status?: string;
      data?: { image?: { url?: string } };
    };
    const imageUrl = json?.data?.image?.url;
    if (imageUrl && /^https?:\/\//i.test(imageUrl)) {
      const entry: ExternalMediaResolution = {
        imageUrl,
        proxiedUrl: buildImageProxyUrl(imageUrl),
        isDirectImage: false,
      };
      resolvedPageImageCache.set(normalized, entry);
      return entry;
    }
  } catch {
    // Silent fallback — never show fake/placeholder images
  }

  return null;
}

export function resolvePreviewImageUrl(
  thumbnailUrl: string,
  videoUrl = ''
): ResolvedMediaPreview {
  const primary = normalizeUrlInput(thumbnailUrl);
  const fallbackVideo = normalizeUrlInput(videoUrl);
  const effectiveUrl = primary || fallbackVideo;

  if (!effectiveUrl) {
    return {
      previewUrl: '',
      sourceKind: 'empty',
      sourceLabel: 'No media URL',
    };
  }

  let parsed: URL | null = null;
  try {
    parsed = new URL(effectiveUrl);
  } catch {
    return {
      previewUrl: '',
      sourceKind: 'direct',
      sourceLabel: 'Link saved',
    };
  }

  const host = parsed.hostname.toLowerCase();

  if (
    host.includes('firebasestorage.googleapis.com') ||
    host.includes('firebasestorage.app') ||
    host.includes('storage.googleapis.com')
  ) {
    return {
      previewUrl: effectiveUrl,
      sourceKind: 'firebase',
      sourceLabel: 'Firebase Storage',
    };
  }

  const ytId = extractYouTubeVideoId(effectiveUrl);
  if (ytId) {
    return {
      previewUrl: `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`,
      sourceKind: 'youtube',
      sourceLabel: 'YouTube Thumbnail',
    };
  }

  const driveId = extractGoogleDriveFileId(effectiveUrl);
  if (driveId) {
    return {
      previewUrl: `https://drive.google.com/thumbnail?id=${driveId}&sz=w1000`,
      sourceKind: 'gdrive',
      sourceLabel: 'Google Drive',
    };
  }

  if (host.includes('dropbox.com')) {
    const rawUrl = new URL(effectiveUrl);
    rawUrl.searchParams.delete('dl');
    rawUrl.searchParams.set('raw', '1');
    return {
      previewUrl: rawUrl.toString(),
      sourceKind: 'dropbox',
      sourceLabel: 'Dropbox',
    };
  }

  if (host === 'github.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 5 && parts[2] === 'blob') {
      const rawUrl = `https://raw.githubusercontent.com/${parts[0]}/${parts[1]}/${parts.slice(3).join('/')}`;
      return {
        previewUrl: rawUrl,
        sourceKind: 'github',
        sourceLabel: 'GitHub Raw',
      };
    }
  }
  if (host === 'raw.githubusercontent.com') {
    return {
      previewUrl: effectiveUrl,
      sourceKind: 'github',
      sourceLabel: 'GitHub Raw',
    };
  }

  if (host.includes('pinimg.com')) {
    return {
      previewUrl: effectiveUrl,
      sourceKind: 'pinterest',
      sourceLabel: 'Pinterest CDN',
    };
  }
  if (host.includes('pinterest.') || host === 'pin.it') {
    return {
      previewUrl: resolvedPageImageCache.get(effectiveUrl)?.imageUrl || '',
      sourceKind: 'pinterest',
      sourceLabel: 'Pinterest Link',
    };
  }

  return {
    previewUrl: effectiveUrl,
    sourceKind: 'direct',
    sourceLabel: 'Media Link',
  };
}

export interface ResolvedVideoSource {
  playableUrl: string;
  originalUrl: string;
  isGoogleDrive: boolean;
}

export function resolvePlayableVideoUrl(rawUrl: string): ResolvedVideoSource {
  const normalized = normalizeUrlInput(rawUrl);
  if (!normalized) {
    return { playableUrl: '', originalUrl: '', isGoogleDrive: false };
  }
  const driveId = extractGoogleDriveFileId(normalized);
  if (driveId) {
    return {
      playableUrl: `https://drive.google.com/uc?export=download&id=${driveId}`,
      originalUrl: normalized,
      isGoogleDrive: true,
    };
  }
  return {
    playableUrl: normalized,
    originalUrl: normalized,
    isGoogleDrive: false,
  };
}

