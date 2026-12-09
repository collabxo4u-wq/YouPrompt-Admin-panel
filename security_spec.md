# You Prompt Admin Panel — Firestore Security Specification

## 1. Data Invariants
1. **Public App Readability, Admin-Only Mutation**: `/prompts/{promptId}`, `/categories/{categoryId}`, and `/app_config/{configId}` allow unauthenticated `get` and `list` so the Android app ("You Prompt") reads prompts, categories, and remote config without requiring end-user login.
2. **Strict Admin Gate on All Writes**: Every `create`, `update`, and `delete` on `/prompts`, `/categories`, and `/app_config` is strictly restricted to verified admins (`isAdmin()`), where `isAdmin()` checks either `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` or verified bootstrapped admin email (`request.auth.token.email == 'collabxo4u@gmail.com' && request.auth.token.email_verified == true`).
3. **No Privilege Self-Escalation**: `/admins/{adminUid}` is unreadable and unwritable to non-admins; users cannot read admin PII or register themselves into `/admins`.
4. **Strict Field & Type Integrity**: Every document write is gated by `isValidPrompt`, `isValidCategory`, `isValidAppConfig`, or `isValidAdminUser` enforcing exact allowed keys (`hasAll` / `hasOnly`), string length bounds, enum checks (`contentType in ['youtube', 'image']`), numeric ranges (`featuredMaxItems` 1..20, `featuredAutoScrollMs` 500..60000), immutable `createdAt`, and server-enforced `request.time` timestamps.
5. **Path Variable Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) validates `isValidId(id)` (`^[a-zA-Z0-9_-]+$`, `<= 128` chars) to block ID poisoning.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Prompt Create**: Anonymous client attempts `POST /prompts/p1` -> `PERMISSION_DENIED` (`isAdmin()` fails).
2. **Non-Admin Signed-In User Prompt Create**: Random signed-in Google user (`attacker@example.com`) attempts `POST /prompts/p1` -> `PERMISSION_DENIED`.
3. **Unverified Admin Email Spoof**: Signed-in user with `email: 'collabxo4u@gmail.com'` and `email_verified: false` attempts write -> `PERMISSION_DENIED` (`email_verified == true` check rejects).
4. **Self-Assigned Admin Escalation**: Non-admin user attempts `PUT /admins/<their-uid>` -> `PERMISSION_DENIED`.
5. **Admin PII Read by Non-Admin**: Non-admin authenticated user attempts `GET /admins/<uid>` or `LIST /admins` -> `PERMISSION_DENIED`.
6. **Shadow / Ghost Field Injection on Prompt**: Admin attempts create with extra `{ "isVerified": true }` key -> `PERMISSION_DENIED` (`hasOnly` rejects ghost key).
7. **Invalid `contentType` Enum on Prompt/Category**: Admin sends `{ "contentType": "tiktok" }` -> `PERMISSION_DENIED`.
8. **Backdated `createdAt` or `updatedAt` Spoof**: Admin sends client-forged timestamp instead of `request.time` -> `PERMISSION_DENIED`.
9. **Immutable `createdAt` Mutation on Update**: Admin attempts to alter `createdAt` during prompt update -> `PERMISSION_DENIED` (`incoming().createdAt == existing().createdAt`).
10. **Denial-of-Wallet Oversized String**: Admin sends 50KB `title` or 2KB document ID -> `PERMISSION_DENIED` (`size()` and `isValidId()` reject).
11. **Out-of-Bounds Carousel/Pagination Config**: Admin writes `featuredMaxItems: 999` or `videoInitialPosts: 0` -> `PERMISSION_DENIED`.
12. **Shadow "Data & Resources" Field in `app_config/settings`**: Write payload includes disallowed `dataResourcesUrl` key -> `PERMISSION_DENIED`.

## 3. Red Team Audit Summary
- **Identity Spoofing**: Mitigated by `request.auth != null`, `email_verified == true` for email-based bootstrap check, and server-stored `/admins/{uid}` allowlist.
- **Shadow Updates & Value Poisoning**: Mitigated by `isValid*(incoming())` running on BOTH `create` and `update`, paired with `affectedKeys().hasOnly(...)` in `update`.
- **ID Poisoning**: Mitigated by `isValidId()` on all `get`, `create`, `update`, `delete` path parameters.
- **PII Isolation**: `/admins/{adminUid}` contains admin email addresses and is strictly restricted to `isAdmin()` on `get` and `list` (never public or `isSignedIn()`).
