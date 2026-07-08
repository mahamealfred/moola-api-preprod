import axios from 'axios';
import dotenv from 'dotenv';
import logger from '../utils/logger.js';
import { createErrorResponse } from '@moola/shared';

dotenv.config();

const DEFAULT_LANGUAGE_ID = 1;
const DEFAULT_SERVICE_TYPE = 'SAL';
const DEFAULT_COUNTRY_CODE = 'RW';
const DEFAULT_CHANNEL = 'MOBILE';
const DEFAULT_REPAYMENT_MODE = 'MONTHLY';
const DEFAULT_WALLET_TYPE = 'MSISDN';
const DEFAULT_OPERATOR_CODE = 'MTN';
const DEFAULT_BENEFICIARY_ID_TYPE = 'NATIONAL_ID';
const DEFAULT_CURRENCY = 'RWF';

let accessTokenCache = {
  value: '',
  expiresAt: 0,
};

const getComzaConfig = () => ({
  baseUrl: process.env.COMZA_API_BASE_URL || process.env.BASE_URL,
  clientId: process.env.CLIENT_ID,
  clientSecret: process.env.CLIENT_SECRET,
  partnerId: process.env.PARTNER_ID,
});

const sanitizeToken = (token) => token?.replace(/['"]+/g, '').trim();
const normalizeServiceType = (serviceType) => String(serviceType || DEFAULT_SERVICE_TYPE).trim().toLowerCase();

const isLikelyHtml = (value) => {
  if (typeof value !== 'string') {
    return false;
  }

  const sample = value.trim().toLowerCase();
  return sample.startsWith('<!doctype html') || sample.startsWith('<html') || sample.includes('<head>');
};

const normalizeComzaResponseData = (data) => {
  if (typeof data !== 'string') {
    return data;
  }

  const trimmed = data.trim();
  if (!trimmed) {
    return data;
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return data;
    }
  }

  return data;
};

const extractComzaToken = (responseData) => {
  const candidatePaths = [
    responseData?.access_token,
    responseData?.accessToken,
    responseData?.token,
    responseData?.id_token,
    responseData?.data?.access_token,
    responseData?.data?.accessToken,
    responseData?.data?.token,
    responseData?.result?.access_token,
    responseData?.result?.accessToken,
    responseData?.result?.token,
  ];

  const tokenCandidate = candidatePaths.find((value) => typeof value === 'string' && value.trim().length > 0);
  return sanitizeToken(tokenCandidate);
};

const extractExpiresInSeconds = (responseData) => {
  const expiryCandidates = [
    responseData?.expires_in,
    responseData?.expiresIn,
    responseData?.data?.expires_in,
    responseData?.data?.expiresIn,
    responseData?.result?.expires_in,
    responseData?.result?.expiresIn,
  ];

  const ttl = expiryCandidates.find((value) => Number.isFinite(Number(value)) && Number(value) > 0);
  return Number(ttl || 300);
};

const getMissingFields = (payload, requiredFields) => requiredFields.filter((field) => {
  const value = payload[field];
  return value === undefined || value === null || value === '';
});

const buildConfigError = (missingConfig) => {
  const error = new Error('Missing Comza environment configuration');
  error.code = 'COMZA_CONFIG_ERROR';
  error.details = missingConfig;
  return error;
};

const ensureComzaConfig = () => {
  const missingConfig = Object.entries(getComzaConfig())
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missingConfig.length > 0) {
    throw buildConfigError(missingConfig);
  }
};

const getErrorPayload = (error) => error?.response?.data || { message: error.message };

const extractComzaErrorMessage = (errorPayload, fallbackMessage = 'Comza request failed') => {
  if (typeof errorPayload === 'string' && errorPayload.trim()) {
    return errorPayload;
  }

  const candidateMessages = [
    errorPayload?.respMessage,
    errorPayload?.message,
    errorPayload?.error_description,
    errorPayload?.data?.respMessage,
    errorPayload?.data?.message,
    errorPayload?.data?.error_description,
    errorPayload?.data?.data?.respMessage,
    errorPayload?.data?.data?.message,
    errorPayload?.result?.respMessage,
    errorPayload?.result?.message,
    errorPayload?.response?.respMessage,
    errorPayload?.response?.message,
    errorPayload?.error?.respMessage,
    errorPayload?.error?.message,
  ];

  const resolvedMessage = candidateMessages.find((value) => typeof value === 'string' && value.trim().length > 0);
  return resolvedMessage || fallbackMessage;
};

