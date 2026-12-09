import React, { useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import {
  ArrowLeft,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Film,
  HardDrive,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  handleFirestoreError,
  OperationType,
  parseFirestoreErrorMessage,
  storage,
  withWriteTimeout,
} from '../firebase';
import {
  type CategoryItem,
  type ContentType,
  type PromptFormData,
  type PromptItem,
  SCHEMA_LIMITS,
  VIDEO_TOOL_SUGGESTIONS,
} from '../types';
import {
  normalizeUrlInput,
  resolvePlayableVideoUrl,
  resolvePreviewImageUrl,
} from '../utils/mediaUrl';
import {
  connectGoogleDrive,
  uploadPhotoToGoogleDrive,
  useDriveAuth,
} from '../utils/googleDrive';
import { DrivePhotoPickerModal } from './DrivePhotoPickerModal';
import { GoogleSignInButton } from './GoogleSignInButton';
import { MediaPreview } from './MediaPreview';

interface PromptsManagerProps {
  db: Firestore;
  prompts: PromptItem[];
  categories: CategoryItem[];
  loading: boolean;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

type PromptFilterTab = 'all' | 'youtube' | 'image';

const DEFAULT_TOOL_NAME = 'Try in Flow';
const DEFAULT_TOOL_URL = 'https://labs.google/fx/tools/flow';
const DEFAULT_SORT_ORDER = 100;

function derivePhotoTitle(promptText: string, category: string): string {
  const firstLine = promptText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  const candidate = (firstLine || `${category} Photo Prompt`).replace(/\s+/g, ' ').trim();
  if (candidate.length <= 64) return candidate;
  return `${candidate.slice(0, 61).trim()}...`;
}

export function PromptsManager({
  db,
  prompts,
  categories,
  loading,
  onNotify,
}: PromptsManagerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<PromptFilterTab>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPrompt, setEditingPrompt] = useState<PromptItem | null>(null);
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [form, setForm] = useState<PromptFormData>({
    title: '',
    description: '',
    contentType: 'youtube',
    category: '',
    categories: [],
    thumbnailUrl: '',
    videoUrl: '',
    drawableKey: '',
    promptText: '',
    toolName: DEFAULT_TOOL_NAME,
    toolUrl: DEFAULT_TOOL_URL,
    referenceVideoUrl: '',
    referenceVideoTitle: '',
    referenceVideoThumbnailUrl: '',
    active: true,
    featured: false,
    featuredOrder: 0,
    showOnHome: true,
    sortOrder: DEFAULT_SORT_ORDER,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [refVideoUploadProgress, setRefVideoUploadProgress] = useState<number | null>(null);
  const [refVideoUploadError, setRefVideoUploadError] = useState<string | null>(null);
  const [refVideoPlaybackError, setRefVideoPlaybackError] = useState(false);
  const refVideoFileInputRef = useRef<HTMLInputElement | null>(null);

  const [refThumbUploadProgress, setRefThumbUploadProgress] = useState<number | null>(null);
  const [refThumbUploadError, setRefThumbUploadError] = useState<string | null>(null);
  const refThumbFileInputRef = useRef<HTMLInputElement | null>(null);

  const driveAuth = useDriveAuth();
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [drivePickerTarget, setDrivePickerTarget] = useState<'main' | 'refThumb' | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<PromptItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const sortedPrompts = useMemo(() => {
    return [...prompts].sort((a, b) => {
      const aTime = a.createdAtMs || a.updatedAtMs || 0;
      const bTime = b.createdAtMs || b.updatedAtMs || 0;
      if (bTime !== aTime) return bTime - aTime;
      return (b.sortOrder ?? 0) - (a.sortOrder ?? 0);
    });
  }, [prompts]);

  const availableCategoriesForFilter = useMemo(() => {
    const typeScope: ContentType | 'all' =
      filterTab === 'youtube' || filterTab === 'image' ? filterTab : 'all';
    const names = new Set<string>();
    categories
      .filter((c) => typeScope === 'all' || c.contentType === typeScope)
      .forEach((c) => names.add(c.name));
    prompts
      .filter((p) => typeScope === 'all' || p.contentType === typeScope)
      .forEach((p) => {
        const list = p.categories?.length ? p.categories : p.category ? [p.category] : [];
        list.forEach((c) => {
          if (c) names.add(c);
        });
      });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [categories, prompts, filterTab]);

  const filteredPrompts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedPrompts.filter((p) => {
      if (filterTab === 'youtube' && p.contentType !== 'youtube') return false;
      if (filterTab === 'image' && p.contentType !== 'image') return false;
      const pCategories = p.categories?.length ? p.categories : p.category ? [p.category] : [];
      if (categoryFilter !== 'all' && !pCategories.includes(categoryFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        pCategories.some((c) => c.toLowerCase().includes(q)) ||
        p.promptText.toLowerCase().includes(q)
      );
    });
  }, [sortedPrompts, searchQuery, filterTab, categoryFilter]);

  const stats = useMemo(() => {
    let videoCount = 0;
    let imageCount = 0;
    for (const p of prompts) {
      if (p.contentType === 'youtube') videoCount += 1;
      else imageCount += 1;
    }
    return {
      total: prompts.length,
      videoCount,
      imageCount,
    };
  }, [prompts]);

  const matchingActiveCategories = useMemo(() => {
    return [...categories]
      .filter((c) => c.contentType === form.contentType && c.active)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [categories, form.contentType]);

  const resolvedFormMedia = useMemo(
    () => resolvePreviewImageUrl(form.thumbnailUrl, form.videoUrl),
    [form.thumbnailUrl, form.videoUrl]
  );

  const playableRefVideo = useMemo(
    () => resolvePlayableVideoUrl(form.referenceVideoUrl),
    [form.referenceVideoUrl]
  );

  const resolvedRefThumb = useMemo(
    () => resolvePreviewImageUrl(form.referenceVideoThumbnailUrl),
    [form.referenceVideoThumbnailUrl]
  );

  const extraSelectedCategories = useMemo(() => {
    const activeSet = new Set(
      matchingActiveCategories.map((c) => c.name.toLowerCase())
    );
    return form.categories.filter((c) => !activeSet.has(c.toLowerCase()));
  }, [matchingActiveCategories, form.categories]);

  const toggleCategorySelection = (name: string) => {
    setForm((prev) => {
      const exists = prev.categories.some(
        (c) => c.toLowerCase() === name.toLowerCase()
      );
      const nextCategories = exists
        ? prev.categories.filter((c) => c.toLowerCase() !== name.toLowerCase())
        : [...prev.categories, name].slice(0, SCHEMA_LIMITS.PROMPT_CATEGORIES_MAX);
      return {
        ...prev,
        categories: nextCategories,
        category: nextCategories[0] || '',
      };
    });
  };

  const addCustomCategory = () => {
    const clean = customCategoryInput.trim();
    if (!clean) return;
    setForm((prev) => {
      const exists = prev.categories.some(
        (c) => c.toLowerCase() === clean.toLowerCase()
      );
      if (exists || prev.categories.length >= SCHEMA_LIMITS.PROMPT_CATEGORIES_MAX) {
        return prev;
      }
      const nextCategories = [...prev.categories, clean];
      return {
        ...prev,
        categories: nextCategories,
        category: nextCategories[0] || '',
      };
    });
    setCustomCategoryInput('');
  };

  const openCreateSection = (defaultType: ContentType = 'youtube') => {
    const matching = [...categories]
      .filter((c) => c.contentType === defaultType && c.active)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const firstActiveCat = matching[0];

    setEditingPrompt(null);
    setCustomCategoryMode(matching.length === 0);
    setCustomCategoryInput('');
    setForm({
      title: '',
      description: '',
      contentType: defaultType,
      category: firstActiveCat ? firstActiveCat.name : '',
      categories: firstActiveCat ? [firstActiveCat.name] : [],
      thumbnailUrl: '',
      videoUrl: '',
      drawableKey: '',
      promptText: '',
      toolName: defaultType === 'youtube' ? DEFAULT_TOOL_NAME : '',
      toolUrl: defaultType === 'youtube' ? DEFAULT_TOOL_URL : '',
      referenceVideoUrl: '',
      referenceVideoTitle: '',
      referenceVideoThumbnailUrl: '',
      active: true,
      featured: false,
      featuredOrder: 0,
      showOnHome: true,
      sortOrder: DEFAULT_SORT_ORDER,
    });
    setFormError(null);
    setUploadError(null);
    setUploadProgress(null);
    setRefVideoUploadError(null);
    setRefVideoUploadProgress(null);
    setRefVideoPlaybackError(false);
    setRefThumbUploadError(null);
    setRefThumbUploadProgress(null);
    setEditorOpen(true);
  };

  const openEditSection = (prompt: PromptItem) => {
    const matching = categories.filter(
      (c) => c.contentType === prompt.contentType && c.active
    );
    const initialCats = prompt.categories?.length
      ? prompt.categories
      : prompt.category
      ? [prompt.category]
      : [];

    setEditingPrompt(prompt);
    setCustomCategoryMode(matching.length === 0);
    setCustomCategoryInput('');
    setForm({
      title: prompt.title,
      description: prompt.description,
      contentType: prompt.contentType,
      category: initialCats[0] || '',
      categories: initialCats,
      thumbnailUrl: prompt.thumbnailUrl,
      videoUrl: prompt.videoUrl || '',
      drawableKey: '',
      promptText: prompt.promptText,
      toolName:
        prompt.contentType === 'youtube'
          ? prompt.toolName || DEFAULT_TOOL_NAME
          : '',
      toolUrl:
        prompt.contentType === 'youtube'
          ? prompt.toolUrl || DEFAULT_TOOL_URL
          : '',
      referenceVideoUrl:
        prompt.contentType === 'youtube' ? prompt.referenceVideoUrl || '' : '',
      referenceVideoTitle:
        prompt.contentType === 'youtube' ? prompt.referenceVideoTitle || '' : '',
      referenceVideoThumbnailUrl:
        prompt.contentType === 'youtube'
          ? prompt.referenceVideoThumbnailUrl || ''
          : '',
      active: true,
      featured: prompt.featured,
      featuredOrder: prompt.featuredOrder ?? 0,
      showOnHome: true,
      sortOrder: prompt.sortOrder ?? DEFAULT_SORT_ORDER,
    });
    setFormError(null);
    setUploadError(null);
    setUploadProgress(null);
    setRefVideoUploadError(null);
    setRefVideoUploadProgress(null);
    setRefVideoPlaybackError(false);
    setRefThumbUploadError(null);
    setRefThumbUploadProgress(null);
    setEditorOpen(true);
  };

  const openDuplicateSection = (prompt: PromptItem) => {
    const matching = categories.filter(
      (c) => c.contentType === prompt.contentType && c.active
    );
    const initialCats = prompt.categories?.length
      ? prompt.categories
      : prompt.category
      ? [prompt.category]
      : [];

    setEditingPrompt(null);
    setCustomCategoryMode(matching.length === 0);
    setCustomCategoryInput('');
    setForm({
      title: `${prompt.title} (Copy)`.slice(0, SCHEMA_LIMITS.PROMPT_TITLE_MAX),
      description: prompt.description,
      contentType: prompt.contentType,
      category: initialCats[0] || '',
      categories: initialCats,
      thumbnailUrl: prompt.thumbnailUrl,
      videoUrl: prompt.videoUrl || '',
      drawableKey: '',
      promptText: prompt.promptText,
      toolName:
        prompt.contentType === 'youtube'
          ? prompt.toolName || DEFAULT_TOOL_NAME
          : '',
      toolUrl:
        prompt.contentType === 'youtube'
          ? prompt.toolUrl || DEFAULT_TOOL_URL
          : '',
      referenceVideoUrl:
        prompt.contentType === 'youtube' ? prompt.referenceVideoUrl || '' : '',
      referenceVideoTitle:
        prompt.contentType === 'youtube' ? prompt.referenceVideoTitle || '' : '',
      referenceVideoThumbnailUrl:
        prompt.contentType === 'youtube'
          ? prompt.referenceVideoThumbnailUrl || ''
          : '',
      active: true,
      featured: false,
      featuredOrder: 0,
      showOnHome: true,
      sortOrder: prompt.sortOrder ?? DEFAULT_SORT_ORDER,
    });
    setFormError(null);
    setUploadError(null);
    setUploadProgress(null);
    setRefVideoUploadError(null);
    setRefVideoUploadProgress(null);
    setRefVideoPlaybackError(false);
    setRefThumbUploadError(null);
    setRefThumbUploadProgress(null);
    setEditorOpen(true);
  };

  const handleContentTypeChange = (nextType: ContentType) => {
    const matching = [...categories]
      .filter((c) => c.contentType === nextType && c.active)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const matchingNames = new Set(matching.map((c) => c.name.toLowerCase()));
    const kept = form.categories.filter((c) => matchingNames.has(c.toLowerCase()));
    const nextCats = kept.length > 0 ? kept : matching[0] ? [matching[0].name] : [];

    setCustomCategoryMode(matching.length === 0);
    setCustomCategoryInput('');
    setFormError(null);
    if (nextType !== 'youtube') {
      setRefVideoUploadError(null);
      setRefVideoUploadProgress(null);
      setRefVideoPlaybackError(false);
      setRefThumbUploadError(null);
      setRefThumbUploadProgress(null);
    }
    setForm((prev) => ({
      ...prev,
      contentType: nextType,
      category: nextCats[0] || '',
      categories: nextCats,
      toolName: nextType === 'youtube' ? prev.toolName || DEFAULT_TOOL_NAME : '',
      toolUrl: nextType === 'youtube' ? prev.toolUrl || DEFAULT_TOOL_URL : '',
      referenceVideoUrl: nextType === 'youtube' ? prev.referenceVideoUrl : '',
      referenceVideoTitle: nextType === 'youtube' ? prev.referenceVideoTitle : '',
      referenceVideoThumbnailUrl:
        nextType === 'youtube' ? prev.referenceVideoThumbnailUrl : '',
    }));
  };

  const handleConnectDrive = async () => {
    setUploadError(null);
    setRefThumbUploadError(null);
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
      setForm((prev) => ({
        ...prev,
        thumbnailUrl: uploaded.url,
        drawableKey: '',
      }));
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

  const handleUploadReferenceVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRefVideoUploadError(null);

    const validExt = /\.(mp4|mov|webm)$/i.test(file.name);
    const validMime =
      file.type === 'video/mp4' ||
      file.type === 'video/quicktime' ||
      file.type === 'video/webm';

    if (!validExt && !validMime) {
      setRefVideoUploadError(
        'Please select a valid video file (.mp4, .mov, or .webm).'
      );
      return;
    }
    if (file.size > 150 * 1024 * 1024) {
      setRefVideoUploadError('Reference video must be 150 MB or smaller.');
      return;
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `reference_videos/${Date.now()}_${safeName}`;
    const storageRef = ref(storage, storagePath);
    const resolvedMime =
      file.type ||
      (file.name.toLowerCase().endsWith('.webm')
        ? 'video/webm'
        : file.name.toLowerCase().endsWith('.mov')
        ? 'video/quicktime'
        : 'video/mp4');
    const uploadTask = uploadBytesResumable(storageRef, file, {
      contentType: resolvedMime,
    });

    setRefVideoUploadProgress(0);
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        const pct = Math.round(
          (snapshot.bytesTransferred / snapshot.totalBytes) * 100
        );
        setRefVideoUploadProgress(pct);
      },
      (err) => {
        setRefVideoUploadProgress(null);
        setRefVideoUploadError(
          err?.message ||
            'Video upload failed. Check Firebase Storage or paste a direct link.'
        );
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
          setForm((prev) => ({
            ...prev,
            referenceVideoUrl: downloadUrl,
          }));
          setRefVideoPlaybackError(false);
          setRefVideoUploadProgress(null);
          onNotify('success', 'Uploaded reference video to Firebase Storage.');
        } catch (err) {
          setRefVideoUploadProgress(null);
          setRefVideoUploadError(
            err instanceof Error
              ? err.message
              : 'Failed to retrieve video download URL.'
          );
        }
      }
    );
  };

  const handleUploadReferenceThumb = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRefThumbUploadError(null);

    if (!file.type.startsWith('image/')) {
      setRefThumbUploadError('Please select a valid image file (PNG, JPG, WebP, GIF).');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setRefThumbUploadError('Thumbnail image must be 25 MB or smaller.');
      return;
    }

    setRefThumbUploadProgress(0);
    try {
      const uploaded = await uploadPhotoToGoogleDrive(file, (pct) =>
        setRefThumbUploadProgress(pct)
      );
      setForm((prev) => ({
        ...prev,
        referenceVideoThumbnailUrl: uploaded.url,
      }));
      setRefThumbUploadProgress(null);
      onNotify('success', 'Uploaded reference thumbnail to Google Drive.');
    } catch (err) {
      setRefThumbUploadProgress(null);
      const msg =
        err instanceof Error
          ? err.message
          : 'Google Drive upload failed. Connect Google Drive or paste an image link.';
      setRefThumbUploadError(msg);
      onNotify('error', msg);
    }
  };

  const handleRemoveReferenceVideo = () => {
    setForm((prev) => ({
      ...prev,
      referenceVideoUrl: '',
      referenceVideoTitle: '',
      referenceVideoThumbnailUrl: '',
    }));
    setRefVideoUploadError(null);
    setRefVideoUploadProgress(null);
    setRefVideoPlaybackError(false);
    setRefThumbUploadError(null);
    setRefThumbUploadProgress(null);
  };

  const handleSavePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const isVideo = form.contentType === 'youtube';
    const pendingCustom = customCategoryInput.trim();
    const combinedCategories: string[] = [];
    const seenCats = new Set<string>();
    for (const rawCat of [...form.categories, ...(pendingCustom ? [pendingCustom] : [])]) {
      const clean = rawCat.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seenCats.has(key)) continue;
      seenCats.add(key);
      combinedCategories.push(clean);
    }

    const category = combinedCategories[0] || '';
    const thumbnailUrl = normalizeUrlInput(form.thumbnailUrl);
    const promptText = form.promptText.trim();
    const title = isVideo
      ? form.title.trim()
      : (editingPrompt?.title?.trim() || derivePhotoTitle(promptText, category));
    const description = isVideo
      ? form.description.trim()
      : (editingPrompt?.description ?? '');
    const toolName = isVideo ? form.toolName.trim() || DEFAULT_TOOL_NAME : '';
    const toolUrl = isVideo ? normalizeUrlInput(form.toolUrl) : '';
    const referenceVideoUrl = isVideo
      ? normalizeUrlInput(form.referenceVideoUrl)
      : '';
    const referenceVideoTitle = isVideo ? form.referenceVideoTitle.trim() : '';
    const referenceVideoThumbnailUrl = isVideo
      ? normalizeUrlInput(form.referenceVideoThumbnailUrl)
      : '';

    if (
      isVideo &&
      (title.length < SCHEMA_LIMITS.PROMPT_TITLE_MIN ||
        title.length > SCHEMA_LIMITS.PROMPT_TITLE_MAX)
    ) {
      setFormError(
        `Title is required (1–${SCHEMA_LIMITS.PROMPT_TITLE_MAX} characters).`
      );
      return;
    }
    if (description.length > SCHEMA_LIMITS.PROMPT_DESC_MAX) {
      setFormError(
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
      setFormError('Select or add at least one Category.');
      return;
    }
    if (combinedCategories.length > SCHEMA_LIMITS.PROMPT_CATEGORIES_MAX) {
      setFormError(
        `You can select up to ${SCHEMA_LIMITS.PROMPT_CATEGORIES_MAX} categories per post.`
      );
      return;
    }
    if (thumbnailUrl.length > SCHEMA_LIMITS.PROMPT_THUMBNAIL_URL_MAX) {
      setFormError(
        `URL cannot exceed ${SCHEMA_LIMITS.PROMPT_THUMBNAIL_URL_MAX} characters.`
      );
      return;
    }
    if (
      promptText.length < SCHEMA_LIMITS.PROMPT_TEXT_MIN ||
      promptText.length > SCHEMA_LIMITS.PROMPT_TEXT_MAX
    ) {
      setFormError(
        `Prompt text is required (1–${SCHEMA_LIMITS.PROMPT_TEXT_MAX} characters).`
      );
      return;
    }
    if (isVideo) {
      if (toolName.length > SCHEMA_LIMITS.TOOL_NAME_MAX) {
        setFormError(
          `Tool name cannot exceed ${SCHEMA_LIMITS.TOOL_NAME_MAX} characters.`
        );
        return;
      }
      if (toolUrl.length > SCHEMA_LIMITS.TOOL_URL_MAX) {
        setFormError(
          `Tool URL cannot exceed ${SCHEMA_LIMITS.TOOL_URL_MAX} characters.`
        );
        return;
      }
      if (referenceVideoUrl.length > SCHEMA_LIMITS.PROMPT_REF_VIDEO_URL_MAX) {
        setFormError(
          `Reference Video URL cannot exceed ${SCHEMA_LIMITS.PROMPT_REF_VIDEO_URL_MAX} characters.`
        );
        return;
      }
      if (referenceVideoTitle.length > SCHEMA_LIMITS.PROMPT_REF_VIDEO_TITLE_MAX) {
        setFormError(
          `Reference Video Title cannot exceed ${SCHEMA_LIMITS.PROMPT_REF_VIDEO_TITLE_MAX} characters.`
        );
        return;
      }
      if (
        referenceVideoThumbnailUrl.length >
        SCHEMA_LIMITS.PROMPT_REF_VIDEO_THUMBNAIL_URL_MAX
      ) {
        setFormError(
          `Reference Video Thumbnail URL cannot exceed ${SCHEMA_LIMITS.PROMPT_REF_VIDEO_THUMBNAIL_URL_MAX} characters.`
        );
        return;
      }
    }

    setSaving(true);
    try {
      const canonicalPayload: Record<string, unknown> = {
        title: title.slice(0, SCHEMA_LIMITS.PROMPT_TITLE_MAX),
        description,
        category,
        categories: combinedCategories,
        contentType: form.contentType,
        promptText,
        thumbnailUrl,
        videoUrl: editingPrompt?.videoUrl ?? '',
        drawableKey: '',
        toolName,
        toolUrl,
        ...(isVideo
          ? {
              referenceVideoUrl,
              referenceVideoTitle,
              referenceVideoThumbnailUrl,
            }
          : {}),
        active: true,
        featured: editingPrompt ? Boolean(editingPrompt.featured) : false,
        featuredOrder: editingPrompt ? Math.round(editingPrompt.featuredOrder ?? 0) : 0,
        showOnHome: true,
        sortOrder: editingPrompt
          ? Math.round(editingPrompt.sortOrder ?? DEFAULT_SORT_ORDER)
          : Math.floor(Date.now() / 1000),
        updatedAt: serverTimestamp(),
      };

      if (editingPrompt) {
        const docPath = `prompts/${editingPrompt.id}`;
        try {
          await withWriteTimeout(
            setDoc(doc(db, 'prompts', editingPrompt.id), {
              ...canonicalPayload,
              createdAt: editingPrompt.createdAt ?? serverTimestamp(),
            }),
            'Updating prompt'
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, docPath);
        }
        onNotify('success', `Updated "${title}" in Firebase.`);
      } else {
        const collectionPath = 'prompts';
        try {
          await withWriteTimeout(
            addDoc(collection(db, 'prompts'), {
              ...canonicalPayload,
              createdAt: serverTimestamp(),
            }),
            'Saving prompt'
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, collectionPath);
        }
        setFilterTab('all');
        setCategoryFilter('all');
        setSearchQuery('');
        onNotify('success', `Saved "${title}" to prompts collection.`);
      }
      setEditorOpen(false);
    } catch (err) {
      const msg = parseFirestoreErrorMessage(err, 'Failed to save prompt.');
      setFormError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const docPath = `prompts/${deleteTarget.id}`;
    try {
      try {
        await withWriteTimeout(
          deleteDoc(doc(db, 'prompts', deleteTarget.id)),
          'Deleting prompt'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, docPath);
      }
      onNotify('success', `Deleted "${deleteTarget.title}".`);
      setDeleteTarget(null);
    } catch (err) {
      onNotify('error', parseFirestoreErrorMessage(err, 'Failed to delete prompt.'));
    } finally {
      setDeleting(false);
    }
  };

  if (editorOpen) {
    const isVideo = form.contentType === 'youtube';

    return (
      <div className="space-y-6 max-w-4xl">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 bg-[#111827] hover:bg-slate-800 text-xs font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Posts
            </button>
            <h2 className="text-lg font-semibold text-slate-100">
              {editingPrompt ? 'Edit Prompt Post' : 'Add New Prompt Post'}
            </h2>
          </div>
        </div>

        {/* Content Type Switcher: youtube | image */}
        <div className="grid grid-cols-2 gap-3 p-1.5 rounded-xl border border-slate-800 bg-[#111827]">
          <button
            type="button"
            onClick={() => handleContentTypeChange('youtube')}
            className={`flex items-center justify-center gap-2.5 px-4 py-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              isVideo
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
            }`}
          >
            <Film className="w-4 h-4 shrink-0" />
            <span>Video Prompts (youtube)</span>
          </button>

          <button
            type="button"
            onClick={() => handleContentTypeChange('image')}
            className={`flex items-center justify-center gap-2.5 px-4 py-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              !isVideo
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
            }`}
          >
            <ImageIcon className="w-4 h-4 shrink-0" />
            <span>Photo Prompts (image)</span>
          </button>
        </div>

        <form
          onSubmit={handleSavePrompt}
          className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-6"
        >
          {formError && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
              {formError}
            </div>
          )}

          {/* Video: Title & Description */}
          {isVideo && (
            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Title <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={SCHEMA_LIMITS.PROMPT_TITLE_MAX}
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="e.g., Cinematic Dark Documentary Intro"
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
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Short summary shown on the card (optional)"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Photo / Thumbnail Upload to Google Drive or Link */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0B0F17]/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <label className="text-xs font-medium text-slate-200 flex items-center gap-2">
                  <span>{isVideo ? 'Thumbnail Photo or Link' : 'Photo Storage (Google Drive) or Link'}</span>
                  {driveAuth.connected && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
                      <HardDrive className="w-3 h-3" />
                      {driveAuth.account?.email || 'Drive Connected'}
                    </span>
                  )}
                </label>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Photos uploaded here are saved in your Google Drive (&ldquo;You Prompt Photos&rdquo;), or paste any external link.
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadPoster}
                className="hidden"
              />
              {driveAuth.connected ? (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDrivePickerTarget('main')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    <HardDrive className="w-3.5 h-3.5 text-blue-400" />
                    Browse Drive
                  </button>
                  <button
                    type="button"
                    disabled={uploadProgress !== null}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 border border-blue-500/30 hover:bg-blue-600/30 text-xs font-medium text-blue-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadProgress !== null
                      ? `Uploading ${uploadProgress}%`
                      : 'Upload to Google Drive'}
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

            {!driveAuth.connected && (
              <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-[11px] text-amber-200">
                Sign in with your Google Drive account above to upload &amp; store photos directly in Google Drive, or paste an existing URL below.
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-start gap-4">
              <div className="space-y-1.5 shrink-0">
                <MediaPreview
                  url={form.thumbnailUrl}
                  videoUrl={form.videoUrl}
                  title={form.title}
                  contentType={form.contentType}
                  className="w-32 h-32"
                />
                <div className="text-[10px] font-mono text-slate-500 text-center truncate max-w-[128px]">
                  {resolvedFormMedia.sourceLabel}
                </div>
              </div>

              <div className="flex-1 w-full space-y-2.5">
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.PROMPT_THUMBNAIL_URL_MAX}
                  value={form.thumbnailUrl}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, thumbnailUrl: e.target.value }))
                  }
                  placeholder="https://... Google Drive or external image/video link"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />

                {uploadProgress !== null && (
                  <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-blue-500 transition-all"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                )}

                {uploadError && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                    {uploadError}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Prompt Text */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-300">
                {isVideo ? 'Prompt Text' : 'Photo Prompt'} <span className="text-red-400">*</span>
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {form.promptText.length} / {SCHEMA_LIMITS.PROMPT_TEXT_MAX}
              </span>
            </div>
            <textarea
              required
              rows={5}
              maxLength={SCHEMA_LIMITS.PROMPT_TEXT_MAX}
              value={form.promptText}
              onChange={(e) => setForm((p) => ({ ...p, promptText: e.target.value }))}
              placeholder={
                isVideo
                  ? 'Enter the full AI video prompt template...'
                  : 'Enter the full AI photo prompt...'
              }
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2.5 text-xs font-mono leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {/* Selectable Multi-Category Cards */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-300">
                  Select Categories <span className="text-red-400">*</span>
                </label>
                <span className="text-[11px] text-slate-500">
                  Select 1, 2, or more ({form.categories.length} selected)
                </span>
              </div>
              {matchingActiveCategories.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCustomCategoryMode((v) => !v)}
                  className="text-[11px] text-blue-400 hover:text-blue-300 transition-colors"
                >
                  {customCategoryMode ? 'Hide custom input' : '+ Add custom category'}
                </button>
              )}
            </div>

            {(matchingActiveCategories.length > 0 || extraSelectedCategories.length > 0) && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {matchingActiveCategories.map((cat) => {
                  const selected = form.categories.some(
                    (c) => c.toLowerCase() === cat.name.toLowerCase()
                  );
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => toggleCategorySelection(cat.name)}
                      className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border text-xs font-medium text-left transition-colors ${
                        selected
                          ? 'border-blue-500 bg-blue-600/20 text-white'
                          : 'border-slate-800 bg-[#0B0F17] text-slate-300 hover:border-slate-600 hover:text-slate-100'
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
                    key={`extra-${extraCat}`}
                    type="button"
                    onClick={() => toggleCategorySelection(extraCat)}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-blue-500 bg-blue-600/20 text-white text-xs font-medium text-left transition-colors"
                  >
                    <span className="truncate">{extraCat}</span>
                    <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}

            {(customCategoryMode || matchingActiveCategories.length === 0) && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.PROMPT_CATEGORY_MAX}
                    value={customCategoryInput}
                    onChange={(e) => setCustomCategoryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomCategory();
                      }
                    }}
                    placeholder="Enter custom category name"
                    className="flex-1 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={addCustomCategory}
                    className="px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    Add
                  </button>
                </div>
                {matchingActiveCategories.length === 0 && (
                  <p className="text-[11px] text-amber-400">
                    No active categories created for {isVideo ? 'Video' : 'Photo'} yet. Add them in the Categories tab or type above.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Video CTA Tool Selection + Reference Video (Video only) */}
          {isVideo && (
            <>
              <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0B0F17]/70 p-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-300">
                    Select Tool
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Click a preset to auto-fill tool name and link
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {VIDEO_TOOL_SUGGESTIONS.map((suggestion) => {
                    const selected =
                      form.toolName === suggestion.name &&
                      form.toolUrl === suggestion.url;
                    return (
                      <button
                        key={suggestion.name}
                        type="button"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            toolName: suggestion.name,
                            toolUrl: suggestion.url,
                          }))
                        }
                        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border text-xs font-medium transition-colors ${
                          selected
                            ? 'border-blue-500 bg-blue-600/20 text-white'
                            : 'border-slate-800 bg-[#111827] text-slate-300 hover:border-slate-600 hover:text-slate-100'
                        }`}
                      >
                        <span className="truncate">{suggestion.name}</span>
                        {selected ? (
                          <Check className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        ) : (
                          <ExternalLink className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Tool Name
                    </label>
                    <input
                      type="text"
                      maxLength={SCHEMA_LIMITS.TOOL_NAME_MAX}
                      value={form.toolName}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, toolName: e.target.value }))
                      }
                      placeholder="Try in Flow"
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Tool Link
                    </label>
                    <input
                      type="text"
                      maxLength={SCHEMA_LIMITS.TOOL_URL_MAX}
                      value={form.toolUrl}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, toolUrl: e.target.value }))
                      }
                      placeholder="https://labs.google/fx/tools/flow"
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Reference Video (Optional) - Video Posts Only */}
              <div className="space-y-4 rounded-xl border border-cyan-500/25 bg-[#0B0F17]/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Video className="w-4 h-4 text-cyan-400 shrink-0" />
                    <div>
                      <h3 className="text-xs font-semibold text-slate-100">
                        Reference Video (Optional)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Upload a clip (.mp4, .mov, .webm) or paste a direct video / Firebase Storage / Google Drive link.
                      </p>
                    </div>
                  </div>

                  {(form.referenceVideoUrl ||
                    form.referenceVideoTitle ||
                    form.referenceVideoThumbnailUrl) && (
                    <button
                      type="button"
                      onClick={handleRemoveReferenceVideo}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-[11px] font-medium text-red-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                      Remove Reference Video
                    </button>
                  )}
                </div>

                {/* a) Reference Video URL + Upload Video File */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-medium text-slate-300">
                      Reference Video URL
                    </label>
                    <input
                      ref={refVideoFileInputRef}
                      type="file"
                      accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                      onChange={handleUploadReferenceVideo}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={refVideoUploadProgress !== null}
                      onClick={() => refVideoFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 hover:bg-cyan-500/25 text-xs font-medium text-cyan-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {refVideoUploadProgress !== null
                        ? `Uploading Video ${refVideoUploadProgress}%`
                        : 'Upload Video File'}
                    </button>
                  </div>

                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.PROMPT_REF_VIDEO_URL_MAX}
                    value={form.referenceVideoUrl}
                    onChange={(e) => {
                      setRefVideoPlaybackError(false);
                      setForm((p) => ({ ...p, referenceVideoUrl: e.target.value }));
                    }}
                    placeholder="https://... direct .mp4 / .mov / .webm, Firebase Storage URL, or Google Drive link"
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />

                  {refVideoUploadProgress !== null && (
                    <div className="space-y-1">
                      <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-cyan-400 transition-all"
                          style={{ width: `${refVideoUploadProgress}%` }}
                        />
                      </div>
                      <div className="text-[11px] font-mono text-cyan-300">
                        Uploading to Firebase Storage: {refVideoUploadProgress}%
                      </div>
                    </div>
                  )}

                  {refVideoUploadError && (
                    <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                      {refVideoUploadError}
                    </div>
                  )}
                </div>

                {/* b) Reference Video Label / Title */}
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
                    Reference Video Label / Title (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.PROMPT_REF_VIDEO_TITLE_MAX}
                    value={form.referenceVideoTitle}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        referenceVideoTitle: e.target.value,
                      }))
                    }
                    placeholder="e.g., Camera movement reference clip"
                    className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                {/* c) Reference Video Thumbnail URL + Upload / Preview */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-medium text-slate-300">
                      Reference Video Thumbnail URL (Optional)
                    </label>
                    <input
                      ref={refThumbFileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadReferenceThumb}
                      className="hidden"
                    />
                    {driveAuth.connected ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setDrivePickerTarget('refThumb')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
                        >
                          <HardDrive className="w-3 h-3 text-blue-400" />
                          Browse Drive
                        </button>
                        <button
                          type="button"
                          disabled={refThumbUploadProgress !== null}
                          onClick={() => refThumbFileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          <Upload className="w-3 h-3" />
                          {refThumbUploadProgress !== null
                            ? `Uploading ${refThumbUploadProgress}%`
                            : 'Upload Thumbnail to Drive'}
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
                      url={form.referenceVideoThumbnailUrl}
                      title={form.referenceVideoTitle || form.title || 'Reference thumbnail'}
                      contentType="image"
                      className="w-16 h-16"
                    />
                    <div className="flex-1 space-y-2">
                      <input
                        type="text"
                        maxLength={SCHEMA_LIMITS.PROMPT_REF_VIDEO_THUMBNAIL_URL_MAX}
                        value={form.referenceVideoThumbnailUrl}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            referenceVideoThumbnailUrl: e.target.value,
                          }))
                        }
                        placeholder="https://... optional poster thumbnail for reference clip"
                        className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                      />

                      {refThumbUploadProgress !== null && (
                        <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-blue-500 transition-all"
                            style={{ width: `${refThumbUploadProgress}%` }}
                          />
                        </div>
                      )}

                      {refThumbUploadError && (
                        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-300">
                          {refThumbUploadError}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* d) Live Inline Video Preview Player */}
                {playableRefVideo.playableUrl && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-cyan-300">
                        Live Reference Video Preview
                        {form.referenceVideoTitle.trim()
                          ? ` · ${form.referenceVideoTitle.trim()}`
                          : ''}
                      </span>
                      <a
                        href={playableRefVideo.originalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-300 transition-colors"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open source
                      </a>
                    </div>
                    <video
                      key={`${playableRefVideo.playableUrl}|${resolvedRefThumb.previewUrl}`}
                      controls
                      preload="metadata"
                      playsInline
                      poster={resolvedRefThumb.previewUrl || undefined}
                      src={playableRefVideo.playableUrl}
                      onLoadedData={() => setRefVideoPlaybackError(false)}
                      onError={() => setRefVideoPlaybackError(true)}
                      className="w-full max-h-64 rounded-lg border border-slate-800 bg-black"
                    />
                    {refVideoPlaybackError && (
                      <p className="text-[11px] text-amber-300">
                        Browser inline playback could not stream this host directly
                        {playableRefVideo.isGoogleDrive
                          ? ' (Google Drive links may require opening in a new tab or direct MP4/Firebase Storage hosting).'
                          : '. Verify the URL points to a playable .mp4 / .mov / .webm stream.'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Save Footer */}
          <div className="pt-4 border-t border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-sm font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
            >
              {saving
                ? 'Saving...'
                : editingPrompt
                ? 'Save Changes'
                : 'Post Prompt'}
            </button>
          </div>
        </form>

        <DrivePhotoPickerModal
          open={drivePickerTarget !== null}
          onClose={() => setDrivePickerTarget(null)}
          onSelect={(url) => {
            if (drivePickerTarget === 'main') {
              setForm((prev) => ({
                ...prev,
                thumbnailUrl: url,
                drawableKey: '',
              }));
              onNotify('success', 'Selected photo from Google Drive.');
            } else if (drivePickerTarget === 'refThumb') {
              setForm((prev) => ({
                ...prev,
                referenceVideoThumbnailUrl: url,
              }));
              onNotify('success', 'Selected reference thumbnail from Google Drive.');
            }
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-3 gap-px rounded-xl overflow-hidden border border-slate-800 bg-slate-800">
        <div className="bg-[#111827] px-4 py-3.5">
          <div className="text-xs text-slate-400">Total Prompts</div>
          <div className="mt-1 text-xl font-semibold text-slate-100 tabular-nums">
            {stats.total}
          </div>
        </div>
        <div className="bg-[#111827] px-4 py-3.5">
          <div className="text-xs text-slate-400">Video Prompts</div>
          <div className="mt-1 text-xl font-semibold text-slate-100 tabular-nums">
            {stats.videoCount}
          </div>
        </div>
        <div className="bg-[#111827] px-4 py-3.5">
          <div className="text-xs text-slate-400">Photo Prompts</div>
          <div className="mt-1 text-xl font-semibold text-slate-100 tabular-nums">
            {stats.imageCount}
          </div>
        </div>
      </div>

      {/* Filter & Action Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search prompts, categories..."
              className="w-full rounded-lg border border-slate-800 bg-[#111827] pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="inline-flex flex-wrap items-center p-1 rounded-lg bg-[#111827] border border-slate-800">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'youtube', label: 'Video' },
                { id: 'image', label: 'Images' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilterTab(tab.id);
                  setCategoryFilter('all');
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filterTab === tab.id
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="rounded-lg border border-slate-800 bg-[#111827] px-3 py-2 text-xs font-medium text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All Categories</option>
            {availableCategoriesForFilter.map((catName) => (
              <option key={catName} value={catName}>
                {catName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#111827] border border-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'table'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              aria-label="Table view"
              title="Table view"
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'grid'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              aria-label="Poster grid view"
              title="Poster grid view"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => openCreateSection(filterTab === 'image' ? 'image' : 'youtube')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add New Post Prompt
          </button>
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] divide-y divide-slate-800">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="px-4 py-4 flex items-center gap-4 animate-pulse">
              <div className="w-14 h-14 rounded-lg bg-slate-800" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-56 rounded bg-slate-800" />
                <div className="h-3 w-80 rounded bg-slate-800/70" />
              </div>
              <div className="h-7 w-24 rounded bg-slate-800" />
            </div>
          ))}
        </div>
      ) : prompts.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-12 text-center space-y-4">
          <div className="mx-auto w-11 h-11 rounded-lg bg-slate-800/80 flex items-center justify-center text-slate-400">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-100">
              No prompts in Firestore yet
            </h3>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              Add your first Video or Photo prompt post directly to Firestore.
            </p>
          </div>
          <div className="flex items-center justify-center pt-2">
            <button
              type="button"
              onClick={() => openCreateSection('youtube')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add New Post Prompt
            </button>
          </div>
        </div>
      ) : filteredPrompts.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-10 text-center space-y-2">
          <h3 className="text-sm font-medium text-slate-200">
            No prompts match your active filters
          </h3>
          <p className="text-xs text-slate-400">
            Try clearing your search query or switching filter tabs.
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                  <th className="py-3 px-4">Prompt &amp; Poster</th>
                  <th className="py-3 px-4">Type &amp; Category</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-sm">
                {filteredPrompts.map((prompt) => (
                  <tr
                    key={prompt.id}
                    className="hover:bg-slate-800/35 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3.5 min-w-[240px]">
                        <MediaPreview
                          url={prompt.thumbnailUrl}
                          videoUrl={prompt.videoUrl}
                          title={prompt.title}
                          contentType={prompt.contentType}
                          className="w-16 h-16"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 max-w-md">
                            <span className="font-medium text-slate-100 truncate">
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
                          <div className="text-xs text-slate-400 truncate max-w-md mt-0.5">
                            {prompt.description || prompt.promptText}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-xs text-slate-200">
                        {prompt.contentType === 'youtube' ? 'Video (youtube)' : 'Photo (image)'}
                        <span className="mx-1.5 text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-300">
                          {(prompt.categories?.length
                            ? prompt.categories
                            : [prompt.category].filter(Boolean)
                          ).join(', ')}
                        </span>
                      </div>
                      {prompt.contentType === 'youtube' && prompt.toolName && (
                        <div className="text-[11px] text-blue-400 mt-0.5 truncate max-w-[180px]">
                          {prompt.toolName}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditSection(prompt)}
                          className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                          title="Edit prompt"
                          aria-label="Edit prompt"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDuplicateSection(prompt)}
                          className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                          title="Duplicate prompt"
                          aria-label="Duplicate prompt"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(prompt)}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          title="Delete prompt"
                          aria-label="Delete prompt"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPrompts.map((prompt) => (
            <div
              key={prompt.id}
              className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden flex flex-col"
            >
              <div className="relative h-48 bg-[#0B0F17] border-b border-slate-800">
                <MediaPreview
                  url={prompt.thumbnailUrl}
                  videoUrl={prompt.videoUrl}
                  title={prompt.title}
                  contentType={prompt.contentType}
                  className="w-full h-full !rounded-none !border-0"
                />
              </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                      <span className="truncate">
                        {prompt.contentType === 'youtube' ? 'Video' : 'Photo'} ·{' '}
                        {(prompt.categories?.length
                          ? prompt.categories
                          : [prompt.category].filter(Boolean)
                        ).join(', ')}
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
                    <h3 className="text-sm font-semibold text-slate-100 line-clamp-1">
                      {prompt.title}
                    </h3>
                    <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                      {prompt.description || prompt.promptText}
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-1 pt-3 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => openEditSection(prompt)}
                      className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                      aria-label="Edit prompt"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openDuplicateSection(prompt)}
                      className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                      aria-label="Duplicate prompt"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(prompt)}
                      className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-red-500/10"
                      aria-label="Delete prompt"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
          ))}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-100">Delete Prompt?</h3>
            <p className="text-sm text-slate-400 leading-relaxed">
              This will permanently remove{' '}
              <span className="text-slate-100 font-medium">
                &ldquo;{deleteTarget.title}&rdquo;
              </span>{' '}
              from Firestore and hide it from the You Prompt app immediately.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-sm font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                {deleting ? 'Deleting...' : 'Delete Prompt'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
