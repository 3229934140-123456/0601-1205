const express = require('express');
const router = express.Router();
const logController = require('../controllers/logController');
const validators = require('../validators');

router.post('/',
  validators.writeLogValidator,
  logController.writeLog
);

router.post('/batch',
  validators.writeBatchLogsValidator,
  logController.writeBatchLogs
);

router.get('/search',
  validators.searchLogsValidator,
  logController.searchLogs
);

router.get('/:id',
  logController.getLogById
);

router.patch('/:id/note',
  validators.updateLogNoteValidator,
  logController.updateLogNote
);

router.patch('/resolve/batch',
  validators.markLogsResolvedValidator,
  logController.markLogsResolved
);

module.exports = router;
