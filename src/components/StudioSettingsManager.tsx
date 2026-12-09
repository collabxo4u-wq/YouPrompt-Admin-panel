import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';
import { RotateCcw, Save } from 'lucide-react';
import {
  handleFirestoreError,
  OperationType,
  parseFirestoreErrorMessage,
  withWriteTimeout,
} from '../firebase';
import {
  type AppConfigSettings,
  SCHEMA_LIMITS,
} from '../types';
import { normalizeUrlInput } from '../utils/mediaUrl';
import { MediaPreview } from './MediaPreview';

interface StudioSettingsManagerProps {
  db: Firestore;
  settings: AppConfigSettings;
  hasRemoteDoc: boolean;
  loading: boolean;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

interface StudioFormState {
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

function extractStudioForm(settings: AppConfigSettings): StudioFormState {
  return {
    studioMenuTitle: settings.studioMenuTitle,
    studioPageTitle: settings.studioPageTitle,
    studioName: settings.studioName,
    studioTagline: settings.studioTagline,
    studioLogoUrl: settings.studioLogoUrl,
    studioLogoText: settings.studioLogoText,
    studioBadgeText: settings.studioBadgeText,
    showStudioBadge: Boolean(settings.showStudioBadge),
    studioAboutHeading: settings.studioAboutHeading,
    studioBio: settings.studioBio,
    studioSocialHeading: settings.studioSocialHeading,
    studioSocialSubtitle: settings.studioSocialSubtitle,
    instagramUrl: settings.instagramUrl,
    instagramHandle: settings.instagramHandle,
    instagramIconUrl: settings.instagramIconUrl,
    tiktokUrl: settings.tiktokUrl,
    tiktokHandle: settings.tiktokHandle,
    tiktokIconUrl: settings.tiktokIconUrl,
    websiteUrl: settings.websiteUrl,
    websiteHandle: settings.websiteHandle,
    websiteIconUrl: settings.websiteIconUrl,
    studioContactHeading: settings.studioContactHeading,
    studioContactTitle: settings.studioContactTitle,
    studioContactMessage: settings.studioContactMessage,
    studioContactIconUrl: settings.studioContactIconUrl,
    studioWhatsappLabel: settings.studioWhatsappLabel,
    studioWhatsappNumber: settings.studioWhatsappNumber,
    studioContactButtonText: settings.studioContactButtonText,
    studioContactButtonUrl: settings.studioContactButtonUrl,
  };
}

export function StudioSettingsManager({
  db,
  settings,
  hasRemoteDoc,
  loading,
  onNotify,
}: StudioSettingsManagerProps) {
  const [form, setForm] = useState<StudioFormState>(() =>
    extractStudioForm(settings)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(extractStudioForm(settings));
  }, [settings]);

  const initialSnapshot = extractStudioForm(settings);
  const isDirty = JSON.stringify(form) !== JSON.stringify(initialSnapshot);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const studioPayload: StudioFormState = {
      studioMenuTitle: form.studioMenuTitle.trim(),
      studioPageTitle: form.studioPageTitle.trim(),
      studioName: form.studioName.trim(),
      studioTagline: form.studioTagline.trim(),
      studioLogoUrl: normalizeUrlInput(form.studioLogoUrl),
      studioLogoText: form.studioLogoText.trim(),
      studioBadgeText: form.studioBadgeText.trim(),
      showStudioBadge: Boolean(form.showStudioBadge),
      studioAboutHeading: form.studioAboutHeading.trim(),
      studioBio: form.studioBio.trim(),
      studioSocialHeading: form.studioSocialHeading.trim(),
      studioSocialSubtitle: form.studioSocialSubtitle.trim(),
      instagramUrl: normalizeUrlInput(form.instagramUrl),
      instagramHandle: form.instagramHandle.trim(),
      instagramIconUrl: normalizeUrlInput(form.instagramIconUrl),
      tiktokUrl: normalizeUrlInput(form.tiktokUrl),
      tiktokHandle: form.tiktokHandle.trim(),
      tiktokIconUrl: normalizeUrlInput(form.tiktokIconUrl),
      websiteUrl: normalizeUrlInput(form.websiteUrl),
      websiteHandle: form.websiteHandle.trim(),
      websiteIconUrl: normalizeUrlInput(form.websiteIconUrl),
      studioContactHeading: form.studioContactHeading.trim(),
      studioContactTitle: form.studioContactTitle.trim(),
      studioContactMessage: form.studioContactMessage.trim(),
      studioContactIconUrl: normalizeUrlInput(form.studioContactIconUrl),
      studioWhatsappLabel: form.studioWhatsappLabel.trim(),
      studioWhatsappNumber: form.studioWhatsappNumber.trim(),
      studioContactButtonText: form.studioContactButtonText.trim(),
      studioContactButtonUrl: normalizeUrlInput(form.studioContactButtonUrl),
    };

