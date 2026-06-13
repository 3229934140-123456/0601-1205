const crypto = require('crypto');

function generateId(prefix = '') {
  const timestamp = Date.now().toString(36);
  const random = crypto.randomBytes(4).toString('hex');
  return prefix ? `${prefix}_${timestamp}${random}` : `${timestamp}${random}`;
}

function formatDate(date) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getStartOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function getEndOfDay(date) {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

function getDateRange(days) {
  const end = getEndOfDay(new Date());
  const start = new Date(end);
  start.setDate(start.getDate() - days + 1);
  start.setHours(0, 0, 0, 0);
  return { start, end };
}

function isValidDate(dateString) {
  if (!dateString) return false;
  const timestamp = Date.parse(dateString);
  return !isNaN(timestamp);
}

function parsePagination(query, config) {
  const page = Math.max(1, parseInt(query.page || String(config.defaultPage), 10));
  const pageSize = Math.min(
    config.maxPageSize,
    Math.max(1, parseInt(query.pageSize || String(config.defaultPageSize), 10))
  );
  const skip = (page - 1) * pageSize;
  return { page, pageSize, skip };
}

function parseTimeRange(query) {
  const result = { start: null, end: null };
  if (query.startTime && isValidDate(query.startTime)) {
    result.start = new Date(query.startTime);
  }
  if (query.endTime && isValidDate(query.endTime)) {
    result.end = new Date(query.endTime);
  }
  return result;
}

function buildPaginationResult(items, page, pageSize, total) {
  const totalPages = Math.ceil(total / pageSize) || 0;
  return {
    items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = {
  generateId,
  formatDate,
  getStartOfDay,
  getEndOfDay,
  getDateRange,
  isValidDate,
  parsePagination,
  parseTimeRange,
  buildPaginationResult,
  escapeRegExp,
  asyncHandler,
};
