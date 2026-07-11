import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
dotenv.config();

import logger from './utils/logger.js';
import errorHandler from './middleware/errorHandler.js';
import disbursementRouter from './routes/disbursement-routes.js';
import bankAccountRouter from './routes/bankAccount-routes.js';
import notificationRouter from './routes/notification-routes.js';
import webhookRouter from './routes/webhook-routes.js';
import { startDisbursementStatusChecker } from './jobs/disbursementStatusChecker.js';
import { startWebhookRetryJob } from './jobs/webhookRetryJob.js';

const app = express();
const PORT = process.env.PORT || 4014;

app.use(helmet());
app.use(cors({ origin: (process.env.CORS_ORIGIN || '').split(',').map(o => o.trim()) }));
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'disbursement-service', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/disbursements',  disbursementRouter);
app.use('/api/bank-accounts',  bankAccountRouter);
app.use('/api/disbursements/notification',   notificationRouter);
app.use('/api/webhooks', webhookRouter);

app.use(errorHandler);

const gracefulShutdown = () => {
  logger.info('Shutting down disbursement-service gracefully...');
  process.exit(0);
};
process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT',  gracefulShutdown);

app.listen(PORT, () => {
  logger.info(`disbursement-service running on port ${PORT}`);
  logger.info(`Environment: ${process.env.NODE_ENV}`);
  startDisbursementStatusChecker();
  startWebhookRetryJob();
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Rejection:', reason?.message || reason);
});
