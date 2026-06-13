const { validationResult } = require('express-validator');
const Log = require('../models/Log');
const archiver = require('archiver');
const { Writable } = require('stream');
const config = require('../config');
const { logger } = require('../db/connection');
const {
  parsePagination,
  parseTimeRange,
  createError,
  asyncHandler,
  formatDate,
  escapeRegExp,
  generateId,
} = require('../utils/helpers');

const validate = (req) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw errors;
  }
};

const buildLogFilter = (req) => {
  const timeRange = parseTimeRange(req.query);
  const filter = {};

  if (req.query.deviceId) {
    filter.deviceId = { $regex: escapeRegExp(req.query.deviceId), $options: 'i' };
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
  if (req.query.tag) {
    filter.tags = req.query.tag;
  }
  if (req.query.resolved !== undefined) {
    filter.resolved = req.query.resolved === 'true';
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
      const escaped = escapeRegExp(keyword);
      filter.$or = [
        { message: { $regex: escaped, $options: 'i' } },
        { eventCode: { $regex: escaped, $options: 'i' } },
        { source: { $regex: escaped, $options: 'i' } },
        { stackTrace: { $regex: escaped, $options: 'i' } },
      ];
    }
  }

  return { filter, timeRange };
};

const exportLogsAsJson = asyncHandler(async (req, res) => {
  validate(req);

  const { filter, timeRange } = buildLogFilter(req);
  const limit = Math.min(100000, parseInt(req.query.limit || '50000', 10));

  const total = await Log.countDocuments(filter);

  const filename = `logs_export_${formatDate(new Date())}_${generateId().slice(-6)}.json`;

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Export-Total', String(total));
  res.setHeader('X-Export-Filters', JSON.stringify({ filter, timeRange }));

  const cursor = Log.find(filter)
    .sort({ timestamp: 1 })
    .limit(limit)
    .lean()
    .cursor();

  let count = 0;
  let isFirst = true;

  res.write('[\n');

  for await (const doc of cursor) {
    if (!isFirst) res.write(',\n');
    res.write(JSON.stringify(doc, null, 0));
    isFirst = false;
    count++;
    if (count >= limit) break;
  }

  res.write('\n]\n');
  res.end();

  logger.info(`导出日志 ${count}/${total} 条: ${filename}`);
});

