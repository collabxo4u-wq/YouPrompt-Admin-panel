import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FolderOpen,
  HardDrive,
  LogOut,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  connectGoogleDrive,
  deleteGoogleDrivePhoto,
  disconnectGoogleDrive,
  type DrivePhotoFile,
  listGoogleDrivePhotos,
  uploadPhotoToGoogleDrive,
  useDriveAuth,
} from '../utils/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';
import { MediaPreview } from './MediaPreview';

interface GoogleDriveManagerProps {
  onNotify: (type: 'success' | 'error', message: string) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GoogleDriveManager({ onNotify }: GoogleDriveManagerProps) {
  const driveAuth = useDriveAuth();
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [files, setFiles] = useState<DrivePhotoFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadLabel, setUploadLabel] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<DrivePhotoFile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshFiles = useCallback(async () => {
    if (!driveAuth.connected) {
      setFiles([]);
      setFilesError(null);
      return;
    }
    setLoadingFiles(true);
    setFilesError(null);
    try {
      const list = await listGoogleDrivePhotos();
      setFiles(list);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to list photos from Google Drive.';
      setFilesError(msg);
    } finally {
      setLoadingFiles(false);
    }
  }, [driveAuth.connected]);

  useEffect(() => {
    void refreshFiles();
  }, [refreshFiles]);

