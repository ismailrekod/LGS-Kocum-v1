/**
 * Security rules verification specification for LGS Koçum Firestore Rules.
 * Covers all 12 Dirty Dozen adversarial payloads against /exam_attempts and /admins.
 */

export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unauthenticated list on /exam_attempts', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unauthenticated get on /exam_attempts/{id}', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Non-admin authenticated read on /exam_attempts', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Unverified admin email spoof read on /exam_attempts', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Update attempt on immutable /exam_attempts/{id}', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Non-admin delete attempt on /exam_attempts/{id}', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Ghost field injection in /exam_attempts create', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Client-spoofed createdAt timestamp', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Oversized or under-length studentName', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Document ID path poisoning', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Out-of-bounds score or question counts', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Self-assigned admin escalation on /admins/{uid}', expected: 'PERMISSION_DENIED' },
] as const;
