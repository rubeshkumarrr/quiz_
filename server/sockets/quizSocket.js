import { nanoid } from 'nanoid';
import Quiz from '../models/Quiz.js';
import { cleanupUploadedImages, hostView, publicView, resultView } from '../controllers/quizController.js';

const timers = new Map();
const hostDisconnectTimers = new Map();
const stateBroadcastTimers = new Map();
const scoreBroadcastTimers = new Map();
const closingQuestions = new Set();
const HOST_DISCONNECT_GRACE_MS = 30_000;
const STATE_BROADCAST_INTERVAL_MS = 200;
const SCORE_BROADCAST_INTERVAL_MS = 250;
const room = (code) => `quiz:${code}`;
const hostRoom = (code) => `host:${code}`;
const safeAck = (ack, data) => { if (typeof ack === 'function') ack(data); };
const resolveAck = (first, second) => (typeof first === 'function' ? first : second);

export function registerQuizSockets(io) {
  io.on('connection', (socket) => {
    socket.on('host:subscribe', async ({ code, token } = {}, ack) => {
      try {
        const quiz = await Quiz.findOne({ code: String(code ?? '').toUpperCase() });
        if (!quiz || quiz.hostToken !== token) return safeAck(ack, { error: 'Host link is invalid or this quiz has been closed.' });
        clearHostDisconnectTimer(quiz.code);
        socket.data.role = 'host'; socket.data.code = quiz.code;
        socket.join(room(quiz.code)); socket.join(hostRoom(quiz.code));
        safeAck(ack, { ok: true, quiz: hostView(quiz) });
        emitState(io, quiz);
      } catch { safeAck(ack, { error: 'Unable to load this quiz.' }); }
    });

    socket.on('participant:join', async ({ code, pin, name, token } = {}, ack) => {
      try {
        const lookup = String(code || pin || '').trim().toUpperCase();
        const quiz = await Quiz.findOne({ $or: [{ code: lookup }, { pin: lookup }] });
        if (!quiz) return safeAck(ack, { error: 'That quiz link or PIN is not valid.' });
        let participant = token ? quiz.participants.find((item) => item.token === token) : null;
        if (quiz.status === 'finished' && !participant) return safeAck(ack, { error: 'This quiz has ended.' });
        if (!participant) {
          const cleanName = String(name ?? '').trim().replace(/\s+/g, ' ');
          if (cleanName.length < 2 || cleanName.length > 24) return safeAck(ack, { error: 'Name must be 2–24 characters.' });
          if (quiz.participants.some((item) => item.name.toLowerCase() === cleanName.toLowerCase())) return safeAck(ack, { error: 'That name is already in use for this quiz.' });
          if (quiz.status !== 'lobby') return safeAck(ack, { error: 'This quiz has already started.' });
          participant = { id: nanoid(12), token: nanoid(36), name: cleanName, score: 0, answers: [], connected: true, joinedAt: new Date() };
          Quiz.insertParticipant(quiz.code, participant);
          quiz.participants.push(participant);
        } else {
          participant.connected = true;
          Quiz.setParticipantConnected(quiz.code, participant.id, true);
        }
        socket.data.role = 'participant'; socket.data.code = quiz.code; socket.data.participantId = participant.id;
        socket.join(room(quiz.code));
        const answer = participant.answers.find((item) => item.questionIndex === quiz.currentQuestionIndex);
        safeAck(ack, {
          ok: true,
          participant: { id: participant.id, token: participant.token, name: participant.name },
          quiz: publicView(quiz), result: resultView(quiz),
          answer: answer ? { choiceIndex: answer.choiceIndex, ...(quiz.questionClosed ? { correct: answer.correct, points: answer.points, correctIndex: quiz.questions[quiz.currentQuestionIndex]?.correctIndex } : {}) } : null,
        });
        scheduleStateBroadcast(io, quiz.code);
      } catch (error) {
        safeAck(ack, { error: error.code === 'SQLITE_CONSTRAINT_UNIQUE' ? 'That name is already in use for this quiz.' : 'Unable to join. Please try again.' });
      }
    });

    socket.on('host:start', async (payload, maybeAck) => {
      const ack = resolveAck(payload, maybeAck);
      const quiz = await hostQuiz(socket, ack);
      if (!quiz) return;
      if (quiz.status !== 'lobby' || !quiz.questions.length) return safeAck(ack, { error: 'Quiz cannot be started right now.' });
      await openQuestion(io, quiz, 0);
      safeAck(ack, { ok: true });
    });

    socket.on('host:next', async (payload, maybeAck) => {
      const ack = resolveAck(payload, maybeAck);
      const quiz = await hostQuiz(socket, ack);
      if (!quiz) return;
      if (quiz.status !== 'active' || !quiz.questionClosed) return safeAck(ack, { error: 'Close the current question before continuing.' });
      const nextIndex = quiz.currentQuestionIndex + 1;
      if (nextIndex >= quiz.questions.length) {
        quiz.status = 'finished'; quiz.endsAt = null; await quiz.save(); clearTimer(quiz.code);
        emitFinished(io, quiz);
        eraseQuizData(io, quiz.code, { notifyParticipants: false });
      } else await openQuestion(io, quiz, nextIndex);
      safeAck(ack, { ok: true });
    });

    socket.on('host:pause', async (payload, maybeAck) => {
      const ack = resolveAck(payload, maybeAck);
      const quiz = await hostQuiz(socket, ack); if (!quiz) return;
      if (quiz.status !== 'active' || quiz.questionClosed) return safeAck(ack, { error: 'Quiz is not running.' });
      quiz.status = 'paused'; quiz.pausedAt = new Date(); await quiz.save(); clearTimer(quiz.code); emitState(io, quiz); safeAck(ack, { ok: true });
    });

    socket.on('host:resume', async (payload, maybeAck) => {
      const ack = resolveAck(payload, maybeAck);
      const quiz = await hostQuiz(socket, ack); if (!quiz) return;
      if (quiz.status !== 'paused') return safeAck(ack, { error: 'Quiz is not paused.' });
      const pausedFor = Date.now() - new Date(quiz.pausedAt).getTime();
      quiz.questionStartedAt = new Date(new Date(quiz.questionStartedAt).getTime() + pausedFor);
      quiz.endsAt = new Date(new Date(quiz.endsAt).getTime() + pausedFor);
      quiz.pausedAt = null; quiz.status = 'active'; await quiz.save(); scheduleTimer(io, quiz); emitState(io, quiz); safeAck(ack, { ok: true });
    });

    socket.on('host:end', async (payload, maybeAck) => {
      const ack = resolveAck(payload, maybeAck);
      const quiz = await hostQuiz(socket, ack); if (!quiz) return;
      if (quiz.currentQuestionIndex >= 0 && !quiz.questionClosed) await closeQuestion(io, quiz);
      quiz.status = 'finished'; quiz.endsAt = null; await quiz.save(); clearTimer(quiz.code);
      emitFinished(io, quiz);
      eraseQuizData(io, quiz.code, { notifyParticipants: false });
      safeAck(ack, { ok: true, erased: true });
    });

    socket.on('host:close', async (payload, maybeAck) => {
      const ack = resolveAck(payload, maybeAck);
      if (socket.data.role !== 'host' || !socket.data.code) return safeAck(ack, { ok: true, erased: false });
      const code = socket.data.code;
      eraseQuizData(io, code, { notifyParticipants: true });
      safeAck(ack, { ok: true, erased: true });
    });

    socket.on('participant:answer', async ({ choiceIndex } = {}, ack) => {
      const { code, participantId } = socket.data;
      if (!code || !participantId) return safeAck(ack, { error: 'Join a quiz before answering.' });
      try {
        const meta = Quiz.getAnswerMeta(code);
        const now = Date.now();
        if (!meta || meta.status !== 'active' || meta.questionClosed || now >= Number(meta.endsAt)) return safeAck(ack, { error: 'Answers are closed.' });
        const index = Number(choiceIndex);
        if (!Number.isInteger(index) || index < 0 || index >= meta.optionCount) return safeAck(ack, { error: 'Choose a valid answer.' });
        const remaining = Math.max(0, Number(meta.endsAt) - now);
        const correct = index === meta.correctIndex;
        const points = correct ? Math.min(1000, Math.max(1, Math.round(1000 * remaining / (meta.timeLimit * 1000)))) : 0;
        const recorded = await Quiz.addAnswer({
          code, participantId, questionIndex: meta.currentQuestionIndex,
          choiceIndex: index, correct, points, now,
        });
        if (!recorded) return safeAck(ack, { error: 'Your answer has already been recorded or answers are closed.' });
        safeAck(ack, { ok: true, accepted: true });
        socket.emit('answer:received', { questionIndex: meta.currentQuestionIndex });
        scheduleScoreBroadcast(io, code);
      } catch { safeAck(ack, { error: 'Could not save your answer.' }); }
    });

    socket.on('disconnect', async () => {
      const { role, code, participantId } = socket.data;
      if (role === 'host' && code) {
        const anotherHostConnected = [...io.sockets.sockets.values()].some((activeSocket) => activeSocket.data.role === 'host' && activeSocket.data.code === code);
        if (!anotherHostConnected) scheduleHostCleanup(io, code);
        return;
      }
      if (!code || !participantId) return;
      try {
        const stillConnected = [...io.sockets.sockets.values()].some((activeSocket) => activeSocket.data.code === code && activeSocket.data.participantId === participantId);
        if (!stillConnected && Quiz.setParticipantConnected(code, participantId, false)) {
          scheduleStateBroadcast(io, code);
        }
      } catch { /* The client can reconnect with its saved participant token. */ }
    });
  });
}

