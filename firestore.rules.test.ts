/**
 * Phase 0 Adversarial Security Test Matrix (Dirty Dozen) for firestore.rules
 * Documents required allow/deny cases across /users, /usageEvents, and /admins.
 */

export interface SecurityTestCase {
  id: string;
  description: string;
  actor: 'anonymous' | 'userA' | 'userB' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  expected: 'ALLOW' | 'DENY';
  payloadSummary: string;
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 'DD-01',
    description: 'Anonymous read of user profile PII',
    actor: 'anonymous',
    operation: 'get',
    path: '/users/userA',
    expected: 'DENY',
    payloadSummary: 'Unauthenticated request must be denied.',
  },
  {
    id: 'DD-02',
    description: 'Cross-user PII read (User B reading User A profile)',
    actor: 'userB',
    operation: 'get',
    path: '/users/userA',
    expected: 'DENY',
    payloadSummary: 'Only owner or admin may read /users/{userId}.',
  },
  {
    id: 'DD-03',
    description: 'Regular user listing all users',
    actor: 'userA',
    operation: 'list',
    path: '/users',
    expected: 'DENY',
    payloadSummary: 'Listing /users exposes emails; restricted strictly to Admin.',
  },
  {
    id: 'DD-04',
    description: 'Privilege escalation on signup (role: admin)',
    actor: 'userA',
    operation: 'create',
    path: '/users/userA',
    expected: 'DENY',
    payloadSummary: 'Non-admin creating profile with role="admin" must be rejected.',
  },
  {
    id: 'DD-05',
    description: 'Privilege escalation on update (modifying role)',
    actor: 'userA',
    operation: 'update',
    path: '/users/userA',
    expected: 'DENY',
    payloadSummary: 'affectedKeys().hasOnly(...) blocks role mutations by non-admins.',
  },
  {
    id: 'DD-06',
    description: 'Quota tampering on plan switch',
    actor: 'userA',
    operation: 'update',
    path: '/users/userA',
    expected: 'DENY',
    payloadSummary: 'Setting planId="free" with monthlyTokenLimit=9999999 fails isValidPlanQuota.',
  },
  {
    id: 'DD-07',
    description: 'Negative or decreasing token usage counter spoof',
    actor: 'userA',
    operation: 'update',
    path: '/users/userA',
    expected: 'DENY',
    payloadSummary: 'Non-admin cannot decrease accumulated usage counters within the same billingCycle.',
  },
  {
    id: 'DD-08',
    description: 'Backdating createdAt / forging updatedAt',
    actor: 'userA',
    operation: 'create',
    path: '/users/userA',
    expected: 'DENY',
    payloadSummary: 'Timestamps must strictly equal request.time.',
  },
  {
    id: 'DD-09',
    description: 'Injecting unknown fields into /users/{userId}',
    actor: 'userA',
    operation: 'create',
    path: '/users/userA',
    expected: 'DENY',
    payloadSummary: 'keys().hasOnly(...) rejects arbitrary undocumented fields.',
  },
  {
    id: 'DD-10',
    description: 'User B logging usage event under User A uid',
    actor: 'userB',
    operation: 'create',
    path: '/usageEvents/evt-1',
    expected: 'DENY',
    payloadSummary: 'userId must equal request.auth.uid and userEmail must match token email.',
  },
  {
    id: 'DD-11',
    description: 'User A mutating immutable usageEvents audit log',
    actor: 'userA',
    operation: 'update',
    path: '/usageEvents/evt-1',
    expected: 'DENY',
    payloadSummary: 'usageEvents updates are strictly denied.',
  },
  {
    id: 'DD-12',
    description: 'Admin reading all users and adjusting plan/usage',
    actor: 'admin',
    operation: 'list',
    path: '/users',
    expected: 'ALLOW',
    payloadSummary: 'Bootstrapped admin (corretorpersano@gmail.com, verified) or /admins/{uid} is allowed.',
  },
];
