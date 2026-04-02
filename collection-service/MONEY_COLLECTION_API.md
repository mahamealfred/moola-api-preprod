# Money Collection Service - Azampay Integration

This service handles money collection from customers via Azampay payment gateway integration.

## Authentication

All endpoints require JWT Bearer token authentication. The token should be included in the Authorization header:

```
Authorization: Bearer <your-jwt-token>
```

The `agentId` is automatically extracted from the JWT token, so you don't need to include it in the request body.

### JWT Token Payload

Your JWT token should contain:
```json
{
  "id": "agent_id_here",
  "name": "Agent Name",
  "username": "agent_username",
  "agentCategory": "category",
  "userAuth": "auth_string"
}
```

## Features

- **Automated Authentication**: Automatically generates and caches Azampay bearer tokens
- **Money Collection**: Initiates money collection from customer mobile money accounts
- **Transaction Tracking**: Stores all transactions in the database with full audit trail
- **Multi-Provider Support**: Supports MTN, Airtel, and other mobile money providers
- **Agent Tracking**: Links transactions to specific agents

## Database Schema

The service uses the `money_collection` table to store all transaction data:

```sql
CREATE TABLE `money_collection` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `referenceId` VARCHAR(255) NOT NULL,
  `operationReferenceId` VARCHAR(255) DEFAULT NULL,
  `provider` VARCHAR(50) NOT NULL,
  `customerAccountNumber` VARCHAR(50) NOT NULL,
  `customerName` VARCHAR(255) NOT NULL,
  `currencyCode` VARCHAR(10) NOT NULL DEFAULT 'RWF',
  `amount` DECIMAL(10,2) NOT NULL,
  `status` VARCHAR(50) NOT NULL,
  `message` TEXT DEFAULT NULL,
  `agentId` VARCHAR(100) DEFAULT NULL,
  `requestPayload` LONGTEXT DEFAULT NULL,
  `responsePayload` LONGTEXT DEFAULT NULL,
  `additionalProperties` LONGTEXT DEFAULT NULL,
  `createdAt` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_money_collection_referenceId` (`referenceId`)
);
```

## API Endpoints

### 1. Initiate Money Collection

**Endpoint:** `POST /api/money-collection/initiate`

**Description:** Initiates a money collection request from a customer's mobile money account.

**Authentication:** Required - JWT Bearer token

**Headers:**
```
Authorization: Bearer <your-jwt-token>
Content-Type: application/json
```

**Request Body:**
```json
{
  "provider": "mtn",
  "customerAccountNumber": "250789595309",
  "customerName": "Alfred Mahame",
  "currencyCode": "RWF",
  "amount": "400.00",
  "additionalProperties": {
    "description": "Payment for services"
  }
}
```

**Required Fields:**
- `provider` (string): Payment provider (e.g., "mtn", "airtel")
- `customerAccountNumber` (string): Customer's phone number
- `customerName` (string): Customer's name
- `amount` (string/number): Collection amount

**Optional Fields:**
- `currencyCode` (string): Currency code (default: "RWF")
- `additionalProperties` (object): Any additional data

**Note:** `agentId` is automatically extracted from the JWT token and does NOT need to be included in the request body.

**Success Response (201):**
```json
{
  "success": true,
  "message": "Money collection initiated successfully",
  "data": {
    "referenceId": "742a0139-78d8-4136-aad9-6d7c37387554",
    "operationReferenceId": "5ff6769a-4544-4bfa-8cf8-a4f6b0e0e8b4",
    "status": "pending",
    "transactionMessage": "Transaction initiated successfully",
    "response": {
      "success": true,
      "msg": "Transaction initiated successfully",
      "data": {
        "properties": {
          "ReferenceID": "5ff6769a-4544-4bfa-8cf8-a4f6b0e0e8b4"
        }
      }
    }
  }
}
```

**Error Response (400/500):**
```json
{
  "success": false,
  "message": "Invalid request. Required fields: provider, merchantAccountNumber, merchantName, amount",
  "errors": {
    "provider": "Required",
    "amount": "Required"
  }
}
```

### 2. Get Transaction by Reference ID

**Endpoint:** `GET /api/money-collection/:referenceId`

**Description:** Retrieves a specific money collection transaction by its reference ID.

**Authentication:** Required - JWT Bearer token

**Headers:**
```
Authorization: Bearer <your-jwt-token>
```

**Success Response (200):**
```json
{
  "success": true,
  "data": {
    "id": 1,
    "referenceId": "742a0139-78d8-4136-aad9-6d7c37387554",
    "operationReferenceId": "5ff6769a-4544-4bfa-8cf8-a4f6b0e0e8b4",
    "provider": "mtn",
    "customerAccountNumber": "250789595309",
    "customerName": "Alfred Mahame",
    "currencyCode": "RWF",
    "amount": "400.00",
    "status": "initiated",
    "message": "Transaction initiated successfully",
    "agentId": "agent123",
    "requestPayload": { /* Original request */ },
    "responsePayload": { /* Azampay response */ },
    "additionalProperties": {},
    "createdAt": "2026-02-03T10:30:00Z",
    "updatedAt": "2026-02-03T10:30:00Z"
  }
}

