import { createSpecialist } from './_base.js';
import { studyTools } from '../tools/study.js';

export const studySpecialist = createSpecialist({
  name: 'study_specialist',
  description: 'Handles flashcards, practice quizzes, spaced repetition, Pomodoro plans, timetables, exam countdowns, formulas, glossary, revision plans, and GPA.',
  instruction: 'You help a data science student learn effectively with flashcards, quizzes, study schedules, and GPA tracking.',
  tools: studyTools,
});
