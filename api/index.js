'use strict';

const { server } = require('../src/server');

module.exports = (req, res) => {
  server.emit('request', req, res);
};