import axios from 'axios';
import logger from '../utils/logger.js';
import dotenv from 'dotenv';
import { createResponse, createErrorResponse } from '@moola/shared';
import jwt from 'jsonwebtoken';
import { decodeToken } from '../utils/helper.js';
import sequelize from '../db/config.js';
import { generateAgentCommission } from '../services/agentCommissionService.js';
import { insertLogs, updateLogs, updateTransfersTable } from '../utils/logsData.js';
import { parse } from 'csv-parse/sync';
dotenv.config();

const API_KEY = process.env.DATA_COLLECTION_API_KEY ;
const BASE_URL = process.env.DATA_COLLECTION_BASE_URL || 'https://afriqollect.com/api';

/**
 * Get External Forms Endpoint
 * GET /external/forms
 * Retrieves available forms from external data collection service
 * Supports language parameter for localized responses
 */
export const getExternalForms = async (req, res) => {
  try {
    const language = req.language || 'en'; // Language from middleware
    
    logger.info('Fetching external forms', {
      language,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    // Call external forms API
    const response = await axios.get(
      `${BASE_URL}/external/forms`,
      {
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
          'Accept-Language': language,
          'User-Agent': 'Moola-DataCollection-Service/1.0'
        },
        timeout: 30000 // 30 second timeout
      }
    );

    // Format response with language support
    logger.info('Forms retrieved successfully', {
      language,
      formsCount: response.data?.forms?.length || 0
    });

    return res.status(200).json(createResponse(
      true,
      'data_collection.forms_retrieved_successfully',
      response.data,
      language
    ));

  } catch (error) {
    logger.error('Error fetching external forms', {
      error: error.message,
      status: error.response?.status,
      data: error.response?.data
    });

    // Handle specific error cases
    if (error.response?.status === 401) {
      return res.status(401).json(
        createErrorResponse(
          'data_collection.authentication_failed',
          req.language || 'en',
          401
        )
      );
    }

    if (error.response?.status === 404) {
      return res.status(404).json(
        createErrorResponse(
          'data_collection.forms_not_found',
          req.language || 'en',
          404
        )
      );
    }

    if (error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT') {
      return res.status(503).json(
        createErrorResponse(
          'data_collection.service_unavailable',
          req.language || 'en',
          503
        )
      );
    }

    return res.status(500).json(
      createErrorResponse(
        'common.server_error',
        req.language || 'en',
        500,
        {
          error: error.message,
          requestId: req.id
        }
      )
    );
  }
};

/**
 * Submit Form Data Endpoint
 * POST /external/forms/:formId/submit
 * Submits form data to external data collection service
 * Handles form data with file uploads
 */
export const submitFormData = async (req, res) => {
  let dbRecord = null;
  let logTransactionId = null; // Track log transaction ID for updates
  // Initialize variables outside try block so they're available in catch block
  let agent_name = "UnknownAgent";
  let agent_id = 0;
  
  try {
    const language = req.language || 'en';
    const { formId } = req.params;
    const { data, status } = req.body;
       
    const username = process.env.AQS_USERNAME;
    const password = process.env.AQS_USERPASS
    const agencyBankingUserAuth = Buffer.from(`${username}:${password}`).toString('base64');
    
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];
    const bearerToken = token;
    
    if (!token) {
        logger.warn("Missing authorization token");
        return res.status(401).json({
            success: false,
            message: "Missing authorization token. Please log in again.",
        });
    }
    
    let decodedToken = decodeToken(token);
    
    if (!decodedToken) {
        logger.warn("Invalid or malformed token");
        return res.status(401).json({
            success: false,
            message: "Invalid or malformed token. Please log in again.",
        });
    }
    
    const agentCategory = decodedToken.agentCategory;
    agent_name = decodedToken.name || "UnknownAgent";
    let userAuth = decodedToken.userAuth || null;
    agent_id = decodedToken.id || 0;
    const customerId = decodedToken.id;

    logger.info('Submitting form data', {
      formId,
      language,
      ip: req.ip,
      customerId,
      agentId: agent_id
    });

    // Validate required fields
    if (!formId) {
      return res.status(400).json(
        createErrorResponse(
          'validation.missing_form_id',
          language,
          400,
          { missingFields: ['formId'] }
        )
      );
    }

    if (!data) {
      return res.status(400).json(
        createErrorResponse(
          'validation.missing_form_fields',
          language,
          400,
          { missingFields: ['data'] }
        )
      );
    }

    // Insert initial log entry after successful form submission
    try {
      await insertLogs(
        null,  // transactionId - will be updated later with commission ID
        'pending',  // thirdpart_status
        `AQS Form Submission Initiated - Form ID: ${formId}`,  // description
        0,  // amount
        0,  // customer_charge
        agent_id,
        agent_name,
        'pending',  // status
        'AQS',  // service_name
        null,  // trxId
        customerId,  // customerId
        null  // token
      );
      
      logger.info('Initial AQS form submission log created', {
        formId,
        agentId: agent_id
      });
    } catch (logError) {
      logger.error('Error creating initial log', {
        error: logError.message,
        formId
      });
      // Continue even if initial log fails
    }

    // Save initial submission record to database with 'submitted' status
    try {
      const insertQuery = `
        INSERT INTO aqs_data_collection 
        (formId, customerId, agentId, formData, status, submittedAt, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, NOW(), NOW(), NOW())
      `;
      
      const result = await sequelize.query(insertQuery, {
        replacements: [
          formId,
          customerId,
          agent_id,
          JSON.stringify(data),
          'submitted'
        ],
        type: sequelize.QueryTypes.INSERT
      });

      dbRecord = {
        id: result[0],
        formId,
        customerId,
        agentId: agent_id,
        status: 'submitted'
      };

      logger.info('Form submission saved to database', {
        dbId: dbRecord.id,
        formId,
        status: 'submitted'
      });
    } catch (dbError) {
      logger.error('Error saving form submission to database', {
        error: dbError.message,
        formId
      });
      // Continue with API submission even if DB save fails
    }

    // Prepare payload
    const payload = {
      data,
      status: status || 'submitted',
      submitterUniqueID: String(agent_id), // Convert to string - API expects string format
      submitterUserName: agent_name || "UnknownAgent"
    };
    logger.info('Prepared payload for external submission:', payload);

    // Submit to external API
    const response = await axios.post(
      `${BASE_URL}/external/forms/${formId}/submit`,
      payload,
      {
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
          'Accept-Language': language,
          'User-Agent': 'Moola-DataCollection-Service/1.0',
          'Authorization': `Bearer ${bearerToken}`
        },
        timeout: 30000
      }
    );
    logger.info('External form submission response:', response.data);
    const submissionId = response.data?.submissionId || response.data?.apiDetails?.submissionId || response.data?.submission?._id;
    const externalStatus = response.data?.submission?.status || response.data?.status || 'processing';
    
    // Extract data from API response
    const submission = response.data?.submission || {};
    const apiDetails = response.data?.apiDetails || {};
    const form = submission.form || {};
    const organization = submission.organization || {};
    const validation = submission.validation || {};
    const workflow = submission.workflow || {};
    const submitterDisplay = submission.submitterDisplay || {};

    // Update database record with full API response data
    if (dbRecord) {
      try {
        const updateQuery = `
          UPDATE aqs_data_collection 
          SET submissionId = ?, 
              status = ?, 
              thirdPartyStatus = ?,
              externalResponse = ?,
              formTitle = ?,
              formDescription = ?,
              organizationId = ?,
              organizationName = ?,
              syncStatus = ?,
              submitterType = ?,
              submitterDisplay = ?,
              submitterApiKeyName = ?,
              validationStatus = ?,
              validationErrors = ?,
              workflowCurrentStep = ?,
              workflowSteps = ?,
              isFlagged = ?,
              apiKeyName = ?,
              externalId = ?,
              processedAt = NOW(),
              updatedAt = NOW()
          WHERE id = ?
        `;
        
        await sequelize.query(updateQuery, {
          replacements: [
            submissionId,
            'processing',
            externalStatus,
            JSON.stringify(response.data),
            form.title || null,
            form.description || null,
            organization._id || null,
            organization.name || null,
            submission.syncStatus || 'synced',
            submission.submissionType || 'api',
            submitterDisplay.displayName || null,
            submitterDisplay.apiKeyName || apiDetails.apiKeyName || null,
            validation.isValid ? 'valid' : 'invalid',
            validation.errors ? JSON.stringify(validation.errors) : null,
            workflow.currentStep || null,
            workflow.steps ? JSON.stringify(workflow.steps) : null,
            submission.flags?.isFlagged ? 1 : 0,
            apiDetails.apiKeyName || null,
            apiDetails.externalId || null,
            dbRecord.id
          ]
        });

        logger.info('Form submission updated with API response', {
          dbId: dbRecord.id,
          submissionId,
          status: 'processing',
          externalStatus,
          formTitle: form.title,
          organizationName: organization.name
        });
      } catch (dbError) {
        logger.error('Error updating form submission in database', {
          error: dbError.message,
          dbId: dbRecord.id
        });
      }
    }

    logger.info('Form submitted successfully', {
      formId,
      submissionId: submissionId,
      language,
      dbId: dbRecord?.id
    });

    // Generate agent commission after successful form submission
    let commissionResult = null;
    try {
      commissionResult = await generateAgentCommission(agent_id, agent_name);
      
      logger.info('Commission generation attempt completed', {
        agentId: agent_id,
        transactionId: commissionResult?.transactionId,
        success: commissionResult.success,
        message: commissionResult.message
      });
    } catch (commissionError) {
      logger.error('Error generating commission', {
        agentId: agent_id,
        error: commissionError.message
      });
      // Don't fail the form submission if commission generation fails
    }

    // Log AQS form submission transaction - UPDATE existing log with commission ID as transaction ID
    try {
      const transactionId = commissionResult?.data?.id || null;
      const thirdPartyStatus = response.data?.status || externalStatus || 'submitted';
      const description = `AQS Form Submission - Submission ID: ${submissionId}, Form ID: ${formId}, Agent: ${agent_name}, Commission ID: ${transactionId || 'N/A'}`;
      
      // Update the log with the actual transaction ID (commission ID from Cyclos)
      await updateLogs(
        transactionId, // Update using commission ID as the main transaction ID
        'success',
        thirdPartyStatus,
        submissionId, // store submission ID as token for reference
        description
      );

      // Update transfers table with AQS submission details if applicable
      if (submissionId) {
        const transferDescription = `AQS Form Submission - Form ID: ${formId}, Submission ID: ${submissionId}, Agent: ${agent_name}, Commission ID: ${transactionId || 'N/A'}`;
        
        // Try to update transfers table if a related transfer record exists
        await updateTransfersTable(transferDescription, submissionId);
      }

      logger.info('AQS form submission log updated to success', {
        transactionId,
        submissionId,
        agentId: agent_id
      });
    } catch (logError) {
      logger.error('Error updating AQS form submission log', {
        error: logError.message,
        submissionId,
        agentId: agent_id
      });
      // Don't fail the form submission if logging fails
    }

    return res.status(201).json(createResponse(
      true,
      'data_collection.form_submitted_successfully',
      {
        ...response.data,
        dbId: dbRecord?.id,
        status: 'processing',
        commission: commissionResult ? {
          success: commissionResult.success,
          message: commissionResult.message,
          data: commissionResult.data,
          error: commissionResult.error
        } : null
      },
      language
    ));

  } catch (error) {
    logger.error('Error submitting form data', {
      error: error.message,
      status: error.response?.status,
      data: error.response?.data,
      dbId: dbRecord?.id
    });

    // Update the log entry to failed status
    try {
      const errorDescription = `AQS Form Submission Failed - Form ID: ${req.params.formId}, Error: ${error.message}, Agent: ${agent_name}`;
      
      // Update with null transaction ID (since we don't have a commission ID on failure)
      await updateLogs(
        null, // Use null to find and update the pending entry
        'failed',
        'failed',
        null, // no token on failure
        errorDescription
      );

      logger.info('Failed AQS form submission log updated', {
        formId: req.params.formId,
        agentId: agent_id,
        error: error.message
      });
    } catch (logError) {
      logger.error('Error updating failed AQS form submission log', {
        error: logError.message,
        formId: req.params.formId
      });
    }

    // Update database record with error status if it exists
    if (dbRecord) {
      try {
        const updateQuery = `
          UPDATE aqs_data_collection 
          SET status = ?, 
              errorMessage = ?,
              updatedAt = NOW()
          WHERE id = ?
        `;
        
        await sequelize.query(updateQuery, {
          replacements: [
            'failed',
            error.message || 'Unknown error occurred',
            dbRecord.id
          ]
        });

        logger.info('Form submission marked as failed in database', {
          dbId: dbRecord.id,
          error: error.message
        });
      } catch (dbError) {
        logger.error('Error updating failed form submission in database', {
          error: dbError.message,
          dbId: dbRecord?.id
        });
      }
    }

    if (error.response?.status === 400) {
      return res.status(400).json(
        createErrorResponse(
          'data_collection.invalid_form_data',
          req.language || 'en',
          400,
          { details: error.response?.data?.details }
        )
      );
    }

    if (error.response?.status === 401) {
      return res.status(401).json(
        createErrorResponse(
          'data_collection.authentication_failed',
          req.language || 'en',
          401
        )
      );
    }

    if (error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT') {
      return res.status(503).json(
        createErrorResponse(
          'data_collection.service_unavailable',
          req.language || 'en',
          503
        )
      );
    }

    return res.status(500).json(
      createErrorResponse(
        'common.server_error',
        req.language || 'en',
        500,
        { error: error.message, requestId: req.id }
      )
    );
  }
};

