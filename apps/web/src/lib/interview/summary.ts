import type { InterviewSession } from './contract';

export function summariseInterview(session: InterviewSession): {
  overall: number; perQuestion: { index: number; score: number; relevanceScore: number }[];
  strongest: number[]; toImprove: number[]; topics: string[]; nextSteps: string[];
} {
  const perQuestion = session.evaluations.flatMap((evaluation, index) => evaluation ? [{ index, score: evaluation.score, relevanceScore: evaluation.relevanceScore }] : []);
  const overall = perQuestion.length ? Math.round(perQuestion.reduce((sum, item) => sum + item.relevanceScore, 0) / perQuestion.length) : 0;
  const strongest = [...perQuestion].sort((a, b) => b.score - a.score || a.index - b.index).filter(item => item.score >= 70).slice(0, 3).map(item => item.index);
  const toImprove = [...perQuestion].filter(item => item.score < 70).sort((a, b) => a.score - b.score || a.index - b.index).map(item => item.index);
  const topics = [...new Set(toImprove.flatMap(index => session.evaluations[index]?.missingPoints ?? []))].slice(0, 6);
  const nextSteps = [
    ...(toImprove.length ? ['Reanswer the questions under "Needs practice" in a new session.'] : []),
    ...(!strongest.length ? ['Prepare one concrete STARR example per question before your interview.'] : []),
    'Review the job description against the quoted evidence for each question.',
  ];
  return { overall, perQuestion, strongest, toImprove, topics, nextSteps };
}
