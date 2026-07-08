import http from 'http';
import env from './shared/configs/env.js';
import app from './app.js';
import Logger from './shared/configs/logger.js';
import Socket from '@/socket.js';
import RedisClient from '@/shared/configs/redis.js';


const server = http.createServer(app);

const startServer = async () => {
    try {
        // node-redis v5 does not auto-connect; without this every OTP/registration
        // call fails with "The client is closed".
        await RedisClient.connect();
        await Socket.init(server);

        server.listen(env.PORT, () => {
            Logger.info(`Server is running on port ${env.PORT} in ${env.ENV} mode`);
        });
    } catch (error) {
        Logger.error('Failed to start server:', error);
        process.exit(1);
    }
};

startServer();

