const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const config = require('./config');
const { logger } = require('./db/connection');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const logsRoutes = require('./routes/logs');
const devicesRoutes = require('./routes/devices');
const alertsRoutes = require('./routes/alerts');
const statsRoutes = require('./routes/stats');
const exportRoutes = require('./routes/export');

const createApp = () => {
  const app = express();

  app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  }));

  app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['Content-Disposition', 'X-Export-Total', 'X-Log-Count', 'X-Fragment-Id'],
    credentials: true,
  }));

  const apiLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    message: {
      success: false,
      error: 'RATE_LIMITED',
      message: '请求过于频繁，请稍后再试',
    },
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  const writeLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 5000,
    message: {
      success: false,
      error: 'WRITE_RATE_LIMITED',
      message: '写入请求过于频繁',
    },
  });
  app.use('/api/logs', writeLimiter);

  app.use(express.json({
    limit: '10mb',
  }));

  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  app.use((req, _res, next) => {
    req.requestId = req.headers['x-request-id'] || `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const start = Date.now();
    req._startTime = start;
    logger.info(`[${req.method}] ${req.path} requestId=${req.requestId}`);
    _res.on('finish', () => {
      const duration = Date.now() - start;
      logger.info(`[${req.method}] ${req.path} status=${_res.statusCode} duration=${duration}ms requestId=${req.requestId}`);
    });
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({
      success: true,
      data: {
        status: 'ok',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        version: process.env.npm_package_version || '1.0.0',
        environment: config.env,
      },
    });
  });

  app.get('/api', (_req, res) => {
    res.json({
      success: true,
      data: {
        name: 'IoT Log Analytics Platform API',
        version: '1.0.0',
        endpoints: {
          logs: {
            write: 'POST /api/logs',
            writeBatch: 'POST /api/logs/batch',
            search: 'GET /api/logs/search',
            getById: 'GET /api/logs/:id',
            updateNote: 'PATCH /api/logs/:id/note',
            batchResolve: 'PATCH /api/logs/resolve/batch',
          },
          devices: {
            list: 'GET /api/devices',
            getById: 'GET /api/devices/:deviceId',
            update: 'PATCH /api/devices/:deviceId',
            delete: 'DELETE /api/devices/:deviceId',
            eventChain: 'GET /api/devices/:deviceId/event-chain',
            logVolume: 'GET /api/devices/log-volume',
          },
          alerts: {
            listSubs: 'GET /api/alerts/subscriptions',
            createSub: 'POST /api/alerts/subscriptions',
            updateSub: 'PATCH /api/alerts/subscriptions/:subscriptionId',
            deleteSub: 'DELETE /api/alerts/subscriptions/:subscriptionId',
            listRecords: 'GET /api/alerts/records',
            updateRecord: 'PATCH /api/alerts/records/:alertId/status',
            check: 'POST /api/alerts/check',
          },
          stats: {
            overview: 'GET /api/stats/overview',
            errorsAggregate: 'GET /api/stats/errors/aggregate',
            daily: 'GET /api/stats/daily',
            generateDaily: 'POST /api/stats/daily/generate[/:date]',
            devicesRanking: 'GET /api/stats/devices/ranking',
          },
          export: {
            json: 'GET /api/export/json',
            csv: 'GET /api/export/csv',
            zip: 'GET /api/export/zip',
            troubleshootByLog: 'GET /api/export/troubleshoot/log/:logId',
            troubleshootByTrace: 'GET /api/export/troubleshoot/trace/:traceId',
          },
        },
      },
    });
  });

  app.use('/api/logs', logsRoutes);
  app.use('/api/devices', devicesRoutes);
  app.use('/api/alerts', alertsRoutes);
  app.use('/api/stats', statsRoutes);
  app.use('/api/export', exportRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};

module.exports = { createApp };