  const handleConnect = async () => {
    setAuthError(null);
    setConnecting(true);
    try {
      const res = await connectGoogleDrive();
      onNotify(
        'success',
        `Connected Google Drive${res.account.email ? ` (${res.account.email})` : ''}.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google Drive sign-in failed.';
      setAuthError(msg);
      onNotify('error', msg);
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectGoogleDrive();
    setFiles([]);
    setFilesError(null);
    onNotify('success', 'Disconnected Google Drive account.');
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (selected.length === 0) return;

    setUploading(true);
    setFilesError(null);
    let successCount = 0;

    try {
      for (let i = 0; i < selected.length; i++) {
        const file = selected[i];
        setUploadLabel(
          selected.length > 1
            ? `Uploading ${i + 1}/${selected.length}: ${file.name}`
            : `Uploading ${file.name}`
        );
        setUploadProgress(0);
        const uploaded = await uploadPhotoToGoogleDrive(file, (pct) =>
          setUploadProgress(pct)
        );
        setFiles((prev) => [uploaded, ...prev]);
        successCount += 1;
      }
      if (successCount > 0) {
        onNotify(
          'success',
          successCount === 1
            ? 'Uploaded photo to Google Drive (You Prompt Photos).'
            : `Uploaded ${successCount} photos to Google Drive.`
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to upload photo to Google Drive.';
      setFilesError(msg);
      onNotify('error', msg);
    } finally {
      setUploading(false);
      setUploadProgress(null);
      setUploadLabel('');
    }
  };

  const handleCopyUrl = (file: DrivePhotoFile) => {
    void navigator.clipboard.writeText(file.url);
    setCopiedId(file.id);
    setTimeout(() => setCopiedId((curr) => (curr === file.id ? null : curr)), 1800);
    onNotify('success', 'Copied Google Drive photo URL.');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteGoogleDrivePhoto(deleteTarget.id);
      setFiles((prev) => prev.filter((f) => f.id !== deleteTarget.id));
      onNotify('success', `Deleted "${deleteTarget.name}" from Google Drive.`);
      setDeleteTarget(null);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to delete photo from Google Drive.';
      setFilesError(msg);
      onNotify('error', msg);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Google Drive Account Connection Card */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-lg bg-blue-600/15 border border-blue-500/25 text-blue-400 shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Google Drive Photo Storage
              </h2>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Sign in with the Google account where you want to store your prompt photos. Uploaded photos are saved inside a{' '}
                <span className="font-mono text-slate-200">You Prompt Photos</span> folder in your Google Drive with public view access for your Android app.
              </p>
            </div>
          </div>

          {driveAuth.connected ? (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <GoogleSignInButton
                onClick={handleConnect}
                disabled={connecting}
                label={connecting ? 'Switching...' : 'Switch Google Account'}
              />
              <button
                type="button"
                onClick={() => void handleDisconnect()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Disconnect
              </button>
            </div>
          ) : (
            <div className="shrink-0">
              <GoogleSignInButton
                onClick={handleConnect}
                disabled={connecting}
                label={connecting ? 'Signing in...' : 'Sign in with Google'}
              />
            </div>
          )}
        </div>

        {authError && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
            {authError}
          </div>
        )}

        {driveAuth.connected ? (
          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {driveAuth.account?.photoUrl ? (
                <img
                  src={driveAuth.account.photoUrl}
                  alt={driveAuth.account.displayName || 'Google Drive account'}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full border border-slate-700 object-cover shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-xs font-semibold text-emerald-300 shrink-0">
                  {(driveAuth.account?.email || 'G')[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-xs font-medium text-emerald-300">
                  Connected to Google Drive
                </div>
                <div className="text-xs text-slate-300 truncate">
                  {driveAuth.account?.displayName ? `${driveAuth.account.displayName} · ` : ''}
                  <span className="font-mono text-slate-200">
                    {driveAuth.account?.email || 'Authenticated Google Account'}
                  </span>
                </div>
              </div>
            </div>

            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
              <FolderOpen className="w-3.5 h-3.5 text-blue-400" />
              <span>You Prompt Photos</span>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            Sign in with your Google Drive account above to upload photos directly to Google Drive. Tokens stay in memory only and reset when you sign out.
          </div>
        )}
      </section>

      {/* Upload & Library Section */}
      {driveAuth.connected && (
        <section className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Uploaded Photos in Google Drive ({files.length})
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Photos uploaded from post editors or here are saved inside your Google Drive.
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={loadingFiles}
                onClick={() => void refreshFiles()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-300 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
                Refresh
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleUploadFiles}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Uploading...' : 'Upload Photos to Drive'}
              </button>
            </div>
          </div>

          {uploadProgress !== null && (
            <div className="px-6 py-3 border-b border-slate-800 bg-[#0B0F17]/60 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span className="truncate">{uploadLabel || 'Uploading to Google Drive...'}</span>
                <span className="font-mono tabular-nums">{uploadProgress}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-500 transition-all"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {filesError && (
            <div className="m-6 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
              {filesError}
            </div>
          )}

          {loadingFiles ? (
            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="rounded-xl border border-slate-800 bg-[#0B0F17] p-3 space-y-3 animate-pulse"
                >
                  <div className="h-40 rounded-lg bg-slate-800" />
                  <div className="h-4 w-2/3 rounded bg-slate-800" />
                </div>
              ))}
            </div>
          ) : files.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <HardDrive className="w-7 h-7 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-200">
                No photos stored in &ldquo;You Prompt Photos&rdquo; yet
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Click &ldquo;Upload Photos to Drive&rdquo; above or upload directly inside any Video or Photo Prompt post.
              </p>
            </div>
          ) : (
            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {files.map((file) => (
                <div
                  key={file.id}
                  className="rounded-xl border border-slate-800 bg-[#0B0F17] overflow-hidden flex flex-col"
                >
                  <div className="h-44 border-b border-slate-800 bg-[#070A10]">
                    <MediaPreview
                      url={file.url}
                      title={file.name}
                      contentType="image"
                      className="w-full h-full !rounded-none !border-0"
                    />
                  </div>
                  <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="text-xs font-medium text-slate-100 truncate" title={file.name}>
                        {file.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {formatBytes(file.size)}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                      <button
                        type="button"
                        onClick={() => handleCopyUrl(file)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700 hover:bg-slate-800 text-[11px] font-medium text-slate-200 transition-colors"
                      >
                        {copiedId === file.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Copy URL
                          </>
                        )}
                      </button>

                      <div className="flex items-center gap-1">
                        <a
                          href={file.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
                          title="Open in Google Drive"
                          aria-label="Open in Google Drive"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(file)}
                          className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          title="Delete from Google Drive"
                          aria-label="Delete from Google Drive"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Mandatory Confirmation Modal before deleting a Google Drive file */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-100">
              Delete photo from Google Drive?
            </h3>
            <p className="text-sm text-slate-400 leading-relaxed">
              This will permanently remove{' '}
              <span className="text-slate-100 font-medium break-all">
                &ldquo;{deleteTarget.name}&rdquo;
              </span>{' '}
              from your Google Drive. Any prompt post still referencing this Drive URL will stop showing the image.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-sm font-medium text-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                {deleting ? 'Deleting...' : 'Delete from Drive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
