# Architecture

- Frontend membuat execution batch
- Worker claim queue dari database
- Worker menjalankan Playwright test
- Worker update result ke database