export async function recoverQuizTimers(io) {
  const activeQuizzes = await Quiz.find({ status: 'active', questionClosed: false, endsAt: { $ne: null } });
  activeQuizzes.forEach((quiz) => scheduleTimer(io, quiz));
}

async function hostQuiz(socket, ack) {
  if (socket.data.role !== 'host' || !socket.data.code) { safeAck(ack, { error: 'Host authorization required.' }); return null; }
  try { return await Quiz.findOne({ code: socket.data.code }); } catch { safeAck(ack, { error: 'Quiz unavailable.' }); return null; }
}

async function openQuestion(io, quiz, index) {
  quiz.currentQuestionIndex = index; quiz.status = 'active'; quiz.questionClosed = false; quiz.pausedAt = null;
  quiz.questionStartedAt = new Date(); quiz.endsAt = new Date(Date.now() + quiz.questions[index].timeLimit * 1000);
  await quiz.save(); scheduleTimer(io, quiz); emitState(io, quiz); broadcastStats(io, quiz);
}

function scheduleTimer(io, quiz) {
  clearTimer(quiz.code);
  const interval = setInterval(async () => {
    const state = Quiz.getTimerState(quiz.code);
    if (!state || state.status !== 'active' || state.questionClosed || state.endsAt == null) return clearTimer(quiz.code);
    const remainingMs = Number(state.endsAt) - Date.now();
    io.to(room(state.code)).emit('quiz:timer', { remaining: Math.max(0, Math.ceil(remainingMs / 1000)), endsAt: new Date(Number(state.endsAt)) });
    if (remainingMs <= 0) {
      const current = await Quiz.findOne({ code: quiz.code });
      if (current && current.status === 'active' && !current.questionClosed) await closeQuestion(io, current);
    }
  }, 1000);
  timers.set(quiz.code, interval);
}

