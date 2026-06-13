const express = require('express');
const router = express.Router();
const statsController = require('../controllers/statsController');
const validators = require('../validators');

router.get('/overview',
  statsController.getOverviewStats
);

router.get('/errors/aggregate',
  validators.aggregateErrorTypesValidator,
  statsController.aggregateErrorTypes
);

router.get('/daily',
  validators.dailyStatsValidator,
  statsController.getDailyStats
);

router.post('/daily/generate',
  statsController.generateDailyStatRoute
);

router.post('/daily/generate/:date',
  validators.generateDailyStatValidator,
  statsController.generateDailyStatRoute
);

router.get('/devices/ranking',
  validators.devicesRankingValidator,
  statsController.getDevicesRanking
);

module.exports = router;