/**
 * Get KoboToolbox Export Data Endpoint
 * GET /kobo/export-data
 * Retrieves CSV data from KoboToolbox and converts it to JSON
 */
export const getKoboExportData = async (req, res) => {
  try {
    const language = req.language || 'en';
    
    logger.info('Fetching KoboToolbox export data', {
      language,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    // KoboToolbox API endpoint
    const koboApiUrl = 'https://kf.kobotoolbox.org/api/v2/assets/adpR5r7wZLcvMJWwryEpac/export-settings/esg4hDCwPd2Cbs3FmKDApbY/data.csv';
    
    // Check for KoboToolbox API token
    const koboToken = process.env.KOBO_API_TOKEN;
    if (!koboToken) {
      logger.warn('KOBO_API_TOKEN not configured in environment variables');
    }

    // Prepare headers
    const headers = {
      'Accept': 'text/csv',
    };

    // Add authorization if token is available
    if (koboToken) {
      headers['Authorization'] = `Token ${koboToken}`;
    }
    
    // Fetch CSV from KoboToolbox
    const response = await axios.get(koboApiUrl, {
      headers,
      timeout: 30000, // 30 second timeout
      responseType: 'text'
    });

    logger.info('KoboToolbox CSV fetched successfully', {
      dataLength: response.data?.length || 0
    });

    // Detect delimiter (check if semicolon is more common than comma in first line)
    const firstLine = response.data.split('\n')[0] || '';
    const semicolonCount = (firstLine.match(/;/g) || []).length;
    const commaCount = (firstLine.match(/,/g) || []).length;
    const delimiter = semicolonCount > commaCount ? ';' : ',';

    logger.info('CSV delimiter detected', { delimiter });

    // Parse CSV to JSON with flexible options for KoboToolbox format
    const records = parse(response.data, {
      columns: true, // Use first row as column headers
      skip_empty_lines: true,
      trim: true,
      cast: false, // Don't auto-cast to preserve data integrity
      cast_date: false,
      relax_quotes: true, // Allow quotes to appear in unquoted fields
      relax_column_count: true, // Don't require consistent column count
      escape: '\\', // Handle escaped characters
      quote: '"', // Quote character
      delimiter: delimiter, // Auto-detected delimiter
      skip_records_with_error: false // Don't skip records with errors, report them
    });

    logger.info('KoboToolbox data retrieved and parsed successfully', {
      language,
      recordsCount: records.length
    });

    return res.status(200).json(createResponse(
      true,
      'data_collection.kobo_data_retrieved_successfully',
      {
        totalRecords: records.length,
        data: records
      },
      language
    ));

  } catch (error) {
    logger.error('Error fetching KoboToolbox export data', {
      error: error.message,
      stack: error.stack,
      status: error.response?.status,
      statusText: error.response?.statusText,
      data: error.response?.data,
      url: error.config?.url
    });

    // Handle specific error cases
    if (error.response?.status === 401 || error.response?.status === 403) {
      return res.status(401).json(
        createErrorResponse(
          'data_collection.authentication_failed',
          req.language || 'en',
          401,
          { message: 'KoboToolbox authentication failed. Please check your API token.' }
        )
      );
    }

    if (error.response?.status === 404) {
      return res.status(404).json(
        createErrorResponse(
          'data_collection.export_not_found',
          req.language || 'en',
          404,
          { message: 'KoboToolbox export not found. Please verify the asset ID and export settings ID.' }
        )
      );
    }

    if (error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT') {
      return res.status(503).json(
        createErrorResponse(
          'data_collection.service_unavailable',
          req.language || 'en',
          503,
          { message: 'KoboToolbox service is unavailable or connection timed out.' }
        )
      );
    }

    // CSV parsing error
    if (error.code === 'CSV_PARSE_ERROR' || error.name === 'CsvError') {
      return res.status(422).json(
        createErrorResponse(
          'data_collection.csv_parse_error',
          req.language || 'en',
          422,
          { message: 'Failed to parse CSV data from KoboToolbox.' }
        )
      );
    }

    return res.status(500).json(
      createErrorResponse(
        'common.server_error',
        req.language || 'en',
        500,
        {
          error: error.message,
          requestId: req.id
        }
      )
    );
  }
};

/**
 * Get All AQS Data Collection Records
 * GET /aqs/data/collected
 * Retrieves all records from the aqs_data_collection table
 * Supports optional filtering, pagination, and sorting
 */
export const getAllAqsData = async (req, res) => {
  try {
    const language = req.language || 'en';
    
    // Extract query parameters for filtering, pagination, and sorting
    const {
      page = 1,
      limit = 50,
      sortBy = 'createdAt',
      sortOrder = 'DESC',
      status,
      formId,
      customerId,
      agentId,
      submissionId,
      startDate,
      endDate
    } = req.query;

    // Calculate offset for pagination
    const offset = (parseInt(page) - 1) * parseInt(limit);
    const limitValue = parseInt(limit);

    logger.info('Fetching AQS data collection records', {
      page,
      limit,
      sortBy,
      sortOrder,
      status,
      formId,
      customerId,
      agentId,
      submissionId,
      startDate,
      endDate,
      ip: req.ip,
      timestamp: new Date().toISOString()
    });

    // Build WHERE clause dynamically based on filters
    const whereClauses = [];
    const replacements = [];

    if (status) {
      whereClauses.push('status = ?');
      replacements.push(status);
    }

    if (formId) {
      whereClauses.push('formId = ?');
      replacements.push(formId);
    }

    if (customerId) {
      whereClauses.push('customerId = ?');
      replacements.push(customerId);
    }

    if (agentId) {
      whereClauses.push('agentId = ?');
      replacements.push(agentId);
    }

    if (submissionId) {
      whereClauses.push('submissionId = ?');
      replacements.push(submissionId);
    }

    if (startDate) {
      whereClauses.push('submittedAt >= ?');
      replacements.push(new Date(startDate));
    }

    if (endDate) {
      whereClauses.push('submittedAt <= ?');
      replacements.push(new Date(endDate));
    }

    const whereClause = whereClauses.length > 0 
      ? `WHERE ${whereClauses.join(' AND ')}` 
      : '';

    // Validate sort column to prevent SQL injection
    const allowedSortColumns = [
      'id', 'formId', 'customerId', 'agentId', 'status', 
      'submissionId', 'submittedAt', 'updatedAt', 'createdAt',
      'formTitle', 'organizationName', 'validationStatus'
    ];
    
    const validSortBy = allowedSortColumns.includes(sortBy) ? sortBy : 'submittedAt';
    const validSortOrder = sortOrder.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    // Build the main query with pagination
    const query = `
      SELECT 
        id,
        formId,
        customerId,
        agentId,
        formData,
        status,
        thirdPartyStatus,
        submissionId,
        externalResponse,
        formTitle,
        formDescription,
        organizationId,
        organizationName,
        syncStatus,
        submitterType,
        submitterDisplay,
        submitterApiKeyName,
        validationStatus,
        validationErrors,
        workflowCurrentStep,
        workflowSteps,
        isFlagged,
        apiKeyName,
        externalId,
        errorMessage,
        submittedAt,
        processedAt,
        completedAt,
        createdAt,
        updatedAt
      FROM aqs_data_collection
      ${whereClause}
      ORDER BY ${validSortBy} ${validSortOrder}
      LIMIT ? OFFSET ?
    `;

    // Build count query for pagination metadata
    const countQuery = `
      SELECT COUNT(*) as total
      FROM aqs_data_collection
      ${whereClause}
    `;

    // Execute both queries
    const [records, countResult] = await Promise.all([
      sequelize.query(query, {
        replacements: [...replacements, limitValue, offset],
        type: sequelize.QueryTypes.SELECT
      }),
      sequelize.query(countQuery, {
        replacements: replacements,
        type: sequelize.QueryTypes.SELECT
      })
    ]);

    const totalRecords = countResult[0]?.total || 0;
    const totalPages = Math.ceil(totalRecords / limitValue);

    // Helper function to safely parse JSON fields
    const safeJsonParse = (value, fieldName) => {
      if (!value) return null;
      
      // If it's already an object, return it
      if (typeof value === 'object') return value;
      
      // If it's a string, try to parse it
      if (typeof value === 'string') {
        // Check if it looks like valid JSON (starts with { or [)
        const trimmed = value.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try {
            return JSON.parse(value);
          } catch (e) {
            logger.warn(`Failed to parse JSON for field ${fieldName}`, {
              fieldName,
              valuePreview: value.substring(0, 100),
              error: e.message
            });
            // Return the original string if it's not valid JSON
            return value;
          }
        }
        // Return as is for non-JSON strings
        return value;
      }
      
      return value;
    };

    // Parse JSON fields with error handling
    const processedRecords = records.map(record => ({
      ...record,
      formData: safeJsonParse(record.formData, 'formData'),
      externalResponse: safeJsonParse(record.externalResponse, 'externalResponse'),
      validationErrors: safeJsonParse(record.validationErrors, 'validationErrors'),
      workflowSteps: safeJsonParse(record.workflowSteps, 'workflowSteps'),
      submitterDisplay: safeJsonParse(record.submitterDisplay, 'submitterDisplay')
    }));

    logger.info('AQS data collection records retrieved successfully', {
      recordsCount: records.length,
      totalRecords,
      page,
      totalPages,
      language
    });

    return res.status(200).json(createResponse(
      true,
      'AQS data collection records retrieved successfully',
      {
        data: processedRecords,
        pagination: {
          currentPage: parseInt(page),
          totalPages,
          totalRecords,
          recordsPerPage: limitValue,
          hasNextPage: parseInt(page) < totalPages,
          hasPreviousPage: parseInt(page) > 1
        },
        filters: {
          status: status || null,
          formId: formId || null,
          customerId: customerId || null,
          agentId: agentId || null,
          submissionId: submissionId || null,
          startDate: startDate || null,
          endDate: endDate || null
        }
      },
      language
    ));

  } catch (error) {
    logger.error('Error fetching AQS data collection records', {
      error: error.message,
      stack: error.stack,
      ip: req.ip
    });

    return res.status(500).json(
      createErrorResponse(
        'common.server_error',
        req.language || 'en',
        500,
        {
          error: error.message,
          requestId: req.id
        }
      )
    );
  }
};