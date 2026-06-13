const mongoose = require('mongoose');

const deviceSchema = new mongoose.Schema({
  deviceId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  deviceName: {
    type: String,
    default: '',
  },
  deviceType: {
    type: String,
    default: 'unknown',
    index: true,
  },
  location: {
    type: String,
    default: '',
  },
  status: {
    type: String,
    enum: ['online', 'offline', 'maintenance'],
    default: 'offline',
    index: true,
  },
  firmwareVersion: {
    type: String,
    default: '',
  },
  lastSeenAt: {
    type: Date,
    default: null,
  },
  firstRegisteredAt: {
    type: Date,
    default: Date.now,
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  totalLogsCount: {
    type: Number,
    default: 0,
  },
  errorLogsCount: {
    type: Number,
    default: 0,
  },
}, {
  timestamps: true,
  collection: 'devices',
});

deviceSchema.index({ status: 1, lastSeenAt: -1 });

module.exports = mongoose.model('Device', deviceSchema);
