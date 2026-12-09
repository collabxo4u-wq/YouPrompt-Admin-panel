import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const REQUEST_TIMEOUT_MS = 9000;
const MAX_HTML_BYTES = 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

interface ResolvedMediaEntry {
  imageUrl: string | null;
  isDirectImage: boolean;
  expiresAt: number;
}

const mediaCache = new Map<string, ResolvedMediaEntry>();
const MEDIA_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

function isPrivateIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice('::ffff:'.length);
      if (net.isIPv4(mapped)) return isPrivateIpAddress(mapped);
    }
    return false;
  }

  return true;
}

async function validateSafeExternalUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 10000) {
    throw new Error('Invalid URL length');
  }

  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP/HTTPS URLs are supported');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URL are not allowed');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Local hosts are not allowed');
  }

  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      throw new Error('Private IP addresses are not allowed');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve hostname');
  }
  for (const record of records) {
    if (isPrivateIpAddress(record.address)) {
      throw new Error('Resolved IP address is private or reserved');
    }
  }

  return parsed;
}

async function safeFetchWithRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  maxRedirects = 6
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = initialUrl;

  for (let i = 0; i <= maxRedirects; i++) {
    const validated = await validateSafeExternalUrl(currentUrl);
    const response = await fetch(validated.toString(), {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.get('location')
    ) {
      const loc = response.headers.get('location')!;
      currentUrl = new URL(loc, validated.toString()).toString();
      continue;
    }

    return { response, finalUrl: validated.toString() };
  }

  throw new Error('Too many redirects');
}

async function readResponseUpToBytes(
  response: Response,
  maxBytes: number
): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error('Response too large');
    }
    return buf;
  }

  const chunks: Buffer[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('Response exceeds byte limit');
      }
      chunks.push(Buffer.from(value));
    }
  }
  return Buffer.concat(chunks);
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function extractMetaAttribute(tag: string, attrName: string): string | null {
  const regex = new RegExp(
    `\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i'
  );
  const match = tag.match(regex);
  return match ? (match[1] ?? match[2] ?? match[3] ?? '').trim() : null;
}

function extractImageFromHtml(html: string, baseUrl: string): string | null {
  const candidates: string[] = [];

  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  const preferredMetaKeys = [
    'og:image:secure_url',
    'og:image',
    'og:image:url',
    'twitter:image:src',
    'twitter:image',
  ];

  for (const key of preferredMetaKeys) {
    for (const tag of metaTags) {
      const prop = extractMetaAttribute(tag, 'property')?.toLowerCase();
      const name = extractMetaAttribute(tag, 'name')?.toLowerCase();
      if (prop === key || name === key) {
        const content = extractMetaAttribute(tag, 'content');
        if (content) candidates.push(content);
      }
    }
  }

  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const rel = extractMetaAttribute(tag, 'rel')?.toLowerCase();
    if (rel === 'image_src') {
      const href = extractMetaAttribute(tag, 'href');
      if (href) candidates.push(href);
    }
  }

  // Pinterest CDN fallback inside HTML/JSON payloads
  const pinMatches = html.match(
    /https:\/\/i\.pinimg\.com\/(?:originals|736x|564x|474x)\/[a-zA-Z0-9/_-]+\.(?:jpg|jpeg|png|webp)/gi
  );
  if (pinMatches && pinMatches.length > 0) {
    candidates.push(pinMatches[0]);
  }

  for (const rawCandidate of candidates) {
    try {
      const unescaped = decodeHtmlEntities(rawCandidate).replace(/\\u002F/gi, '/');
      const resolved = new URL(unescaped, baseUrl).toString();
      if (/^https?:\/\//i.test(resolved)) {
        return resolved;
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

function setMediaCache(key: string, entry: ResolvedMediaEntry): void {
  if (mediaCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = mediaCache.keys().next().value;
    if (oldestKey) mediaCache.delete(oldestKey);
  }
  mediaCache.set(key, entry);
}

async function resolveMediaForUrl(rawUrl: string): Promise<{
  imageUrl: string | null;
  isDirectImage: boolean;
}> {
  const now = Date.now();
  const cached = mediaCache.get(rawUrl);
  if (cached && cached.expiresAt > now) {
    return { imageUrl: cached.imageUrl, isDirectImage: cached.isDirectImage };
  }

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept:
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/*,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
  };

  const { response, finalUrl } = await safeFetchWithRedirects(rawUrl, headers);
  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (contentType.startsWith('image/')) {
    await response.body?.cancel();
    setMediaCache(rawUrl, {
      imageUrl: finalUrl,
      isDirectImage: true,
      expiresAt: now + MEDIA_CACHE_TTL_MS,
    });
    return { imageUrl: finalUrl, isDirectImage: true };
  }

  if (
    contentType.includes('text/html') ||
    contentType.includes('application/xhtml') ||
    contentType === ''
  ) {
    const buf = await readResponseUpToBytes(response, MAX_HTML_BYTES);
    const html = buf.toString('utf8');
    let extracted = extractImageFromHtml(html, finalUrl);

    // Try Pinterest oEmbed if HTML didn't expose an og:image
    if (!extracted && /pinterest\.|pin\.it/i.test(finalUrl)) {
      try {
        const oembedUrl = `https://www.pinterest.com/oembed.json?url=${encodeURIComponent(
          finalUrl
        )}`;
        const { response: oeRes } = await safeFetchWithRedirects(oembedUrl, {
          Accept: 'application/json',
          'User-Agent': headers['User-Agent'],
        });
        if (oeRes.ok) {
          const oeJson = (await oeRes.json()) as { thumbnail_url?: string };
          if (oeJson.thumbnail_url && /^https?:\/\//i.test(oeJson.thumbnail_url)) {
            extracted = oeJson.thumbnail_url;
          }
        }
      } catch {
        // Ignore oEmbed failure
      }
    }

    if (extracted) {
      try {
        await validateSafeExternalUrl(extracted);
      } catch {
        extracted = null;
      }
    }

    setMediaCache(rawUrl, {
      imageUrl: extracted,
      isDirectImage: false,
      expiresAt: now + MEDIA_CACHE_TTL_MS,
    });
    return { imageUrl: extracted, isDirectImage: false };
  }

  await response.body?.cancel();
  return { imageUrl: null, isDirectImage: false };
}

async function startServer() {
  const app = express();

  app.get('/api/resolve-media', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url parameter' });
      return;
    }

    try {
      const result = await resolveMediaForUrl(rawUrl);
      res.json({
        imageUrl: result.imageUrl,
        isDirectImage: result.isDirectImage,
        proxiedUrl: result.imageUrl
          ? `/api/image-proxy?url=${encodeURIComponent(result.imageUrl)}`
          : null,
      });
    } catch {
      res.status(200).json({ imageUrl: null, isDirectImage: false, proxiedUrl: null });
    }
  });

  app.get('/api/image-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).send('Missing url parameter');
      return;
    }

    try {
      const validated = await validateSafeExternalUrl(rawUrl);
      const { response } = await safeFetchWithRedirects(validated.toString(), {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: `${validated.origin}/`,
      });

      if (!response.ok) {
        await response.body?.cancel();
        res.status(response.status).send('Upstream error');
        return;
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!contentType.startsWith('image/')) {
        await response.body?.cancel();
        res.status(415).send('URL did not return an image');
        return;
      }

      const buffer = await readResponseUpToBytes(response, MAX_IMAGE_BYTES);
      res.setHeader('Content-Type', contentType.split(';')[0] || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buffer);
    } catch {
      res.status(502).send('Unable to fetch image');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
