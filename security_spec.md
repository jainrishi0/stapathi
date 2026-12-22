# Sthapati Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **User PII Isolation**: `/users/{userId}` contains `email` and `firmName` and is strictly readable and writable only by the authenticated owner whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **Project Ownership**: `/projects/{projectId}` is strictly owned by `ownerId == request.auth.uid`. List queries must enforce `resource.data.ownerId == request.auth.uid`.
3. **Master Gate on Subcollections**: `/projects/{projectId}/revisions/{revisionId}` and `/projects/{projectId}/messages/{messageId}` must verify via `get(/databases/$(database)/documents/projects/$(projectId))` that the parent project exists and belongs to `request.auth.uid`.
4. **Immutable Ownership & Timestamps**: `ownerId`, `projectId`, and `createdAt` can never be mutated after creation; `createdAt` on create and `updatedAt` on create/update must strictly equal `request.time`.
5. **Terminal State Locking**: Once a project reaches `status == 'finalized'`, only reopening to `'in_review'` is permitted via an explicit reopen action, preventing silent mutation of finalized consultancy reports.
6. **Strict Schema & Bounds**: Every string has explicit `.size()` bounds, every array has explicit `.size() <= MAX` bounds, and every document ID matches `^[a-zA-Z0-9_\-]+$` with length <= 128.

7. **Shared Review Token Isolation**: `/sharedReviews/{shareToken}` exposes zero PII and is only readable by exact `shareToken` (`size >= 20`, matching `^[a-zA-Z0-9_\-]+$`) when `status == 'active'`, or by the verified architect owner. Blanket listing of `/sharedReviews` is denied (`ownerId == request.auth.uid` required). Comments under `/sharedReviews/{shareToken}/comments/{commentId}` require an active parent review and validate coordinates (`0..100`) and message bounds.

## 2. The "Dirty Dozen" Payloads (Must Return PERMISSION_DENIED)
1. **Identity Spoofing on Project Create**: Creating `/projects/p1` with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"`.
2. **PII Blanket Read**: Reading `/users/victim_uid` while authenticated as `"attacker_uid"`.
3. **Shadow Field Injection**: Updating `/projects/p1` with an undeclared ghost field `{ "isVerified": true }`.
4. **Unverified Email Write**: Creating `/projects/p2` with `request.auth.token.email_verified == false`.
5. **ID Poisoning**: Creating `/projects/../../../etc/passwd` or a 300-character document ID.
6. **Client Timestamp Forgery**: Creating `/projects/p3` with `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
7. **Immutable Owner Mutation**: Updating `/projects/p1` to change `ownerId` from `"user_a"` to `"user_b"`.
8. **Orphaned Revision Create**: Creating `/projects/nonexistent/revisions/r1` without an existing owned parent project.
9. **Cross-Tenant Subcollection Read**: Reading `/projects/victim_proj/messages/m1` as `"attacker_uid"`.
10. **Array Exhaustion Attack**: Updating `/projects/p1` with `constraints` containing 100 items (limit 40).
11. **Value Poisoning**: Updating `/projects/p1` with `name: 12345` or a 500-char string (limit 160).
12. **Blanket List Scraping**: Listing `/projects` or `/sharedReviews` without filtering `where("ownerId", "==", uid)`.
13. **Revoked Share Comment Injection**: Creating a comment on `/sharedReviews/{revokedToken}/comments/c1` after the architect set `status == 'revoked'`.
