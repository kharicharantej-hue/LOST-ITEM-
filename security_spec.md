# Security Specification — Lost & Found Detective

## 1. Data Invariants
1. **Identity Integrity**: Every user profile (`/users/{uid}`), item report (`/items/{itemId}`), agent log (`/agentLogs/{logId}`), and notification (`/notifications/{notifId}`) must tie its creator/owner UID field strictly to `request.auth.uid`.
2. **Role Privilege Isolation**: Non-staff users cannot assign themselves `role: "staff"` after system bootstrap (`/system/bootstrap` exists), nor can they mutate `role`, `failedClaimCount`, or `flaggedUser` on existing user profiles.
3. **PII Isolation**: User documents containing `email` (`/users/{uid}`) and user-targeted notifications (`/notifications/{notifId}`) are readable only by the document owner or verified `staff`.
4. **Strict Case Participation**: Cases (`/cases/{caseId}`) are readable and updatable only by `lostUserId`, `foundUserId`, or verified `staff`.
5. **High-Value Handover Gate**: Cases involving `phone`, `wallet`, or `laptop` (`requiresStaffApproval == true`) cannot transition to `closed` without `staffApproved == true` written by a verified `staff` member.
6. **Terminal State Locking**: Once a case reaches `status == "closed"`, non-staff users cannot modify it.
7. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must match server `request.time`.
8. **Payload & ID Bounds**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string and bounded array enforces explicit upper limits.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Privilege Escalation on Create**: Unprivileged user attempts to create `/users/{theirUid}` with `role: "staff"` after `/system/bootstrap` already exists. -> `PERMISSION_DENIED`
2. **Privilege Escalation on Update**: Regular user attempts to update their own `/users/{uid}` setting `role: "staff"` or resetting `failedClaimCount: 0`. -> `PERMISSION_DENIED`
3. **Email Spoofing Staff Check**: Caller passes an unverified token (`email_verified: false`) matching the configured staff email to read all `/users`. -> `PERMISSION_DENIED`
4. **PII Blanket Read**: Authenticated non-staff user attempts `get` or `list` on `/users/{otherUid}` to scrape emails. -> `PERMISSION_DENIED`
5. **Shadow / Ghost Field Injection**: User creates `/items/{id}` with an extra undocumented field `adminOverride: true`. -> `PERMISSION_DENIED`
6. **Identity Spoofing on Item Creation**: User A creates `/items/{id}` with `reporterUid: "user_b"`. -> `PERMISSION_DENIED`
7. **ID Poisoning**: User attempts to create `/items/` with a 200-char ID or slashes/dots `../admin`. -> `PERMISSION_DENIED`
8. **Notification Snooping**: User A attempts `get` or `list` on `/notifications/{notifId}` belonging to User B. -> `PERMISSION_DENIED`
9. **Unauthorized Staff Approval Bypass**: Claimant attempts to update `/cases/{caseId}` setting `staffApproved: true` or `status: "closed"` on a `phone` case. -> `PERMISSION_DENIED`
10. **Terminal State Re-opening**: Non-staff user attempts to update a `closed` case back to `handover_ready`. -> `PERMISSION_DENIED`
11. **Timestamp Forgery**: User submits a future or backdated client timestamp on `createdAt` instead of `request.time`. -> `PERMISSION_DENIED`
12. **Unbounded Array / Payload Exhaustion**: User submits `participantUids` with 25 entries or a 1MB `title` string. -> `PERMISSION_DENIED`
