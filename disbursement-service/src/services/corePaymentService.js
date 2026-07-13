import axios from 'axios';
import logger from '../utils/logger.js';

const CYCLOS_URL = process.env.CYCLOS_URL;
const USERNAME   = process.env.CYCLOS_USERNAME;
const PASSWORD   = process.env.CYCLOS_PASSWORD;

/**
 * Debit an agent's account in Cyclos after a successful provider disbursement.
 *
 * POST /rest/payments/confirmMemberPayment
 * Body: { toMemberId, amount, transferTypeId, currencySymbol, description }
 */
export const debitAgentAccount = async ({ toMemberId, amount, transferTypeId, currencySymbol = 'Rwf', description }) => {
  if (!CYCLOS_URL || !USERNAME || !PASSWORD) {
    throw new Error('Cyclos credentials not configured (CYCLOS_URL, CYCLOS_USERNAME, CYCLOS_PASSWORD)');
  }

  const url  = `${CYCLOS_URL}/rest/payments/confirmMemberPayment`;
  const body = {
    toMemberId:     String(toMemberId),
    amount:         String(amount),
    transferTypeId: String(transferTypeId || 185),
    currencySymbol: currencySymbol,
    description:    description || 'Disbursement payout',
  };

  logger.info('Cyclos confirmMemberPayment', { url, toMemberId, amount, transferTypeId });

  const res = await axios.post(url, body, {
    auth:    { username: USERNAME, password: PASSWORD },
    timeout: 30_000,
    headers: { 'Content-Type': 'application/json' },
  });

  logger.info('Cyclos confirmMemberPayment response', { status: res.status, data: res.data });

  return { success: true, data: res.data };
};
