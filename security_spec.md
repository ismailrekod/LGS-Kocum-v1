# Security Specification — LGS Koçum Telemetry

## 1. Data Invariants
1. **Strict Student Isolation (Zero Read Access):** Unauthenticated or non-admin users can NEVER `get`, `list`, `update`, or `delete` any document in `/exam_attempts/{attemptId}` or `/admins/{uid}`.
2. **Admin-Only Inspection:** Only verified `irekod@gmail.com` (`request.auth.token.email == 'irekod@gmail.com' && request.auth.token.email_verified == true`) or explicitly registered admins in `/admins/$(request.auth.uid)` may read, list, or delete exam logs.
3. **No PII in Student Logs:** `exam_attempts` only accepts a non-PII `studentName` (2–40 chars) and random `clientId` (`^[a-zA-Z0-9_-]{8,64}$`).
4. **Immutable Logs & Strict Schema:** `exam_attempts` documents are append-only (`allow update: if false`), validate exact required/allowed top-level and `subjects` keys (`hasAll` + `hasOnly`), enforce numeric domain bounds, enforce document ID regex (`^[a-zA-Z0-9_-]+$`, `<= 128`), and enforce `createdAt == request.time`.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated `list` on `/exam_attempts`.
2. Unauthenticated `get` on `/exam_attempts/{attemptId}`.
3. Authenticated non-admin (`student@example.com`) `list` or `get` on `/exam_attempts`.
4. Unverified admin email spoof (`email: 'irekod@gmail.com'`, `email_verified: false`) reading `/exam_attempts`.
5. Student `update` attempt on an existing `/exam_attempts/{attemptId}` document.
6. Student `delete` attempt on `/exam_attempts/{attemptId}`.
7. Shadow/Ghost field injection (`isAdmin: true` or `email: 'x@y.com'`) in `create` payload.
8. Client-spoofed `createdAt` timestamp instead of `request.time`.
9. Oversized `studentName` (> 40 chars) or empty `studentName` (< 2 chars).
10. Invalid `attemptId` path poisoning (exceeding 128 chars or containing invalid symbols).
11. Out-of-bounds `score` (`999`) or negative/excessive `correct` (`200`).
12. Unauthenticated or non-admin `create`/`update` on `/admins/{uid}` (privilege escalation).
