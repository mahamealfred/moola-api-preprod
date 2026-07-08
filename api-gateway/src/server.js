
import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import proxy from "express-http-proxy";
import http from "http";
import https from "https";
import errorHandler from "./middleware/errorHandler.js";
import  { validateToken } from "./middleware/authMiddleware.js";
import { i18nManager, sharedConfig, loggerConfig } from "@moola/shared";
import swaggerUi from "swagger-ui-express";
import swaggerDocument from "./docs/openapi.js";

dotenv.config();

// Initialize shared configuration
const { database, redis, logger, config } = await sharedConfig.init({
  serviceName: 'api-gateway',
  enableDatabase: false, // API Gateway typically doesn't need direct DB access
  enableRedis: true
});

// Initialize i18n
await i18nManager.init();

const app = express();
const PORT = config.server.port || process.env.PORT ;

// Security and parsing middleware
app.use(helmet());
app.use(cors({
  origin: config.server.corsOrigin,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Language', 'Accept-Language'],
  exposedHeaders: ['X-Language']
}));
app.use(express.json({ limit: config.server.bodyLimit }));

// Add shared middleware
app.use(loggerConfig.getRequestLogger());
app.use(i18nManager.middleware());

// Add language forwarding middleware
app.use((req, res, next) => {
  // Ensure language headers are preserved for downstream services
  req.headers['x-language'] = req.language;
  next();
});

// Swagger docs
app.get('/openapi.json', (req, res) => {
  res.json(swaggerDocument);
});
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

const formatProxyError = (err) =>
  err.message || `${err.code || err.errno || 'UNKNOWN'} ${err.address ? `${err.address}:${err.port}` : ''}`.trim() || String(err);

const proxyOptions = {
  proxyReqPathResolver: (req) => {
    return req.originalUrl.replace(/^\/v1/, "/api");
  },
  proxyErrorHandler: (err, res, next) => {
    const detail = formatProxyError(err);
    logger.error(`Proxy error: ${detail}`, { code: err.code, address: err.address, port: err.port, path: res.req?.originalUrl });
    if (!res.headersSent) {
      res.status(502).json({ message: 'Service unavailable', error: detail });
    }
  },
};

//setting up proxy for our identity service
app.use(
  "/v1/agency/auth",
  proxy(process.env.IDENTITY_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      // Ensure language header is forwarded
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      logger.info(
        `Response received from Identity service: ${proxyRes.statusCode}`
      );

      return proxyResData;
    },
  })
);
//setting up proxy for our account service
app.use(
  "/v1/agency/accounts",
  validateToken,
  proxy(process.env.ACCOUNT_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";

      // Forward the Bearer token if present
      const bearerToken = srcReq.headers["authorization"];
      if (bearerToken) {
        proxyReqOpts.headers["Authorization"] = bearerToken;
      }

      // Ensure language header is forwarded
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }

      return proxyReqOpts;
    },

    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      logger.info(
        `Response received from Identity service: ${proxyRes.statusCode}`
      );
      return proxyResData;
    },
  })
);
//setting up proxy for our account service
app.use(
  "/v1/clients/payment",
  validateToken,
  proxy(process.env.CLIENT_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";

      // Forward the Bearer token if present
      const bearerToken = srcReq.headers["authorization"];
      if (bearerToken) {
        proxyReqOpts.headers["Authorization"] = bearerToken;
      }

      // Ensure language header is forwarded
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }

      return proxyReqOpts;
    },

    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      logger.info(
        `Response received from Client service: ${proxyRes.statusCode}`
      );
      return proxyResData;
    },
  })
);
//validation
app.use(
  "/v1/clients/validation",
  proxy(process.env.CLIENT_SERVICE_URL, proxyOptions)
);

//URUBUTO PAY PROXY
app.use(
  "/v1/thirdparty/urubutopay",
  //validateToken,
  proxy(process.env.URUBUTOPAY_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      // Forward authentication headers to collection-service
      if (srcReq.headers["x-api-key"]) {
        proxyReqOpts.headers["x-api-key"] = srcReq.headers["x-api-key"];
      }
      if (srcReq.headers["authorization"]) {
        proxyReqOpts.headers["authorization"] = srcReq.headers["authorization"];
      }
      if (srcReq.headers["x-signature"]) {
        proxyReqOpts.headers["x-signature"] = srcReq.headers["x-signature"];
      }
      // Ensure language header is forwarded
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      logger.info(
        `Response received from Urubuto Pay service: ${proxyRes.statusCode}`
      );

      return proxyResData;
    },
  })
);

