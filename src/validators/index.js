const { body, query, param } = require('express-validator');
const config = require('../config');

const writeLogValidator = [
  body('deviceId').isString().withMessage('deviceId 必须为字符串').notEmpty().withMessage('deviceId 不能为空').trim(),
  body('level').optional().isIn(config.logLevels).withMessage(`level 必须为 ${config.logLevels.join('/')}`),
  body('timestamp').optional().isISO8601().withMessage('timestamp 必须为有效的 ISO8601 日期'),
  body('message').isString().withMessage('message 必须为字符串').notEmpty().withMessage('message 不能为空'),
  body('source').optional().isString().withMessage('source 必须为字符串'),
  body('eventCode').optional().isString().withMessage('eventCode 必须为字符串'),
  body('payload').optional().isObject().withMessage('payload 必须为对象'),
  body('stackTrace').optional().isString().withMessage('stackTrace 必须为字符串'),
  body('tags').optional().isArray().withMessage('tags 必须为数组'),
  body('traceId').optional().isString().withMessage('traceId 必须为字符串'),
  body('deviceName').optional().isString().withMessage('deviceName 必须为字符串'),
  body('deviceType').optional().isString().withMessage('deviceType 必须为字符串'),
];

const writeBatchLogsValidator = [
  body('logs').isArray({ min: 1, max: 1000 }).withMessage('logs 必须为 1-1000 条的数组'),
  body('logs.*.deviceId').isString().notEmpty().withMessage('每条日志的 deviceId 必填'),
  body('logs.*.message').isString().notEmpty().withMessage('每条日志的 message 必填'),
  body('logs.*.level').optional().isIn(config.logLevels),
  body('logs.*.timestamp').optional().isISO8601(),
];

const searchLogsValidator = [
  query('page').optional().isInt({ min: 1 }).withMessage('page 必须为正整数'),
  query('pageSize').optional().isInt({ min: 1, max: 500 }).withMessage('pageSize 必须为 1-500'),
  query('startTime').optional().isISO8601().withMessage('startTime 格式错误'),
  query('endTime').optional().isISO8601().withMessage('endTime 格式错误'),
  query('level').optional(),
  query('keyword').optional().isString().withMessage('keyword 必须为字符串'),
  query('deviceId').optional().isString().withMessage('deviceId 必须为字符串'),
  query('deviceIds').optional(),
  query('eventCode').optional().isString().withMessage('eventCode 必须为字符串'),
  query('eventCodes').optional(),
  query('sortBy').optional().isString().withMessage('sortBy 必须为字符串'),
  query('sortOrder').optional().isIn(['asc', 'desc']).withMessage('sortOrder 必须为 asc 或 desc'),
];

const updateLogNoteValidator = [
  param('id').isMongoId().withMessage('无效的日志 ID'),
  body('note').optional().isString().withMessage('note 必须为字符串'),
  body('author').optional().isString().withMessage('author 必须为字符串'),
  body('resolved').optional().isBoolean().withMessage('resolved 必须为布尔值'),
];

const markLogsResolvedValidator = [
  body('ids').isArray({ min: 1, max: 500 }).withMessage('ids 必须为 1-500 个 ID 的数组'),
  body('ids.*').isMongoId().withMessage('每个 ID 必须为有效的 MongoDB ID'),
  body('resolved').optional().isBoolean().withMessage('resolved 必须为布尔值'),
  body('note').optional().isString().withMessage('note 必须为字符串'),
  body('author').optional().isString().withMessage('author 必须为字符串'),
];

const createSubscriptionValidator = [
  body('name').isString().withMessage('name 必须为字符串').notEmpty().withMessage('name 不能为空'),
  body('description').optional().isString().withMessage('description 必须为字符串'),
  body('enabled').optional().isBoolean().withMessage('enabled 必须为布尔值'),
  body('scope').optional().isIn(['global', 'device', 'deviceType', 'tag']).withMessage('scope 无效'),
  body('scopeValues').optional().isArray().withMessage('scopeValues 必须为数组'),
  body('trigger').isObject().withMessage('trigger 必须为对象'),
  body('trigger.type').isIn(['level', 'eventCode', 'keyword', 'frequency']).withMessage('trigger.type 无效'),
  body('trigger.level').optional().isIn(config.logLevels).withMessage('trigger.level 无效'),
  body('trigger.eventCodes').optional().isArray().withMessage('trigger.eventCodes 必须为数组'),
  body('trigger.keywords').optional().isArray().withMessage('trigger.keywords 必须为数组'),
  body('trigger.threshold').optional().isInt({ min: 1 }).withMessage('trigger.threshold 必须为正整数'),
  body('trigger.windowMs').optional().isInt({ min: 1000 }).withMessage('trigger.windowMs 至少 1000'),
  body('channels').optional().isArray().withMessage('channels 必须为数组'),
  body('channels.*.type').optional().isIn(['webhook', 'email', 'sms', 'internal']).withMessage('channel.type 无效'),
  body('notifyIntervalMs').optional().isInt({ min: 10000 }).withMessage('notifyIntervalMs 至少 10000'),
];

