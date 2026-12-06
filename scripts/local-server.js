'use strict';

const http = require('http');
const handler = require('../api/index');

const PORT = Number(process.env.PORT || 3000);
const server = http.createServer((req, res) => {
  handler(req, res);
});

server.listen(PORT, () => {
  console.log(`T04 대시보드 로컬 실행 중: http://localhost:${PORT}`);
});