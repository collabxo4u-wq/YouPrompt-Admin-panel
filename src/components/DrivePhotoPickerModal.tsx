import React, { useCallback, useEffect, useState } from 'react';
import { HardDrive, RefreshCw, X } from 'lucide-react';
import {
  connectGoogleDrive,
  type DrivePhotoFile,
  listGoogleDrivePhotos,
  useDriveAuth,
} from '../utils/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';
import { MediaPreview } from './MediaPreview';

interface DrivePhotoPickerModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (url: string, file: DrivePhotoFile) => void;
}

export function DrivePhotoPickerModal({
  open,
  onClose,
  onSelect,
}: DrivePhotoPickerModalProps) {
  const driveAuth = useDriveAuth();
  const [files, setFiles] = useState<DrivePhotoFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFiles = useCallback(async () => {
    if (!open || !driveAuth.connected) return;
    setLoading(true);
    setError(null);
    try {
      const list = await listGoogleDrivePhotos();
      setFiles(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load Google Drive photos.'
      );
    } finally {
      setLoading(false);
    }
  }, [open, driveAuth.connected]);

  useEffect(() => {
    if (open && driveAuth.connected) {
      void loadFiles();
    }
  }, [open, driveAuth.connected, loadFiles]);

  if (!open) return null;

  const handleConnect = async () => {
    setError(null);
    setConnecting(true);
    try {
      await connectGoogleDrive();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Drive sign-in failed.');
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-3xl rounded-xl border border-slate-800 bg-[#111827] overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <HardDrive className="w-4 h-4 text-blue-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-100 truncate">
                Select Photo from Google Drive
              </h3>
              {driveAuth.account?.email && (
                <p className="text-[11px] font-mono text-slate-400 truncate">
                  {driveAuth.account.email} · You Prompt Photos
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {driveAuth.connected && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadFiles()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs text-slate-300 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              aria-label="Close Google Drive picker"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          {!driveAuth.connected ? (
            <div className="py-10 text-center space-y-4">
              <p className="text-xs text-slate-300 max-w-md mx-auto">
                Sign in with your Google Drive account to browse photos stored in your{' '}
                <span className="font-mono text-slate-100">You Prompt Photos</span> folder.
              </p>
              <div className="flex justify-center">
                <GoogleSignInButton
                  onClick={handleConnect}
                  disabled={connecting}
                  label={connecting ? 'Signing in...' : 'Sign in with Google'}
                />
              </div>
            </div>
          ) : loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="h-36 rounded-lg border border-slate-800 bg-[#0B0F17] animate-pulse"
                />
              ))}
            </div>
          ) : files.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No photos found in &ldquo;You Prompt Photos&rdquo; yet. Upload a photo from the post form or Google Drive Storage tab first.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {files.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => {
                    onSelect(file.url, file);
                    onClose();
                  }}
                  className="group text-left rounded-lg border border-slate-800 hover:border-blue-500 bg-[#0B0F17] overflow-hidden transition-colors"
                >
                  <div className="h-32 bg-[#070A10] border-b border-slate-800">
                    <MediaPreview
                      url={file.url}
                      title={file.name}
                      contentType="image"
                      className="w-full h-full !rounded-none !border-0"
                    />
                  </div>
                  <div className="p-2.5">
                    <div className="text-xs font-medium text-slate-200 group-hover:text-white truncate">
                      {file.name}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