    const checks: Array<{ label: string; value: string; max: number }> = [
      { label: 'studioMenuTitle', value: studioPayload.studioMenuTitle, max: SCHEMA_LIMITS.STUDIO_TITLE_MAX },
      { label: 'studioPageTitle', value: studioPayload.studioPageTitle, max: SCHEMA_LIMITS.STUDIO_TITLE_MAX },
      { label: 'studioName', value: studioPayload.studioName, max: SCHEMA_LIMITS.STUDIO_TITLE_MAX },
      { label: 'studioTagline', value: studioPayload.studioTagline, max: SCHEMA_LIMITS.STUDIO_TAGLINE_MAX },
      { label: 'studioLogoUrl', value: studioPayload.studioLogoUrl, max: SCHEMA_LIMITS.URL_MAX },
      { label: 'studioLogoText', value: studioPayload.studioLogoText, max: SCHEMA_LIMITS.STUDIO_LOGO_TEXT_MAX },
      { label: 'studioBadgeText', value: studioPayload.studioBadgeText, max: SCHEMA_LIMITS.STUDIO_BADGE_MAX },
      { label: 'studioAboutHeading', value: studioPayload.studioAboutHeading, max: SCHEMA_LIMITS.STUDIO_TITLE_MAX },
      { label: 'studioBio', value: studioPayload.studioBio, max: SCHEMA_LIMITS.STUDIO_BIO_MAX },
      { label: 'studioSocialHeading', value: studioPayload.studioSocialHeading, max: SCHEMA_LIMITS.STUDIO_TITLE_MAX },
      { label: 'studioSocialSubtitle', value: studioPayload.studioSocialSubtitle, max: SCHEMA_LIMITS.STUDIO_TAGLINE_MAX },
      { label: 'instagramUrl', value: studioPayload.instagramUrl, max: SCHEMA_LIMITS.URL_MAX },
      { label: 'instagramHandle', value: studioPayload.instagramHandle, max: SCHEMA_LIMITS.STUDIO_HANDLE_MAX },
      { label: 'instagramIconUrl', value: studioPayload.instagramIconUrl, max: SCHEMA_LIMITS.URL_MAX },
      { label: 'tiktokUrl', value: studioPayload.tiktokUrl, max: SCHEMA_LIMITS.URL_MAX },
      { label: 'tiktokHandle', value: studioPayload.tiktokHandle, max: SCHEMA_LIMITS.STUDIO_HANDLE_MAX },
      { label: 'tiktokIconUrl', value: studioPayload.tiktokIconUrl, max: SCHEMA_LIMITS.URL_MAX },
      { label: 'websiteUrl', value: studioPayload.websiteUrl, max: SCHEMA_LIMITS.URL_MAX },
      { label: 'websiteHandle', value: studioPayload.websiteHandle, max: SCHEMA_LIMITS.STUDIO_HANDLE_MAX },
      { label: 'websiteIconUrl', value: studioPayload.websiteIconUrl, max: SCHEMA_LIMITS.URL_MAX },
      { label: 'studioContactHeading', value: studioPayload.studioContactHeading, max: SCHEMA_LIMITS.STUDIO_TITLE_MAX },
      { label: 'studioContactTitle', value: studioPayload.studioContactTitle, max: SCHEMA_LIMITS.STUDIO_TAGLINE_MAX },
      { label: 'studioContactMessage', value: studioPayload.studioContactMessage, max: SCHEMA_LIMITS.STUDIO_MESSAGE_MAX },
      { label: 'studioContactIconUrl', value: studioPayload.studioContactIconUrl, max: SCHEMA_LIMITS.URL_MAX },
      { label: 'studioWhatsappLabel', value: studioPayload.studioWhatsappLabel, max: SCHEMA_LIMITS.STUDIO_BADGE_MAX },
      { label: 'studioWhatsappNumber', value: studioPayload.studioWhatsappNumber, max: SCHEMA_LIMITS.STUDIO_PHONE_MAX },
      { label: 'studioContactButtonText', value: studioPayload.studioContactButtonText, max: SCHEMA_LIMITS.STUDIO_BADGE_MAX },
      { label: 'studioContactButtonUrl', value: studioPayload.studioContactButtonUrl, max: SCHEMA_LIMITS.URL_MAX },
    ];

