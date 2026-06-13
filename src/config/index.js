const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  env: process.env.NODE_ENV || 'development',

  mongodb: {
    uri: process.env.MONGODB_URI || 'mongodb://localhost:27017/iot_log_analytics',
    options: {
      maxPoolSize: parseInt(process.env.MONGODB_POOL_SIZE || '20', 10),
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    }
  },

  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
    max: parseInt(process.env.RATE_LIMIT_MAX || '1000', 10),
  },

  logRetentionDays: parseInt(process.env.LOG_RETENTION_DAYS || '90', 10),
  alertCheckIntervalMs: parseInt(process.env.ALERT_CHECK_INTERVAL_MS || '60000', 10),

  logLevels: ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'],

  pagination: {
    defaultPage: 1,
    defaultPageSize: 20,
    maxPageSize: 500,
  }
};

module.exports = config;
