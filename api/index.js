'use strict';

const server = require('../src/server.js');

module.exports = (req, res) => {
  server.emit('request', req, res);
};