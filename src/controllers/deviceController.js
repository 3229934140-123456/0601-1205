const { validationResult } = require('express-validator');
const Log = require('../models/Log');
const Device = require('../models/Device');
const config = require('../config');
const {
  parsePagination,
  parseTimeRange,
  buildPaginationResult,
  escapeRegExp,
  createError,
  asyncHandler,
} = require('../utils/helpers');

const validate = (req) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw errors;
  }
};

const getDeviceEventChain = asyncHandler(async (req, res) => {
  validate(req);

  const { deviceId } = req.params;
  const { page, pageSize, skip } = parsePagination(req.query, config.pagination);
  const timeRange = parseTimeRange(req.query);

  const device = await Device.findOne({ deviceId }).lean();
  if (!device && req.query.ignoreMissing !== 'true') {
    throw createError(404, '设备不存在', 'DEVICE_NOT_FOUND');
  }

  const filter = { deviceId };

  if (req.query.level) {
    const levels = Array.isArray(req.query.level)
      ? req.query.level
      : req.query.level.split(',');
    filter.level = { $in: levels.map((l) => l.toUpperCase()) };
  }
  if (req.query.eventCode) {
    filter.eventCode = req.query.eventCode;
  }
  if (req.query.traceId) {
    filter.traceId = req.query.traceId;
  }
  if (req.query.resolved !== undefined) {
    filter.resolved = req.query.resolved === 'true';
  }
  if (req.query.minLevel) {
    const levels = config.logLevels;
    const idx = levels.indexOf(req.query.minLevel.toUpperCase());
    if (idx >= 0) {
      filter.level = { $in: levels.slice(idx) };
    }
  }

  const timeFilter = {};
  if (timeRange.start) timeFilter.$gte = timeRange.start;
  if (timeRange.end) timeFilter.$lte = timeRange.end;
  if (Object.keys(timeFilter).length > 0) {
    filter.timestamp = timeFilter;
  }

  if (req.query.keyword) {
    const keyword = req.query.keyword.trim();
    if (keyword) {
      const escaped = escapeRegExp(keyword);
      filter.$or = [
        { message: { $regex: escaped, $options: 'i' } },
        { eventCode: { $regex: escaped, $options: 'i' } },
        { source: { $regex: escaped, $options: 'i' } },
      ];
    }
  }

  const sort = { timestamp: 1 };

  const [total, events] = await Promise.all([
    Log.countDocuments(filter),
    Log.find(filter).sort(sort).skip(skip).limit(pageSize).lean(),
  ]);

  const levelStats = await Log.aggregate([
    { $match: filter },
    {
      $group: {
        _id: '$level',
        count: { $sum: 1 },
      },
    },
  ]);

  const levelBreakdown = {};
  config.logLevels.forEach((level) => {
    levelBreakdown[level] = 0;
  });
  levelStats.forEach((s) => {
    levelBreakdown[s._id] = s.count;
  });

  const timeBuckets = await Log.aggregate([
    { $match: filter },
    {
      $bucketAuto: {
        groupBy: '$timestamp',
        buckets: Math.min(24, total > 0 ? 12 : 1),
        output: {
          count: { $sum: 1 },
        },
      },
    },
  ]);

  res.json({
    success: true,
    data: {
      device: device || { deviceId, deviceName: '未知设备', status: 'unknown' },
      ...buildPaginationResult(events, page, pageSize, total),
      levelBreakdown,
      timeDistribution: timeBuckets.map((b) => ({
        start: b._id.min,
        end: b._id.max,
        count: b.count,
      })),
    },
  });
});

const listDevices = asyncHandler(async (req, res) => {
  validate(req);

  const { page, pageSize, skip } = parsePagination(req.query, config.pagination);

  const filter = {};
  if (req.query.deviceId) {
    filter.deviceId = { $regex: escapeRegExp(req.query.deviceId), $options: 'i' };
  }
  if (req.query.deviceName) {
    filter.deviceName = { $regex: escapeRegExp(req.query.deviceName), $options: 'i' };
  }
  if (req.query.deviceType) {
    filter.deviceType = req.query.deviceType;
  }
  if (req.query.status) {
    filter.status = req.query.status;
  }
  if (req.query.onlineOnly === 'true') {
    const threshold = new Date(Date.now() - 5 * 60 * 1000);
    filter.lastSeenAt = { $gte: threshold };
  }

  const sortField = req.query.sortBy || 'lastSeenAt';
  const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;
  const sort = { [sortField]: sortOrder };

  const [total, devices] = await Promise.all([
    Device.countDocuments(filter),
    Device.find(filter).sort(sort).skip(skip).limit(pageSize).lean(),
  ]);

  const onlineThreshold = new Date(Date.now() - 5 * 60 * 1000);
  let onlineCount;
  let offlineCount;
  if (Object.keys(filter).length === 0) {
    [onlineCount, offlineCount] = await Promise.all([
      Device.countDocuments({ lastSeenAt: { $gte: onlineThreshold } }),
      Device.countDocuments({ lastSeenAt: { $lt: onlineThreshold } }),
    ]);
  }

  res.json({
    success: true,
    ...buildPaginationResult(devices, page, pageSize, total),
    summary: Object.keys(filter).length === 0 ? {
      online: onlineCount,
      offline: offlineCount,
      total,
    } : undefined,
  });
});

