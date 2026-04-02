import logger from '../utils/logger.js';
import * as client from '../services/urubutopay-client.js';
import { createResponse, createErrorResponse } from '@moola/shared';
import jwt from 'jsonwebtoken';
import Payer from '../models/Payer.js';
import PaymentNotification from '../models/PaymentNotification.js';

const fmt = (d = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

export const authenticate = async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      const resp = createErrorResponse('validation.missing_credentials', req.language || 'en', 400);
      return res.status(400).json({ timestamp: fmt(), status: 400, message: resp.message });
    }

    const resp = await client.authenticate(username, password);

    // On successful Cyclos auth, generate a JWT valid for 24 hours
    const userAuth = Buffer.from(`${username}:${password}`).toString('base64');
    const payload = {
      userAuth,
      username,
      id: resp.data?.id || null,
      name: resp.data?.name || null
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '24h' });

    return res.status(200).json({
      timestamp: fmt(),
      message: 'Successful',
      status: 200,
      data: { token: `Bearer ${token}` }
    });
  } catch (err) {
    logger.error('UrubutoPay authenticate error', { error: err?.message, body: req.body });
    // Normalize upstream error shapes. Some providers return an object in `data.message`.
    const upstreamStatus = err.response?.status || 500;
    const upstreamMessage = err.response?.data?.message || err.response?.data;

    let message;
    let outStatus = upstreamStatus;

    if (upstreamMessage && typeof upstreamMessage === 'object') {
      const { errorCode, errorDetails, errorMessage } = upstreamMessage;
      if (errorCode === 'INVALID_CREDENTIALS' || /invalid credential/i.test(errorDetails || errorMessage || '')) {
        message = 'Invalid credentials';
        outStatus = 401;
      } else {
        message = errorDetails || errorMessage || JSON.stringify(upstreamMessage);
      }
    } else {
      // upstreamMessage may be a string or absent
      if (upstreamStatus === 401) message = 'Invalid credentials';
      else message = upstreamMessage || err.message || 'Authentication failed';
    }

    return res.status(outStatus).json({ timestamp: fmt(), message, status: outStatus });
  }
};

export const payerVerify = async (req, res) => {
  try {
    // `validateBearer` middleware ensures token is present and valid and sets `req.user`
    const { merchant_code, payer_code } = req.body || {};
    if (!merchant_code || !payer_code) {
      return res.status(400).json({ timestamp: fmt(), status: 400, message: 'merchant_code and payer_code are required' });
    }

    // Lookup payer in local DB
    const payer = await Payer.findOne({ where: { merchant_code, payer_code } });
    if (!payer) {
      return res.status(404).json({ timestamp: fmt(), status: 404, message: 'no data found for the given payer code' });
    }

    // Build response data object matching UrubutoPay expectations
    // normalize services to the expected array of service objects
    const services = (payer.services && Array.isArray(payer.services)) ? payer.services.map(s => ({
      name: s.name || s.service_name || null,
      service_code: s.service_code || s.serviceCode || null,
      bank_name: s.bank_name || s.bankName || null,
      account_number: s.account_number || s.accountNumber || null,
      service_id: s.service_id || s.serviceId || null,
      amount: s.amount != null ? Number(s.amount) : null,
      is_recurring_enabled: Boolean(s.is_recurring_enabled || s.isRecurringEnabled || false)
    })) : [];

    const data = {
      merchant_name: payer.merchant_name || null,
      merchant_short_name: payer.merchant_short_name || null,
      merchant_code: payer.merchant_code,
      merchant_short_code: payer.merchant_short_code || null,
      payer_code: payer.payer_code,
      payer_names: payer.payer_names || null,
      currency: payer.currency || 'RWF',
      payer_must_pay_total_amount: payer.payer_must_pay_total_amount || 'NO',
      comment: payer.comment || null,
      payer_to_be_charged: payer.payer_to_be_charged || 'NO',
      accept_card_payment: payer.accept_card_payment || 'NO',
      need_term_and_year: payer.need_term_and_year || 'NO',
      number_of_term: payer.number_of_term || 0,
      term_label_name: payer.term_label_name || null,
      commission_rate: Number(payer.commission_rate) || 0,
      card_commission_rate: Number(payer.card_commission_rate) || 0,
      services,
      card_currency: payer.card_currency || 'RWF',
      wallet_bank_settlement: payer.wallet_bank_settlement || null,
      amount: payer.amount || null
    };

    return res.status(200).json({ timestamp: fmt(), status: 200, message: 'validated successfully', data });
  } catch (err) {
    logger.error('UrubutoPay payerVerify error', { error: err?.message, body: req.body });
    const status = err.response?.status || 500;
    return res.status(status).json(createErrorResponse('urubutopay.payer_verify_failed', req.language || 'en', status, { error: err.response?.data || err.message }));
  }
};

