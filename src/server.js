if (require.main === module && !process.env.VERCEL) {
  server.listen(PORT, () => {
    console.log(`T04 오늘의 진짜 정보판 실행 중: http://localhost:${PORT}`);
  });
}

module.exports = server;