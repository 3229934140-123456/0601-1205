const { validationResult } = require('express-validator');
const AlertSubscription = require('../models/AlertSubscription');
const AlertRecord = require('../models/AlertRecord');
const Log = require('../models/Log');
const config = require('../config');
const { logger } = require('../db/connection');
const {
  generateId,
  parsePagination,
  parseTimeRange,
  buildPaginationResult,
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

const createSubscription = asyncHandler(async (req, res) => {
  validate(req);

  const body = req.body;
  const subscriptionId = generateId('sub');

  const subscription = new AlertSubscription({
    subscriptionId,
    name: body.name,
    description: body.description || '',
    enabled: body.enabled !== undefined ? body.enabled : true,
    scope: body.scope || 'global',
    scopeValues: body.scopeValues || [],
    trigger: {
      type: body.trigger.type,
      level: body.trigger.level || null,
      eventCodes: body.trigger.eventCodes || [],
      keywords: body.trigger.keywords || [],
      threshold: body.trigger.threshold || 1,
      windowMs: body.trigger.windowMs || 3600000,
    },
    channels: (body.channels || [{ type: 'internal', enabled: true }]).map((ch) => ({
      type: ch.type,
      endpoint: ch.endpoint,
      config: ch.config || {},
      enabled: ch.enabled !== undefined ? ch.enabled : true,
    })),
    notifyIntervalMs: body.notifyIntervalMs || 300000,
    createdBy: body.createdBy || 'system',
  });

  await subscription.save();

  res.status(201).json({
    success: true,
    data: subscription.toObject(),
    message: '告警订阅创建成功',
  });
});

const listSubscriptions = asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = parsePagination(req.query, config.pagination);

  const filter = {};
  if (req.query.enabled !== undefined) {
    filter.enabled = req.query.enabled === 'true';
  }
  if (req.query.scope) {
    filter.scope = req.query.scope;
  }
  if (req.query.triggerType) {
    filter['trigger.type'] = req.query.triggerType;
  }

  const sort = { createdAt: -1 };
  const [total, subscriptions] = await Promise.all([
    AlertSubscription.countDocuments(filter),
    AlertSubscription.find(filter).sort(sort).skip(skip).limit(pageSize).lean(),
  ]);

  res.json({
    success: true,
    ...buildPaginationResult(subscriptions, page, pageSize, total),
  });
});

const getSubscription = asyncHandler(async (req, res) => {
  const subscription = await AlertSubscription.findOne({
    subscriptionId: req.params.subscriptionId,
  }).lean();

  if (!subscription) {
    throw createError(404, '告警订阅不存在', 'SUBSCRIPTION_NOT_FOUND');
  }

  res.json({
    success: true,
    data: subscription,
  });
});

const updateSubscription = asyncHandler(async (req, res) => {
  validate(req);

  const body = req.body;
  const update = {};

  if (body.name !== undefined) update.name = body.name;
  if (body.description !== undefined) update.description = body.description;
  if (body.enabled !== undefined) update.enabled = body.enabled;
  if (body.scope !== undefined) update.scope = body.scope;
  if (body.scopeValues !== undefined) update.scopeValues = body.scopeValues;
  if (body.trigger !== undefined) {
    update.trigger = {
      type: body.trigger.type || update.trigger?.type,
      level: body.trigger.level || null,
      eventCodes: body.trigger.eventCodes || [],
      keywords: body.trigger.keywords || [],
      threshold: body.trigger.threshold || 1,
      windowMs: body.trigger.windowMs || 3600000,
    };
  }
  if (body.channels !== undefined) {
    update.channels = body.channels.map((ch) => ({
      type: ch.type,
      endpoint: ch.endpoint,
      config: ch.config || {},
      enabled: ch.enabled !== undefined ? ch.enabled : true,
    }));
  }
  if (body.notifyIntervalMs !== undefined) update.notifyIntervalMs = body.notifyIntervalMs;

  const subscription = await AlertSubscription.findOneAndUpdate(
    { subscriptionId: req.params.subscriptionId },
    { $set: update },
    { new: true, runValidators: true }
  ).lean();

  if (!subscription) {
    throw createError(404, '告警订阅不存在', 'SUBSCRIPTION_NOT_FOUND');
  }

  res.json({
    success: true,
    data: subscription,
    message: '告警订阅更新成功',
  });
});

