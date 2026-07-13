import axios from 'axios';
import logger from '../utils/logger.js';

const AUTH_URL  = process.env.AZAMPAY_DISB_AUTH_URL;
const BASE_URL  = process.env.AZAMPAY_DISB_BASE_URL;
const APP_NAME  = process.env.AZAMPAY_DISB_APP_NAME;
const CLIENT_ID = process.env.AZAMPAY_DISB_CLIENT_ID;
const CLIENT_SECRET = process.env.AZAMPAY_DISB_CLIENT_SECRET;
const API_KEY   = process.env.AZAMPAY_DISB_API_KEY;

// In-memory token cache
let cachedToken  = null;
let tokenExpiry  = null;

const disbClient = axios.create({
  baseURL: BASE_URL,
  timeout: 30_000,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
});

export const generateToken = async () => {
  if (cachedToken && tokenExpiry && new Date() < new Date(tokenExpiry)) {
    return cachedToken;
  }

  logger.info('Refreshing provider disbursement token');
  try {
    const res = await axios.post(AUTH_URL, {
      appName:      APP_NAME,
      clientId:     CLIENT_ID,
      clientSecret: CLIENT_SECRET,
    }, { timeout: 15_000 });

    if (!res.data?.success || !res.data?.data?.accessToken) {
      throw new Error('Payment gateway authentication failed. Please try again later.');
    }

    cachedToken = res.data.data.accessToken;
    tokenExpiry = res.data.data.expire;
    logger.info('Provider disbursement token refreshed', { expire: tokenExpiry });
    return cachedToken;
  } catch (err) {
    const rd = err.response?.data;
    const detail = (typeof rd === 'string' ? rd : null) || rd?.message || rd?.msg || rd?.error || rd?.description || err.message;
    logger.error('Payment gateway auth error', { httpStatus: err.response?.status, responseData: rd });
    throw new Error('Payment gateway authentication failed. Please try again later.');
  }
};

const authHeaders = async () => {
  const token = await generateToken();
  return {
    Authorization: `Bearer ${token}`,
    'X-API-KEY':   API_KEY,
    'Content-Type': 'application/json',
  };
};

/**
 * Resolve recipient name and provider before paying.
 * Returns: { accountName, provider, accountNumber }
 */
export const nameLookup = async (accountNumber) => {
  const headers = await authHeaders();
  logger.info('Provider NameLookup', { accountNumber });

  const res = await disbClient.post('/api/v1/azampay/rw/NameLookup', { accountNumber }, { headers });
  const d = res.data;

  if (!d?.success) {
    throw new Error(d?.message || 'Recipient lookup failed');
  }

  return {
    accountName:   d.accountName,
    provider:      d.provider,
    accountNumber: d.accountNumber,
    message:       d.message,
  };
};

/**
 * Read your provider disbursement sub-account balance.
 * Returns balance as a float.
 */
export const checkBalance = async () => {
  const headers = await authHeaders();
  logger.info('Provider CheckBalance');

  const res = await disbClient.get('/api/v1/azampay/rw/CheckBalance', { headers });
  const d = res.data;

  if (!d?.success) {
    throw new Error(d?.message || 'Balance check failed');
  }

  return {
    balance: parseFloat(d.data),
    message: d.message,
    raw:     d.data,
  };
};

/**
 * Initiate a disbursement.
 * @param {object} params
 * @param {string} params.bankName           Provider code (MTN, AIRTEL, BK, …)
 * @param {string} params.accountNumber      MSISDN or bank account number
 * @param {string} params.fullName           From NameLookup
 * @param {number} params.amount             RWF, 500–10,000,000
 * @param {string} params.externalReferenceId ≤30 chars, unique per merchant
 * @param {string} [params.remarks]          Optional note
 * @returns {{ pgReferenceId, status, message }}
 */
export const disburse = async ({ bankName, accountNumber, fullName, amount, externalReferenceId, remarks = '' }) => {
  const headers = await authHeaders();

  const payload = {
    destination: { bankName, accountNumber, fullName },
    transferDetails: {
      type:        'disbursement',
      amount:      Number(amount),
      dateInEpoch: Math.floor(Date.now() / 1000),
    },
    externalReferenceId,
    remarks: remarks || `Disbursement to ${fullName}`,
  };

  logger.info('Provider disburse', { externalReferenceId, bankName, accountNumber, amount });

  const res = await disbClient.post('/api/v1/azampay/rw/disburse', payload, { headers });
  const d = res.data;

  logger.info('Provider disburse response', { externalReferenceId, data: d });

  if (!d?.success) {
    throw new Error(d?.message || 'Payout request failed');
  }

  return {
    pgReferenceId: d.pgReferenceId,
    status:        d.status || 'Pending',
    message:       d.message,
  };
};

/**
 * Poll disbursement status.
 * Pass either pgReferenceId or externalReferenceId (not both).
 * @returns {{ status, fspReferenceId, initiatorReferenceId, pgReferenceId, amount, message }}
 */
export const getTransactionStatus = async ({ pgReferenceId, externalReferenceId }) => {
  const headers = await authHeaders();

  const params = {};
  if (pgReferenceId)       params.pgReferenceId       = pgReferenceId;
  else if (externalReferenceId) params.externalReferenceId = externalReferenceId;
  else throw new Error('Provide pgReferenceId or externalReferenceId');

  logger.info('Provider TransactionStatus', params);

  const res = await disbClient.get('/api/v1/azampay/rw/TransactionStatus', { params, headers });
  const d = res.data;

  logger.info('Provider TransactionStatus response', { params, data: d });

  return {
    status:               (d.status || '').toLowerCase(),
    fspReferenceId:       d.fspReferenceId  || null,
    initiatorReferenceId: d.initiatorReferenceId || null,
    pgReferenceId:        d.pgReferenceId   || null,
    amount:               d.amount          || null,
    message:              d.message         || null,
    operator:             d.operator        || null,
  };
};
