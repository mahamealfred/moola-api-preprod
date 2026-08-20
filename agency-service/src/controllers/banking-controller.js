import axios from 'axios';
import logger from '../utils/logger.js';
import { generateRequestId, generateRequestToken } from '../utils/helper.js';
import CryptoJS from 'crypto-js';
import jwt from "jsonwebtoken";
import dotenv from 'dotenv';
import { buildEcoCashInPayload, buildEcoCashOutPayload } from '../utils/payloadBuilder.js';
import { ecoCashDepositService } from '../services/depositService.js';
import { ecoCashWithdrawService } from '../services/withdrawService.js';
import { expressCashTokenService } from '../services/expressCashTokenService.js';
import { createResponse, createErrorResponse } from '@moola/shared';

dotenv.config();

const AGENT_CODE = process.env.AGENT_CODE;
const PIN = process.env.AGENT_PIN;
const AFFCODE = 'ERW';
const SOURCE_CODE = 'DDIN';
const sourceIp = process.env.SOURCE_IP;
const ccy = "RWF";
const CHANNEL = "API";
const REQUEST_TYPE = "ACCOUNT_OPENING";

// Account opening
export const openAccount = async (req, res) => {
  const {
    firstname,
    lastname,
    middlename = null,
    dateOfBirth,
    identityType,
    identityNo,
    idIssueDate,
    idExpiryDate,
    mobileNo,
    email,
    gender,
    address,
    countryCode,
    transactionGuid,
    amount
  } = req.body;

  if (
    !firstname || !lastname || !dateOfBirth || !identityType || !identityNo ||
    !idIssueDate || !idExpiryDate || !mobileNo || !email || !gender || !address ||
    !countryCode || !transactionGuid
  ) {
    logger.warn('Missing required fields in account opening payload', req.body);
    return res.status(400).json(createErrorResponse('validation.missing_required_fields', req.language, 400));
  }

  const amountFormatted = parseFloat(amount).toFixed(2);
  const destinationAccount = identityNo;
  const requestId = generateRequestId();
  const requestToken = generateRequestToken(AFFCODE, requestId, AGENT_CODE, SOURCE_CODE, sourceIp);
  const tokenString = sourceIp + requestId + AGENT_CODE + ccy + destinationAccount + amountFormatted + PIN;
  const transactiontoken = CryptoJS.SHA512(tokenString).toString();

  const payload = {
    header: {
      sourceCode: SOURCE_CODE,
      affcode: AFFCODE,
      requestId,
      agentcode: AGENT_CODE,
      requestToken,
      requesttype: REQUEST_TYPE,
      sourceIp: sourceIp,
      channel: CHANNEL,
    },
    firstname,
    lastname,
    middlename,
    dateOfBirth,
    identityType,
    identityNo,
    idIssueDate,
    idExpiryDate,
    mobileNo,
    email,
    gender,
    address,
    countryCode,
    transactionGuid,
    transactiontoken,
  };

  const config = {
    method: 'post',
    url: `${process.env.ECOBANK_BASE_URL}+'/agencybanking/services/thirdpartyagencybanking/accountopening`,
    headers: {
      'Content-Type': 'application/json',
    },
    data: payload,
    maxBodyLength: Infinity,
    timeout: 30000, // Add timeout
  };

  try {
    const response = await axios.request(config);
    const responseData = response.data;

    logger.info('Account opening response', { requestId, responseData });

    if (responseData?.header?.responsecode === '000') {
      return res.status(200).json(createResponse(true, 'banking.account_opened_successfully', responseData, req.language));
    } else {
      return res.status(400).json(createErrorResponse('banking.account_opening_failed', req.language, 400, {
        code: responseData?.header?.responsecode,
        apiMessage: responseData?.header?.responsemessage
      }));
    }
  } catch (error) {
    logger.error('Account opening error', {
      requestId,
      error: error?.response?.data || error.message,
    });

    return res.status(500).json(createErrorResponse('common.server_error', req.language, 500, {
      error: error?.response?.data || error.message,
    }));
  }
};