const buildComzaErrorResponse = (statusCode, errorPayload, fallbackMessage) => ({
  success: false,
  message: extractComzaErrorMessage(errorPayload, fallbackMessage),
  statusCode,
  data: errorPayload || null,
});

const buildComzaSuccessResponse = (successPayload) => ({
  success: true,
  message: extractComzaErrorMessage(successPayload, 'Success'),
  data: successPayload || null,
});

const isComzaSuccessCode = (respCode) => {
  if (respCode === undefined || respCode === null) {
    return true;
  }

  const code = String(respCode).trim();
  return code === '0' || code === '00' || code === '000' || code === '1' || code === '200';
};

const handleComzaError = (req, res, error, operation) => {
  if (error.code === 'COMZA_CONFIG_ERROR') {
    logger.error(`Comza ${operation} failed because configuration is missing`, {
      missingConfig: error.details,
    });

    return res.status(500).json(createErrorResponse('common.server_error', req.language, 500, {
      missingConfig: error.details,
    }));
  }

  if (error.code === 'COMZA_TOKEN_MISSING') {
    logger.error('Comza token generation failed because token was missing in response', {
      responseKeys: error.details?.responseKeys,
      responsePreview: error.details?.responsePreview,
    });

    return res.status(500).json(createErrorResponse('authentication.token_generation_failed', req.language, 500, {
      reason: error.message,
      responseKeys: error.details?.responseKeys,
    }));
  }

  if (error.code === 'COMZA_TOKEN_ENDPOINT_INVALID_RESPONSE') {
    logger.error('Comza token endpoint returned non-API response', {
      tokenUrl: error.details?.tokenUrl,
      contentType: error.details?.contentType,
      responsePreview: error.details?.responsePreview,
    });

    return res.status(500).json(createErrorResponse('authentication.token_generation_failed', req.language, 500, {
      reason: 'Comza token endpoint returned HTML or non-JSON response. Check COMZA_API_BASE_URL.',
      tokenUrl: error.details?.tokenUrl,
      contentType: error.details?.contentType,
    }));
  }

  const status = error?.response?.status || 500;
  const errorPayload = getErrorPayload(error);

  logger.error(`Comza ${operation} failed`, {
    status,
    error: errorPayload,
  });

  if (status === 400 || status === 422) {
    return res.status(status).json(buildComzaErrorResponse(status, errorPayload, 'Comza validation failed'));
  }

  if (status === 401) {
    return res.status(401).json(buildComzaErrorResponse(401, errorPayload, 'Comza authentication failed'));
  }

  if (status === 404) {
    return res.status(404).json(buildComzaErrorResponse(404, errorPayload, 'Comza endpoint not found'));
  }

  return res.status(500).json(buildComzaErrorResponse(500, errorPayload, 'Comza request failed'));
};

const requestComzaAccessToken = async (forceRefresh = false) => {
  ensureComzaConfig();

  if (!forceRefresh && accessTokenCache.value && accessTokenCache.expiresAt > Date.now() + 60000) {
    logger.info('Using cached Comza access token');
    return accessTokenCache.value;
  }

  const { baseUrl, clientId, clientSecret } = getComzaConfig();
  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  const response = await axios.post(
    `${baseUrl}/auth/oauth2/token`,
    new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'openid',
    }),
    {
      headers: {
        Authorization: `Basic ${credentials}`,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    }
  );

  const normalizedResponseData = normalizeComzaResponseData(response.data);
  const contentType = response.headers?.['content-type'] || '';

  if (isLikelyHtml(normalizedResponseData) || contentType.includes('text/html')) {
    const error = new Error('Comza token endpoint returned HTML or non-JSON response');
    error.code = 'COMZA_TOKEN_ENDPOINT_INVALID_RESPONSE';
    error.details = {
      tokenUrl: `${baseUrl}/auth/oauth2/token`,
      contentType,
      responsePreview: String(response.data || '').slice(0, 600),
    };
    throw error;
  }

  const accessToken = extractComzaToken(normalizedResponseData);

  if (!accessToken) {
    const error = new Error('Comza access token missing from response');
    error.code = 'COMZA_TOKEN_MISSING';
    error.details = {
      responseKeys: Object.keys(normalizedResponseData || {}),
      responsePreview: JSON.stringify(normalizedResponseData || {}),
    };
    throw error;
  }

  const expiresInSeconds = extractExpiresInSeconds(normalizedResponseData);

  accessTokenCache = {
    value: accessToken,
    expiresAt: Date.now() + expiresInSeconds * 1000,
  };

  logger.info('Generated Comza access token', {
    expiresInSeconds,
  });

  return accessToken;
};

