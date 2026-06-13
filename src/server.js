const cron = require('node-cron');
const { createApp } = require('./app');
const { connectDB, logger } = require('./db/connection');
const config = require('./config');
const { triggerAlertCheck } = require('./controllers/alertController');
const { generateDailyStat } = require('./controllers/statsController');
const { getStartOfDay, getEndOfDay } = require('./utils/helpers');

const startScheduledTasks = () => {
  const alertCron = cron.schedule(
    `*/${Math.max(1, Math.round(config.alertCheckIntervalMs / 60000))} * * * *`,
    async () => {
      try {
        logger.info('定时任务: 运行告警检测');
        const req = { body: {} };
        const res = {
          json: () => {},
        };
        await triggerAlertCheck(req, res, () => {});
      } catch (err) {
        logger.error('告警检测定时任务失败:', err);
      }
    }
  );
  logger.info(`已注册告警检测定时任务 (每 ${Math.max(1, Math.round(config.alertCheckIntervalMs / 60000))} 分钟)`);

  const dailyStatCron = cron.schedule('0 5 * * *', async () => {
    try {
      logger.info('定时任务: 生成昨日统计数据');
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      await generateDailyStat(getStartOfDay(yesterday), getEndOfDay(yesterday));
      logger.info('昨日统计数据生成完成');
    } catch (err) {
      logger.error('日统计生成定时任务失败:', err);
    }
  });
  logger.info('已注册日统计生成定时任务 (每日 00:05)');

  const deviceStatusCron = cron.schedule('*/10 * * * *', async () => {
    try {
      const Device = require('./models/Device');
      const threshold = new Date(Date.now() - 15 * 60 * 1000);
      const result = await Device.updateMany(
        { lastSeenAt: { $lt: threshold }, status: 'online' },
        { $set: { status: 'offline' } }
      );
      if (result.modifiedCount > 0) {
        logger.info(`设备离线检测: ${result.modifiedCount} 台设备标记为离线`);
      }
    } catch (err) {
      logger.error('设备状态检测失败:', err);
    }
  });
  logger.info('已注册设备状态检测定时任务 (每 10 分钟)');

  return { alertCron, dailyStatCron, deviceStatusCron };
};

const startServer = async () => {
  try {
    await connectDB();

    const app = createApp();

    const server = app.listen(config.port, () => {
      logger.info(`╔════════════════════════════════════════════════════════════╗`);
      logger.info(`║  物联网日志分析平台后端服务启动成功                        ║`);
      logger.info(`╠════════════════════════════════════════════════════════════╣`);
      logger.info(`║  环境:     ${config.env.padEnd(49)}║`);
      logger.info(`║  端口:     ${String(config.port).padEnd(49)}║`);
      logger.info(`║  健康检查: http://localhost:${String(config.port).padEnd(33)}/health ║`);
      logger.info(`║  API 入口: http://localhost:${String(config.port).padEnd(33)}/api    ║`);
      logger.info(`╚════════════════════════════════════════════════════════════╝`);
    });

    const scheduledTasks = startScheduledTasks();

    const gracefulShutdown = async (signal) => {
      logger.info(`收到 ${signal} 信号，开始优雅关闭...`);
      Object.values(scheduledTasks).forEach((task) => task?.stop());
      server.close(async () => {
        logger.info('HTTP 服务已关闭');
        const mongoose = require('mongoose');
        await mongoose.connection.close();
        logger.info('数据库连接已关闭');
        process.exit(0);
      });
      setTimeout(() => {
        logger.error('强制关闭超时，立即退出');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        logger.error(`端口 ${config.port} 已被占用，请更换端口或停止占用进程`);
      } else {
        logger.error('服务器错误:', err);
      }
      process.exit(1);
    });

    return server;
  } catch (error) {
    logger.error('服务启动失败:', error);
    process.exit(1);
  }
};

if (require.main === module) {
  startServer();
}

module.exports = { startServer, startScheduledTasks };