export const initiatePayment = async (req, res) => {
  try {
    const payload = req.body || {};
    const resp = await client.initiatePayment(payload);

    return res.status(resp.status || 200).json({ timestamp: fmt(), status: resp.status || 200, message: resp.data?.message || 'Successful', data: resp.data });
  } catch (err) {
    logger.error('UrubutoPay initiatePayment error', { error: err?.message, body: req.body });
    const status = err.response?.status || 500;
    const message = err.response?.data?.message || err.response?.data || err.message || 'internal server error';
    return res.status(status).json({ timestamp: fmt(), status, message });
  }
};

export const transactionStatus = async (req, res) => {
  try {
    const payload = req.body || {};
    const resp = await client.transactionStatus(payload);
    return res.status(resp.status || 200).json({ timestamp: fmt(), status: resp.status || 200, message: resp.data?.message || 'Successful', data: resp.data });
  } catch (err) {
    logger.error('UrubutoPay transactionStatus error', { error: err?.message, body: req.body });
    const status = err.response?.status || 500;
    const message = err.response?.data?.message || err.response?.data || err.message || 'internal server error';
    return res.status(status).json({ timestamp: fmt(), status, message });
  }
};

export const validateAccountHolder = async (req, res) => {
  try {
    const payload = req.body || {};
    const resp = await client.validateAccountHolder(payload);
    return res.status(resp.status || 200).json({ timestamp: fmt(), status: resp.status || 200, message: resp.data?.message || 'Successful', data: resp.data });
  } catch (err) {
    logger.error('UrubutoPay validateAccountHolder error', { error: err?.message, body: req.body });
    const status = err.response?.status || 500;
    const message = err.response?.data?.message || err.response?.data || err.message || 'internal server error';
    return res.status(status).json({ timestamp: fmt(), status, message });
  }
};

export const accountHolderDetail = async (req, res) => {
  try {
    const payload = req.body || {};
    const resp = await client.accountHolderDetail(payload);
    return res.status(resp.status || 200).json({ timestamp: fmt(), status: resp.status || 200, message: resp.data?.message || 'Successful', data: resp.data });
  } catch (err) {
    logger.error('UrubutoPay accountHolderDetail error', { error: err?.message, body: req.body });
    const status = err.response?.status || 500;
    const message = err.response?.data?.message || err.response?.data || err.message || 'internal server error';
    return res.status(status).json({ timestamp: fmt(), status, message });
  }
};

