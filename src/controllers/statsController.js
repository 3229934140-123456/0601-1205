const { validationResult } = require('express-validator');
const Log = require('../models/Log');
const Device = require('../models/Device');
const DailyStat = require('../models/DailyStat');
const AlertRecord = require('../models/AlertRecord');
const config = require('../config');
const {
  formatDate,
  getStartOfDay,
  getEndOfDay,
  parseTimeRange,
  createError,
  asyncHandler,
  escapeRegExp,
} = require('../utils/helpers');

const validate = (req) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw errors;
  }
};

const aggregateErrorTypes = asyncHandler(async (req, res) => {
  validate(req);

  const timeRange = parseTimeRange(req.query);
  const start = timeRange.start || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const end = timeRange.end || new Date();

  const matchStage = {
    timestamp: { $gte: start, $lte: end },
    level: { $in: ['ERROR', 'FATAL'] },
  };

  if (req.query.deviceId) {
    matchStage.deviceId = req.query.deviceId;
  }
  if (req.query.deviceIds && req.query.deviceIds.length > 0) {
    const ids = Array.isArray(req.query.deviceIds)
      ? req.query.deviceIds
      : req.query.deviceIds.split(',');
    matchStage.deviceId = { $in: ids };
  }
  if (req.query.deviceType) {
    matchStage.deviceType = req.query.deviceType;
  }
  if (req.query.ignoreResolved === 'true') {
    matchStage.resolved = false;
  }

  const topN = Math.min(100, parseInt(req.query.topN || '50', 10));

  const byEventCode = await Log.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: { eventCode: { $ifNull: ['$eventCode', 'UNKNOWN'] } },
        count: { $sum: 1 },
        affectedDevices: { $addToSet: '$deviceId' },
        firstSeen: { $min: '$timestamp' },
        lastSeen: { $max: '$timestamp' },
        sampleLogs: { $push: { _id: '$_id', message: '$message', timestamp: '$timestamp', deviceId: '$deviceId' } },
        levelBreakdown: {
          $push: { level: '$level' },
        },
      },
    },
    {
      $project: {
        _id: 0,
        eventCode: '$_id.eventCode',
        count: 1,
        affectedDevices: { $size: '$affectedDevices' },
        firstSeen: 1,
        lastSeen: 1,
        sampleLogs: { $slice: ['$sampleLogs', 5] },
        errorCount: {
          $size: {
            $filter: {
              input: '$levelBreakdown',
              as: 'lb',
              cond: { $eq: ['$$lb.level', 'ERROR'] },
            },
          },
        },
        fatalCount: {
          $size: {
            $filter: {
              input: '$levelBreakdown',
              as: 'lb',
              cond: { $eq: ['$$lb.level', 'FATAL'] },
            },
          },
        },
      },
    },
    { $sort: { count: -1 } },
    { $limit: topN },
  ]);

  const byMessagePattern = await Log.aggregate([
    { $match: matchStage },
    {
      $addFields: {
        messageGroup: {
          $regexFindAll: {
            input: '$message',
            regex: '([A-Za-z_][A-Za-z0-9_]*(?:Error|Exception|Failed|Timeout|Denied|Rejected|Invalid|Missing|Unavailable|Disconnected))',
          },
        },
      },
    },
    { $unwind: { path: '$messageGroup', preserveNullAndEmptyArrays: true } },
    {
      $project: {
        pattern: { $ifNull: [{ $arrayElemAt: ['$messageGroup.captures', 0] }, 'OTHER'] },
        message: 1,
        deviceId: 1,
        timestamp: 1,
      },
    },
    {
      $group: {
        _id: '$pattern',
        count: { $sum: 1 },
        affectedDevices: { $addToSet: '$deviceId' },
        lastSeen: { $max: '$timestamp' },
        sampleMessages: { $addToSet: '$message' },
      },
    },
    {
      $project: {
        _id: 0,
        pattern: '$_id',
        count: 1,
        affectedDevices: { $size: '$affectedDevices' },
        lastSeen: 1,
        sampleMessages: { $slice: ['$sampleMessages', 3] },
      },
    },
    { $sort: { count: -1 } },
    { $limit: 30 },
  ]);

  const totalCount = await Log.countDocuments(matchStage);

  const byLevel = await Log.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: '$level',
        count: { $sum: 1 },
      },
    },
  ]);

  const levelBreakdown = { ERROR: 0, FATAL: 0 };
  byLevel.forEach((s) => { levelBreakdown[s._id] = s.count; });

  res.json({
    success: true,
    data: {
      period: { start, end },
      summary: {
        totalErrors: totalCount,
        errorCount: levelBreakdown.ERROR,
        fatalCount: levelBreakdown.FATAL,
        uniqueErrorTypes: byEventCode.length,
      },
      byEventCode,
      byMessagePattern,
      levelBreakdown,
    },
  });
});