// Cash In
export const executeEcoCashIn = async (req, res) => {
  const {
    amount,
    sendername,
    senderphone,
    senderaccount,
    ccy,
    narration,
  } = req.body;

  if (!amount || !sendername || !senderphone || !senderaccount || !ccy) {
    logger.warn('Missing required fields in EcoCashIn request', req.body);
    return res.status(400).json(createErrorResponse('validation.missing_deposit_fields', req.language, 400));
  }

  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  let agent_name = 'UnknownAgent';
  let userAuth = null;
  let agent_id = 0;

  try {
    const decodedToken = await new Promise((resolve, reject) =>
      jwt.verify(token, process.env.JWT_SECRET, (err, user) =>
        err ? reject(err) : resolve(user)
      )
    );

    agent_name = decodedToken.name || 'UnknownAgent';
    userAuth = decodedToken.userAuth;
    agent_id = decodedToken.id || 0;
  } catch (err) {
    logger.warn('Invalid token', { error: err.message });
    return res.status(401).json(createErrorResponse('authentication.invalid_token', req.language, 401));
  }

  let description = `EcoCash Deposit - Amount: ${amount}, Sender: ${sendername}, Phone: ${senderphone}, Account: ${senderaccount}, Narration: ${narration}, Currency: ${ccy}`;
  
  const payload = buildEcoCashInPayload({
    amount,
    sendername,
    senderphone,
    senderaccount,
    narration,
    ccy,
    description
  });

  const config = {
    method: 'post',
    maxBodyLength: Infinity,
    url: `${process.env.CYCLOS_URL}/rest/payments/confirmMemberPayment`,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${userAuth}`,
    },
    data: JSON.stringify(payload),
    timeout: 30000, // Add timeout
  };

  try {
    const response = await axios.request(config);

    logger.info('EcoCashIn response from core system', {
      status: response.status,
      data: response.data,
    });

    if (response.status === 200) {
      await ecoCashDepositService(req, res, response, description, agent_id, agent_name);
      return; // Prevent double response
    }

    return res.status(502).json(createErrorResponse('banking.unexpected_response', req.language, 502));
  } catch (error) {
    const status = error?.response?.status;
    const errorDetails = error?.response?.data?.errorDetails;
    const coreError = error?.response?.data;

    logger.error('EcoCashIn failed', {
      status,
      errorDetails,
      coreError,
      message: error.message,
    });

    if (status === 400) {
      let messageKey = 'banking.invalid_payment_request';

      if (errorDetails === 'INVALID_TRANSACTION_PASSWORD') {
        messageKey = 'banking.invalid_transaction_password';
      } else if (errorDetails === 'BLOCKED_TRANSACTION_PASSWORD') {
        messageKey = 'banking.blocked_transaction_password';
      }

      return res.status(400).json(createErrorResponse(messageKey, req.language, 400));
    }

    if (status === 401) {
      return res.status(401).json(createErrorResponse('authentication.failed', req.language, 401));
    }

    if (status === 404) {
      return res.status(404).json(createErrorResponse('banking.account_not_found', req.language, 404));
    }

    // Handle connection errors
    if (error.code === 'ECONNRESET' || error.code === 'ETIMEDOUT') {
      return res.status(503).json(createErrorResponse('banking.service_unavailable', req.language, 503, {
        error: 'External service is currently unavailable. Please try again later.'
      }));
    }

    return res.status(500).json(createErrorResponse('banking.ecocash_in_error', req.language, 500, {
      error: coreError || error.message,
    }));
  }
};

// Cash Out
export const executeEcoCashOut = async (req, res) => {
  const {
    amount,
    sendername,
    senderphone,
    senderaccount,
    ccy,
    narration,
  } = req.body;

  if (!amount || !sendername || !senderphone || !senderaccount || !ccy) {
    logger.warn('Missing required fields in EcoCashOut request', req.body);
    return res.status(400).json(createErrorResponse('validation.missing_withdraw_fields', req.language, 400));
  }

  // Get user info from token
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  
  const username = process.env.AGENCY_BANKING_USERNAME;
  const password = process.env.AGENCY_BANKING_USERPASS;
  const agencyBankingUserAuth = Buffer.from(`${username}:${password}`).toString('base64');

  let agent_name = 'UnknownAgent';
  let userId = null;
  
  try {
    if (token) {
      const decodedToken = await new Promise((resolve, reject) =>
        jwt.verify(token, process.env.JWT_SECRET, (err, user) =>
          err ? reject(err) : resolve(user)
        )
      );
      userId = decodedToken.id;
      agent_name = decodedToken.name || 'UnknownAgent';
    }
  } catch (err) {
    logger.warn('Invalid token', { error: err.message });
    // Continue without user info - don't return error, just use default values
  }

  let description = `EcoCash withdraw - Amount: ${amount}, Sender: ${sendername}, Phone: ${senderphone}, Account: ${senderaccount}, Narration: ${narration}, Currency: ${ccy}`;
  
  const payload = buildEcoCashOutPayload({
    amount,
    sendername,
    senderphone,
    senderaccount,
    narration,
    ccy,
    subagentcode: userId || 0 // Default to 0 if userId is null
  });

  const config = {
    method: 'post',
    maxBodyLength: Infinity,
    url: `${process.env.CYCLOS_URL}/rest/payments/confirmMemberPayment`,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${agencyBankingUserAuth}`,
    },
    data: JSON.stringify(payload),
    timeout: 30000, // Add timeout
  };

  try {
    const response = await axios.request(config);

    logger.info('EcoCashOut response from core system', {
      status: response.status,
      data: response.data,
    });

    if (response.status === 200) {
      await ecoCashDepositService(req, res, response, description, userId || 0, agent_name);
      return; // Prevent double response
    }

    return res.status(502).json(createErrorResponse('banking.unexpected_response', req.language, 502));
  } catch (error) {
    const status = error?.response?.status;
    const errorDetails = error?.response?.data?.errorDetails;
    const coreError = error?.response?.data;

    logger.error('EcoCashOut failed', {
      status,
      errorDetails,
      coreError,
      message: error.message,
    });

    if (status === 400) {
      let messageKey = 'banking.invalid_payment_request';

      if (errorDetails === 'INVALID_TRANSACTION_PASSWORD') {
        messageKey = 'banking.invalid_transaction_password';
      } else if (errorDetails === 'BLOCKED_TRANSACTION_PASSWORD') {
        messageKey = 'banking.blocked_transaction_password';
      }

      return res.status(400).json(createErrorResponse(messageKey, req.language, 400));
    }

    if (status === 401) {
      return res.status(401).json(createErrorResponse('authentication.failed', req.language, 401));
    }

    if (status === 404) {
      return res.status(404).json(createErrorResponse('banking.account_not_found', req.language, 404));
    }

    // Handle connection errors
    if (error.code === 'ECONNRESET' || error.code === 'ETIMEDOUT') {
      return res.status(503).json(createErrorResponse('banking.service_unavailable', req.language, 503, {
        error: 'External service is currently unavailable. Please try again later.'
      }));
    }

    return res.status(500).json(createErrorResponse('banking.ecocash_out_error', req.language, 500, {
      error: coreError || error.message,
    }));
  }
};

