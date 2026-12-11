import { downloadGifs } from './scripts/download-gifs.mjs';
import { TARGET_GIFS } from './gif.mjs';
import { startServer } from './server.mjs';

const server = startServer();
const downloadController = new AbortController();
process.on('SIGINT', () => downloadController.abort());
process.on('SIGTERM', () => downloadController.abort());
downloadGifs({ onProgress: console.log, signal: downloadController.signal }).then(result => {
  console.log(`Koleksi GIF lokal: ${result.count}/${TARGET_GIFS}.`);
  server.refreshGifs();
  if (!result.complete) console.error('Unduhan GIF belum lengkap. Chat/game tetap berjalan. Ulangi npm run gifs:download saat internet tersedia; buka lagi pemilih GIF setelah selesai.');
}).catch(error => {
  if (!downloadController.signal.aborted) console.error(`GIF belum siap: ${error.message}. Chat/game tetap berjalan.`);
});
