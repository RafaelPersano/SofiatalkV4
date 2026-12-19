# Security Specification — AvatarTalk SaaS (Admin, Lojista/Prestador & Consumidor)

## 1. Access Control Model & 3-Role Hierarchy
- **Admin (`admin`)**: Rafael Persano (`corretorpersano@gmail.com` and `corretorpersano@gmail.com.br`, verified via Firebase Auth) plus any UID explicitly recorded in `/admins/{uid}`. Sees everything across all merchants and consumers (users, usage events, avatars, leads, and all orders in the global Kanban).
- **Lojista / Prestador (`accountType: 'merchant'`)**: Verified Firebase Auth user selling products or services through up to 10 shareable avatars. Has full access to their own avatars, their own leads, and their own **Esteira de Produção Kanban** (`/orders` where `merchantId == request.auth.uid`), including advancing/managing order production stages.
- **Consumidor (`accountType: 'customer'`)**: Authenticated or visiting client interacting with an avatar to place orders. Can create a validated order for a public shared avatar (or own workspace during testing) and read/list ONLY their own orders (`customerId == request.auth.uid`). Cannot read other customers' orders or move Kanban stages.

## 2. Collection Rules Matrix
- `/admins/{userId}`: Admin read/list/create/delete only. Non-admins cannot escalate privileges.
- `/users/{userId}`:
  - `get`: Owner or Admin.
  - `list`: Admin only.
  - `create`: Verified owner creating own doc (`role == 'user'`, `planId == 'free'`, `monthlyTokenLimit == 1000`, `monthlyRequestLimit == 50`) OR Bootstrap Admin creating own admin doc.
  - `update`: Action-based strict branches:
    1. Owner profile metadata update (`displayName`, `photoURL`, `accountType`, `updatedAt`, `lastActiveAt`) — `role` strictly immutable.
    2. Owner plan switch with mandatory LGPD consent (`lgpdAccepted == true`, `lgpdAcceptedAt == request.time`, `lgpdVersion`, valid plan quota).
    3. Owner monotonic usage increment (`promptTokens`, `outputTokens`, `audioTokens`, `hostingRequests`, `usageTokensTotal`, `activeUsageSeconds`, `aiCostBrl`, `hostingCostBrl`, `estimatedCostBrl`).
    4. Admin management (update plan, limits, reset cycle/trial, role, accountType).
  - `delete`: Admin only.
- `/usageEvents/{eventId}`:
  - `get`/`list`: Owner (`resource.data.userId == request.auth.uid`) or Admin.
  - `create`: Verified owner creating immutable event for self. Category `'admin_usage_test'` is strictly restricted to `isAdmin()`.
  - `update`/`delete`: Denied (immutable audit log).
- `/avatars/{avatarId}`:
  - `get`: Public if `resource.data.isPublic == true`, otherwise Owner or Admin.
  - `list`: Authenticated owner (`resource.data.ownerId == request.auth.uid`) or Admin.
  - `create`/`update`: Verified owner or Admin with strict schema, modality enum, and bounded string/map validation.
  - `delete`: Owner or Admin.
- `/leads/{leadId}`:
  - `get`/`list`: Owner (`resource.data.ownerId == request.auth.uid`) or Admin ONLY (strict PII protection).
  - `create`: Allowed for valid lead pointing to an existing public avatar with matching `ownerId`, OR authenticated owner creating a lead for their own avatar.
  - `update`: Owner or Admin updating `status` only (`'new' | 'contacted' | 'closed'`).
  - `delete`: Owner or Admin.
- `/orders/{orderId}` (Sequential Consolidated Orders, Consumer Cart Status & Merchant Kanban Pipeline):
  - `get`: Admin, OR owning Merchant (`existing().merchantId == request.auth.uid`), OR placing Customer (`existing().customerId != '' && existing().customerId == request.auth.uid`). Strict PII isolation for `customerName`, `customerPhone`, `deliveryAddress`.
  - `list`: Authenticated AND (`isAdmin()` OR `resource.data.merchantId == request.auth.uid` OR `resource.data.customerId == request.auth.uid`). Enforced server-side by rules.
  - `create`: Valid `isValidOrderDoc(incoming())` (bounded strings including optional `deliveryDate <= 40`, `deliveryWindow <= 60`, `deliveryEstimate <= 60`, `items.size() >= 1 && items.size() <= 30`, `sequenceNumber >= 1`, `kanbanStatus == 'new'`, `createdAt == request.time`, `updatedAt == request.time`), AND:
    - Either pointing to an existing public shared avatar (`exists(/avatars/$(incoming().avatarId)) && isPublic == true && ownerId == incoming().merchantId`) with `customerId` matching `request.auth.uid` (when signed in) or `''` (when unauthenticated visitor),
    - Or verified user creating an order on their own merchant workspace (`isEmailVerified() && incoming().merchantId == request.auth.uid`).
  - `update`: Valid `isValidOrderDoc(incoming())`, immutable `merchantId`, `avatarId`, `sequenceNumber`, `orderCode`, `createdAt`, `updatedAt == request.time`, restricted to owning Merchant or Admin. Action-based:
    - Merchant can move `kanbanStatus` / update `notes` / `paymentDetails` / `deliveryDate` / `deliveryWindow` / `deliveryEstimate` while order is NOT in terminal state (`completed` or `cancelled`).
    - Admin override can correct any non-immutable field including terminal states.
  - `delete`: Owning Merchant or Admin.

## 3. Red Team Audit ("Dirty Dozen" Payloads — Must Return PERMISSION_DENIED)
1. Customer sets `role: 'admin'` on `/users/{uid}` update -> Denied (Action 1/2/3 enforce `incoming().role == existing().role`).
2. Consumer tries to `list` all `/orders` without filtering by `customerId == uid` or `merchantId == uid` -> Denied (`allow list` enforces `resource.data.merchantId == uid || resource.data.customerId == uid || isAdmin()`).
3. Consumer tries to `get` another customer's order (PII leak of address/phone) -> Denied (`allow get` checks `merchantId`, `customerId`, or `isAdmin()`).
4. Consumer tries to `update` `kanbanStatus` to `'completed'` on an order they placed -> Denied (only `merchantId == uid` or `isAdmin()` may update `/orders`).
5. Merchant tries to create an order with `kanbanStatus: 'completed'` (state shortcutting) -> Denied (`incoming().kanbanStatus == 'new'` on create).
6. Merchant tries to alter an already `'completed'` order -> Denied (terminal state lock; only `isAdmin()` override allowed).
7. Attacker sends shadow field `isPaid: true` on `/orders/{id}` create/update -> Denied (`hasOnly(...)` rejects unknown keys).
8. Attacker injects 2KB string into `deliveryAddress` or `orderId` -> Denied (`isValidId` and `.size() <= 260`).
9. Attacker sends empty `items: []` or 100 items on `/orders/{id}` -> Denied (`items.size() >= 1 && items.size() <= 30 && items[0] is map`).
10. Attacker spoofs `customerId` to another user's UID while logged in -> Denied (`incoming().customerId == request.auth.uid`).
11. Unverified email pretends to be `corretorpersano@gmail.com` -> Denied (`isBootstrapAdmin()` requires `email_verified == true`).
12. Attacker backdates `createdAt` or `updatedAt` -> Denied (`== request.time` temporal integrity).