// Webhook callback receiver (UrubutoPay callbacks)
export const webhookCallback = async (req, res) => {
  try {
    // Raw body captured in server.js as req.rawBody
    const payload = req.body || {};
    logger.info('Received UrubutoPay callback', { payload });

    // TODO: implement validation, signature check, and processing logic

    // Acknowledge receipt
    return res.status(200).json({ success: true, message: 'Callback received' });
  } catch (err) {
    logger.error('Error handling UrubutoPay webhook', { error: err?.message });
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

export const paymentNotification = async (req, res) => {
  try {
    const payload = req.body || {};
    logger.info('UrubutoPay payment notification received', { payload });
    // ensure internal id exists
    const internalId = payload.internal_transaction_id || payload.internalTransactionId || `int_${Date.now()}_${Math.floor(Math.random()*100000)}`;

    // persist notification for auditing/processing (map many possible fields)
    const record = await PaymentNotification.create({
      status: payload.status != null ? Number(payload.status) : null,
      transaction_status: payload.transaction_status || payload.transactionStatus || null,
      merchant_code: payload.merchant_code || payload.merchant || null,
      payer_code: payload.payer_code || payload.payer || null,
      payment_channel: payload.payment_channel || payload.channel || null,
      payment_channel_name: payload.payment_channel_name || payload.channel_name || null,
      amount: payload.amount || null,
      currency: payload.currency || 'RWF',
      payment_date_time: payload.payment_date_time ? new Date(payload.payment_date_time) : (payload.payment_date ? new Date(payload.payment_date) : null),
      callback_type: payload.callback_type || payload.type || null,
      metadata: payload.metadata || null,
      payment_purpose: payload.payment_purpose || null,
      payment_purpose_code: payload.payment_purpose_code || null,
      bank_name: payload.bank_name || null,
      bank_account: payload.bank_account || null,
      observation: payload.observation || null,
      term: payload.term || null,
      academic_year: payload.academic_year || null,
      initial_slip_number: payload.initial_slip_number || null,
      slip_number: payload.slip_number || payload.slipNumber || null,
      transaction_id: payload.transaction_id || payload.transactionId || null,
      internal_transaction_id: internalId,
      external_transaction_id: payload.external_transaction_id || payload.externalTransactionId || payload.reference || payload.transaction_reference || null,
      commission_amount: payload.commission_amount || payload.commission || null,
      payer_phone_number: payload.payer_phone_number || payload.phone || payload.msisdn || null,
      payer_email: payload.payer_email || payload.email || null,
      raw_payload: payload
    });

    // Build success response per 3.4.2
    const responseData = {
      internal_transaction_id: record.internal_transaction_id,
      external_transaction_id: record.external_transaction_id,
      payer_phone_number: record.payer_phone_number,
      payer_email: record.payer_email
    };

    return res.status(200).json({ timestamp: fmt(), status: 200, message: 'Notification received', data: responseData });
  } catch (err) {
    logger.error('Error processing payment notification', { error: err?.message });
    return res.status(500).json({ message: 'internal server error' });
  }
};

export const paymentCallback = async (req, res) => {
  try {
    const payload = req.body || {};
    logger.info('UrubutoPay payment callback received', { payload });
    // ensure there is an internal transaction id for our records
    const internalId = payload.internal_transaction_id || payload.internalTransactionId || `int_${Date.now()}_${Math.floor(Math.random()*100000)}`;

    const record = await PaymentNotification.create({
      status: payload.status != null ? Number(payload.status) : null,
      transaction_status: payload.transaction_status || payload.transactionStatus || null,
      merchant_code: payload.merchant_code || null,
      payer_code: payload.payer_code || null,
      payment_channel: payload.payment_channel || null,
      payment_channel_name: payload.payment_channel_name || null,
      amount: payload.amount || null,
      currency: payload.currency || 'RWF',
      payment_date_time: payload.payment_date_time ? new Date(payload.payment_date_time) : null,
      callback_type: payload.callback_type || null,
      metadata: payload.metadata || null,
      slip_number: payload.slip_number || null,
      transaction_id: payload.transaction_id || null,
      internal_transaction_id: internalId,
      external_transaction_id: payload.external_transaction_id || payload.reference || null,
      commission_amount: payload.commission_amount || null,
      payer_phone_number: payload.payer_phone_number || payload.phone || null,
      payer_email: payload.payer_email || payload.email || null,
      raw_payload: payload
    });

    // Return exact success shape requested
    return res.status(200).json({
      status: 200,
      data: {
        internal_transaction_id: record.internal_transaction_id,
        external_transaction_id: record.external_transaction_id,
        payer_phone_number: record.payer_phone_number,
        payer_email: record.payer_email
      }
    });
  } catch (err) {
    logger.error('Error handling payment callback', { error: err?.message });
    return res.status(500).json({ message: 'internal server error' });
  }
};

export const reversalNotification = async (req, res) => {
  try {
    const payload = req.body || {};
    logger.info('UrubutoPay reversal notification received', { payload });

    const record = await PaymentNotification.create({
      status: payload.status != null ? Number(payload.status) : null,
      transaction_status: payload.transaction_status || null,
      merchant_code: payload.merchant_code || null,
      payer_code: payload.payer_code || null,
      amount: payload.amount || null,
      currency: payload.currency || 'RWF',
      callback_type: payload.callback_type || 'REVERSAL',
      transaction_id: payload.transaction_id || null,
      internal_transaction_id: payload.internal_transaction_id || null,
      external_transaction_id: payload.external_transaction_id || payload.reference || null,
      commission_amount: payload.commission_amount || null,
      payer_phone_number: payload.payer_phone_number || payload.phone || null,
      payer_email: payload.payer_email || payload.email || null,
      raw_payload: payload
    });

    const responseData = {
      internal_transaction_id: record.internal_transaction_id,
      external_transaction_id: record.external_transaction_id,
      payer_phone_number: record.payer_phone_number,
      payer_email: record.payer_email
    };

    return res.status(200).json({ timestamp: fmt(), status: 200, message: 'Reversal received', data: responseData });
  } catch (err) {
    logger.error('Error handling reversal notification', { error: err?.message });
    return res.status(500).json({ timestamp: fmt(), status: 500, message: 'Internal server error' });
  }
};

export default {
  authenticate,
  payerVerify,
  initiatePayment,
  transactionStatus,
  validateAccountHolder,
  accountHolderDetail,
  webhookCallback,
  paymentNotification,
  paymentCallback,
  reversalNotification
};