const updateSubscriptionValidator = [
  param('subscriptionId').isString().notEmpty().withMessage('subscriptionId 必填'),
  body('name').optional().isString().notEmpty().withMessage('name 不能为空'),
  body('enabled').optional().isBoolean(),
];

const updateAlertStatusValidator = [
  param('alertId').isString().notEmpty().withMessage('alertId 必填'),
  body('status').isIn(['triggered', 'acknowledged', 'resolved', 'muted']).withMessage('status 无效'),
  body('note').optional().isString(),
  body('user').optional().isString(),
];

const deviceEventChainValidator = [
  param('deviceId').isString().notEmpty().withMessage('deviceId 必填'),
  query('page').optional().isInt({ min: 1 }),
  query('pageSize').optional().isInt({ min: 1, max: 500 }),
  query('startTime').optional().isISO8601(),
  query('endTime').optional().isISO8601(),
  query('level').optional(),
  query('minLevel').optional().isIn(config.logLevels),
  query('keyword').optional().isString(),
];

const listDevicesValidator = [
  query('page').optional().isInt({ min: 1 }),
  query('pageSize').optional().isInt({ min: 1, max: 500 }),
  query('sortBy').optional().isString(),
  query('sortOrder').optional().isIn(['asc', 'desc']),
];

const getDevicesLogVolumeValidator = [
  query('startTime').optional().isISO8601(),
  query('endTime').optional().isISO8601(),
  query('topN').optional().isInt({ min: 1, max: 500 }),
  query('includeOffline').optional().isIn(['true', 'false']),
];

const updateDeviceValidator = [
  param('deviceId').isString().notEmpty(),
  body('deviceName').optional().isString(),
  body('deviceType').optional().isString(),
  body('location').optional().isString(),
  body('status').optional().isIn(['online', 'offline', 'maintenance']),
  body('firmwareVersion').optional().isString(),
  body('metadata').optional().isObject(),
];

const aggregateErrorTypesValidator = [
  query('startTime').optional().isISO8601(),
  query('endTime').optional().isISO8601(),
  query('topN').optional().isInt({ min: 1, max: 500 }),
  query('ignoreResolved').optional().isIn(['true', 'false']),
];

const dailyStatsValidator = [
  query('days').optional().isInt({ min: 1, max: 365 }),
  query('forceRegenerate').optional().isIn(['true', 'false']),
];

const generateDailyStatValidator = [
  param('date').optional().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('日期格式应为 YYYY-MM-DD'),
];

const devicesRankingValidator = [
  query('startTime').optional().isISO8601(),
  query('endTime').optional().isISO8601(),
  query('topN').optional().isInt({ min: 1, max: 500 }),
  query('sortBy').optional().isIn(['totalLogs', 'errorCount', 'warnCount']),
];

const exportLogsValidator = [
  query('startTime').optional().isISO8601(),
  query('endTime').optional().isISO8601(),
  query('limit').optional().isInt({ min: 1, max: 100000 }),
  query('keyword').optional().isString(),
];

const downloadFragmentValidator = [
  param('logId').optional().isMongoId(),
  query('windowMinutes').optional().isInt({ min: 1, max: 1440 }),
  query('includeRelatedDevices').optional().isIn(['true', 'false']),
];

const downloadFragmentByTraceValidator = [
  param('traceId').isString().notEmpty(),
  query('windowMinutes').optional().isInt({ min: 1, max: 1440 }),
];

module.exports = {
  writeLogValidator,
  writeBatchLogsValidator,
  searchLogsValidator,
  updateLogNoteValidator,
  markLogsResolvedValidator,
  createSubscriptionValidator,
  updateSubscriptionValidator,
  updateAlertStatusValidator,
  deviceEventChainValidator,
  listDevicesValidator,
  getDevicesLogVolumeValidator,
  updateDeviceValidator,
  aggregateErrorTypesValidator,
  dailyStatsValidator,
  generateDailyStatValidator,
  devicesRankingValidator,
  exportLogsValidator,
  downloadFragmentValidator,
  downloadFragmentByTraceValidator,
};
