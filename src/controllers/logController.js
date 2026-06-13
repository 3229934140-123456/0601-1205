const { validationResult } = require('express-validator');
const Log = require('../models/Log');
const Device = require('../models/Device');
const config = require('../config');
const { logger } = require('../db/connection');
const {
  parsePagination,
  parseTimeRange,
  buildPaginationResult,
  escapeRegExp,
  createError,
  asyncHandler,
} = require('../utils/helpers');

const upsertDeviceFromLog = async (logData) => {
  try {
    await Device.findOneAndUpdate(
      { deviceId: logData.deviceId },
      {
        $set: {
          deviceId: logData.deviceId,
          deviceName: logData.deviceName || undefined,
          deviceType: logData.deviceType || undefined,
          status: 'online',
          lastSeenAt: logData.timestamp || new Date(),
        },
        $setOnInsert: {
          firstRegisteredAt: new Date(),
        },
        $inc: {
          totalLogsCount: 1,
          errorLogsCount: (logData.level === 'ERROR' || logData.level === 'FATAL') ? 1 : 0,
        },
      },
      { upsert: true, new: true }
    );
  } catch (err) {
    logger.warn('设备更新失败:', err.message);
  }
};

const validate = (req) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw errors;
  }
};

const writeLog = asyncHandler(async (req, res) => {
  validate(req);

  const logData = {
    deviceId: req.body.deviceId,
    deviceName: req.body.deviceName || '',
    deviceType: req.body.deviceType || '',
    level: req.body.level || 'INFO',
    timestamp: req.body.timestamp ? new Date(req.body.timestamp) : new Date(),
    source: req.body.source || '',
    eventCode: req.body.eventCode || '',
    message: req.body.message,
    payload: req.body.payload || {},
    stackTrace: req.body.stackTrace || '',
    tags: req.body.tags || [],
    ipAddress: req.ip || '',
    traceId: req.body.traceId || '',
  };

  const log = await Log.create(logData);
  await upsertDeviceFromLog(logData);

  res.status(201).json({
    success: true,
    data: {
      id: log._id,
      timestamp: log.timestamp,
    },
    message: '日志写入成功',
  });
});

const writeBatchLogs = asyncHandler(async (req, res) => {
  validate(req);

  const logs = req.body.logs || [];
  if (logs.length === 0) {
    throw createError(400, '日志列表不能为空', 'EMPTY_LOGS');
  }
  if (logs.length > 1000) {
    throw createError(400, '单次批量写入不能超过1000条', 'BATCH_LIMIT_EXCEEDED');
  }

  const preparedLogs = logs.map((item) => ({
    deviceId: item.deviceId,
    deviceName: item.deviceName || '',
    deviceType: item.deviceType || '',
    level: item.level || 'INFO',
    timestamp: item.timestamp ? new Date(item.timestamp) : new Date(),
    source: item.source || '',
    eventCode: item.eventCode || '',
    message: item.message,
    payload: item.payload || {},
    stackTrace: item.stackTrace || '',
    tags: item.tags || [],
    traceId: item.traceId || '',
    ipAddress: req.ip || '',
  }));

  const result = await Log.insertMany(preparedLogs, { ordered: false, lean: true });

  const deviceOps = preparedLogs.reduce((acc, log) => {
    const existing = acc.get(log.deviceId);
    if (existing) {
      existing.totalLogsCount += 1;
      if (log.level === 'ERROR' || log.level === 'FATAL') {
        existing.errorLogsCount += 1;
      }
      if (log.timestamp > existing.lastSeenAt) {
        existing.lastSeenAt = log.timestamp;
        existing.deviceName = log.deviceName || existing.deviceName;
        existing.deviceType = log.deviceType || existing.deviceType;
      }
    } else {
      acc.set(log.deviceId, {
        deviceName: log.deviceName || '',
        deviceType: log.deviceType || '',
        lastSeenAt: log.timestamp,
        totalLogsCount: 1,
        errorLogsCount: (log.level === 'ERROR' || log.level === 'FATAL') ? 1 : 0,
      });
    }
    return acc;
  }, new Map());

  for (const [deviceId, data] of deviceOps) {
    await Device.findOneAndUpdate(
      { deviceId },
      {
        $set: {
          deviceId,
          deviceName: data.deviceName || undefined,
          deviceType: data.deviceType || undefined,
          status: 'online',
          lastSeenAt: data.lastSeenAt,
        },
        $setOnInsert: { firstRegisteredAt: new Date() },
        $inc: {
          totalLogsCount: data.totalLogsCount,
          errorLogsCount: data.errorLogsCount,
        },
      },
      { upsert: true }
    ).catch((err) => logger.warn('设备批量更新失败:', err.message));
  }

  res.status(201).json({
    success: true,
    data: {
      inserted: result.length,
      ids: result.map((r) => r._id),
    },
    message: `批量写入 ${result.length} 条日志成功`,
  });
});

