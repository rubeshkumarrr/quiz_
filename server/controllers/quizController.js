import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { customAlphabet, nanoid } from 'nanoid';
import Quiz from '../models/Quiz.js';
import { uploadsDir } from '../models/database.js';

const makePin = customAlphabet('23456789', 6);
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const SAFE_UPLOAD_FILE = /^[A-Za-z0-9_-]+\.(png|jpg|webp|gif)$/;
const UPLOAD_CONTENT_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

function isValidImageUrl(value) {
  if (!value) return true;
  if (value.length > 1000) return false;
  if (value.startsWith('/api/uploads/')) return SAFE_UPLOAD_FILE.test(value.slice('/api/uploads/'.length));
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function detectImageType(buffer) {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 6 && buffer.subarray(0, 4).toString('ascii') === 'GIF8') return 'gif';
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

const normalizeQuestion = (question) => ({
  prompt: String(question.prompt ?? '').trim(),
  imageUrl: String(question.imageUrl ?? '').trim() || null,
  options: Array.isArray(question.options) ? question.options.map((option) => String(option).trim()) : [],
  correctIndex: Number(question.correctIndex),
  timeLimit: Number(question.timeLimit ?? 30),
});

export function uploadQuestionImage(req, res) {
  const dataUrl = String(req.body?.dataUrl ?? '');
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return res.status(400).json({ error: 'Upload a valid PNG, JPG, WebP, or GIF image.' });
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return res.status(400).json({ error: 'Image must be smaller than 2 MB.' });
  const detectedExt = detectImageType(buffer);
  if (!detectedExt) return res.status(400).json({ error: 'File content is not a valid image.' });
  const filename = `${nanoid(20)}.${detectedExt}`;
  writeFileSync(join(uploadsDir, filename), buffer);
  return res.status(201).json({ imageUrl: `/api/uploads/${filename}` });
}

export function getUploadedImage(req, res) {
  const filename = String(req.params.filename ?? '');
  if (!SAFE_UPLOAD_FILE.test(filename)) return res.status(404).json({ error: 'Image not found.' });
  const filePath = join(uploadsDir, filename);
  if (!existsSync(filePath)) return res.status(404).json({ error: 'Image not found.' });
  const ext = filename.split('.').pop();
  res.setHeader('Content-Type', UPLOAD_CONTENT_TYPES[ext] || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  return res.sendFile(filePath);
}

export function cleanupUploadedImages(filenames = []) {
  for (const filename of filenames) {
    if (!SAFE_UPLOAD_FILE.test(filename)) continue;
    try {
      const filePath = join(uploadsDir, filename);
      if (existsSync(filePath)) unlinkSync(filePath);
    } catch { /* Ignore filesystem cleanup errors for already-removed files. */ }
  }
}

export async function deleteQuiz(req, res, next) {
  try {
    const code = String(req.params.code ?? '').toUpperCase();
    const quiz = await Quiz.findOne({ code });
    if (!quiz) return res.json({ ok: true, deleted: false });
    if (req.get('x-host-token') !== quiz.hostToken) return res.status(401).json({ error: 'Host authorization required.' });
    const { deleted, unreferencedUploads } = Quiz.deleteByCode(code);
    cleanupUploadedImages(unreferencedUploads);
    return res.json({ ok: true, deleted });
  } catch (error) { next(error); }
}

export async function createQuiz(req, res, next) {
  try {
    const title = String(req.body.title ?? '').trim();
    const questions = Array.isArray(req.body.questions) ? req.body.questions.map(normalizeQuestion) : [];
    if (!title || title.length > 120) return res.status(400).json({ error: 'Enter a quiz title (up to 120 characters).' });
    if (!questions.length) return res.status(400).json({ error: 'Add at least one question before saving.' });
    const invalid = questions.some((q) => !q.prompt || q.prompt.length > 500 || !isValidImageUrl(q.imageUrl) || q.options.length < 2 || q.options.length > 4 || q.options.some((o) => !o) || !Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length || !Number.isInteger(q.timeLimit) || q.timeLimit < 5 || q.timeLimit > 180);
    if (invalid) return res.status(400).json({ error: 'Check each question, image URL, its 2–4 options, correct answer and timer (5–180 seconds).' });
    let quiz;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        quiz = await Quiz.create({
          code: nanoid(8).toUpperCase(), pin: makePin(), hostToken: nanoid(36), title,
          description: String(req.body.description ?? '').trim().slice(0, 500), questions,
        });
        break;
      } catch (error) {
        if (!['SQLITE_CONSTRAINT_UNIQUE', 'SQLITE_CONSTRAINT_PRIMARYKEY'].includes(error.code) || attempt === 4) throw error;
      }
    }
    const frontendOrigin = (process.env.CLIENT_URL || `${req.protocol}://${req.get('host')}`).split(',')[0].trim().replace(/\/$/, '');
    res.status(201).json({ quiz: hostView(quiz), hostToken: quiz.hostToken, joinUrl: `${frontendOrigin}/join/${quiz.code}` });
  } catch (error) { next(error); }
}

