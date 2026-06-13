function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    error: 'NOT_FOUND',
    message: `路由 ${req.method} ${req.originalUrl} 不存在`,
    timestamp: new Date().toISOString(),
  });
}

function errorHandler(err, req, res, _next) {
  const statusCode = err.statusCode || err.status || 500;

  const response = {
    success: false,
    error: err.code || 'INTERNAL_ERROR',
    message: err.message || '服务器内部错误',
    timestamp: new Date().toISOString(),
  };

  if (err.name === 'ValidationError') {
    response.error = 'VALIDATION_ERROR';
    response.message = '数据验证失败';
    response.details = Object.keys(err.errors).map((key) => ({
      field: key,
      message: err.errors[key].message,
    }));
  }

  if (err.name === 'CastError') {
    response.error = 'CAST_ERROR';
    response.message = `无效的 ${err.kind} 格式: ${err.value}`;
  }

  if (err.code === 11000) {
    response.error = 'DUPLICATE_KEY';
    response.message = '数据重复冲突';
  }

  if (err.array && typeof err.array === 'function') {
    response.error = 'VALIDATION_ERROR';
    response.message = '请求参数验证失败';
    response.details = err.array().map((e) => ({
      field: e.path,
      message: e.msg,
      value: e.value,
    }));
  }

  if (process.env.NODE_ENV !== 'production' && err.stack) {
    response.stack = err.stack.split('\n').slice(0, 10);
  }

  const logger = require('../db/connection').logger;
  if (statusCode >= 500) {
    logger.error(`[${statusCode}] ${req.method} ${req.path}`, err);
  } else {
    logger.warn(`[${statusCode}] ${req.method} ${req.path}: ${err.message}`);
  }

  res.status(statusCode).json(response);
}

function createError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

module.exports = {
  notFoundHandler,
  errorHandler,
  createError,
};
