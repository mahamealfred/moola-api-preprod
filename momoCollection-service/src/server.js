import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import errorHandler from "./middleware/errorHandler.js";
import notificationRouter from "./routes/notification-routes.js";
import moneyCollectionRouter from "./routes/moneycollection-routes.js";
import { i18nManager, sharedConfig, loggerConfig } from "@moola/shared";
import { startTransactionStatusChecker } from "./jobs/transactionStatusChecker.js";
import swaggerUi from "swagger-ui-express";
import swaggerDocument from "./docs/openapi.js";
import createServiceFeeRouter from "./routes/serviceFee-routes.js";
import createServiceFeeController from "./controllers/serviceFee-controller.js";
dotenv.config();

// Initialize shared configuration
const { database, redis, logger, config } = await sharedConfig.init({
  serviceName: 'datacollection-service',
  enableDatabase: true,
  enableRedis: true,
  requiredConfig: ['database.name', 'database.user', 'redis.url']
});

// Initialize i18n
await i18nManager.init();

const app = express();
const PORT = process.env.PORT || 4009;

// Security and parsing middleware
app.use(helmet());
app.use(cors({
  origin: config.server.corsOrigin
}));

// Capture raw body for webhook signature verification BEFORE JSON parsing
app.use(express.json({
  limit: config.server.bodyLimit,
  verify: (req, res, buf, encoding) => {
    req.rawBody = buf.toString(encoding || 'utf8');
  }
}));

// Add shared middleware
app.use(loggerConfig.getRequestLogger());
app.use(i18nManager.middleware());

// Health check endpoint
app.get('/health', async (req, res) => {
  try {
    const health = await sharedConfig.healthCheck();
    res.json({
      status: 'ok',
      service: 'datacollection-service',
      timestamp: new Date().toISOString(),
      ...health
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      service: 'datacollection-service',
      error: error.message
    });
  }
});

// Swagger docs
app.get('/openapi.json', (req, res) => {
  res.json(swaggerDocument);
});
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Routes
app.use("/api/collection", notificationRouter);
app.use("/api/thirdparty/collection", moneyCollectionRouter);

// Use the already-initialized database instance from sharedConfig.init
const sequelize = database;
const serviceFeeController = createServiceFeeController(sequelize);
const serviceFeeRouter = createServiceFeeRouter(serviceFeeController);
app.use("/api/thirdparty/service-fee", serviceFeeRouter);

// Error handler
app.use(errorHandler);

// Graceful shutdown
const gracefulShutdown = async () => {
  logger.info('Received shutdown signal, closing server gracefully...');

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
  logger.info(`Momo Collection service running on port ${PORT}`);
  logger.info(`Environment: ${config.server.env}`);
  logger.info(`CORS Origin: ${config.server.corsOrigin}`);

  startTransactionStatusChecker();
  logger.info('Transaction status checker background job started');
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Rejection:', reason?.message || reason);
});
