import { useEffect, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { driveAuth, driveGoogleProvider } from '../firebase';

export interface DriveAccountInfo {
  email: string | null;
  displayName: string | null;
  photoUrl: string | null;
}

export interface DriveAuthState {
  connected: boolean;
  needsAuth: boolean;
  account: DriveAccountInfo | null;
}

export interface DrivePhotoFile {
  id: string;
  name: string;
  mimeType: string;
  url: string;
  webViewLink: string;
  thumbnailLink: string;
  size: number;
  createdTime: string;
}

const DRIVE_FOLDER_NAME = 'You Prompt Photos';
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const DRIVE_ABOUT_API = 'https://www.googleapis.com/drive/v3/about';

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let cachedAccount: DriveAccountInfo | null = null;
let cachedFolderId: string | null = null;
let isConnecting = false;

type Listener = () => void;
const listeners = new Set<Listener>();

function emitChange() {
  listeners.forEach((fn) => fn());
}

export function getDriveAuthState(): DriveAuthState {
  return {
    connected: Boolean(cachedAccessToken),
    needsAuth: !cachedAccessToken,
    account: cachedAccount,
  };
}

export function getDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export function setDriveAuthSession(
  accessToken: string,
  account?: Partial<DriveAccountInfo> | null
) {
  cachedAccessToken = accessToken || null;
  cachedFolderId = null;
  if (accessToken) {
    cachedAccount = {
      email: account?.email ?? cachedAccount?.email ?? null,
      displayName: account?.displayName ?? cachedAccount?.displayName ?? null,
      photoUrl: account?.photoUrl ?? cachedAccount?.photoUrl ?? null,
    };
  } else {
    cachedAccount = null;
  }
  emitChange();
}

export function clearDriveAuthSession() {
  cachedAccessToken = null;
  cachedAccount = null;
  cachedFolderId = null;
  emitChange();
}

export async function disconnectGoogleDrive(): Promise<void> {
  clearDriveAuthSession();
  try {
    await signOut(driveAuth);
  } catch {
    // Ignore secondary auth signOut errors
  }
}

export function useDriveAuth(): DriveAuthState {
  const [state, setState] = useState<DriveAuthState>(() => getDriveAuthState());

  useEffect(() => {
    const onUpdate = () => setState(getDriveAuthState());
    listeners.add(onUpdate);
    onUpdate();
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  return state;
}

async function fetchDriveUserProfile(accessToken: string): Promise<DriveAccountInfo | null> {
  try {
    const res = await fetch(
      `${DRIVE_ABOUT_API}?fields=user(displayName,emailAddress,photoLink)`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      user?: { displayName?: string; emailAddress?: string; photoLink?: string };
    };
    if (!json.user) return null;
    return {
      email: json.user.emailAddress ?? null,
      displayName: json.user.displayName ?? null,
      photoUrl: json.user.photoLink ?? null,
    };
  } catch {
    return null;
  }
}

export async function connectGoogleDrive(): Promise<{
  accessToken: string;
  account: DriveAccountInfo;
}> {
  if (isConnecting) {
    throw new Error('Google Drive sign-in is already in progress.');
  }
  isConnecting = true;
  try {
    const result = await signInWithPopup(driveAuth, driveGoogleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken;
    if (!accessToken) {
      throw new Error(
        'Could not obtain Google Drive access token. Please allow Google Drive access in the sign-in window.'
      );
    }

    const baseAccount: DriveAccountInfo = {
      email: result.user.email ?? null,
      displayName: result.user.displayName ?? null,
      photoUrl: result.user.photoURL ?? null,
    };

    setDriveAuthSession(accessToken, baseAccount);

    const driveProfile = await fetchDriveUserProfile(accessToken);
    const finalAccount = driveProfile
      ? {
          email: driveProfile.email || baseAccount.email,
          displayName: driveProfile.displayName || baseAccount.displayName,
          photoUrl: driveProfile.photoUrl || baseAccount.photoUrl,
        }
      : baseAccount;

    setDriveAuthSession(accessToken, finalAccount);
    return { accessToken, account: finalAccount };
  } finally {
    isConnecting = false;
  }
}

export function buildDriveDirectImageUrl(fileId: string): string {
  return `https://drive.google.com/uc?export=view&id=${encodeURIComponent(fileId)}`;
}

async function handleDriveApiError(res: Response, fallback: string): Promise<never> {
  if (res.status === 401) {
    clearDriveAuthSession();
    throw new Error(
      'Google Drive session expired or unauthorized. Please sign in with Google Drive again.'
    );
  }
  let detail = fallback;
  try {
    const errJson = (await res.json()) as { error?: { message?: string } };
    if (errJson?.error?.message) {
      detail = errJson.error.message;
    }
  } catch {
    // keep fallback
  }
  throw new Error(detail);
}

async function getOrCreateDriveFolder(accessToken: string): Promise<string> {
  if (cachedFolderId) return cachedFolderId;

  const query = `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchUrl = `${DRIVE_FILES_API}?q=${encodeURIComponent(
    query
  )}&fields=files(id,name)&spaces=drive&pageSize=1`;

  const searchRes = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!searchRes.ok) {
    await handleDriveApiError(searchRes, 'Failed to check Google Drive folder.');
  }

  const searchJson = (await searchRes.json()) as {
    files?: Array<{ id?: string; name?: string }>;
  };
  const existingId = searchJson.files?.[0]?.id;
  if (existingId) {
    cachedFolderId = existingId;
    return existingId;
  }

  const createRes = await fetch(`${DRIVE_FILES_API}?fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    await handleDriveApiError(
      createRes,
      'Failed to create "You Prompt Photos" folder in Google Drive.'
    );
  }
  const created = (await createRes.json()) as { id?: string };
  if (!created.id) {
    throw new Error('Google Drive folder creation did not return a folder ID.');
  }
  cachedFolderId = created.id;
  return created.id;
}

async function ensurePublicReadPermission(
  accessToken: string,
  fileId: string
): Promise<void> {
  const permRes = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}/permissions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );
  if (!permRes.ok) {
    await handleDriveApiError(
      permRes,
      'Photo uploaded, but sharing permission for app display failed.'
    );
  }
}

export async function uploadPhotoToGoogleDrive(
  file: File,
  onProgress?: (percent: number) => void
): Promise<DrivePhotoFile> {
  const accessToken = getDriveAccessToken();
  if (!accessToken) {
    throw new Error('Please sign in with your Google Drive account first.');
  }
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (PNG, JPG, WebP, GIF).');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('Photo must be 25 MB or smaller.');
  }

  onProgress?.(5);
  const folderId = await getOrCreateDriveFolder(accessToken);
  const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

  const metadata = {
    name: safeName,
    mimeType: file.type || 'image/jpeg',
    parents: [folderId],
  };

  const boundary = `youprompt_drive_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const metadataPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`;
  const closingPart = `\r\n--${boundary}--`;

  const bodyBlob = new Blob([metadataPart, file, closingPart]);

  const uploaded = await new Promise<{
    id: string;
    name?: string;
    mimeType?: string;
    webViewLink?: string;
    thumbnailLink?: string;
    size?: string;
    createdTime?: string;
  }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,mimeType,webViewLink,thumbnailLink,size,createdTime`
    );
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader(
      'Content-Type',
      `multipart/related; boundary=${boundary}`
    );

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.max(10, Math.min(92, Math.round((evt.loaded / evt.total) * 90)));
        onProgress?.(pct);
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading photo to Google Drive.'));
    };

    xhr.onload = () => {
      if (xhr.status === 401) {
        clearDriveAuthSession();
        reject(
          new Error(
            'Google Drive session expired. Please sign in with Google Drive again.'
          )
        );
        return;
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        let msg = `Google Drive upload failed (HTTP ${xhr.status}).`;
        try {
          const parsed = JSON.parse(xhr.responseText) as {
            error?: { message?: string };
          };
          if (parsed?.error?.message) msg = parsed.error.message;
        } catch {
          // keep msg
        }
        reject(new Error(msg));
        return;
      }
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          id?: string;
          name?: string;
          mimeType?: string;
          webViewLink?: string;
          thumbnailLink?: string;
          size?: string;
          createdTime?: string;
        };
        if (!parsed.id) {
          reject(new Error('Google Drive did not return a file ID.'));
          return;
        }
        resolve({ ...parsed, id: parsed.id });
      } catch {
        reject(new Error('Invalid response from Google Drive upload API.'));
      }
    };

    xhr.send(bodyBlob);
  });

  onProgress?.(95);
  await ensurePublicReadPermission(accessToken, uploaded.id);
  onProgress?.(100);

  return {
    id: uploaded.id,
    name: uploaded.name || safeName,
    mimeType: uploaded.mimeType || file.type || 'image/jpeg',
    url: buildDriveDirectImageUrl(uploaded.id),
    webViewLink:
      uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
    thumbnailLink: uploaded.thumbnailLink || '',
    size: Number(uploaded.size || file.size || 0),
    createdTime: uploaded.createdTime || new Date().toISOString(),
  };
}

export async function listGoogleDrivePhotos(): Promise<DrivePhotoFile[]> {
  const accessToken = getDriveAccessToken();
  if (!accessToken) {
    throw new Error('Google Drive is not connected.');
  }

  const folderId = await getOrCreateDriveFolder(accessToken);
  const q = `'${folderId}' in parents and trashed = false and mimeType contains 'image/'`;
  const url = `${DRIVE_FILES_API}?q=${encodeURIComponent(
    q
  )}&orderBy=createdTime desc&pageSize=60&fields=files(id,name,mimeType,webViewLink,thumbnailLink,size,createdTime)`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    await handleDriveApiError(res, 'Failed to load photos from Google Drive.');
  }

  const json = (await res.json()) as {
    files?: Array<{
      id?: string;
      name?: string;
      mimeType?: string;
      webViewLink?: string;
      thumbnailLink?: string;
      size?: string;
      createdTime?: string;
    }>;
  };

  return (json.files || [])
    .filter((f): f is { id: string } & typeof f => Boolean(f.id))
    .map((f) => ({
      id: f.id,
      name: f.name || 'Untitled Photo',
      mimeType: f.mimeType || 'image/jpeg',
      url: buildDriveDirectImageUrl(f.id),
      webViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
      thumbnailLink: f.thumbnailLink || '',
      size: Number(f.size || 0),
      createdTime: f.createdTime || '',
    }));
}

export async function deleteGoogleDrivePhoto(fileId: string): Promise<void> {
  const accessToken = getDriveAccessToken();
  if (!accessToken) {
    throw new Error('Google Drive is not connected.');
  }

  const res = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok && res.status !== 204) {
    await handleDriveApiError(res, 'Failed to delete photo from Google Drive.');
  }
}
