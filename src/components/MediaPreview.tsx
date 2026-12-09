import { useEffect, useMemo, useState } from 'react';
import { Film, Image as ImageIcon } from 'lucide-react';
import { type ContentType } from '../types';
import {
  buildImageProxyUrl,
  extractGoogleDriveFileId,
  isPinterestPageUrl,
  normalizeUrlInput,
  resolveExternalPagePreviewImage,
  resolvePreviewImageUrl,
} from '../utils/mediaUrl';

interface MediaPreviewProps {
  url: string;
  videoUrl?: string;
  title: string;
  contentType: ContentType;
  className?: string;
}

export function MediaPreview({
  url,
  videoUrl = '',
  title,
  contentType,
  className = 'w-16 h-16',
}: MediaPreviewProps) {
  const effectiveRaw = useMemo(
    () => normalizeUrlInput(url) || normalizeUrlInput(videoUrl),
    [url, videoUrl]
  );
  const resolved = useMemo(
    () => resolvePreviewImageUrl(url, videoUrl),
    [url, videoUrl]
  );

  // Build ordered list of real candidate image URLs strictly derived from the user's pasted link
  const initialCandidates = useMemo(() => {
    const list: string[] = [];
    const pushUnique = (val: string) => {
      if (val && !list.includes(val)) list.push(val);
    };

    if (resolved.previewUrl) {
      pushUnique(resolved.previewUrl);
    }

    const driveId = extractGoogleDriveFileId(effectiveRaw);
    if (driveId) {
      pushUnique(`https://lh3.googleusercontent.com/d/${driveId}=w1000`);
      pushUnique(`https://drive.google.com/uc?export=view&id=${driveId}`);
    }

    if (
      resolved.previewUrl &&
      resolved.sourceKind !== 'youtube' &&
      resolved.sourceKind !== 'firebase'
    ) {
      pushUnique(buildImageProxyUrl(resolved.previewUrl));
    }

    return list;
  }, [effectiveRaw, resolved.previewUrl, resolved.sourceKind]);

  const [candidates, setCandidates] = useState<string[]>(initialCandidates);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [resolvingExternal, setResolvingExternal] = useState(false);
  const [didAttemptExternalResolve, setDidAttemptExternalResolve] = useState(false);

  useEffect(() => {
    setCandidates(initialCandidates);
    setCandidateIdx(0);
    setDidAttemptExternalResolve(false);

    if (!effectiveRaw) {
      setResolvingExternal(false);
      return;
    }

    // For Pinterest pin pages (or any link that produced no direct previewUrl), resolve immediately
    if (initialCandidates.length === 0 || isPinterestPageUrl(effectiveRaw)) {
      const controller = new AbortController();
      setResolvingExternal(true);
      setDidAttemptExternalResolve(true);
      void resolveExternalPagePreviewImage(effectiveRaw, controller.signal).then(
        (res) => {
          if (controller.signal.aborted) return;
          setResolvingExternal(false);
          if (res?.imageUrl) {
            const nextList: string[] = [];
            if (!res.isDirectImage) nextList.push(res.imageUrl);
            if (res.proxiedUrl) nextList.push(res.proxiedUrl);
            if (nextList.length === 0) nextList.push(res.imageUrl);
            setCandidates(nextList);
            setCandidateIdx(0);
          }
        }
      );
      return () => controller.abort();
    }

    setResolvingExternal(false);
  }, [effectiveRaw, initialCandidates]);

  const handleImageError = () => {
    if (candidateIdx + 1 < candidates.length) {
      setCandidateIdx((prev) => prev + 1);
      return;
    }

    // If direct candidates failed (e.g. user pasted a webpage link like Instagram/Unsplash/blog
    // or a hotlink-blocked image URL), resolve the exact page/image via /api/resolve-media once.
    if (!didAttemptExternalResolve && effectiveRaw) {
      setDidAttemptExternalResolve(true);
      setResolvingExternal(true);
      void resolveExternalPagePreviewImage(effectiveRaw).then((res) => {
        setResolvingExternal(false);
        if (res?.imageUrl) {
          const extras: string[] = [];
          if (!res.isDirectImage && !candidates.includes(res.imageUrl)) {
            extras.push(res.imageUrl);
          }
          if (res.proxiedUrl && !candidates.includes(res.proxiedUrl)) {
            extras.push(res.proxiedUrl);
          }
          if (extras.length > 0) {
            setCandidates((prev) => {
              const startIdx = prev.length;
              setCandidateIdx(startIdx);
              return [...prev, ...extras];
            });
            return;
          }
        }
        setCandidateIdx(candidates.length);
      });
      return;
    }

    setCandidateIdx(candidates.length);
  };

  const activeSrc = candidates[candidateIdx] || '';

  if (resolvingExternal && !activeSrc) {
    return (
      <div
        className={`${className} rounded-lg border border-slate-800 bg-slate-800/60 animate-pulse shrink-0`}
        title={title || 'Loading preview from link...'}
      />
    );
  }

  if (!activeSrc) {
    return (
      <div
        className={`${className} rounded-lg border border-slate-800 bg-[#0B0F17] flex flex-col items-center justify-center text-slate-600 shrink-0 gap-1`}
        title={title || 'No poster preview'}
      >
        {contentType === 'youtube' ? (
          <Film className="w-5 h-5" />
        ) : (
          <ImageIcon className="w-5 h-5" />
        )}
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={title || 'Prompt media'}
      referrerPolicy="no-referrer"
      onError={handleImageError}
      className={`${className} rounded-lg object-cover border border-slate-800 bg-[#0B0F17] shrink-0`}
    />
  );
}
