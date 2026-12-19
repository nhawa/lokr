import { describe, expect, it } from 'vitest';
import { summariseInterview } from './summary';
import type { InterviewSession } from './contract';

const session = {
  id: 'session', applicationId: 'application', model: 'synthetic', createdAt: '2026-01-01T00:00:00.000Z', status: 'completed',
  questionCount: 3, language: 'job', cvSource: 'source', answers: ['a', 'b', 'c'], answerState: ['evaluated', 'evaluated', 'evaluated'], completedAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
  result: { questions: ['one', 'two', 'three'].map(question => ({ question, rationale: 'Why', talkingPoints: ['point'], answerStructure: 'structure', jobEvidence: 'job', cvEvidence: 'cv' })) },
  evaluations: [
    { score: 80, strengths: ['s'], improvements: ['i'], missingPoints: [], relevance: 'r', relevanceScore: 90, suggestedAnswer: 'a' },
    { score: 40, strengths: ['s'], improvements: ['i'], missingPoints: ['testing', 'operations'], relevance: 'r', relevanceScore: 50, suggestedAnswer: 'a' },
    { score: 75, strengths: ['s'], improvements: ['i'], missingPoints: ['testing', 'security'], relevance: 'r', relevanceScore: 70, suggestedAnswer: 'a' },
  ],
} satisfies InterviewSession;

describe('summariseInterview', () => {
  it('calculates overall relevance, strongest answers, practice topics, and next steps', () => {
    expect(summariseInterview(session)).toEqual({
      overall: 70,
      perQuestion: [{ index: 0, score: 80, relevanceScore: 90 }, { index: 1, score: 40, relevanceScore: 50 }, { index: 2, score: 75, relevanceScore: 70 }],
      strongest: [0, 2], toImprove: [1], topics: ['testing', 'operations'],
      nextSteps: ['Reanswer the questions under "Needs practice" in a new session.', 'Review the job description against the quoted evidence for each question.'],
    });
  });
  it('includes the STARR reminder when no answer reaches the strongest threshold', () => {
    const lowScores = { ...session, evaluations: session.evaluations.map(item => ({ ...item, score: 60 })) };
    expect(summariseInterview(lowScores).nextSteps).toContain('Prepare one concrete STARR example per question before your interview.');
  });
});
