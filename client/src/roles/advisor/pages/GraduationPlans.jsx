import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Field, PageHeader } from '../../../ui';
import api from '../../../api';

const emptyChoice = { courseCode: '', decision: 'Passed' };

function termTitle(term) {
  return `${term.name} ${term.academicYear}`;
}

export default function GraduationPlans() {
  const [students, setStudents] = useState([]);
  const [choices, setChoices] = useState({});
  const [generationResults, setGenerationResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [savingExamFor, setSavingExamFor] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [successKind, setSuccessKind] = useState('success');

  const refresh = useCallback(async () => {
    setError('');
    try {
      const { data } = await api.get('/graduation-plans/mine');
      const nextStudents = data.students || [];
      setStudents(nextStudents);
      setChoices((current) => Object.fromEntries(nextStudents.map(({ student, failedCourses, exitExamDecision }) => {
        const currentChoice = current[student.id] || emptyChoice;
        const courseCode = failedCourses.some((course) => course.code === currentChoice.courseCode)
          ? currentChoice.courseCode
          : failedCourses.some((course) => course.code === exitExamDecision?.courseCode)
            ? exitExamDecision.courseCode
            : failedCourses[0]?.code || '';
        return [student.id, { ...currentChoice, courseCode }];
      })));
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not refresh assigned graduation plans.');
    }
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.get('/graduation-plans/mine')
      .then(({ data }) => {
        if (!active) return;
        const nextStudents = data.students || [];
        setStudents(nextStudents);
        setChoices(Object.fromEntries(nextStudents.map(({ student, failedCourses, exitExamDecision }) => [
          student.id,
          {
            ...emptyChoice,
            courseCode: failedCourses.some((course) => course.code === exitExamDecision?.courseCode)
              ? exitExamDecision.courseCode
              : failedCourses[0]?.code || '',
          },
        ])));
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || 'Could not load your assigned graduation plans.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const generatePlans = async () => {
    setGenerating(true);
    setError('');
    setSuccess('');
    setGenerationResults([]);
    try {
      const { data } = await api.post('/graduation-plans/mine/generate');
      const results = data.results || [];
      setGenerationResults(results);
      setStudents((current) => current.map((entry) => {
        const result = results.find((item) => item.student.id === entry.student.id);
        return result?.plan
          ? { ...entry, plan: result.plan, planSaved: result.status === 'planned', planMessage: result.message }
          : entry;
      }));
      const saved = results.filter((result) => result.status === 'planned').length;
      const unsaved = results.filter((result) => result.status === 'unsaved').length;
      const blocked = results.filter((result) => result.status === 'blocked').length;
      setSuccessKind(unsaved || blocked ? 'warning' : 'success');
      setSuccess(`Generation finished: ${saved} saved; ${unsaved} computed but not saved; ${blocked} blocked by course or credit-hour constraints.`);
      if (unsaved === 0) await refresh();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not generate graduation plans.');
    } finally {
      setGenerating(false);
    }
  };

  const recordExitExam = async (entry) => {
    const choice = choices[entry.student.id] || emptyChoice;
    setSavingExamFor(entry.student.id);
    setError('');
    setSuccess('');
    try {
      const { data } = await api.post(`/graduation-plans/${encodeURIComponent(entry.student.id)}/exit-exam`, choice);
      setSuccess(data.message);
      try {
        await api.post(`/graduation-plans/${encodeURIComponent(entry.student.id)}/generate`);
      } catch (requestError) {
        setError(`Exit-exam result was recorded, but the plan could not be regenerated: ${requestError.response?.data?.message || 'Please review this student’s constraints.'}`);
      }
      await refresh();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not record the exit-exam decision.');
    } finally {
      setSavingExamFor('');
    }
  };

  return (
    <>
      <PageHeader
        title="Graduation plans"
        subtitle="Plans include all outstanding required courses for Advising Students assigned to you."
        actions={(
          <Button onClick={generatePlans} disabled={loading || generating || students.length === 0}>
            {generating ? 'Generating plans…' : 'Generate plans for my students'}
          </Button>
        )}
      />

      {loading && <Alert>Loading assigned students…</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      {success && <Alert kind={successKind}>{success}</Alert>}
      {generationResults.some((result) => result.status !== 'planned') && (
        <Card title="Plans needing review">
          <ul className="mb-0">
            {generationResults.filter((result) => result.status !== 'planned').map((result) => (
              <li key={result.student.id}>
                <strong>{result.student.fullName} ({result.student.studentId}):</strong> {result.message}
                {!!result.blockers?.length && (
                  <ul>
                    {result.blockers.map((blocker) => (
                      <li key={`${result.student.id}-${blocker.courseCode}`}>
                        {blocker.courseCode}
                        {blocker.missingPrerequisites?.length
                          ? ` — unmet prerequisites: ${blocker.missingPrerequisites.join(', ')}`
                          : blocker.reason ? ` — ${blocker.reason}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!loading && students.length === 0 && (
        <Alert>No Advising Students are currently assigned to your Advisor account.</Alert>
      )}

      {students.map((entry) => {
        const { student, plan, failedCourses = [], exitExamDecision } = entry;
        const choice = choices[student.id] || emptyChoice;
        return (
          <Card key={student.id} title={`${student.fullName} (${student.studentId})`}>
            <p><Badge>{student.role}</Badge></p>
            {entry.planReadError && (
              <Alert kind="warning">
                Could not verify whether a saved plan exists. {entry.planReadError}
              </Alert>
            )}
            {plan ? (
              <>
                {entry.planSaved === false && (
                  <Alert kind="warning">
                    This plan is a generated preview and was not saved. {entry.planMessage}
                  </Alert>
                )}
                <div className="toolbar align-center">
                  <Badge>{plan.remainingCourseCount} required courses</Badge>
                  <Badge>{plan.totalCreditHours} planned credit hours</Badge>
                  <span className="text-muted">Generated {new Date(plan.generatedAt).toLocaleString()}</span>
                </div>
                {plan.exitExamSubstitution?.decision === 'Passed' && (
                  <Alert kind="success">
                    Passed exit exam covers {plan.exitExamSubstitution.courseCode}; that failed course is omitted from this plan.
                  </Alert>
                )}
                {plan.assumptions?.map((assumption) => (
                  <Alert key={assumption}>{assumption}</Alert>
                ))}
                {plan.terms?.length ? plan.terms.map((term) => (
                  <section key={termTitle(term)} className="mt-3">
                    <h3>
                      {termTitle(term)} · {term.creditHours}/{term.creditHourLimit} credit hours
                      {term.approvedExtraHours > 0 ? ` (includes ${term.approvedExtraHours} approved extra hours)` : ''}
                    </h3>
                    <ul>
                      {term.courses.map((course) => (
                        <li key={course.code}>
                          <strong>{course.code}</strong> — {course.name} ({course.creditHours} credits)
                          {course.conditionalPrerequisites?.length
                            ? `; conditional on passing ${course.conditionalPrerequisites.join(', ')}`
                            : ''}
                        </li>
                      ))}
                    </ul>
                  </section>
                )) : <p className="mb-0">No required courses remain.</p>}
              </>
            ) : <p>No graduation plan has been generated yet.</p>}

            {exitExamDecision && (
              <Alert kind={exitExamDecision.decision === 'Passed' ? 'success' : 'warning'}>
                Exit-exam result for {exitExamDecision.courseCode}: {exitExamDecision.decision}.
              </Alert>
            )}
            {failedCourses.length > 0 && exitExamDecision?.decision !== 'Passed' && (
              <form className="mt-3" onSubmit={(event) => { event.preventDefault(); recordExitExam(entry); }}>
                <div className="advisor-student-filter-fields">
                  <Field
                    as="select"
                    label="Failed course covered by exit exam"
                    name={`exitExamCourse-${student.id}`}
                    value={choice.courseCode}
                    onChange={(event) => setChoices((current) => ({
                      ...current,
                      [student.id]: { ...choice, courseCode: event.target.value },
                    }))}
                  >
                    {failedCourses
                      .filter((course) => !exitExamDecision || course.code === exitExamDecision.courseCode)
                      .map((course) => (
                      <option key={course.code} value={course.code}>{course.code} — {course.name}</option>
                      ))}
                  </Field>
                  <Field
                    as="select"
                    label="Exit-exam result"
                    name={`exitExamDecision-${student.id}`}
                    value={choice.decision}
                    onChange={(event) => setChoices((current) => ({
                      ...current,
                      [student.id]: { ...choice, decision: event.target.value },
                    }))}
                  >
                    <option value="Passed">Passed</option>
                    <option value="Failed">Failed</option>
                  </Field>
                </div>
                <Button type="submit" variant="secondary" disabled={savingExamFor === student.id}>
                  {savingExamFor === student.id ? 'Recording…' : 'Record exit-exam result'}
                </Button>
              </form>
            )}
          </Card>
        );
      })}
    </>
  );
}