export async function getQuiz(req, res, next) {
  try {
    const lookup = String(req.params.code).trim().toUpperCase();
    const quiz = await Quiz.findOne({ $or: [{ code: lookup }, { pin: lookup }] });
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    res.json({ quiz: publicView(quiz) });
  } catch (error) { next(error); }
}

export async function updateQuiz(req, res, next) {
  try {
    const quiz = await Quiz.findOne({ code: String(req.params.code).toUpperCase() });
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    if (req.get('x-host-token') !== quiz.hostToken) return res.status(401).json({ error: 'Host authorization required.' });
    if (quiz.status !== 'lobby') return res.status(409).json({ error: 'A quiz can only be edited before it starts.' });
    const title = String(req.body.title ?? '').trim();
    const questions = Array.isArray(req.body.questions) ? req.body.questions.map(normalizeQuestion) : [];
    const invalid = !title || title.length > 120 || !questions.length || questions.some((q) => !q.prompt || q.prompt.length > 500 || !isValidImageUrl(q.imageUrl) || q.options.length < 2 || q.options.length > 4 || q.options.some((o) => !o || o.length > 180) || !Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length || !Number.isInteger(q.timeLimit) || q.timeLimit < 5 || q.timeLimit > 180);
    if (invalid) return res.status(400).json({ error: 'Quiz needs a title and valid questions.' });
    quiz.title = title;
    quiz.description = String(req.body.description ?? '').trim().slice(0, 500);
    quiz.questions = questions;
    await quiz.save();
    res.json({ quiz: hostView(quiz) });
  } catch (error) { next(error); }
}

export function publicView(quiz) {
  const activeQuestion = quiz.currentQuestionIndex >= 0 ? quiz.questions[quiz.currentQuestionIndex] : null;
  return {
    code: quiz.code, pin: quiz.pin, title: quiz.title, description: quiz.description,
    questionCount: quiz.questions.length, status: quiz.status, phase: quiz.questionClosed ? 'leaderboard' : (quiz.status === 'active' ? 'question' : quiz.status),
    currentQuestionIndex: quiz.currentQuestionIndex,
    question: activeQuestion ? { prompt: activeQuestion.prompt, imageUrl: activeQuestion.imageUrl || null, options: activeQuestion.options, timeLimit: activeQuestion.timeLimit } : null,
    questionStartedAt: quiz.questionStartedAt, endsAt: quiz.endsAt,
    participants: quiz.participants.map((p) => ({ id: p.id, name: p.name, score: p.score, connected: p.connected })),
  };
}

export function hostView(quiz) {
  return { ...publicView(quiz), id: quiz._id, description: quiz.description, questions: quiz.questions.map((q) => ({ prompt: q.prompt, imageUrl: q.imageUrl || null, options: q.options, correctIndex: q.correctIndex, timeLimit: q.timeLimit })), results: resultView(quiz) };
}

export function resultView(quiz, currentIndex = quiz.currentQuestionIndex) {
  const participants = quiz.participants.map((participant) => {
    const answers = participant.answers.filter((answer) => answer.questionIndex < quiz.questions.length);
    const currentAnswer = answers.find((answer) => answer.questionIndex === currentIndex);
    return {
      id: participant.id, name: participant.name, score: participant.score,
      earned: currentAnswer?.points ?? 0,
      correctCount: answers.filter((answer) => answer.correct).length,
      incorrectCount: answers.filter((answer) => !answer.correct).length,
      answeredCount: answers.length,
      connected: participant.connected,
    };
  }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const completedQuestions = quiz.status === 'finished'
    ? Math.max(0, currentIndex + (quiz.questionClosed ? 1 : 0))
    : Math.max(0, currentIndex + 1);
  return { participants, participantCount: participants.length, questionCount: quiz.questions.length, completedQuestions };
}
