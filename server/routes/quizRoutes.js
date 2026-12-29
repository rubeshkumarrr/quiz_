import { Router } from 'express';
import { createQuiz, getQuiz, updateQuiz } from '../controllers/quizController.js';

const router = Router();
router.post('/', createQuiz);
router.get('/:code', getQuiz);
router.put('/:code', updateQuiz);
export default router;