const exportLogsAsCsv = asyncHandler(async (req, res) => {
  validate(req);

  const { filter, timeRange } = buildLogFilter(req);
  const limit = Math.min(100000, parseInt(req.query.limit || '50000', 10));

  const headers = [
    'timestamp', 'deviceId', 'deviceName', 'deviceType',
    'level', 'eventCode', 'source', 'message',
    'tags', 'traceId', 'ipAddress', 'resolved', 'note',
  ];

  const filename = `logs_export_${formatDate(new Date())}_${generateId().slice(-6)}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.write('\uFEFF');
  res.write(headers.join(',') + '\n');

  const escapeCsv = (value) => {
    if (value === null || value === undefined) return '';
    const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const cursor = Log.find(filter)
    .sort({ timestamp: 1 })
    .limit(limit)
    .lean()
    .cursor();

  let count = 0;

  for await (const doc of cursor) {
    const row = [
      doc.timestamp?.toISOString() || '',
      escapeCsv(doc.deviceId),
      escapeCsv(doc.deviceName),
      escapeCsv(doc.deviceType),
      doc.level || '',
      escapeCsv(doc.eventCode),
      escapeCsv(doc.source),
      escapeCsv(doc.message),
      escapeCsv(doc.tags?.join(';')),
      escapeCsv(doc.traceId),
      escapeCsv(doc.ipAddress),
      doc.resolved ? 'true' : 'false',
      escapeCsv(doc.note),
    ];
    res.write(row.join(',') + '\n');
    count++;
    if (count >= limit) break;
  }

  res.end();
  logger.info(`CSV导出日志 ${count} 条: ${filename}`);
});

const exportLogsAsZip = asyncHandler(async (req, res) => {
  validate(req);

  const { filter, timeRange } = buildLogFilter(req);
  const limit = Math.min(100000, parseInt(req.query.limit || '50000', 10));
  const includeRaw = req.query.includeRaw === 'true';

  const total = await Log.countDocuments(filter);

  const filename = `logs_export_${formatDate(new Date())}_${generateId().slice(-6)}.zip`;

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.pipe(res);

  archive.append(
    JSON.stringify({
      exportInfo: {
        exportedAt: new Date().toISOString(),
        totalMatches: total,
        exportedCount: 0,
        filters: req.query,
        timeRange,
      },
    }, null, 2),
    { name: 'metadata.json' }
  );

  const cursor = Log.find(filter)
    .sort({ timestamp: 1 })
    .limit(limit)
    .lean()
    .cursor();

  const logByDevice = new Map();
  const logByDay = new Map();
  let count = 0;

  for await (const doc of cursor) {
    const devLogs = logByDevice.get(doc.deviceId) || [];
    devLogs.push(doc);
    logByDevice.set(doc.deviceId, devLogs);

    const dayKey = formatDate(doc.timestamp);
    const dayLogs = logByDay.get(dayKey) || [];
    dayLogs.push(doc);
    logByDay.set(dayKey, dayLogs);

    count++;
    if (count >= limit) break;
  }

  const summary = {
    totalLogs: count,
    devices: [],
    days: [],
    levelBreakdown: {},
  };

  config.logLevels.forEach((lv) => { summary.levelBreakdown[lv] = 0; });

  for (const [deviceId, logs] of logByDevice) {
    const devLevelBreakdown = {};
    config.logLevels.forEach((lv) => { devLevelBreakdown[lv] = 0; });
    logs.forEach((log) => {
      devLevelBreakdown[log.level] = (devLevelBreakdown[log.level] || 0) + 1;
      summary.levelBreakdown[log.level] = (summary.levelBreakdown[log.level] || 0) + 1;
    });

    archive.append(
      JSON.stringify(logs, null, 2),
      { name: `devices/${deviceId}/logs.json` }
    );

    const csvContent = logs.map((l) =>
      `${l.timestamp?.toISOString()},${l.level},${l.eventCode || ''},"${(l.message || '').replace(/"/g, '""')}"`
    ).join('\n');
    archive.append(
      'timestamp,level,eventCode,message\n' + csvContent,
      { name: `devices/${deviceId}/logs.csv` }
    );

    summary.devices.push({
      deviceId,
      count: logs.length,
      levelBreakdown: devLevelBreakdown,
    });
  }

  for (const [day, logs] of logByDay) {
    archive.append(
      JSON.stringify(logs, null, 2),
      { name: `daily/${day}.json` }
    );
    summary.days.push({ day, count: logs.length });
  }

  if (includeRaw) {
    const allLogs = logByDay.size > 0
      ? Array.from(logByDay.values()).flat()
      : [];
    archive.append(
      JSON.stringify(allLogs, null, 2),
      { name: 'all_logs.json' }
    );
  }

  archive.append(
    JSON.stringify(summary, null, 2),
    { name: 'summary.json' }
  );

  const metadataContent = archive.pointer();

  await archive.finalize();
  logger.info(`ZIP导出日志 ${count}/${total} 条: ${filename}`);
});

