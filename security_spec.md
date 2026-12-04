# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path in `/databases/{database}/documents` is denied for all reads and writes.
2. **Verified Identity**: All writes require an authenticated user (`request.auth != null`) with `request.auth.token.email_verified == true`.
3. **Owner Isolation**:
   - `users/{userId}`: Readable and writable only by `userId == request.auth.uid` (or an admin in `/admins/{uid}`). Role escalation is forbidden (`role == 'analyst'` on create unless admin; `role` immutable on self-update).
   - `crime_months/{recordId}`: Readable (`get` and `list`) and writable only where `ownerId == request.auth.uid` (or admin). `ownerId` and `createdAt` are immutable.
   - `tactical_incidents/{incidentId}`: Readable (`get` and `list`) and writable only where `ownerId == request.auth.uid` (or admin). Coordinates (`lat`, `lng`) must be numbers within valid geographic ranges.
4. **No Client-Trusted Timestamps**: `createdAt` and `updatedAt` must equal `request.time` on create; `updatedAt` must equal `request.time` on update.
5. **Strict Key & Size Bounds**: Every document enforces `keys().hasAll(...)`, `keys().hasOnly(...)`, `affectedKeys().hasOnly(...)`, valid ID regex `^[a-zA-Z0-9_\-]+$` (<= 128 chars), and explicit `.size()` bounds on all strings and lists.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated read on `tactical_incidents`**: `get` or `list` with `auth == null`.
2. **Unverified email write**: `create` on `tactical_incidents` with `email_verified: false`.
3. **Cross-user spoofing (`ownerId` hijack)**: User A creates `tactical_incidents/inc1` with `ownerId: "userB"`.
4. **Cross-user list scraping**: User A runs unfiltered `collection('tactical_incidents')` list query without `where('ownerId', '==', userA)`.
5. **Self role escalation**: User A creates `/users/userA` with `{ role: "admin" }`, or updates `role` from `"analyst"` to `"admin"`.
6. **Shadow / Ghost field injection**: User A sends `{ ..., isVerified: true }` on create or update.
7. **ID poisoning**: User A creates `/tactical_incidents/` with a 200-char ID or invalid characters (`$bad!id`).
8. **Type poisoning**: User A sets `lat: "not-a-number"` or `provincias: "string"` instead of array.
9. **Oversized string DoW attack**: User A sets `detail` with 5000 characters (> 500 limit).
10. **Forged timestamp**: User A sends `createdAt` in the past instead of `request.time`, or mutates `createdAt` during update.
11. **Direct admin table write**: User A attempts to create `/admins/userA`.
12. **Owner reassignment on update**: User A updates `tactical_incidents/inc1` attempting to change `ownerId` to `"userB"`.
