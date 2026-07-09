# MoMo Collection API — Integration Guide

This document describes how to integrate with the **newMomo Collection Service** to request mobile money (MTN / Airtel) payments from your customers, track their status, and receive results via webhook.

## Base URLs

| Environment | Collection Service | Identity Service (login) |
|---|---|---|
| Production | `https://api.ddin.rw/newmomo` | provided separately by DDIN support |
| Local / Sandbox | `http://localhost:4013` | `http://localhost:9004` |

Interactive Swagger docs are also available at `{collectionServiceBaseUrl}/docs`.

---

## 1. Authentication

All endpoints (except the inbound AzamPay callback) require a **Bearer JWT** in the `Authorization` header. Tokens are issued by the **identity-service** login endpoint — not by the collection service itself.

### Login

```
POST /api/agency/auth/login
```

**Request body**

```json
{
  "username": "your-username",
  "password": "your-password"
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `username` | string | yes | |
| `password` | string | yes | minimum 6 characters |

**Response — `200 OK`**

```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "id": "12345",
    "name": "Agent One",
    "email": "agent@example.com",
    "category": "AGENT",
    "phoneNumber": "250788123456",
    "accessToken": "<JWT>",
    "refreshToken": "<refresh token>"
  }
}
```

- `accessToken` — JWT, valid for **24 hours**. Send it as `Authorization: Bearer <accessToken>` on every subsequent request.
- `refreshToken` — valid for 7 days. Use it against `POST /api/agency/auth/refresh-token` to obtain a new `accessToken` without re-authenticating with a password.

**Errors**: `400` invalid request body, `400`/`401` invalid credentials, `500` server error.

---

## 2. Initiate a Collection

Requests a payment from a customer's mobile money account. The transaction is created as `pending` while the customer approves the request on their phone.

```
POST /api/collection/initiate
Authorization: Bearer <accessToken>
```

**Request body**

```json
{
  "provider": "mtn",
  "customerAccountNumber": "250788123456",
  "customerName": "John Doe",
  "amount": 5000,
  "currencyCode": "RWF",
  "referenceId": "REF-20260617-001",
  "callbackUrl": "https://your-app.com/hooks/momo",
  "additionalProperties": { "orderId": "ORD-9876" }
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `provider` | string | yes | `mtn` or `airtel` |
| `customerAccountNumber` | string | yes | customer's mobile money phone number |
| `customerName` | string | yes | |
| `amount` | number | yes | must be greater than 0 |
| `currencyCode` | string | no | defaults to `RWF` |
| `referenceId` | string | yes | your own unique reference — must not be reused |
| `callbackUrl` | string | no | URL we POST the final status to (see §3.2) |
| `additionalProperties` | object | no | any extra key/value pairs to attach to the transaction |

**Response — `202 Accepted`**

```json
{
  "success": true,
  "message": "Money collection initiated successfully",
  "data": {
    "referenceId": "REF-20260617-001",
    "operationReferenceId": "AZM-OP-20260617-ABC123",
    "status": "pending",
    "transactionMessage": "Request submitted successfully"
  }
}
```

**Errors**

| Status | Cause |
|---|---|
| `400` | missing required fields, invalid amount, or `referenceId` already used |
| `401` | missing/invalid JWT |
| `429` | rate limit exceeded — max **10 requests per agent + phone number per 5 minutes** |
| `500` | internal/provider error |

---

## 3. Receiving the Result

There are three ways to find out how a collection resolved. Use whichever fits your integration — webhook is recommended for production.

### 3.1 Poll the transaction

```
GET /api/collection/{referenceId}
Authorization: Bearer <accessToken>
```

**Response — `200 OK`**

```json
{
  "success": true,
  "data": {
    "id": 1,
    "referenceId": "REF-20260617-001",
    "operationReferenceId": "AZM-OP-20260617-ABC123",
    "provider": "mtn",
    "customerAccountNumber": "250788123456",
    "customerName": "John Doe",
    "currencyCode": "RWF",
    "amount": 5000,
    "status": "pending",
    "message": "Transaction is pending",
    "agentId": "12345",
    "transactionId": "CYC-TXN-9876",
    "callbackUrl": "https://your-app.com/hooks/momo",
    "additionalProperties": { "orderId": "ORD-9876" },
    "createdAt": "2026-06-17T10:25:00.000Z",
    "updatedAt": "2026-06-17T10:25:00.000Z"
  }
}
```

`status` is one of `pending`, `success`, `failed`. `404` if the `referenceId` does not exist.

To force an immediate re-check against the provider's notification table instead of waiting for the periodic background job, call:

```
POST /api/collection/{referenceId}/check-status
Authorization: Bearer <accessToken>
```

This resolves the transaction right away if AzamPay's callback has already arrived but hasn't been processed yet; otherwise it returns the current (`pending`) status.

### 3.2 Outbound webhook (recommended)

If you supplied `callbackUrl` when initiating the collection (or registered one via §5), we `POST` the final result to it as soon as the transaction reaches `success` or `failed`.

**Headers sent to your endpoint**

```
Content-Type: application/json
X-Moola-Event: collection.success | collection.failed
X-Moola-Timestamp: 2026-06-17T10:30:00.000Z
X-Moola-Signature: HMAC-SHA256(body, your_signing_secret) in hex
```

**Body**

```json
{
  "event": "collection.success",
  "timestamp": "2026-06-17T10:30:00.000Z",
  "data": {
    "referenceId": "REF-20260617-001",
    "operationReferenceId": "AZM-OP-20260617-ABC123",
    "provider": "mtn",
    "customerAccountNumber": "250788123456",
    "customerName": "John Doe",
    "currencyCode": "RWF",
    "amount": 5000,
    "status": "success",
    "message": "Transaction completed successfully",
    "agentId": "12345",
    "transactionId": "CYC-TXN-9876",
    "callbackUrl": "https://your-app.com/hooks/momo",
    "createdAt": "2026-06-17T10:25:00.000Z",
    "updatedAt": "2026-06-17T10:30:00.000Z"
  }
}
```

**Verify authenticity** by computing `HMAC-SHA256(rawBody, signing_secret)` and comparing it (constant-time) to `X-Moola-Signature`. The signing secret is returned when you register a subscription (§5) — store it securely, it is shown only once.

> Note: the inbound endpoint that *we* expose for the payment provider (AzamPay) is `POST /api/collection/notification/callback`. You do not call this — it's documented here only so it's clear it requires no authentication and is not part of your integration surface.

### 3.3 Real-time stream (SSE)

For a UI that needs to react the instant a payment resolves, without polling:

```
GET /api/collection/{referenceId}/status-stream?token=<accessToken>
```

The JWT must be passed as a `?token=` query parameter — browsers' `EventSource` API cannot set custom headers.

```js
const es = new EventSource(
  `https://api.ddin.rw/newmomo/api/collection/${referenceId}/status-stream?token=${jwt}`
);
es.onmessage = (e) => {
  const { status, message } = JSON.parse(e.data);
  // status: 'pending' | 'success' | 'failed' | 'timeout'
};
```

Behavior: sends the current status immediately on connect; closes immediately if already resolved; sends a heartbeat every 20s; auto-closes after 3 minutes with a `timeout` event if nothing resolves.

---

## 4. List Collections

### 4.1 Your own transactions (agent-scoped)

```
GET /api/collection/agent/transactions
Authorization: Bearer <accessToken>
```

Returns only the transactions belonging to the authenticated agent (derived from the JWT).

### 4.2 All transactions (admin)

```
GET /api/collection
```

Returns transactions across all agents. This endpoint is not JWT-protected at the application layer — it is intended for internal/admin use behind network-level access control, so do not expose it to end clients.

**Query parameters (both endpoints)**

| Param | Type | Notes |
|---|---|---|
| `status` | string | `pending`, `success`, or `failed` |
| `provider` | string | `mtn` or `airtel` |
| `agentId` | string | admin endpoint only — filter by a specific agent |
| `startDate` / `endDate` | string (ISO 8601) | filter by `createdAt` range |
| `limit` | integer | default `100`, max `500` |
| `offset` | integer | default `0` |

**Response — `200 OK`**

```json
{
  "success": true,
  "count": 5,
  "data": [ /* array of transaction objects, same shape as §3.1 */ ],
  "pagination": { "limit": 100, "offset": 0 }
}
```

---

## 5. Webhook Subscription Management (optional)

Instead of passing `callbackUrl` on every `initiate` call, you can register it once.

**Register**

```
POST /api/webhooks/subscriptions
Authorization: Bearer <accessToken>
```

```json
{
  "clientId": "client-acme-123",
  "clientName": "Acme Finance App",
  "callbackUrl": "https://acme.com/hooks/moola",
  "events": "collection.success,collection.failed"
}
```

**Response — `201 Created`**

```json
{
  "success": true,
  "message": "Webhook subscription registered successfully",
  "data": {
    "clientId": "client-acme-123",
    "callbackUrl": "https://acme.com/hooks/moola",
    "events": "collection.success,collection.failed",
    "secret": "a3f8b2c1d4e5f6...",
    "note": "Store this secret securely. Use it to verify the X-Moola-Signature header on incoming webhooks."
  }
}
```

**Other endpoints**

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/webhooks/subscriptions?clientId=` | list subscriptions |
| `DELETE` | `/api/webhooks/subscriptions/{clientId}` | deactivate a subscription |
| `GET` | `/api/webhooks/delivery-logs?referenceId=` | view delivery attempt history (HTTP status, retry count) for a transaction |

---

## Status Lifecycle

```
initiate → pending → success
                   → failed
```

A transaction never moves backward once `success` or `failed` is set; duplicate callbacks for an already-resolved `referenceId` are ignored.

## Reference: Error Response Shape

```json
{
  "success": false,
  "message": "Human-readable error description",
  "error": "Optional detailed error message"
}
```