// Cash Out Using express cash token
export const executeEcoCashOutExpressCashToken = async (req, res) => {
  const {
    amount,
    receivername,
    thirdpartyphonenumber,
    cashToken,
    ccy
  } = req.body;

  if (!amount || !receivername || !thirdpartyphonenumber || !cashToken || !ccy) {
    logger.warn('Missing required fields in EcoCashOutExpressCashToken request', req.body);
    return res.status(400).json(createErrorResponse('validation.missing_withdraw_fields', req.language, 400));
  }

  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  
  const username = process.env.AGENCY_BANKING_USERNAME;
  const password = process.env.AGENCY_BANKING_USERPASS;
  
  // Make sure username and password are defined
  if (!username || !password) {
    logger.error('Agency banking credentials not configured');
    return res.status(500).json(createErrorResponse('common.server_error', req.language, 500, {
      error: 'Service configuration error'
    }));
  }
  
  const agencyBankingUserAuth = Buffer.from(`${username}:${password}`).toString('base64');

  let agent_name = 'UnknownAgent';
  let userId = null;

  try {
    if (token) {
      const decodedToken = await new Promise((resolve, reject) =>
        jwt.verify(token, process.env.JWT_SECRET, (err, user) =>
          err ? reject(err) : resolve(user)
        )
      );
console.log("decoded token:",decodedToken)
      userId = decodedToken.id ;
      agent_name = decodedToken.name || 'UnknownAgent';
    }
  } catch (err) {
    logger.warn('Invalid token', { error: err.message });
    // Continue with default values
  }

  let description = `EcoBank Cash withdraw - Amount: ${amount}, Receiver: ${receivername}, Phone: ${thirdpartyphonenumber}, Token: ${cashToken}, Currency: ${ccy}`;
  console.log("agentid:",userId)
  const payload = buildEcoCashOutPayload({
    amount,
    receivername,
    thirdpartyphonenumber,
    cashToken,
    ccy,
    subagentcode: userId // Default to 0 if userId is null
  });

  const config = {
    method: 'post',
    maxBodyLength: Infinity,
    url: `${process.env.CYCLOS_URL}/rest/payments/confirmMemberPayment`,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${agencyBankingUserAuth}`,
    },
    data: JSON.stringify(payload),
    timeout: 30000, // Add timeout to prevent hanging
  };

  try {
    const response = await axios.request(config);

    logger.info('EcoCashOut response from core system', {
      status: response.status,
      data: response.data,
    });

    if (response.status === 200) {
      // The service will handle the response - don't send another response
      await expressCashTokenService(req, res, response, description, userId || 0, agent_name);
      return; // IMPORTANT: Return here to prevent further response sending
    }

    return res.status(502).json(createErrorResponse('banking.unexpected_response', req.language, 502));
  } catch (error) {
    const status = error?.response?.status;
    const errorDetails = error?.response?.data?.errorDetails;
    const coreError = error?.response?.data;

    logger.error('EcoCashOut failed', {
      status,
      errorDetails,
      coreError,
      message: error.message,
      code: error.code,
    });

    // Handle connection errors specifically
    if (error.code === 'ECONNRESET' || error.code === 'ETIMEDOUT') {
      return res.status(503).json(createErrorResponse('banking.service_unavailable', req.language, 503, {
        error: 'The external payment service is currently unavailable. Please try again later.',
        details: error.message
      }));
    }

    if (status === 400) {
      let messageKey = 'banking.invalid_payment_request';

      if (errorDetails === 'INVALID_TRANSACTION_PASSWORD') {
        messageKey = 'banking.invalid_transaction_password';
      } else if (errorDetails === 'BLOCKED_TRANSACTION_PASSWORD') {
        messageKey = 'banking.blocked_transaction_password';
      }

      return res.status(400).json(createErrorResponse(messageKey, req.language, 400));
    }

    if (status === 401) {
      return res.status(401).json(createErrorResponse('authentication.failed', req.language, 401));
    }

    if (status === 404) {
      return res.status(404).json(createErrorResponse('banking.account_not_found', req.language, 404));
    }

    return res.status(500).json(createErrorResponse('banking.ecocash_out_error', req.language, 500, {
      error: coreError || error.message,
    }));
  }
};