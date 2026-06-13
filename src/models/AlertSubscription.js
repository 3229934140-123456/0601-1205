const mongoose = require('mongoose');

const alertSubscriptionSchema = new mongoose.Schema({
  subscriptionId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  name: {
    type: String,
    required: true,
  },
  description: {
    type: String,
    default: '',
  },
  enabled: {
    type: Boolean,
    default: true,
    index: true,
  },
  scope: {
    type: String,
    enum: ['global', 'device', 'deviceType', 'tag'],
    default: 'global',
  },
  scopeValues: {
    type: [String],
    default: [],
  },
  trigger: {
    type: {
      type: String,
      enum: ['level', 'eventCode', 'keyword', 'frequency'],
      required: true,
    },
    level: {
      type: String,
      enum: ['DEBUG', 'INFO', 'WARN', 'WARN', 'ERROR', 'FATAL', null],
      default: null,
    },
    eventCodes: {
      type: [String],
      default: [],
    },
    keywords: {
      type: [String],
      default: [],
    },
    threshold: {
      type: Number,
      default: 1,
    },
    windowMs: {
      type: Number,
      default: 3600000,
    },
  },
  channels: [{
    type: {
      type: String,
      enum: ['webhook', 'email', 'sms', 'internal'],
      required: true,
    },
    endpoint: String,
    config: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    enabled: {
      type: Boolean,
      default: true,
    },
  }],
  notifyIntervalMs: {
    type: Number,
    default: 300000,
  },
  lastNotifiedAt: {
    type: Date,
    default: null,
  },
  createdBy: {
    type: String,
    default: 'system',
  },
}, {
  timestamps: true,
  collection: 'alert_subscriptions',
});

alertSubscriptionSchema.index({ enabled: 1, scope: 1 });

module.exports = mongoose.model('AlertSubscription', alertSubscriptionSchema);
