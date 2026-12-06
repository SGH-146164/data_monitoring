'use strict';

const server = require('../src/server.cjs');

module.exports = (req, res) => {
  server.emit('request', req, res);
};