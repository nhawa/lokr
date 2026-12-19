# ADR-005 — Provider-authored answer evaluations in Interview Prep

**Status: ACCEPTED — owner approved 2026-12-16.**

Interview Prep stores the AI provider's evaluation of each practice answer: a heuristic score, strengths, improvements, missing key points, job relevance and a suggested answer. Earlier practice sessions refused provider-authored answer text and built local scaffolds from verified CV quotes instead.

Reasons: evaluating an answer needs the provider to read what the owner actually wrote, which a local scaffold cannot do. The owner accepted that the evaluation is untrusted AI output: it is shown only to the owner with a review warning, the suggested answer is collapsed behind "review before use", scores are labelled heuristic estimates rather than hiring predictions, and nothing from an evaluation is written to a CV, tailored draft or export.

Constraints: evaluations stay in the owner's own database, scoped to the owner, and are deleted with their session. The provider receives the CV text, job description, question, tips and answer only after one explicit consent per session. Question evidence quotes are still checked against the stored CV and job text before a session is saved. Suggested answers must stay placeholders or CV-supported facts; a suggested answer that invents experience is a defect.

Consequences: provider text about the owner's answers now exists in `interview_sessions.evaluations`. Voice-based evaluation can reuse the same record without changing the trust model.
