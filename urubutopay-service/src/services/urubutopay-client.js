import axios from 'axios';
import logger from '../utils/logger.js';
import dotenv from 'dotenv';
dotenv.config();

const BASE = process.env.URUBUTOPAY_BASE_URL ;
const API_KEY = process.env.URUBUTOPAY_API_KEY;
const CYCLOS_URL = process.env.CYCLOS_URL || '';

const defaultHeaders = (useApiKey = true) => {
  const headers = { 'Content-Type': 'application/json' };
  if (useApiKey && API_KEY) headers['Authorization'] = `upg:${API_KEY}`;
  return headers;
};

// For webhook authentication UrubutoPay expects a token from merchant.
// Use Cyclos member info (same approach as identity-service) to validate credentials.
export const authenticate = async (username, password) => {
  if (!CYCLOS_URL) {
    throw new Error('CYCLOS_URL not configured');
  }
  const token = Buffer.from(`${username}:${password}`).toString('base64');
  const url = `${CYCLOS_URL}/rest/members/me`;
  // Use GET with Basic-style Authorization header (Cyclos supports Basic auth)
  return axios.get(url, {
    headers: {
      'Authorization': `Basic ${token}`,
      'Content-Type': 'application/json'
    }
  });
};

export const payerVerify = async (token, payload) => {
  const url = `${BASE}/payer/verify`;
  return axios.post(url, payload, { headers: { Authorization: token, 'Content-Type': 'application/json' } });
};

export const initiatePayment = async (payload) => {
  const url = `${BASE}/api/v2/payment/initiate`;
  return axios.post(url, payload, { headers: defaultHeaders(true) });
};

export const transactionStatus = async (payload) => {
  const url = `${BASE}/api/v2/payment/transaction/status`;
  return axios.post(url, payload, { headers: defaultHeaders(true) });
};

export const validateAccountHolder = async (payload) => {
  const url = `${BASE}/api/v2/payment/account-holder/validate`;
  return axios.post(url, payload, { headers: defaultHeaders(true) });
};

export const accountHolderDetail = async (payload) => {
  const url = `${BASE}/api/v2/payment/account-holder/detail`;
  return axios.post(url, payload, { headers: defaultHeaders(true) });
};

export default {
  authenticate,
  payerVerify,
  initiatePayment,
  transactionStatus,
  validateAccountHolder,
  accountHolderDetail
};
