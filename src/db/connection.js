const mongoose = require('mongoose');
const config = require('../config');
const winston = require('winston');

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      ),
    }),
  ],
});

async function connectDB() {
  try {
    await mongoose.connect(config.mongodb.uri, config.mongodb.options);
    logger.info('MongoDB 连接成功:', config.mongodb.uri);
    return mongoose.connection;
  } catch (error) {
    logger.error('MongoDB 连接失败:', error.message);
    throw error;
  }
}

mongoose.connection.on('error', (err) => {
  logger.error('MongoDB 连接错误:', err);
});

mongoose.connection.on('disconnected', () => {
  logger.warn('MongoDB 连接断开');
});

mongoose.connection.on('reconnected', () => {
  logger.info('MongoDB 重新连接成功');
});

process.on('SIGINT', async () => {
  await mongoose.connection.close();
  logger.info('MongoDB 连接已关闭 (SIGINT)');
  process.exit(0);
});

module.exports = { connectDB, logger };
