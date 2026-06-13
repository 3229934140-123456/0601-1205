const mongoose = require('mongoose');

const dailyStatSchema = new mongoose.Schema({
  date: {
    type: Date,
    required: true,
    index: true,
  },
  dateStr: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  totalLogs: {
    type: Number,
    default: 0,
  },
  levelBreakdown: {
    DEBUG: { type: Number, default: 0 },
    INFO: { type: Number, default: 0 },
    WARN: { type: Number, default: 0 },
    ERROR: { type: Number, default: 0 },
    FATAL: { type: Number, default: 0 },
  },
  deviceCount: {
    type: Number,
    default: 0,
  },
  activeDevices: {
    type: [String],
    default: [],
  },
  deviceTypeBreakdown: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  topEventCodes: [{
    eventCode: String,
    count: Number,
  }],
  topErrorDevices: [{
    deviceId: String,
    deviceName: String,
    errorCount: Number,
  }],
  newAlerts: {
    type: Number,
    default: 0,
  },
  resolvedAlerts: {
    type: Number,
    default: 0,
  },
  generatedAt: {
    type: Date,
    default: Date.now,
  },
}, {
  timestamps: false,
  collection: 'daily_stats',
});

dailyStatSchema.index({ date: -1 });

module.exports = mongoose.model('DailyStat', dailyStatSchema);
