try { process.loadEnvFile(".env.local"); } catch { /* CI 등에서는 환경변수 사용 */ }
