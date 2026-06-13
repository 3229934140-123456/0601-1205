const mongoose = require('mongoose');

const alertRecordSchema = new mongoose.Schema({
  alertId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  subscriptionId: {
    type: String,
    required: true,
    index: true,
  },
  subscriptionName: {
    type: String,
    default: '',
  },
  severity: {
    type: String,
    enum: ['info', 'warning', 'critical'],
    default: 'warning',
    index: true,
  },
  title: {
    type: String,
    required: true,
  },
  description: {
    type: String,
    default: '',
  },
  triggerData: {
    matchedCount: Number,
    threshold: Number,
    windowMs: Number,
    windowStart: Date,
    windowEnd: Date,
    sampleLogs: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Log' }],
    level: String,
    eventCodes: [String],
    keywords: [String],
  },
  scope: {
    type: String,
    enum: ['global', 'device', 'deviceType', 'tag'],
  },
  scopeValues: [String],
  status: {
    type: String,
    enum: ['triggered', 'acknowledged', 'resolved', 'muted'],
    default: 'triggered',
    index: true,
  },
  acknowledgedBy: {
    type: String,
    default: '',
  },
  acknowledgedAt: {
    type: Date,
    default: null,
  },
  resolvedBy: {
    type: String,
    default: '',
  },
  resolvedAt: {
    type: Date,
    default: null,
  },
  note: {
    type: String,
    default: '',
  },
  channelsNotified: [{
    type: String,
    status: String,
    response: String,
    notifiedAt: Date,
  }],
}, {
  timestamps: true,
  collection: 'alert_records',
});

alertRecordSchema.index({ subscriptionId: 1, createdAt: -1 });
alertRecordSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('AlertRecord', alertRecordSchema);
