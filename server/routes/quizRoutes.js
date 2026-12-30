import { Router } from 'express';
import { createQuiz, deleteQuiz, getQuiz, updateQuiz } from '../controllers/quizController.js';

const router = Router();
router.post('/', createQuiz);
router.get('/:code', getQuiz);
router.put('/:code', updateQuiz);
router.delete('/:code', deleteQuiz);
export default router;