const searchLogs = asyncHandler(async (req, res) => {
  validate(req);

  const { page, pageSize, skip } = parsePagination(req.query, config.pagination);
  const timeRange = parseTimeRange(req.query);

  const filter = {};

  if (req.query.deviceId) {
    filter.deviceId = { $regex: escapeRegExp(req.query.deviceId), $options: 'i' };
  }
  if (req.query.deviceIdExact) {
    filter.deviceId = req.query.deviceIdExact;
  }
  if (req.query.deviceIds && req.query.deviceIds.length > 0) {
    const ids = Array.isArray(req.query.deviceIds)
      ? req.query.deviceIds
      : req.query.deviceIds.split(',');
    filter.deviceId = { $in: ids };
  }
  if (req.query.level) {
    const levels = Array.isArray(req.query.level)
      ? req.query.level
      : req.query.level.split(',');
    filter.level = { $in: levels.map((l) => l.toUpperCase()) };
  }
  if (req.query.eventCode) {
    filter.eventCode = req.query.eventCode;
  }
  if (req.query.eventCodes && req.query.eventCodes.length > 0) {
    const codes = Array.isArray(req.query.eventCodes)
      ? req.query.eventCodes
      : req.query.eventCodes.split(',');
    filter.eventCode = { $in: codes };
  }
  if (req.query.source) {
    filter.source = { $regex: escapeRegExp(req.query.source), $options: 'i' };
  }
  if (req.query.tag) {
    filter.tags = req.query.tag;
  }
  if (req.query.tags && req.query.tags.length > 0) {
    const tags = Array.isArray(req.query.tags)
      ? req.query.tags
      : req.query.tags.split(',');
    filter.tags = { $all: tags };
  }
  if (req.query.resolved !== undefined) {
    filter.resolved = req.query.resolved === 'true';
  }
  if (req.query.hasNote === 'true') {
    filter.note = { $ne: '' };
  }
  if (req.query.traceId) {
    filter.traceId = req.query.traceId;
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
      if (req.query.textSearch === 'true') {
        filter.$text = { $search: keyword };
      } else {
        const escaped = escapeRegExp(keyword);
        filter.$or = [
          { message: { $regex: escaped, $options: 'i' } },
          { eventCode: { $regex: escaped, $options: 'i' } },
          { source: { $regex: escaped, $options: 'i' } },
          { stackTrace: { $regex: escaped, $options: 'i' } },
        ];
      }
    }
  }

  const sortField = req.query.sortBy || 'timestamp';
  const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;
  const sort = { [sortField]: sortOrder };

  const projection = req.query.textSearch === 'true' && req.query.keyword
    ? { score: { $meta: 'textScore' } }
    : {};

  if (req.query.textSearch === 'true' && req.query.keyword) {
    sort.score = { $meta: 'textScore' };
  }

  const selectFields = {};
  if (req.query.fields) {
    const fields = req.query.fields.split(',');
    fields.forEach((f) => { selectFields[f.trim()] = 1; });
  }

  const [total, items] = await Promise.all([
    Log.countDocuments(filter),
    Log.find(filter, projection)
      .select(selectFields)
      .sort(sort)
      .skip(skip)
      .limit(pageSize)
      .lean(),
  ]);

  res.json({
    success: true,
    ...buildPaginationResult(items, page, pageSize, total),
    filters: {
      ...filter,
      timestamp: timeRange,
    },
  });
});

const getLogById = asyncHandler(async (req, res) => {
  const log = await Log.findById(req.params.id).lean();
  if (!log) {
    throw createError(404, '日志不存在', 'LOG_NOT_FOUND');
  }

  res.json({
    success: true,
    data: log,
  });
});

const updateLogNote = asyncHandler(async (req, res) => {
  validate(req);

  const { note, author = 'system', resolved = undefined } = req.body;

  const updateData = {
    note: note || '',
    noteAuthor: author,
    noteUpdatedAt: new Date(),
  };

  if (resolved !== undefined) {
    updateData.resolved = resolved;
    updateData.resolvedAt = resolved ? new Date() : null;
  }

  const log = await Log.findByIdAndUpdate(
    req.params.id,
    { $set: updateData },
    { new: true, runValidators: true }
  ).lean();

  if (!log) {
    throw createError(404, '日志不存在', 'LOG_NOT_FOUND');
  }

  res.json({
    success: true,
    data: {
      id: log._id,
      note: log.note,
      noteAuthor: log.noteAuthor,
      noteUpdatedAt: log.noteUpdatedAt,
      resolved: log.resolved,
      resolvedAt: log.resolvedAt,
    },
    message: '备注更新成功',
  });
});

const markLogsResolved = asyncHandler(async (req, res) => {
  validate(req);

  const { ids, resolved = true, note = '', author = 'system' } = req.body;

  if (!ids || ids.length === 0) {
    throw createError(400, '日志ID列表不能为空', 'EMPTY_IDS');
  }

  const updateData = {
    resolved,
    resolvedAt: resolved ? new Date() : null,
  };
  if (note) {
    updateData.note = note;
    updateData.noteAuthor = author;
    updateData.noteUpdatedAt = new Date();
  }

  const result = await Log.updateMany(
    { _id: { $in: ids } },
    { $set: updateData }
  );

  res.json({
    success: true,
    data: {
      matched: result.matchedCount,
      modified: result.modifiedCount,
      resolved,
    },
    message: `批量${resolved ? '标记已处理' : '取消标记'} ${result.modifiedCount} 条`,
  });
});

module.exports = {
  writeLog,
  writeBatchLogs,
  searchLogs,
  getLogById,
  updateLogNote,
  markLogsResolved,
  upsertDeviceFromLog,
};
