# Callback Endpoint Authentication Guide

## Overview

The callback endpoint (`POST /api/datacollection/callback`) supports three authentication methods:

1. **HMAC Signature Verification** (Recommended for webhooks)
2. **Bearer Token** (OAuth-style)
3. **API Key** (Simple token)

## Environment Variables Required

Add these to your `.env` file:

```env
# Webhook secret for HMAC signature verification (recommended)
WEBHOOK_SECRET=your-webhook-secret-key-here

# Valid API Keys (comma-separated)
VALID_API_KEYS=key1,key2,key3

# Valid Bearer Tokens (comma-separated)
VALID_BEARER_TOKENS=token1,token2,token3
```

---

## Method 1: HMAC Signature Verification (Recommended)

**Best Practice for Webhooks** - Most secure method for validating webhook authenticity.

### How It Works

1. Generate an HMAC-SHA256 signature of your JSON payload using the shared secret
2. Include the signature in the `X-Signature` header
3. Server verifies the signature to ensure the request came from you

### Implementation Examples

#### Node.js
```javascript
const crypto = require('crypto');
const axios = require('axios');

const payload = {
  initiatorReferenceId: "REF123",
  fspReferenceId: "FSP456",
  pgReferenceId: "PG789",
  amount: "1000",
  status: "success",
  message: "Payment processed",
  operator: "Airtel"
};

const secret = process.env.WEBHOOK_SECRET;
const payloadString = JSON.stringify(payload);

// Generate HMAC-SHA256 signature
const signature = crypto
  .createHmac('sha256', secret)
  .update(payloadString)
  .digest('hex');

// Send request with signature
axios.post('https://api.example.com/api/datacollection/callback', payload, {
  headers: {
    'X-Signature': signature,
    'Content-Type': 'application/json'
  }
});
```

#### Python
```python
import json
import hmac
import hashlib
import requests

payload = {
    "initiatorReferenceId": "REF123",
    "fspReferenceId": "FSP456",
    "pgReferenceId": "PG789",
    "amount": "1000",
    "status": "success",
    "message": "Payment processed",
    "operator": "Airtel"
}

secret = os.getenv('WEBHOOK_SECRET')
payload_string = json.dumps(payload)

# Generate HMAC-SHA256 signature
signature = hmac.new(
    secret.encode(),
    payload_string.encode(),
    hashlib.sha256
).hexdigest()

# Send request with signature
headers = {
    'X-Signature': signature,
    'Content-Type': 'application/json'
}

response = requests.post(
    'https://api.example.com/api/datacollection/callback',
    json=payload,
    headers=headers
)
```

#### cURL
```bash
#!/bin/bash

SECRET="your-webhook-secret-key"
PAYLOAD='{"initiatorReferenceId":"REF123","fspReferenceId":"FSP456","pgReferenceId":"PG789","amount":"1000","status":"success","message":"Payment processed","operator":"Airtel"}'

# Generate HMAC-SHA256 signature
SIGNATURE=$(echo -n "$PAYLOAD" | openssl dgst -sha256 -hmac "$SECRET" -hex | cut -d' ' -f2)

# Send request
curl -X POST https://api.example.com/api/datacollection/callback \
  -H "X-Signature: $SIGNATURE" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD"
```

---

## Method 2: Bearer Token Authentication

**Standard OAuth-style** token authentication for API calls.

### Implementation Examples

#### Node.js
```javascript
const axios = require('axios');

const payload = {
  initiatorReferenceId: "REF123",
  fspReferenceId: "FSP456",
  pgReferenceId: "PG789",
  amount: "1000",
  status: "success",
  message: "Payment processed",
  operator: "Airtel"
};

const token = process.env.BEARER_TOKEN;

axios.post('https://api.example.com/api/datacollection/callback', payload, {
  headers: {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  }
});
```

#### Python
```python
import requests
import os

payload = {
    "initiatorReferenceId": "REF123",
    "fspReferenceId": "FSP456",
    "pgReferenceId": "PG789",
    "amount": "1000",
    "status": "success",
    "message": "Payment processed",
    "operator": "Airtel"
}

token = os.getenv('BEARER_TOKEN')
headers = {
    'Authorization': f'Bearer {token}',
    'Content-Type': 'application/json'
}

response = requests.post(
    'https://api.example.com/api/datacollection/callback',
    json=payload,
    headers=headers
)
```