const downloadTroubleshootFragment = asyncHandler(async (req, res) => {
  validate(req);

  const { logId, traceId } = req.params;

  let anchorLog = null;
  if (logId) {
    anchorLog = await Log.findById(logId).lean();
    if (!anchorLog) {
      throw createError(404, '日志不存在', 'LOG_NOT_FOUND');
    }
  } else if (traceId) {
    anchorLog = await Log.findOne({ traceId }).sort({ timestamp: 1 }).lean();
    if (!anchorLog) {
      throw createError(404, '未找到该 Trace ID 的日志', 'TRACE_NOT_FOUND');
    }
  } else {
    throw createError(400, '需要指定 logId 或 traceId', 'MISSING_PARAMS');
  }

  const windowMinutes = Math.min(1440, Math.max(1, parseInt(req.query.windowMinutes || '30', 10)));
  const center = anchorLog.timestamp;
  const startTime = new Date(center.getTime() - windowMinutes * 60 * 1000);
  const endTime = new Date(center.getTime() + windowMinutes * 60 * 1000);

  const deviceIds = [anchorLog.deviceId];
  if (req.query.includeRelatedDevices === 'true') {
    if (anchorLog.traceId) {
      const related = await Log.find({ traceId: anchorLog.traceId }).distinct('deviceId');
      related.forEach((d) => {
        if (!deviceIds.includes(d)) deviceIds.push(d);
      });
    }
  }

  const fragmentFilter = {
    timestamp: { $gte: startTime, $lte: endTime },
    deviceId: { $in: deviceIds },
  };
  if (anchorLog.traceId && req.query.onlySameTrace !== 'true') {
    fragmentFilter.$or = [
      { traceId: anchorLog.traceId },
      ...(req.query.includeSameDevice !== 'false' ? [{ deviceId: anchorLog.deviceId }] : []),
    ];
  } else if (anchorLog.traceId) {
    fragmentFilter.traceId = anchorLog.traceId;
  }

  const logs = await Log.find(fragmentFilter)
    .sort({ timestamp: 1, deviceId: 1 })
    .lean();

  const fragmentId = `frag_${(logId || traceId).slice(-8)}_${formatDate(new Date())}`;

  const formatLine = (log) => {
    const time = log.timestamp?.toISOString() || '-';
    const level = log.level?.padEnd(5) || '-';
    const dev = log.deviceId || '-';
    const src = log.source || '-';
    const code = log.eventCode || '-';
    const msg = log.message || '';
    const note = log.note ? ` [NOTE: ${log.note}]` : '';
    return `${time} [${level}] [${dev}] [${src}] [${code}] ${msg}${note}`;
  };

  const txtContent = [
    `=== 日志排查片段 ${fragmentId} ===`,
    `生成时间: ${new Date().toISOString()}`,
    `时间窗口: ${startTime.toISOString()} ~ ${endTime.toISOString()} (±${windowMinutes}分钟)`,
    `涉及设备: ${deviceIds.join(', ')}`,
    `锚定日志: ${logId || traceId}`,
    `日志总数: ${logs.length}`,
    '',
    '=== 设备级错误统计 ===',
    ...(() => {
      const stats = {};
      logs.forEach((l) => {
        if (!stats[l.deviceId]) stats[l.deviceId] = { total: 0, errors: 0, warns: 0 };
        stats[l.deviceId].total++;
        if (l.level === 'ERROR' || l.level === 'FATAL') stats[l.deviceId].errors++;
        if (l.level === 'WARN') stats[l.deviceId].warns++;
      });
      return Object.entries(stats).map(
        ([dev, s]) => `  ${dev}: total=${s.total}, errors=${s.errors}, warnings=${s.warns}`
      );
    })(),
    '',
    '=== 日志时间线 ===',
    ...logs.map(formatLine),
    '',
    '=== 锚定日志详情 ===',
    JSON.stringify(anchorLog, null, 2),
  ].join('\n');

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fragmentId}.log"`);
  res.setHeader('X-Fragment-Id', fragmentId);
  res.setHeader('X-Log-Count', String(logs.length));
  res.setHeader('X-Devices', deviceIds.join(','));
  res.send(txtContent);

  logger.info(`生成排查片段: ${fragmentId}, 包含 ${logs.length} 条日志`);
});

module.exports = {
  exportLogsAsJson,
  exportLogsAsCsv,
  exportLogsAsZip,
  downloadTroubleshootFragment,
};
