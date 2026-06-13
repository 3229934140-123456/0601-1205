const mongoose = require('mongoose');
const config = require('../config');

const logSchema = new mongoose.Schema({
  deviceId: {
    type: String,
    required: true,
    index: true,
  },
  deviceName: {
    type: String,
    default: '',
  },
  deviceType: {
    type: String,
    default: '',
    index: true,
  },
  level: {
    type: String,
    required: true,
    enum: config.logLevels,
    index: true,
  },
  timestamp: {
    type: Date,
    required: true,
    default: Date.now,
    index: true,
  },
  source: {
    type: String,
    default: '',
  },
  eventCode: {
    type: String,
    default: '',
    index: true,
  },
  message: {
    type: String,
    required: true,
  },
  payload: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  stackTrace: {
    type: String,
    default: '',
  },
  tags: {
    type: [String],
    default: [],
    index: true,
  },
  ipAddress: {
    type: String,
    default: '',
  },
  note: {
    type: String,
    default: '',
  },
  noteAuthor: {
    type: String,
    default: '',
  },
  noteUpdatedAt: {
    type: Date,
    default: null,
  },
  resolved: {
    type: Boolean,
    default: false,
    index: true,
  },
  resolvedAt: {
    type: Date,
    default: null,
  },
  traceId: {
    type: String,
    default: '',
    index: true,
  },
}, {
  timestamps: true,
  collection: 'logs',
});

logSchema.index({ deviceId: 1, timestamp: -1 });
logSchema.index({ level: 1, timestamp: -1 });
logSchema.index({ eventCode: 1, timestamp: -1 });
logSchema.index({ deviceId: 1, level: 1, timestamp: -1 });
logSchema.index({ timestamp: -1, resolved: 1 });

logSchema.index(
  { message: 'text', source: 'text', tags: 'text', eventCode: 'text' },
  {
    name: 'log_text_search',
    default_language: 'chinese',
    weights: {
      message: 10,
      eventCode: 5,
      source: 3,
      tags: 2,
    },
  }
);

module.exports = mongoose.model('Log', logSchema);