const getFromComza = async (path, accessToken, operation, partnerCode) => {
  const { baseUrl } = getComzaConfig();

  logger.info(`Calling Comza ${operation}`, { path, partnerCode });

  const response = await axios.get(`${baseUrl}${path}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'X-Partner-Code': partnerCode,
      Accept: 'application/json',
    },
  });

  logger.info(`Comza ${operation} succeeded`, {
    status: response.status,
    responseData: response.data,
  });

  if (!isComzaSuccessCode(response.data?.respCode)) {
    const error = new Error(response.data?.respMessage || `Comza ${operation} failed`);
    error.code = 'COMZA_BUSINESS_ERROR';
    error.response = { status: 400, data: response.data };
    throw error;
  }

  return response.data;
};

const getFromComzaWithRetry = async (path, operation, partnerCode) => {
  let accessToken = await requestComzaAccessToken();
  try {
    return await getFromComza(path, accessToken, operation, partnerCode);
  } catch (error) {
    if (error?.response?.status === 401) {
      logger.info(`Comza ${operation} got 401 — refreshing token and retrying`);
      accessToken = await requestComzaAccessToken(true);
      return await getFromComza(path, accessToken, operation, partnerCode);
    }
    throw error;
  }
};

const postToComza = async (path, payload, accessToken, operation, partnerCode) => {
  const { baseUrl } = getComzaConfig();

  logger.info(`Calling Comza ${operation}`, {
    path,
    payload,
    partnerCode,
  });

  const response = await axios.post(`${baseUrl}${path}`, payload, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'X-Partner-Code': partnerCode,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
  });

  logger.info(`Comza ${operation} succeeded`, {
    status: response.status,
    responseData: response.data,
  });

  if (!isComzaSuccessCode(response.data?.respCode)) {
    const error = new Error(response.data?.respMessage || `Comza ${operation} failed`);
    error.code = 'COMZA_BUSINESS_ERROR';
    error.response = {
      status: 400,
      data: response.data,
    };
    throw error;
  }

  return response.data;
};

// Wraps postToComza with one automatic token-refresh retry on 401
const postToComzaWithRetry = async (path, payload, operation, partnerCode) => {
  let accessToken = await requestComzaAccessToken();
  try {
    return await postToComza(path, payload, accessToken, operation, partnerCode);
  } catch (error) {
    if (error?.response?.status === 401) {
      logger.info(`Comza ${operation} got 401 — refreshing token and retrying`);
      accessToken = await requestComzaAccessToken(true);
      return await postToComza(path, payload, accessToken, operation, partnerCode);
    }
    throw error;
  }
};

export const checkComzaEligibility = async (req, res) => {
  const requiredFields = ['transactionId', 'identifier', 'amount'];
  const missingFields = getMissingFields(req.body, requiredFields);

  if (missingFields.length > 0) {
    logger.warn('Missing Comza eligibility fields', { missingFields, body: req.body });
    return res.status(400).json(createErrorResponse('validation.missing_required_fields', req.language, 400, {
      missingFields,
    }));
  }

  try {
    const { partnerId } = getComzaConfig();
    const partnerCode = req.body.partnerCode || partnerId;
    const payload = {
      transactionId: req.body.transactionId,
      identifier: req.body.identifier,
      amount: req.body.amount,
      partnerCode,
      serviceType: normalizeServiceType(req.body.serviceType),
      languageId: req.body.languageId || DEFAULT_LANGUAGE_ID,
    };
    const data = await postToComzaWithRetry('/eligibility/v1/customer/checkout/status', payload, 'eligibility check', partnerCode);

    return res.status(200).json(buildComzaSuccessResponse(data));
  } catch (error) {
    return handleComzaError(req, res, error, 'eligibility check');
  }
};

export const processComzaLoan = async (req, res) => {
  const requiredFields = [
    'requestId',
    'identifier',
    'amount',
    'offerId',
    'beneficiaryAccountNumber',
    'beneficiaryIdNumber',
    'firstName',
    'lastName',
  ];
  const missingFields = getMissingFields(req.body, requiredFields);

  if (missingFields.length > 0) {
    logger.warn('Missing Comza loan fields', { missingFields, body: req.body });
    return res.status(400).json(createErrorResponse('validation.missing_required_fields', req.language, 400, {
      missingFields,
    }));
  }

  try {
    const { partnerId } = getComzaConfig();
    const partnerCode = req.body.partnerId || partnerId;
    const payload = {
      requestId: req.body.requestId,
      partnerId: partnerCode,
      countryCode: req.body.countryCode || DEFAULT_COUNTRY_CODE,
      identifier: req.body.identifier,
      amount: req.body.amount,
      channel: req.body.channel || DEFAULT_CHANNEL,
      offerId: req.body.offerId,
      serviceType: normalizeServiceType(req.body.serviceType),
      languageId: req.body.languageId || DEFAULT_LANGUAGE_ID,
      repaymentMode: req.body.repaymentMode || DEFAULT_REPAYMENT_MODE,
      beneficiaryWalletType: req.body.beneficiaryWalletType || DEFAULT_WALLET_TYPE,
      beneficiaryOperatorCode: req.body.beneficiaryOperatorCode || DEFAULT_OPERATOR_CODE,
      beneficiaryAccountNumber: req.body.beneficiaryAccountNumber,
      beneficiaryIdType: req.body.beneficiaryIdType || DEFAULT_BENEFICIARY_ID_TYPE,
      beneficiaryIdNumber: req.body.beneficiaryIdNumber,
      firstName: req.body.firstName,
      lastName: req.body.lastName,
      currency: req.body.currency || DEFAULT_CURRENCY,
    };

    const data = await postToComzaWithRetry('/ln/v4/loans', payload, 'loan processing', partnerCode);

    return res.status(200).json(buildComzaSuccessResponse(data));
  } catch (error) {
    return handleComzaError(req, res, error, 'loan processing');
  }
};

export const getComzaLoanStatus = async (req, res) => {
  const { requestId } = req.params;

  if (!requestId) {
    return res.status(400).json(createErrorResponse('validation.missing_required_fields', req.language, 400, {
      missingFields: ['requestId'],
    }));
  }

  try {
    const { partnerId } = getComzaConfig();
    const partnerCode = req.query.partnerCode || partnerId;
    const data = await getFromComzaWithRetry(`/ln/v3/loans/status/${requestId}`, 'loan status check', partnerCode);

    return res.status(200).json(buildComzaSuccessResponse(data));
  } catch (error) {
    return handleComzaError(req, res, error, 'loan status check');
  }
};

export const processComzaRepayment = async (req, res) => {
  const requiredFields = ['requestId', 'identifier', 'amount', 'narration', 'transactionDate'];
  const missingFields = getMissingFields(req.body, requiredFields);

  if (missingFields.length > 0) {
    logger.warn('Missing Comza repayment fields', { missingFields, body: req.body });
    return res.status(400).json(createErrorResponse('validation.missing_required_fields', req.language, 400, {
      missingFields,
    }));
  }

  try {
    const { partnerId } = getComzaConfig();
    const partnerCode = req.body.partnerId || partnerId;
    const payload = {
      requestId: req.body.requestId,
      partnerId: partnerCode,
      identifier: req.body.identifier,
      amount: req.body.amount,
      narration: req.body.narration,
      channel: req.body.channel || DEFAULT_CHANNEL,
      transactionDate: req.body.transactionDate,
    };

    const data = await postToComzaWithRetry('/tranx/v2/transactions/payment', payload, 'repayment', partnerCode);

    return res.status(200).json(buildComzaSuccessResponse(data));
  } catch (error) {
    return handleComzaError(req, res, error, 'repayment');
  }
};

