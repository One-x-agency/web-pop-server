import { createClient } from 'redis';
import env from '@/shared/configs/env.js';
import Logger from '@/shared/configs/logger.js';

const redisClient = createClient({
    url: env.REDIS_URL,
});

// Without a listener, a connection error is an unhandled 'error' event and
// crashes the process.
redisClient.on('error', (error) => {
    Logger.error(`Redis Client Error: ${error}`);
});

export default redisClient;
