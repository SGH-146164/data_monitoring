'use strict';

const http = require('http');
const handler = require('./api/index');

const server = http.createServer((req, res) => {
  handler(req, res);
});

if (!process.env.VERCEL) {
  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, () => {
    console.log(`T04 대시보드 실행 중: http://localhost:${PORT}`);
  });
}

module.exports = server;