#### cURL
```bash
TOKEN="your-bearer-token"
PAYLOAD='{"initiatorReferenceId":"REF123","fspReferenceId":"FSP456","pgReferenceId":"PG789","amount":"1000","status":"success","message":"Payment processed","operator":"Airtel"}'

curl -X POST https://api.example.com/api/datacollection/callback \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD"
```

---

## Method 3: API Key Authentication

**Simple token-based** authentication.

### Implementation Examples

#### Node.js
```javascript
const axios = require('axios');

const payload = {
  initiatorReferenceId: "REF123",
  fspReferenceId: "FSP456",
  pgReferenceId: "PG789",
  amount: "1000",
  status: "success",
  message: "Payment processed",
  operator: "Airtel"
};

const apiKey = process.env.API_KEY;

axios.post('https://api.example.com/api/datacollection/callback', payload, {
  headers: {
    'X-API-Key': apiKey,
    'Content-Type': 'application/json'
  }
});
```

#### Python
```python
import requests
import os

payload = {
    "initiatorReferenceId": "REF123",
    "fspReferenceId": "FSP456",
    "pgReferenceId": "PG789",
    "amount": "1000",
    "status": "success",
    "message": "Payment processed",
    "operator": "Airtel"
}

api_key = os.getenv('API_KEY')
headers = {
    'X-API-Key': api_key,
    'Content-Type': 'application/json'
}

response = requests.post(
    'https://api.example.com/api/datacollection/callback',
    json=payload,
    headers=headers
)
```

#### cURL
```bash
API_KEY="your-api-key"
PAYLOAD='{"initiatorReferenceId":"REF123","fspReferenceId":"FSP456","pgReferenceId":"PG789","amount":"1000","status":"success","message":"Payment processed","operator":"Airtel"}'

curl -X POST https://api.example.com/api/datacollection/callback \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD"
```

---

## Using Other Endpoints

The other endpoints (`GET /callbacks`, `GET /callback/:id`, `PUT /callback/:id/status`) require either:
- Bearer Token (recommended)
- API Key

They do NOT accept HMAC signatures.

### Get All Callbacks
```bash
curl -X GET https://api.example.com/api/datacollection/callbacks \
  -H "Authorization: Bearer your-token" \
  -H "Content-Type: application/json"
```

### Get Specific Callback
```bash
curl -X GET https://api.example.com/api/datacollection/callback/REF123 \
  -H "X-API-Key: your-api-key" \
  -H "Content-Type: application/json"
```

### Update Callback Status
```bash
curl -X PUT https://api.example.com/api/datacollection/callback/1/status \
  -H "Authorization: Bearer your-token" \
  -H "Content-Type: application/json" \
  -d '{"status":"processed"}'
```

---

## Testing with Postman

### HMAC Signature Test

1. **Create Pre-request Script:**
```javascript
const crypto = require('crypto');
const secret = pm.environment.get('webhook_secret');
const payload = pm.request.body.raw;

const signature = crypto
  .createHmac('sha256', secret)
  .update(payload)
  .digest('hex');

pm.request.headers.add({
  key: 'X-Signature',
  value: signature
});
```

2. **Set Headers:**
   - `Content-Type: application/json`
   - `X-Signature: {{signature}}` (generated by pre-request script)

### Bearer Token Test

1. **Set Headers:**
   - `Authorization: Bearer your-token-here`
   - `Content-Type: application/json`

### API Key Test

1. **Set Headers:**
   - `X-API-Key: your-api-key-here`
   - `Content-Type: application/json`

---

## Error Responses

### 401 Unauthorized - Missing Credentials
```json
{
  "success": false,
  "message": "Missing authentication. Provide one of: X-Signature, Authorization: Bearer, or X-API-Key header"
}
```

### 401 Unauthorized - Invalid Signature
```json
{
  "success": false,
  "message": "Invalid webhook signature"
}
```

### 401 Unauthorized - Invalid Token
```json
{
  "success": false,
  "message": "Invalid or expired bearer token"
}
```

### 401 Unauthorized - Invalid API Key
```json
{
  "success": false,
  "message": "Invalid API key"
}
```

---

## Security Best Practices

1. **Use HMAC Signatures** - Most secure for webhooks
2. **Store Secrets Securely** - Never commit secrets to version control
3. **Use Environment Variables** - Load secrets from `.env` or secrets management system
4. **Rotate Tokens Regularly** - Change API keys and bearer tokens periodically
5. **Use HTTPS Only** - Always use HTTPS in production
6. **Validate Signatures Constantly** - Don't skip signature verification in production
7. **Log Authentication Events** - Track failed authentication attempts for security monitoring

---

## Questions?

For more information or issues with authentication, please contact the API support team.
