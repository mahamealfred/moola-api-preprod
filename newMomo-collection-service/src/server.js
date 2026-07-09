import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
dotenv.config();

import swaggerUi from 'swagger-ui-express';
import swaggerDocument from './docs/openapi.js';
import logger from './utils/logger.js';
import errorHandler from './middleware/errorHandler.js';
import collectionRouter from './routes/collection-routes.js';
import webhookRouter from './routes/webhook-routes.js';
import notificationRouter from './routes/notification-routes.js';
import serviceFeeRouter from './routes/serviceFee-routes.js';
import { startTransactionStatusChecker } from './jobs/transactionStatusChecker.js';
import { startWebhookRetryJob } from './jobs/webhookRetryJob.js';

const app = express();
const PORT = process.env.PORT || 4013;

app.use(helmet());
app.use(cors({ origin: (process.env.CORS_ORIGIN || '').split(',').map(o => o.trim()) }));

// Capture raw body for inbound webhook signature verification
app.use(express.json({
  verify: (req, _res, buf, encoding) => {
    req.rawBody = buf.toString(encoding || 'utf8');
  },
}));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'newmomo-collection-service', timestamp: new Date().toISOString() });
});

// Swagger UI — browse at http://localhost:4013/docs
app.get('/openapi.json', (_req, res) => res.json(swaggerDocument));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Routes
app.use('/api/collection', collectionRouter);
app.use('/api/webhooks', webhookRouter);
app.use('/api/collection/notification', notificationRouter);
app.use('/api/service-fee', serviceFeeRouter);

app.use(errorHandler);

const gracefulShutdown = () => {
  logger.info('Shutting down gracefully...');
  process.exit(0);
};
process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);

app.listen(PORT, () => {
  logger.info(`newMomo-collection-service running on port ${PORT}`);
  logger.info(`Environment: ${process.env.NODE_ENV}`);

  startTransactionStatusChecker();
  startWebhookRetryJob();
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Rejection:', reason?.message || reason);
});