const getDeviceById = asyncHandler(async (req, res) => {
  const device = await Device.findOne({ deviceId: req.params.deviceId }).lean();
  if (!device) {
    throw createError(404, '设备不存在', 'DEVICE_NOT_FOUND');
  }

  const recentLogs = await Log.find({ deviceId: req.params.deviceId })
    .sort({ timestamp: -1 })
    .limit(10)
    .lean();

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const todayLogs = await Log.countDocuments({
    deviceId: req.params.deviceId,
    timestamp: { $gte: today, $lt: tomorrow },
  });

  const recentErrorCount = await Log.countDocuments({
    deviceId: req.params.deviceId,
    level: { $in: ['ERROR', 'FATAL'] },
    timestamp: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
  });

  const onlineThreshold = new Date(Date.now() - 5 * 60 * 1000);
  const isOnline = device.lastSeenAt && device.lastSeenAt >= onlineThreshold;

  res.json({
    success: true,
    data: {
      ...device,
      isOnline,
      recentLogs,
      todayLogs,
      recentErrorCount,
    },
  });
});

const getDevicesLogVolume = asyncHandler(async (req, res) => {
  validate(req);

  const timeRange = parseTimeRange(req.query);
  const start = timeRange.start || new Date(Date.now() - 24 * 60 * 60 * 1000);
  const end = timeRange.end || new Date();

  const topN = Math.min(100, parseInt(req.query.topN || '50', 10));
  const includeOffline = req.query.includeOffline === 'true';

  const pipeline = [
    {
      $match: {
        timestamp: { $gte: start, $lte: end },
      },
    },
    {
      $group: {
        _id: {
          deviceId: '$deviceId',
          level: '$level',
        },
        count: { $sum: 1 },
      },
    },
    {
      $group: {
        _id: '$_id.deviceId',
        levels: {
          $push: { level: '$_id.level', count: '$count' },
        },
        total: { $sum: '$count' },
        errorCount: {
          $sum: {
            $cond: [
              { $in: ['$_id.level', ['ERROR', 'FATAL']] },
              '$count',
              0,
            ],
          },
        },
      },
    },
    { $sort: { total: -1 } },
    { $limit: topN },
  ];

  const rawStats = await Log.aggregate(pipeline);

  const deviceIds = rawStats.map((s) => s._id);
  const deviceMap = {};
  if (deviceIds.length > 0) {
    const devices = await Device.find({ deviceId: { $in: deviceIds } }).lean();
    devices.forEach((d) => { deviceMap[d.deviceId] = d; });
  }

  const onlineThreshold = new Date(Date.now() - 5 * 60 * 1000);

  const result = rawStats
    .map((stat) => {
      const device = deviceMap[stat._id];
      const isOnline = device && device.lastSeenAt && device.lastSeenAt >= onlineThreshold;
      if (!includeOffline && !isOnline) return null;

      const levelMap = {};
      config.logLevels.forEach((l) => { levelMap[l] = 0; });
      stat.levels.forEach((lv) => { levelMap[lv.level] = lv.count; });

      return {
        deviceId: stat._id,
        deviceName: device?.deviceName || '',
        deviceType: device?.deviceType || '',
        status: device?.status || 'unknown',
        isOnline: !!isOnline,
        lastSeenAt: device?.lastSeenAt || null,
        totalLogs: stat.total,
        errorLogs: stat.errorCount,
        levelBreakdown: levelMap,
      };
    })
    .filter(Boolean);

  const allTotal = result.reduce((acc, r) => acc + r.totalLogs, 0);
  const allErrors = result.reduce((acc, r) => acc + r.errorLogs, 0);

  res.json({
    success: true,
    data: {
      period: { start, end },
      devices: result,
      summary: {
        deviceCount: result.length,
        totalLogs: allTotal,
        totalErrors: allErrors,
        onlineCount: result.filter((r) => r.isOnline).length,
      },
    },
  });
});

const updateDevice = asyncHandler(async (req, res) => {
  validate(req);

  const updateFields = [
    'deviceName',
    'deviceType',
    'location',
    'status',
    'firmwareVersion',
    'metadata',
  ];
  const update = {};
  updateFields.forEach((f) => {
    if (req.body[f] !== undefined) update[f] = req.body[f];
  });

  const device = await Device.findOneAndUpdate(
    { deviceId: req.params.deviceId },
    { $set: update },
    { new: true, runValidators: true }
  ).lean();

  if (!device) {
    throw createError(404, '设备不存在', 'DEVICE_NOT_FOUND');
  }

  res.json({
    success: true,
    data: device,
    message: '设备信息更新成功',
  });
});

const deleteDevice = asyncHandler(async (req, res) => {
  const device = await Device.findOneAndDelete({ deviceId: req.params.deviceId });
  if (!device) {
    throw createError(404, '设备不存在', 'DEVICE_NOT_FOUND');
  }

  res.json({
    success: true,
    message: '设备删除成功',
  });
});

module.exports = {
  getDeviceEventChain,
  listDevices,
  getDeviceById,
  getDevicesLogVolume,
  updateDevice,
  deleteDevice,
};
