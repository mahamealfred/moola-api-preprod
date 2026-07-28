// middleware/getBillerDetails.js
import axios from 'axios';
import crypto from 'crypto';
import dotenv from 'dotenv';
import logger from '../utils/logger.js';
import { encrypt, decrypt } from '../utils/encryptAndDecryptGenerator.js';
import { createErrorResponse } from '@moola/shared';

dotenv.config();

const AGENT_CODE = process.env.AGENT_CODE;
const SOURCE_IP = process.env.SOURCE_IP;
const key = process.env.AGENT_PIN;

/**
 * Fetches biller details from Ecobank and attaches them to req.billerDetails
 * before calling next(), so downstream bill validation handlers (e.g.
 * validateBillEcobank) can read them without a second round trip.
 */
export const getBillerDetails = async (req, res, next) => {
    const { billerCode } = req.body;

    if (!billerCode) {
        logger.warn('Missing billerCode in request body');
        return res.status(400).json(createErrorResponse('validation.missing_biller_fields', req.language, 400));
    }

    const header = {
        sourceCode: 'DDIN',
        affcode: 'ERW',
        requestId: 'D' + Date.now(),
        agentcode: AGENT_CODE,
        requesttype: 'VALIDATE',
        sourceIp: SOURCE_IP,
        channel: 'API',
    };

    const tokenString =
        header.affcode +
        header.requestId +
        header.agentcode +
        header.sourceCode +
        header.sourceIp;

    header.requestToken = crypto.createHash('sha512').update(tokenString).digest('hex');

    const payload = {
        billercode: billerCode,
        header,
    };

    const config = {
        method: 'post',
        maxBodyLength: Infinity,
        url: `${process.env.ECOBANK_BASE_URL}/agencybanking/services/thirdpartyagencybanking/secure/getbillerdetails`,
        headers: {
            'Content-Type': 'application/json',
        },
        data: {
            agentcode: AGENT_CODE,
            payload: await encrypt(JSON.stringify(payload), key),
        },
    };

    try {
        const response = await axios.request(config);
        const decrypted = await decrypt(response.data, key);
        const ecoResponse = JSON.parse(decrypted);

        logger.info('Biller details fetched successfully', ecoResponse);

        if (ecoResponse?.header?.responsecode !== '000') {
            return res.status(400).json({
                success: false,
                message: ecoResponse?.header?.responsemessage,
                code: ecoResponse?.header?.responsecode,
            });
        }

        // Make the fetched biller details available to the next handler in the chain
        req.billerDetails = ecoResponse;
        return next();
    } catch (error) {
        logger.error('Failed to fetch biller details', {
            error: error?.response?.data || error.message,
        });

        return res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error?.response?.data || error.message,
        });
    }
};