const getDailyStats = asyncHandler(async (req, res) => {
  validate(req);

  const days = Math.min(365, Math.max(1, parseInt(req.query.days || '30', 10)));
  const end = getEndOfDay(new Date());
  const start = new Date(end);
  start.setDate(start.getDate() - days + 1);
  start.setHours(0, 0, 0, 0);

  const forceRegenerate = req.query.forceRegenerate === 'true';

  if (forceRegenerate || !(await DailyStat.findOne({ dateStr: formatDate(end) }))) {
    await generateDailyStat(start, end);
  }

  const stats = await DailyStat.find({
    date: { $gte: start, $lte: end },
  }).sort({ date: 1 }).lean();

  const todayStr = formatDate(new Date());
  const todayStat = stats.find((s) => s.dateStr === todayStr);
  if (!todayStat || todayStat.generatedAt < new Date(Date.now() - 30 * 60 * 1000)) {
    await generateDailyStat(getStartOfDay(new Date()), getEndOfDay(new Date()));
    const updatedToday = await DailyStat.findOne({ dateStr: todayStr }).lean();
    const idx = stats.findIndex((s) => s.dateStr === todayStr);
    if (idx >= 0) {
      stats[idx] = updatedToday;
    } else if (updatedToday) {
      stats.push(updatedToday);
      stats.sort((a, b) => new Date(a.date) - new Date(b.date));
    }
  }

  const summary = stats.reduce(
    (acc, s) => ({
      totalLogs: acc.totalLogs + s.totalLogs,
      errorLogs: acc.errorLogs + s.levelBreakdown.ERROR + s.levelBreakdown.FATAL,
      warnLogs: acc.warnLogs + s.levelBreakdown.WARN,
      avgDailyLogs: Math.round((acc.totalLogs + s.totalLogs) / stats.length),
      peakLogs: Math.max(acc.peakLogs, s.totalLogs),
      peakDate: s.totalLogs > acc.peakLogs ? s.dateStr : acc.peakDate,
      newAlerts: acc.newAlerts + s.newAlerts,
      resolvedAlerts: acc.resolvedAlerts + s.resolvedAlerts,
    }),
    {
      totalLogs: 0,
      errorLogs: 0,
      warnLogs: 0,
      avgDailyLogs: 0,
      peakLogs: 0,
      peakDate: '-',
      newAlerts: 0,
      resolvedAlerts: 0,
    }
  );
  summary.avgDailyLogs = stats.length ? Math.round(summary.totalLogs / stats.length) : 0;

  res.json({
    success: true,
    data: {
      period: { start, end, days },
      summary,
      dailyStats: stats,
    },
  });
});