const deleteSubscription = asyncHandler(async (req, res) => {
  const subscription = await AlertSubscription.findOneAndDelete({
    subscriptionId: req.params.subscriptionId,
  });

  if (!subscription) {
    throw createError(404, '告警订阅不存在', 'SUBSCRIPTION_NOT_FOUND');
  }

  res.json({
    success: true,
    message: '告警订阅删除成功',
  });
});

const listAlertRecords = asyncHandler(async (req, res) => {
  const { page, pageSize, skip } = parsePagination(req.query, config.pagination);
  const timeRange = parseTimeRange(req.query);

  const filter = {};
  if (req.query.subscriptionId) {
    filter.subscriptionId = req.query.subscriptionId;
  }
  if (req.query.status) {
    const statuses = Array.isArray(req.query.status)
      ? req.query.status
      : req.query.status.split(',');
    filter.status = { $in: statuses };
  }
  if (req.query.severity) {
    filter.severity = req.query.severity;
  }
  const timeFilter = {};
  if (timeRange.start) timeFilter.$gte = timeRange.start;
  if (timeRange.end) timeFilter.$lte = timeRange.end;
  if (Object.keys(timeFilter).length > 0) {
    filter.createdAt = timeFilter;
  }

  const sort = { createdAt: -1 };
  const [total, records] = await Promise.all([
    AlertRecord.countDocuments(filter),
    AlertRecord.find(filter).sort(sort).skip(skip).limit(pageSize).lean(),
  ]);

  res.json({
    success: true,
    ...buildPaginationResult(records, page, pageSize, total),
  });
});

const getAlertRecord = asyncHandler(async (req, res) => {
  const record = await AlertRecord.findOne({ alertId: req.params.alertId }).lean();
  if (!record) {
    throw createError(404, '告警记录不存在', 'ALERT_NOT_FOUND');
  }

  res.json({
    success: true,
    data: record,
  });
});

const updateAlertStatus = asyncHandler(async (req, res) => {
  validate(req);

  const { status, note = '', user = 'system' } = req.body;

  const update = {
    status,
    note,
  };

  if (status === 'acknowledged') {
    update.acknowledgedBy = user;
    update.acknowledgedAt = new Date();
  } else if (status === 'resolved') {
    update.resolvedBy = user;
    update.resolvedAt = new Date();
  }

  const record = await AlertRecord.findOneAndUpdate(
    { alertId: req.params.alertId },
    { $set: update },
    { new: true }
  ).lean();

  if (!record) {
    throw createError(404, '告警记录不存在', 'ALERT_NOT_FOUND');
  }

  res.json({
    success: true,
    data: record,
    message: `告警状态更新为 ${status}`,
  });
});

const sendWebhookNotification = async (channel, payload) => {
  try {
    const url = channel.endpoint;
    if (!url) return { status: 'failed', response: '缺少 endpoint' };

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(channel.config?.headers || {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });

    return {
      status: response.ok ? 'success' : 'failed',
      response: `HTTP ${response.status}`,
      notifiedAt: new Date(),
    };
  } catch (err) {
    return {
      status: 'failed',
      response: err.message,
      notifiedAt: new Date(),
    };
  }
};