//collection service proxy
app.use(
  "/v1/collection",
  //validateToken,
  proxy(process.env.DATACOLLECTION_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      // Forward authentication headers to collection-service
      if (srcReq.headers["x-api-key"]) {
        proxyReqOpts.headers["x-api-key"] = srcReq.headers["x-api-key"];
      }
      if (srcReq.headers["authorization"]) {
        proxyReqOpts.headers["authorization"] = srcReq.headers["authorization"];
      }
      if (srcReq.headers["x-signature"]) {
        proxyReqOpts.headers["x-signature"] = srcReq.headers["x-signature"];
      }
      // Ensure language header is forwarded
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      logger.info(
        `Response received from Data Collection service: ${proxyRes.statusCode}`
      );

      return proxyResData;
    },
  })
);

// SSE stream — express-http-proxy buffers the full body, which kills SSE.
// This dedicated handler pipes the response directly, bypassing the buffer.
app.get("/v1/newmomo/collection/:referenceId/status-stream", (req, res) => {
  const { referenceId } = req.params;
  const base = process.env.NEWMOMOCOLLECTION_SERVICE_URL;
  const token = req.query.token || (req.headers.authorization || '').replace('Bearer ', '');
  const path = `/api/collection/${encodeURIComponent(referenceId)}/status-stream${token ? `?token=${encodeURIComponent(token)}` : ''}`;

  const client = base && base.startsWith('https') ? https : http;
  const target = new URL(path, base);

  const proxyReq = client.get(
    { hostname: target.hostname, port: target.port, path: target.pathname + target.search },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
        Connection: 'keep-alive',
      });
      proxyRes.pipe(res, { end: true });
    }
  );

  proxyReq.on('error', (err) => {
    logger.error(`SSE proxy error: ${formatProxyError(err)}`, { referenceId, url: base });
    if (!res.headersSent) {
      res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }).flushHeaders();
      res.write(`data: ${JSON.stringify({ error: 'Service unavailable' })}\n\n`);
    }
    res.end();
  });

  req.on('close', () => proxyReq.destroy());
});

// newMomo collection service proxy — strips /newmomo prefix before forwarding
app.use(
  "/v1/newmomo",
  proxy(process.env.NEWMOMOCOLLECTION_SERVICE_URL, {
    proxyReqPathResolver: (req) => {
      // /v1/newmomo/collection/... → /api/collection/...
      return req.originalUrl.replace(/^\/v1\/newmomo/, "/api");
    },
    proxyErrorHandler: (err, res, next) => {
      const detail = formatProxyError(err);
      logger.error(`Proxy error (newMomo): ${detail}`, { code: err.code, address: err.address, port: err.port, url: process.env.NEWMOMOCOLLECTION_SERVICE_URL });
      if (!res.headersSent) {
        res.status(502).json({ message: 'Service unavailable', error: detail });
      }
    },
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      if (srcReq.headers["authorization"]) {
        proxyReqOpts.headers["authorization"] = srcReq.headers["authorization"];
      }
      if (srcReq.headers["x-api-key"]) {
        proxyReqOpts.headers["x-api-key"] = srcReq.headers["x-api-key"];
      }
      if (srcReq.headers["x-signature"]) {
        proxyReqOpts.headers["x-signature"] = srcReq.headers["x-signature"];
      }
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData) => {
      logger.info(`Response received from newMomo Collection service: ${proxyRes.statusCode}`);
      return proxyResData;
    },
  })
);


// /v1/thirdparty/collection/* → newMomo collection service /api/collection/*
app.use(
  "/v1/thirdparty/collection",
  proxy(process.env.NEWMOMOCOLLECTION_SERVICE_URL, {
    proxyReqPathResolver: (req) => {
      // /v1/thirdparty/collection/initiate → /api/collection/initiate
      return req.originalUrl.replace(/^\/v1\/thirdparty\/collection/, "/api/collection");
    },
    proxyErrorHandler: (err, res, next) => {
      const detail = formatProxyError(err);
      logger.error(`Proxy error (thirdparty/collection): ${detail}`, { code: err.code, address: err.address, port: err.port, url: process.env.NEWMOMOCOLLECTION_SERVICE_URL });
      if (!res.headersSent) {
        res.status(502).json({ message: 'Service unavailable', error: detail });
      }
    },
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      if (srcReq.headers["authorization"]) {
        proxyReqOpts.headers["authorization"] = srcReq.headers["authorization"];
      }
      if (srcReq.headers["x-api-key"]) {
        proxyReqOpts.headers["x-api-key"] = srcReq.headers["x-api-key"];
      }
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData) => {
      logger.info(`Response received from newMomo (thirdparty/collection): ${proxyRes.statusCode}`);
      return proxyResData;
    },
  })
);

