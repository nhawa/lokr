import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInterviewRun, evaluateAnswer, generateInterviewRun, saveInterviewAnswer, saveInterviewEvaluation, validateInterview } from './client';

const tips = { lookingFor: 'Evidence of delivery', pointsToCover: ['Your role'], framework: 'STARR', industry: { metrics: [], tools: [], terminology: [] }, mistakes: ['Vague claims'], proTip: 'Be specific' };
const question = { question: 'Describe your work', rationale: 'Relevant experience', talkingPoints: ['Describe the work'], answerType: 'experience' as const, answerStructure: 'Situation, task, action, result, reflection', jobEvidence: 'Build systems', cvEvidence: 'Built systems', tips };
const result = { questions: [question] };
const evaluation = { score: 80, strengths: ['Clear context'], improvements: ['Add a result'], missingPoints: [], relevance: 'Directly relevant', relevanceScore: 75, suggestedAnswer: 'Situation: [Describe the situation.]' };
afterEach(() => vi.unstubAllGlobals());

const genInput = { key: 'synthetic-key', model: 'synthetic-model', jobTitle: 'Engineer', job: 'Build systems daily', cv: 'Built systems before', questionCount: 8, language: 'job' as const };
function providerResponse(content: unknown) { return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] }); }

describe('interview preparation', () => {
  it('rejects fabricated evidence and malformed or oversized results', () => {
    expect(validateInterview(result, 'Build systems daily', 'Built systems before')).toEqual(result);
    expect(() => validateInterview(result, 'Different job', 'Built systems before')).toThrow();
    expect(() => validateInterview(result, 'Build systems daily', 'Different CV')).toThrow();
    expect(() => validateInterview({ questions: Array(13).fill(question) }, 'Build systems', 'Built systems')).toThrow();
    expect(() => validateInterview({ questions: [{ ...question, tips: { ...tips, mistakes: [] } }] }, 'Build systems', 'Built systems')).toThrow();
  });
  it('uses source excerpts with normalized bolding and whitespace', () => {
    const job = 'Go (Golang) – Fiber / Echo. Backend Architecture & System Design.';
    const cv = 'Senior Engineer. **Led 3 engineers** across delivery. Built **Golang services**.';
    const candidate = { ...question, jobEvidence: 'Backend Architecture & System Design', cvEvidence: 'Led 3 engineers across delivery' };
    const validated = validateInterview({ questions: [candidate] }, job, cv);
    expect(job).toContain(validated.questions[0].jobEvidence);
    expect(cv).toContain(validated.questions[0].cvEvidence);
  });
  it('sends only job title, description and CV to generation; persists no CV or key', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(providerResponse({ questions: Array(8).fill(question) })).mockResolvedValueOnce(Response.json({ id: 'session' }));
    vi.stubGlobal('fetch', fetchMock);
    const generated = await generateInterviewRun(genInput);
    expect(generated.questions).toHaveLength(8);
    await createInterviewRun({ applicationId: 'app-12345678', model: 'synthetic-model', consent: true, questionCount: 8, language: 'job', cvSource: 'source', result: generated });
    const provider = fetchMock.mock.calls[0];
    const saved = fetchMock.mock.calls[1];
    const user = JSON.parse(JSON.parse(provider[1].body).messages[1].content);
    expect(user).toEqual({ job_title: 'Engineer', job_description: genInput.job, cv: genInput.cv });
    expect(JSON.parse(provider[1].body).response_format).toMatchObject({ type: 'json_schema', json_schema: { name: 'interview_preparation', strict: true } });
    expect(provider[1]).toMatchObject({ credentials: 'omit', redirect: 'error' });
    expect(saved[0]).toBe('/api/v1/interview-sessions');
    expect(saved[1].body).not.toContain('synthetic-key');
    expect(saved[1].body).not.toContain(genInput.cv);
  });
  it('rejects wrong question counts and malformed tips', async () => {
    const seven = { questions: Array(7).fill(question) };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(providerResponse(seven)));
    await expect(generateInterviewRun(genInput)).rejects.toThrow('wrong number of questions');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(providerResponse({ questions: Array(8).fill({ ...question, tips: { ...tips, mistakes: [] } }) })));
    await expect(generateInterviewRun(genInput)).rejects.toThrow('invalid or ungrounded');
  });
  it('supports json_object mode and uses the custom destination without redirects', async () => {
    const fetchMock = vi.fn().mockResolvedValue(providerResponse({ questions: Array(8).fill(question) }));
    vi.stubGlobal('fetch', fetchMock);
    await generateInterviewRun({ ...genInput, responseFormat: 'json_object', baseURL: 'https://provider.example/v1' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].content).toContain('Return a JSON object');
    expect(body.messages[0].content).toContain('STARR (Situation, Task, Action, Result, Reflection)');
    expect(fetchMock.mock.calls[0][0]).toBe('https://provider.example/v1/chat/completions');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'error', credentials: 'omit', headers: { Authorization: 'Bearer synthetic-key' } });
  });
  it('sends evaluation data without the key and validates scores', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(providerResponse(evaluation)).mockResolvedValueOnce(Response.json({ id: 'session' })).mockResolvedValueOnce(Response.json({ id: 'session' }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await evaluateAnswer({ ...genInput, question: question.question, tips, answer: 'I built systems.', language: 'en' })).toEqual(evaluation);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.response_format.json_schema.name).toBe('interview_answer_evaluation');
    const user = JSON.parse(body.messages[1].content);
    expect(user).toMatchObject({ question: question.question, tips, answer: 'I built systems.' });
    expect(body.messages[1].content).not.toContain('synthetic-key');
    await saveInterviewAnswer('session', 0, 'answer');
    await saveInterviewEvaluation('session', 0, evaluation);
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/interview-sessions/session/answer');
    expect(fetchMock.mock.calls[2][0]).toBe('/api/v1/interview-sessions/session/evaluation');
  });
  it('rejects an evaluation score outside the schema', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(providerResponse({ ...evaluation, score: 101 })));
    await expect(evaluateAnswer({ ...genInput, question: question.question, tips, answer: 'Answer', language: 'job' })).rejects.toThrow('invalid feedback');
  });
});