    for (const c of checks) {
      if (c.value.length > c.max) {
        setError(`${c.label} cannot exceed ${c.max} characters.`);
        return;
      }
    }

    setSaving(true);
    const docPath = 'app_config/settings';
    try {
      const writeData = hasRemoteDoc
        ? {
            ...studioPayload,
            updatedAt: serverTimestamp(),
          }
        : {
            ...settings,
            ...studioPayload,
            updatedAt: serverTimestamp(),
          };

      try {
        await withWriteTimeout(
          setDoc(doc(db, 'app_config', 'settings'), writeData, { merge: true }),
          'Saving Studio settings'
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, docPath);
      }
      setForm(studioPayload);
      onNotify('success', 'Saved Studio settings to app_config/settings.');
    } catch (err) {
      const msg = parseFirestoreErrorMessage(err, 'Failed to save Studio settings.');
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
          Document <span className="font-mono font-medium">app_config/settings</span> does not exist yet in this database. Saving below will create it with your configured Studio values.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-3.5 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* 1. Menu & Header */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
        <div className="pb-4 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            1. Menu &amp; Header
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Labels shown in the app navigation menu and the top header of the Studio screen.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioMenuTitle
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_TITLE_MAX}
              value={form.studioMenuTitle}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioMenuTitle: e.target.value }))
              }
              placeholder="Made by Xo Studio"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioPageTitle
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_TITLE_MAX}
              value={form.studioPageTitle}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioPageTitle: e.target.value }))
              }
              placeholder="Made by Xo Studio"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* 2. Studio Identity & Logo */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              2. Studio Identity &amp; Logo
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Studio name, tagline, logo image or monogram fallback, and badge settings.
            </p>
          </div>

          <div className="flex items-center gap-3 px-3.5 py-2 rounded-lg border border-slate-800 bg-[#0B0F17] shrink-0">
            <span className="text-xs font-medium text-slate-200 whitespace-nowrap">
              showStudioBadge
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={form.showStudioBadge}
              onClick={() =>
                setForm((p) => ({ ...p, showStudioBadge: !p.showStudioBadge }))
              }
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                form.showStudioBadge ? 'bg-blue-600' : 'bg-slate-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                  form.showStudioBadge ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioName
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_TITLE_MAX}
              value={form.studioName}
              onChange={(e) => setForm((p) => ({ ...p, studioName: e.target.value }))}
              placeholder="Xo Studio"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioTagline
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_TAGLINE_MAX}
              value={form.studioTagline}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioTagline: e.target.value }))
              }
              placeholder="Creator of You Prompt"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Studio Logo URL with live preview */}
        <div className="rounded-xl border border-slate-800 bg-[#0B0F17]/50 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row items-start gap-4">
            <div className="shrink-0">
              {form.studioLogoUrl.trim() ? (
                <MediaPreview
                  url={form.studioLogoUrl}
                  title={form.studioName || 'Studio logo'}
                  contentType="image"
                  className="w-20 h-20"
                />
              ) : (
                <div className="w-20 h-20 rounded-lg border border-slate-700 bg-blue-600/15 flex items-center justify-center text-lg font-bold tracking-wider text-blue-300">
                  {(form.studioLogoText.trim() || 'XO').slice(0, 4)}
                </div>
              )}
            </div>

            <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  studioLogoUrl
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.URL_MAX}
                  value={form.studioLogoUrl}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, studioLogoUrl: e.target.value }))
                  }
                  placeholder="https://... (leave blank to show monogram text)"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  studioLogoText
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.STUDIO_LOGO_TEXT_MAX}
                  value={form.studioLogoText}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, studioLogoText: e.target.value }))
                  }
                  placeholder="XO"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-sm">
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            studioBadgeText
          </label>
          <input
            type="text"
            maxLength={SCHEMA_LIMITS.STUDIO_BADGE_MAX}
            value={form.studioBadgeText}
            onChange={(e) =>
              setForm((p) => ({ ...p, studioBadgeText: e.target.value }))
            }
            placeholder="Official Studio"
            className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </section>

      {/* 3. About the Creator */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
        <div className="pb-4 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            3. About the Creator
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Heading and bio text displayed in the creator overview card.
          </p>
        </div>

        <div className="space-y-4">
          <div className="max-w-md">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioAboutHeading
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_TITLE_MAX}
              value={form.studioAboutHeading}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioAboutHeading: e.target.value }))
              }
              placeholder="About the Creator"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioBio
            </label>
            <textarea
              rows={4}
              maxLength={SCHEMA_LIMITS.STUDIO_BIO_MAX}
              value={form.studioBio}
              onChange={(e) => setForm((p) => ({ ...p, studioBio: e.target.value }))}
              placeholder="Write about Xo Studio, your apps, and creative vision..."
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* 4. Social Media (Instagram, TikTok, Website) */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
        <div className="pb-4 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            4. Social Media
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Any platform whose URL is left blank is automatically hidden in the app.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioSocialHeading
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_TITLE_MAX}
              value={form.studioSocialHeading}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioSocialHeading: e.target.value }))
              }
              placeholder="Social Media"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioSocialSubtitle
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_TAGLINE_MAX}
              value={form.studioSocialSubtitle}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioSocialSubtitle: e.target.value }))
              }
              placeholder="Connect & follow Xo Studio platforms"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Instagram */}
        <div className="rounded-xl border border-slate-800 bg-[#0B0F17]/50 p-4 space-y-3">
          <div className="text-xs font-semibold text-slate-200">Instagram</div>
          <div className="flex flex-col sm:flex-row items-start gap-3">
            <MediaPreview
              url={form.instagramIconUrl}
              title="Instagram icon"
              contentType="image"
              className="w-12 h-12"
            />
            <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  instagramUrl
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.URL_MAX}
                  value={form.instagramUrl}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, instagramUrl: e.target.value }))
                  }
                  placeholder="https://instagram.com/..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  instagramHandle
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.STUDIO_HANDLE_MAX}
                  value={form.instagramHandle}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, instagramHandle: e.target.value }))
                  }
                  placeholder="@xostudio"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  instagramIconUrl
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.URL_MAX}
                  value={form.instagramIconUrl}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, instagramIconUrl: e.target.value }))
                  }
                  placeholder="Optional custom icon URL"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* TikTok */}
        <div className="rounded-xl border border-slate-800 bg-[#0B0F17]/50 p-4 space-y-3">
          <div className="text-xs font-semibold text-slate-200">TikTok</div>
          <div className="flex flex-col sm:flex-row items-start gap-3">
            <MediaPreview
              url={form.tiktokIconUrl}
              title="TikTok icon"
              contentType="image"
              className="w-12 h-12"
            />
            <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  tiktokUrl
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.URL_MAX}
                  value={form.tiktokUrl}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, tiktokUrl: e.target.value }))
                  }
                  placeholder="https://tiktok.com/@..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  tiktokHandle
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.STUDIO_HANDLE_MAX}
                  value={form.tiktokHandle}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, tiktokHandle: e.target.value }))
                  }
                  placeholder="@xostudio"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  tiktokIconUrl
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.URL_MAX}
                  value={form.tiktokIconUrl}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, tiktokIconUrl: e.target.value }))
                  }
                  placeholder="Optional custom icon URL"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Website */}
        <div className="rounded-xl border border-slate-800 bg-[#0B0F17]/50 p-4 space-y-3">
          <div className="text-xs font-semibold text-slate-200">Website</div>
          <div className="flex flex-col sm:flex-row items-start gap-3">
            <MediaPreview
              url={form.websiteIconUrl}
              title="Website icon"
              contentType="image"
              className="w-12 h-12"
            />
            <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  websiteUrl
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.URL_MAX}
                  value={form.websiteUrl}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, websiteUrl: e.target.value }))
                  }
                  placeholder="https://xostudio.com"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  websiteHandle
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.STUDIO_HANDLE_MAX}
                  value={form.websiteHandle}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, websiteHandle: e.target.value }))
                  }
                  placeholder="xostudio.com"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  websiteIconUrl
                </label>
                <input
                  type="text"
                  maxLength={SCHEMA_LIMITS.URL_MAX}
                  value={form.websiteIconUrl}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, websiteIconUrl: e.target.value }))
                  }
                  placeholder="Optional custom icon URL"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Contact Us & WhatsApp Section */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
        <div className="pb-4 border-b border-slate-800">
          <h2 className="text-base font-semibold text-slate-100">
            5. Contact Us &amp; WhatsApp Section
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Project inquiry card and direct WhatsApp contact action.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioContactHeading
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_TITLE_MAX}
              value={form.studioContactHeading}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioContactHeading: e.target.value }))
              }
              placeholder="Contact Us"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioContactTitle
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_TAGLINE_MAX}
              value={form.studioContactTitle}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioContactTitle: e.target.value }))
              }
              placeholder="Want to Build an App?"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            studioContactMessage
          </label>
          <textarea
            rows={3}
            maxLength={SCHEMA_LIMITS.STUDIO_MESSAGE_MAX}
            value={form.studioContactMessage}
            onChange={(e) =>
              setForm((p) => ({ ...p, studioContactMessage: e.target.value }))
            }
            placeholder="If you want to make an app, contact us! Reach out directly on WhatsApp to discuss your project."
            className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0B0F17]/50 p-4">
          <div className="flex flex-col sm:flex-row items-start gap-3">
            <MediaPreview
              url={form.studioContactIconUrl}
              title="Contact icon"
              contentType="image"
              className="w-12 h-12"
            />
            <div className="flex-1 w-full">
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                studioContactIconUrl
              </label>
              <input
                type="text"
                maxLength={SCHEMA_LIMITS.URL_MAX}
                value={form.studioContactIconUrl}
                onChange={(e) =>
                  setForm((p) => ({ ...p, studioContactIconUrl: e.target.value }))
                }
                placeholder="Optional icon URL for the Contact Us card"
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioWhatsappLabel
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_BADGE_MAX}
              value={form.studioWhatsappLabel}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioWhatsappLabel: e.target.value }))
              }
              placeholder="WhatsApp"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioWhatsappNumber
            </label>
            <input
              type="tel"
              maxLength={SCHEMA_LIMITS.STUDIO_PHONE_MAX}
              value={form.studioWhatsappNumber}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioWhatsappNumber: e.target.value }))
              }
              placeholder="+923001234567"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioContactButtonText
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.STUDIO_BADGE_MAX}
              value={form.studioContactButtonText}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioContactButtonText: e.target.value }))
              }
              placeholder="Contact Us"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              studioContactButtonUrl (Optional)
            </label>
            <input
              type="text"
              maxLength={SCHEMA_LIMITS.URL_MAX}
              value={form.studioContactButtonUrl}
              onChange={(e) =>
                setForm((p) => ({ ...p, studioContactButtonUrl: e.target.value }))
              }
              placeholder="Leave blank to open WhatsApp from studioWhatsappNumber"
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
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
            onClick={() => setForm(extractStudioForm(settings))}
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
            {saving ? 'Saving...' : 'Save Studio Settings'}
          </button>
        </div>
      </div>
    </form>
  );
}