const triggerAlertCheck = asyncHandler(async (req, res) => {
  const subscriptionId = req.body.subscriptionId;
  const subscriptions = subscriptionId
    ? await AlertSubscription.find({ subscriptionId, enabled: true }).lean()
    : await AlertSubscription.find({ enabled: true }).lean();

  const results = [];
  const now = new Date();

  for (const sub of subscriptions) {
    const windowStart = new Date(now.getTime() - sub.trigger.windowMs);
    const windowEnd = now;

    if (sub.lastNotifiedAt && (now - sub.lastNotifiedAt < sub.notifyIntervalMs)) {
      continue;
    }

    const filter = {
      timestamp: { $gte: windowStart, $lte: windowEnd },
    };

    if (sub.scope === 'device') {
      filter.deviceId = { $in: sub.scopeValues };
    } else if (sub.scope === 'deviceType') {
      filter.deviceType = { $in: sub.scopeValues };
    } else if (sub.scope === 'tag') {
      filter.tags = { $in: sub.scopeValues };
    }

    switch (sub.trigger.type) {
      case 'level':
        if (sub.trigger.level) {
          const idx = config.logLevels.indexOf(sub.trigger.level);
          if (idx >= 0) {
            filter.level = { $in: config.logLevels.slice(idx) };
          }
        }
        break;
      case 'eventCode':
        if (sub.trigger.eventCodes?.length) {
          filter.eventCode = { $in: sub.trigger.eventCodes };
        }
        break;
      case 'keyword':
        if (sub.trigger.keywords?.length) {
          filter.$or = sub.trigger.keywords.map((k) => ({
            message: { $regex: escapeRegExp(k), $options: 'i' },
          }));
        }
        break;
      case 'frequency':
        break;
    }

    const matchedCount = await Log.countDocuments(filter);

    if (matchedCount >= sub.trigger.threshold) {
      const sampleLogs = await Log.find(filter).sort({ timestamp: -1 }).limit(5).select('_id');

      const severity = matchedCount >= sub.trigger.threshold * 5
        ? 'critical'
        : matchedCount >= sub.trigger.threshold * 2
          ? 'warning'
          : 'info';

      const alertId = generateId('alert');
      const description = `在 ${sub.trigger.windowMs / 1000} 秒内检测到 ${matchedCount} 条匹配日志，阈值为 ${sub.trigger.threshold}`;

      const alertRecord = new AlertRecord({
        alertId,
        subscriptionId: sub.subscriptionId,
        subscriptionName: sub.name,
        severity,
        title: `[${sub.name}] 告警触发`,
        description,
        triggerData: {
          matchedCount,
          threshold: sub.trigger.threshold,
          windowMs: sub.trigger.windowMs,
          windowStart,
          windowEnd,
          sampleLogs: sampleLogs.map((l) => l._id),
          level: sub.trigger.level,
          eventCodes: sub.trigger.eventCodes,
          keywords: sub.trigger.keywords,
        },
        scope: sub.scope,
        scopeValues: sub.scopeValues,
        channelsNotified: [],
      });

      const payload = {
        alertId,
        title: alertRecord.title,
        description,
        severity,
        subscription: {
          id: sub.subscriptionId,
          name: sub.name,
        },
        trigger: sub.trigger,
        timestamp: now.toISOString(),
        matchedCount,
        sampleLogs: sampleLogs.map((l) => l._id),
      };

      for (const channel of sub.channels) {
        if (!channel.enabled) continue;

        let result;
        if (channel.type === 'webhook') {
          result = await sendWebhookNotification(channel, payload);
        } else if (channel.type === 'internal') {
          result = {
            type: channel.type,
            status: 'success',
            response: 'internal_stored',
            notifiedAt: new Date(),
          };
        } else {
          result = {
            type: channel.type,
            status: 'pending',
            response: `${channel.type}_notification_pending`,
            notifiedAt: new Date(),
          };
        }
        alertRecord.channelsNotified.push(result);
      }

      await alertRecord.save();
      await AlertSubscription.findOneAndUpdate(
        { subscriptionId: sub.subscriptionId },
        { lastNotifiedAt: now }
      );

      results.push({
        subscriptionId: sub.subscriptionId,
        subscriptionName: sub.name,
        triggered: true,
        alertId,
        matchedCount,
        threshold: sub.trigger.threshold,
        severity,
      });
      logger.info(`告警触发: ${sub.name} 匹配 ${matchedCount} 条日志`);
    } else {
      results.push({
        subscriptionId: sub.subscriptionId,
        subscriptionName: sub.name,
        triggered: false,
        matchedCount,
        threshold: sub.trigger.threshold,
      });
    }
  }

  res.json({
    success: true,
    data: {
      checked: subscriptions.length,
      triggered: results.filter((r) => r.triggered).length,
      details: results,
    },
    message: '告警检查完成',
  });
});

module.exports = {
  createSubscription,
  listSubscriptions,
  getSubscription,
  updateSubscription,
  deleteSubscription,
  listAlertRecords,
  getAlertRecord,
  updateAlertStatus,
  triggerAlertCheck,
  sendWebhookNotification,
};