const generateDailyStat = async (startDate, endDate) => {
  const current = new Date(startDate);
  const end = new Date(endDate);

  while (current <= end) {
    const dayStart = getStartOfDay(current);
    const dayEnd = getEndOfDay(current);
    const dateStr = formatDate(current);

    const logAgg = await Log.aggregate([
      {
        $match: {
          timestamp: { $gte: dayStart, $lte: dayEnd },
        },
      },
      {
        $facet: {
          levelBreakdown: [
            {
              $group: {
                _id: '$level',
                count: { $sum: 1 },
              },
            },
          ],
          devices: [
            {
              $group: {
                _id: { deviceId: '$deviceId', deviceName: '$deviceName' },
                errorCount: {
                  $sum: {
                    $cond: [
                      { $in: ['$level', ['ERROR', 'FATAL']] },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
            { $sort: { errorCount: -1 } },
            { $limit: 20 },
          ],
          eventCodes: [
            { $match: { eventCode: { $ne: '' } } },
            {
              $group: {
                _id: '$eventCode',
                count: { $sum: 1 },
              },
            },
            { $sort: { count: -1 } },
            { $limit: 20 },
          ],
          deviceTypes: [
            { $match: { deviceType: { $ne: '' } } },
            {
              $group: {
                _id: '$deviceType',
                count: { $sum: 1 },
              },
            },
          ],
          activeDevices: [
            {
              $group: {
                _id: '$deviceId',
              },
            },
          ],
        },
      },
    ]);

    const facet = logAgg[0] || {};
    const levelBreakdown = { DEBUG: 0, INFO: 0, WARN: 0, ERROR: 0, FATAL: 0 };
    facet.levelBreakdown?.forEach((lb) => {
      levelBreakdown[lb._id] = lb.count;
    });
    const totalLogs = Object.values(levelBreakdown).reduce((a, b) => a + b, 0);

    const deviceTypeBreakdown = {};
    facet.deviceTypes?.forEach((dt) => {
      deviceTypeBreakdown[dt._id] = dt.count;
    });

    const newAlerts = await AlertRecord.countDocuments({
      createdAt: { $gte: dayStart, $lte: dayEnd },
    });
    const resolvedAlerts = await AlertRecord.countDocuments({
      resolvedAt: { $gte: dayStart, $lte: dayEnd },
    });

    await DailyStat.findOneAndUpdate(
      { dateStr },
      {
        $set: {
          date: dayStart,
          dateStr,
          totalLogs,
          levelBreakdown,
          deviceCount: facet.devices?.length || 0,
          activeDevices: facet.activeDevices?.map((d) => d._id) || [],
          deviceTypeBreakdown,
          topEventCodes: facet.eventCodes?.map((e) => ({
            eventCode: e._id,
            count: e.count,
          })) || [],
          topErrorDevices: facet.devices?.filter((d) => d.errorCount > 0).map((d) => ({
            deviceId: d._id.deviceId,
            deviceName: d._id.deviceName,
            errorCount: d.errorCount,
          })) || [],
          newAlerts,
          resolvedAlerts,
          generatedAt: new Date(),
        },
      },
      { upsert: true }
    );

    current.setDate(current.getDate() + 1);
  }
};

const generateDailyStatRoute = asyncHandler(async (req, res) => {
  const { date } = req.params;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw createError(400, '日期格式错误，应为 YYYY-MM-DD', 'INVALID_DATE');
  }

  const start = date ? getStartOfDay(new Date(date)) : getStartOfDay(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000));
  const end = date ? getEndOfDay(new Date(date)) : getEndOfDay(new Date());

  await generateDailyStat(start, end);

  const stats = await DailyStat.find({
    date: { $gte: start, $lte: end },
  }).sort({ date: 1 }).lean();

  res.json({
    success: true,
    data: {
      generated: stats.length,
      period: { start, end },
      stats,
    },
    message: `已生成 ${stats.length} 天的统计数据`,
  });
});

const getOverviewStats = asyncHandler(async (req, res) => {
  const timeRange = parseTimeRange(req.query);
  const start = timeRange.start || new Date(Date.now() - 24 * 60 * 60 * 1000);
  const end = timeRange.end || new Date();

  const filter = {
    timestamp: { $gte: start, $lte: end },
  };

  const [
    totalLogs,
    levelStats,
    totalDevices,
    onlineDevices,
    activeDevicesCount,
    openAlerts,
    todayLogs,
  ] = await Promise.all([
    Log.countDocuments(filter),
    Log.aggregate([
      { $match: filter },
      {
        $group: {
          _id: '$level',
          count: { $sum: 1 },
        },
      },
    ]),
    Device.countDocuments({}),
    Device.countDocuments({ lastSeenAt: { $gte: new Date(Date.now() - 5 * 60 * 1000) } }),
    Log.aggregate([
      { $match: filter },
      { $group: { _id: '$deviceId' } },
      { $count: 'count' },
    ]),
    AlertRecord.countDocuments({ status: { $ne: 'resolved' } }),
    Log.countDocuments({
      timestamp: {
        $gte: getStartOfDay(new Date()),
        $lte: getEndOfDay(new Date()),
      },
    }),
  ]);

  const levelBreakdown = {};
  config.logLevels.forEach((lv) => { levelBreakdown[lv] = 0; });
  levelStats.forEach((s) => { levelBreakdown[s._id] = s.count; });

  const errorRate = totalLogs > 0
    ? Math.round(((levelBreakdown.ERROR + levelBreakdown.FATAL) / totalLogs) * 10000) / 100
    : 0;

  const hourlyTrend = await Log.aggregate([
    { $match: filter },
    {
      $group: {
        _id: {
          $dateToString: { format: '%Y-%m-%d %H:00', date: '$timestamp' },
        },
        count: { $sum: 1 },
        errors: {
          $sum: {
            $cond: [
              { $in: ['$level', ['ERROR', 'FATAL']] },
              1,
              0,
            ],
          },
        },
      },
    },
    { $sort: { _id: 1 } },
    { $limit: 48 },
  ]);

  res.json({
    success: true,
    data: {
      period: { start, end },
      counts: {
        totalLogs,
        todayLogs,
        totalDevices,
        onlineDevices,
        activeDevices: activeDevicesCount[0]?.count || 0,
        openAlerts,
      },
      levelBreakdown,
      errorRate: `${errorRate}%`,
      hourlyTrend: hourlyTrend.map((h) => ({
        hour: h._id,
        count: h.count,
        errors: h.errors,
      })),
    },
  });
});

const getDevicesRanking = asyncHandler(async (req, res) => {
  validate(req);

  const timeRange = parseTimeRange(req.query);
  const start = timeRange.start || new Date(Date.now() - 24 * 60 * 60 * 1000);
  const end = timeRange.end || new Date();

  const topN = Math.min(100, parseInt(req.query.topN || '20', 10));
  const sortBy = req.query.sortBy || 'errorCount';

  const ranking = await Log.aggregate([
    {
      $match: {
        timestamp: { $gte: start, $lte: end },
      },
    },
    {
      $group: {
        _id: {
          deviceId: '$deviceId',
          deviceName: '$deviceName',
          deviceType: '$deviceType',
        },
        totalLogs: { $sum: 1 },
        debugCount: { $sum: { $cond: [{ $eq: ['$level', 'DEBUG'] }, 1, 0] } },
        infoCount: { $sum: { $cond: [{ $eq: ['$level', 'INFO'] }, 1, 0] } },
        warnCount: { $sum: { $cond: [{ $eq: ['$level', 'WARN'] }, 1, 0] } },
        errorCount: { $sum: { $cond: [{ $in: ['$level', ['ERROR', 'FATAL']] }, 1, 0] } },
        lastSeenAt: { $max: '$timestamp' },
        eventCodes: { $addToSet: '$eventCode' },
      },
    },
    { $sort: { [sortBy]: -1 } },
    { $limit: topN },
  ]);

  const result = ranking.map((r) => ({
    deviceId: r._id.deviceId,
    deviceName: r._id.deviceName,
    deviceType: r._id.deviceType,
    totalLogs: r.totalLogs,
    debugCount: r.debugCount,
    infoCount: r.infoCount,
    warnCount: r.warnCount,
    errorCount: r.errorCount,
    errorRate: Math.round((r.errorCount / r.totalLogs) * 10000) / 100,
    lastSeenAt: r.lastSeenAt,
    uniqueEventCodes: r.eventCodes.filter(Boolean).length,
  }));

  res.json({
    success: true,
    data: {
      period: { start, end },
      sortBy,
      ranking: result,
    },
  });
});

module.exports = {
  aggregateErrorTypes,
  getDailyStats,
  generateDailyStatRoute,
  generateDailyStat,
  getOverviewStats,
  getDevicesRanking,
};
