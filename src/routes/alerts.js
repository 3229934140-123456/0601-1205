const express = require('express');
const router = express.Router();
const alertController = require('../controllers/alertController');
const validators = require('../validators');

router.post('/subscriptions',
  validators.createSubscriptionValidator,
  alertController.createSubscription
);

router.get('/subscriptions',
  alertController.listSubscriptions
);

router.get('/subscriptions/:subscriptionId',
  alertController.getSubscription
);

router.patch('/subscriptions/:subscriptionId',
  validators.updateSubscriptionValidator,
  alertController.updateSubscription
);

router.delete('/subscriptions/:subscriptionId',
  alertController.deleteSubscription
);

router.get('/records',
  alertController.listAlertRecords
);

router.get('/records/:alertId',
  alertController.getAlertRecord
);

router.patch('/records/:alertId/status',
  validators.updateAlertStatusValidator,
  alertController.updateAlertStatus
);

router.post('/check',
  alertController.triggerAlertCheck
);

module.exports = router;
