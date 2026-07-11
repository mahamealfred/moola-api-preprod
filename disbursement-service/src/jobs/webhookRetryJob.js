import cron from 'node-cron';
import logger from '../utils/logger.js';
import { retryPendingWebhooks } from '../services/webhookService.js';

/**
 * Background job that retries failed webhook deliveries.
 * Runs every 2 minutes. The webhookService uses exponential back-off
 * and records nextRetryAt, so only due deliveries are picked up.
 */
export const startWebhookRetryJob = () => {
  cron.schedule('*/2 * * * *', async () => {
    logger.info('Running disbursement webhook retry job');
    await retryPendingWebhooks();
  });

  logger.info('Disbursement webhook retry job started — runs every 2 minutes');
};
