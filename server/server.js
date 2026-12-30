import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import quizRoutes from './routes/quizRoutes.js';
import { getUploadedImage, uploadQuestionImage } from './controllers/quizController.js';
import { recoverQuizTimers, registerQuizSockets } from './sockets/quizSocket.js';

const app = express();
const httpServer = http.createServer(app);
const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((url) => url.trim().replace(/\/$/, ''))
  .filter(Boolean);
const io = new Server(httpServer, {
  cors: { origin: allowedOrigins, methods: ['GET', 'POST', 'PUT'] },
  perMessageDeflate: { threshold: 2048 },
});
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: '5mb' }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'livequiz-api' }));
app.post('/api/uploads/image', uploadQuestionImage);
app.get('/api/uploads/:filename', getUploadedImage);
app.use('/api/quizzes', quizRoutes);
app.use((error, _req, res, _next) => {
  console.error(error);
  if (error.code === 'SQLITE_CONSTRAINT_UNIQUE' || error.code === 'SQLITE_CONSTRAINT_PRIMARYKEY') return res.status(409).json({ error: 'A duplicate quiz identifier was generated. Please try again.' });
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});
registerQuizSockets(io);

const port = Number(process.env.PORT || 4000);
httpServer.keepAliveTimeout = 65000;
httpServer.headersTimeout = 66000;
await recoverQuizTimers(io);
httpServer.listen(port, () => console.log(`LiveQuiz API and Socket.IO listening on port ${port}`));