**Authentication:** Required - JWT Bearer token

**Headers:**
```
Authorization: Bearer <your-jwt-token>
```
```

### 3. Get All Transactions

**Endpoint:** `GET /api/money-collection`

**Description:** Retrieves all money collection transactions with optional filtering.

**Query Parameters:**
- `status` (string): Filter by status (e.g., "initiated", "completed", "failed")
- `provider` (string): Filter by provider (e.g., "mtn", "airtel")
- `agentId` (string): Filter by agent ID
- `startDate` (string): Filter by start date (ISO format)
- `endDate` (string): Filter by end date (ISO format)
- `limit` (number): Number of records to return (default: 100)
- `offset` (number): Pagination offset (default: 0)

**Example:** `GET /api/money-collection?status=initiated&provider=mtn&limit=50`

**Success Response (200):**
```json
{
  "success": true,
  "count": 2,
  "data": [
    {
      "id": 1,
      "referenceId": "742a0139-78d8-4136-aad9-6d7c37387554",
      "status": "initiated",
      "amount": "400.00"
      // ... other fields
    }
  ],
  "filters": {
    "status": "initiated",
    "provider": "mtn"
  },
  "pagination": {
    "limit": 50,
    "offset": 0
  }
}

**Authentication:** Required - JWT Bearer token

**Headers:**
```
Authorization: Bearer <your-jwt-token>
Content-Type: application/json
```
```

### 4. Update Transaction Status

**Endpoint:** `PATCH /api/money-collection/:referenceId/status`

**Description:** Updates the status of a money collection transaction.

**Request Body:**
```json
{
  "status": "completed",
  "message": "Payment received successfully"
}
```

**Success Response (200):**
```json
{
  "success": true,
  "message": "Status updated successfully"
}
```

## Environment Variables

Add the following to your `.env` file:

```env
# Azampay API URLs
AZAMPAY_AUTH_URL=https://authenticator-test-rw.azampay.co.tz/AppRegistration/GenerateToken
AZAMPAY_CHECKOUT_URL=https://checkout-test-rw.azampay.co.tz/api/v1/checkout

# Azampay Credentials
AZAMPAY_APP_NAME=DDIN
AZAMPAY_CLIENT_ID=your_client_id_here
AZAMPAY_CLIENT_SECRET=your_client_secret_here
```

## How It Works

1. **Authentication Flow:**
   - When a collection is initiated, the service first checks if it has a valid cached token
   - If no valid token exists, it calls Azampay's authentication endpoint to generate a new token
   - The token and its expiry are cached in memory to avoid unnecessary authentication calls

2. **Collection Flow:**
   - The service generates a unique `referenceId` for the transaction
   - It calls Azampay's checkout endpoint with the bearer token
   - The transaction details (both request and response) are stored in the database
   - The Azampay `ReferenceID` is stored as `azampayReferenceId` for tracking

3. **Status Management:**
   - Initial status is set to "initiated" when the request is successful
   - Status is set to "failed" if the request fails
   - Status can be updated via the PATCH endpoint as the transaction progresses

## Transaction Statuses

- `pending` - Transaction has been sent to Azampay and is awaiting customer approval/completion
- `success` - Customer has successfully completed the payment
- `failed` - Transaction failed or was rejected

## Error Handling

The service includes comprehensive error handling:

- All errors are logged with full context
- Failed transactions are stored in the database with error details
- Authentication errors are caught and returned with meaningful messages
- Database errors are handled gracefully

## Testing

### Example cURL Request

```bash
curl -X POST http://localhost:4009/api/money-collection/initiate \
  -H "Content-Type: application/json" \
  -d '{
    "provider": "mtn",
    "merchantAccountNumber": "250789595309",
    "merchantName": "John Doe",
    "amount": "1000.00",
    "agentId": "agent123"
  }'
```

## Production Considerations

1. **Security:**
   - Keep your `AZAMPAY_CLIENT_SECRET` secure
   - Use environment variables, never hardcode credentials
   - Consider adding authentication middleware to protect endpoints

2. **Token Management:**
   - Current implementation uses in-memory caching
   - For distributed systems, consider using Redis for token caching

3. **Monitoring:**
   - Monitor failed transactions
   - Set up alerts for authentication failures
   - Track transaction success rates

4. **URLs:**
   - Update URLs to production endpoints when going live:
     - Auth: `https://authenticator-rw.azampay.co.tz/AppRegistration/GenerateToken`
     - Checkout: `https://checkout-rw.azampay.co.tz/api/v1/checkout`

## Support

For issues or questions related to Azampay integration, contact Azampay support or refer to their documentation.
