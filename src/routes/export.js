const express = require('express');
const router = express.Router();
const exportController = require('../controllers/exportController');
const validators = require('../validators');

router.get('/json',
  validators.exportLogsValidator,
  exportController.exportLogsAsJson
);

router.get('/csv',
  validators.exportLogsValidator,
  exportController.exportLogsAsCsv
);

router.get('/zip',
  validators.exportLogsValidator,
  exportController.exportLogsAsZip
);

router.get('/troubleshoot/log/:logId',
  validators.downloadFragmentValidator,
  exportController.downloadTroubleshootFragment
);

router.get('/troubleshoot/trace/:traceId',
  validators.downloadFragmentByTraceValidator,
  exportController.downloadTroubleshootFragment
);

module.exports = router;