async function closeQuestion(io, quiz) {
  if (closingQuestions.has(quiz.code)) return;
  closingQuestions.add(quiz.code);
  clearTimer(quiz.code);
  clearBroadcastTimers(quiz.code);
  try {
    quiz.questionClosed = true; quiz.status = 'active'; await quiz.save();
    const results = resultView(quiz);
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.code !== quiz.code || socket.data.role !== 'participant') continue;
      const participant = quiz.participants.find((item) => item.id === socket.data.participantId);
      const answer = participant?.answers.find((item) => item.questionIndex === quiz.currentQuestionIndex);
      socket.emit('answer:result', {
        questionIndex: quiz.currentQuestionIndex, choiceIndex: answer?.choiceIndex ?? null,
        correct: answer?.correct ?? false, points: answer?.points ?? 0,
        correctIndex: quiz.questions[quiz.currentQuestionIndex].correctIndex,
      });
    }
    io.to(room(quiz.code)).emit('quiz:closed', { quiz: publicView(quiz), results });
    io.to(hostRoom(quiz.code)).emit('quiz:host-closed', { quiz: hostView(quiz), results });
    broadcastStats(io, quiz);
  } finally {
    closingQuestions.delete(quiz.code);
  }
}

function broadcastStats(io, quiz) {
  const question = quiz.questions[quiz.currentQuestionIndex];
  if (!question) return;
  const { counts, totalAnswers } = Quiz.getAnswerStats(quiz.code, quiz.currentQuestionIndex, question.options.length);
  io.to(room(quiz.code)).emit('quiz:stats', { counts, totalAnswers, correctIndex: quiz.questionClosed ? question.correctIndex : undefined });
}

