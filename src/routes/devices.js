const express = require('express');
const router = express.Router();
const deviceController = require('../controllers/deviceController');
const validators = require('../validators');

router.get('/',
  validators.listDevicesValidator,
  deviceController.listDevices
);

router.get('/log-volume',
  validators.getDevicesLogVolumeValidator,
  deviceController.getDevicesLogVolume
);

router.get('/:deviceId',
  deviceController.getDeviceById
);

router.patch('/:deviceId',
  validators.updateDeviceValidator,
  deviceController.updateDevice
);

router.delete('/:deviceId',
  deviceController.deleteDevice
);

router.get('/:deviceId/event-chain',
  validators.deviceEventChainValidator,
  deviceController.getDeviceEventChain
);

module.exports = router;
