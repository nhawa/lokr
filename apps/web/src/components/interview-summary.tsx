'use client';

import type { InterviewSession } from '../lib/interview/contract';
import { summariseInterview } from '../lib/interview/summary';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

export function InterviewSummary({ session }: { session: InterviewSession }) {
  const summary = summariseInterview(session);
  const question = (index: number) => session.result.questions[index];
  function review(index: number) {
    document.getElementById(`summary-question-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  return <div className="interview-workspace interview-summary">
    <header className="page-heading"><div><h1>Interview summary</h1><p className="finding">Overall score: {summary.overall}/100 <span className="muted">Heuristic estimate, not a hiring prediction.</span></p></div></header>
    <Card><CardHeader><CardTitle>Question scores</CardTitle></CardHeader><CardContent><div className="overflow-x-auto"><table><thead><tr><th>Question</th><th>Score</th><th>Job relevance</th></tr></thead><tbody>{summary.perQuestion.map(item => <tr key={item.index}><td>{question(item.index)?.question}</td><td>{item.score}/100</td><td>{item.relevanceScore}/100</td></tr>)}</tbody></table></div>
      <h2>Strongest answers</h2>{summary.strongest.length ? <ul>{summary.strongest.map(index => <li key={index}>{question(index)?.question} <Button type="button" variant="secondary" size="sm" onClick={() => review(index)}>Review</Button></li>)}</ul> : <p>None identified.</p>}
      <h2>Needs practice</h2>{summary.toImprove.length ? <ul>{summary.toImprove.map(index => <li key={index}>{question(index)?.question} <Button type="button" variant="secondary" size="sm" onClick={() => review(index)}>Review</Button></li>)}</ul> : <p>None identified.</p>}
      <h2>Key topics to review</h2>{summary.topics.length ? <ul>{summary.topics.map((topic, i) => <li key={i}>{topic}</li>)}</ul> : <p>None identified.</p>}
      <h2>Recommended next steps</h2><ul>{summary.nextSteps.map((step, i) => <li key={i}>{step}</li>)}</ul>
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Answers and feedback</CardTitle></CardHeader><CardContent className="grid gap-4">{session.result.questions.map((item, index) => { const evaluation = session.evaluations[index]; return <section className="interview-question" id={`summary-question-${index}`} key={index}><h3>Question {index + 1}: {item.question}</h3><p className="interview-structure">{session.answers[index]}</p>{evaluation && <div className="interview-feedback"><h4>Score: {evaluation.score}/100</h4><p>Strengths: {evaluation.strengths.join('; ')}</p><p>To improve: {evaluation.improvements.join('; ')}</p><p>Missing key points: {evaluation.missingPoints.length ? evaluation.missingPoints.join('; ') : 'None identified'}</p><p>Job relevance: {evaluation.relevance} ({evaluation.relevanceScore}/100)</p><details><summary>Suggested answer (review before use)</summary><p className="interview-structure">{evaluation.suggestedAnswer}</p></details></div>}</section>; })}</CardContent></Card>
    <div className="interview-session-actions"><Button variant="secondary" asChild><a href={`#/applications/${encodeURIComponent(session.applicationId)}`}>Back to application</a></Button><Button asChild><a href="#/interviews">New session</a></Button></div>
  </div>;
}