function scheduleStateBroadcast(io, code) {
  if (stateBroadcastTimers.has(code)) return;
  const timeout = setTimeout(async () => {
    stateBroadcastTimers.delete(code);
    try {
      const quiz = await Quiz.findOne({ code });
      if (quiz) emitState(io, quiz);
    } catch { /* Ignore transient read errors. */ }
  }, STATE_BROADCAST_INTERVAL_MS);
  stateBroadcastTimers.set(code, timeout);
}

function scheduleScoreBroadcast(io, code) {
  if (scoreBroadcastTimers.has(code)) return;
  const timeout = setTimeout(async () => {
    scoreBroadcastTimers.delete(code);
    try {
      const quiz = await Quiz.findOne({ code });
      if (!quiz) return;
      broadcastStats(io, quiz);
      io.to(room(code)).emit('quiz:scores', resultView(quiz));
    } catch { /* Ignore transient read errors. */ }
  }, SCORE_BROADCAST_INTERVAL_MS);
  scoreBroadcastTimers.set(code, timeout);
}

function clearBroadcastTimers(code) {
  if (stateBroadcastTimers.has(code)) clearTimeout(stateBroadcastTimers.get(code));
  if (scoreBroadcastTimers.has(code)) clearTimeout(scoreBroadcastTimers.get(code));
  stateBroadcastTimers.delete(code);
  scoreBroadcastTimers.delete(code);
}

function emitState(io, quiz) {
  io.to(room(quiz.code)).emit('quiz:state', publicView(quiz));
  io.to(hostRoom(quiz.code)).emit('quiz:host-state', hostView(quiz));
}
function emitFinished(io, quiz) {
  const results = resultView(quiz);
  io.to(room(quiz.code)).emit('quiz:finished', { quiz: publicView(quiz), results });
  io.to(hostRoom(quiz.code)).emit('quiz:host-finished', { quiz: hostView(quiz), results });
}
function clearTimer(code) { if (timers.has(code)) clearInterval(timers.get(code)); timers.delete(code); }
function clearHostDisconnectTimer(code) {
  if (hostDisconnectTimers.has(code)) clearTimeout(hostDisconnectTimers.get(code));
  hostDisconnectTimers.delete(code);
}
function scheduleHostCleanup(io, code) {
  clearHostDisconnectTimer(code);
  const timeout = setTimeout(() => {
    hostDisconnectTimers.delete(code);
    const hostBack = [...io.sockets.sockets.values()].some((activeSocket) => activeSocket.data.role === 'host' && activeSocket.data.code === code);
    if (!hostBack) eraseQuizData(io, code, { notifyParticipants: true });
  }, HOST_DISCONNECT_GRACE_MS);
  hostDisconnectTimers.set(code, timeout);
}
function eraseQuizData(io, code, { notifyParticipants = false } = {}) {
  clearTimer(code);
  clearHostDisconnectTimer(code);
  clearBroadcastTimers(code);
  try {
    const { deleted, unreferencedUploads } = Quiz.deleteByCode(code);
    cleanupUploadedImages(unreferencedUploads);
    if (deleted && notifyParticipants) {
      io.to(room(code)).emit('quiz:deleted', {
        code,
        message: 'The host closed this quiz. All session data has been erased.',
      });
    }
  } catch { /* Quiz may already be deleted. */ }
}