// /v1/thirdparty/service-fee/* → newMomo collection service /api/service-fee/*
app.use(
  "/v1/thirdparty/service-fee",
  proxy(process.env.NEWMOMOCOLLECTION_SERVICE_URL, {
    proxyReqPathResolver: (req) => {
      // /v1/thirdparty/service-fee/agent/123 → /api/service-fee/agent/123
      return req.originalUrl.replace(/^\/v1\/thirdparty\/service-fee/, "/api/service-fee");
    },
    proxyErrorHandler: (err, res, next) => {
      const detail = formatProxyError(err);
      logger.error(`Proxy error (thirdparty/service-fee): ${detail}`, { code: err.code, address: err.address, port: err.port, url: process.env.NEWMOMOCOLLECTION_SERVICE_URL });
      if (!res.headersSent) {
        res.status(502).json({ message: 'Service unavailable', error: detail });
      }
    },
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      if (srcReq.headers["authorization"]) {
        proxyReqOpts.headers["authorization"] = srcReq.headers["authorization"];
      }
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData) => {
      logger.info(`Response received from newMomo (thirdparty/service-fee): ${proxyRes.statusCode}`);
      return proxyResData;
    },
  })
);

//setting up proxy for our payment service agency prod
app.use(
  "/v1/agency",
  //validateToken,
  proxy(process.env.AGENCY_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      // Ensure language header is forwarded
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      logger.info(
        `Response received from Agency service: ${proxyRes.statusCode}`
      );

      return proxyResData;
    },
  })
);

app.use(
  "/v1/agency/thirdpartyagency/services/execute",
  validateToken,
  proxy(process.env.AGENCY_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      // Ensure language header is forwarded
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      logger.info(
        `Response received from Agency service: ${proxyRes.statusCode}`
      );

      return proxyResData;
    },
  })
  
);


app.use(
  "/v1/agency/thirdpartyagency/services/transactions/history",
  validateToken,
  proxy(process.env.AGENCY_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      // Ensure language header is forwarded
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      logger.info(
        `Response received from Agency service: ${proxyRes.statusCode}`
      );

      return proxyResData;
    },
  })
  
);




//Test validation env config
app.use(
  "/v1/agencytest/thirdpartyagency/services/execute",
  validateToken,
  proxy(process.env.TEST_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      // Ensure language header is forwarded
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      logger.info(
        `Response received from Test service: ${proxyRes.statusCode}`
      );

      return proxyResData;
    },
  })
  
);


app.use(
  "/v1/agencytest/thirdpartyagency/services/transactions/history",
  validateToken,
  proxy(process.env.TEST_SERVICE_URL, {
    ...proxyOptions,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      // Ensure language header is forwarded
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData, userReq, userRes) => {
      logger.info(
        `Response received from Test service: ${proxyRes.statusCode}`
      );

      return proxyResData;
    },
  })
  
);
app.use(
  "/v1/agencytest",
  proxy(process.env.TEST_SERVICE_URL, proxyOptions)
);




// ── Disbursement service proxy (/v1/disbursement → disbursement-service /api/*) ──
app.use(
  "/v1/disbursement",
  proxy(process.env.DISBURSEMENT_SERVICE_URL, {
    proxyReqPathResolver: (req) => {
      return req.originalUrl.replace(/^\/v1\/disbursement/, "/api");
    },
    proxyErrorHandler: (err, res, next) => {
      const detail = formatProxyError(err);
      logger.error(`Proxy error (disbursement): ${detail}`, { code: err.code, url: process.env.DISBURSEMENT_SERVICE_URL });
      if (!res.headersSent) {
        res.status(502).json({ message: 'Disbursement service unavailable', error: detail });
      }
    },
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers["Content-Type"] = "application/json";
      if (srcReq.headers["authorization"]) {
        proxyReqOpts.headers["authorization"] = srcReq.headers["authorization"];
      }
      if (srcReq.headers["x-api-key"]) {
        proxyReqOpts.headers["x-api-key"] = srcReq.headers["x-api-key"];
      }
      if (srcReq.language) {
        proxyReqOpts.headers["x-language"] = srcReq.language;
      }
      return proxyReqOpts;
    },
    userResDecorator: (proxyRes, proxyResData) => {
      logger.info(`Response from disbursement-service: ${proxyRes.statusCode}`);
      return proxyResData;
    },
  })
);

// Health check endpoint
app.get('/health', async (req, res) => {
  try {
    const health = await sharedConfig.healthCheck();
    res.json({
      status: 'ok',
      service: 'api-gateway',
      timestamp: new Date().toISOString(),
      ...health
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      service: 'api-gateway',
      error: error.message
    });
  }
});

app.use(errorHandler);

// Graceful shutdown
const gracefulShutdown = async () => {
  logger.info('Received shutdown signal, closing API Gateway gracefully...');
  
  try {
    await sharedConfig.shutdown();
    process.exit(0);
  } catch (error) {
    logger.error('Error during graceful shutdown:', error);
    process.exit(1);
  }
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

app.listen(PORT, () => {
  logger.info(`API Gateway running on port ${PORT}`);
  logger.info(`Environment: ${config.server.env}`);
  logger.info(`CORS Origin: ${config.server.corsOrigin}`);
  logger.info(`Services: ${JSON.stringify(config.services)}`);
});

// Unhandled promise rejection
process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled Rejection:', reason?.message || reason);
});