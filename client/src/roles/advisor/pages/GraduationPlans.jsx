import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, ConfirmDialog, Field, PageHeader, formatDateTime } from '../../../ui';
import api from '../../../api';
import { useToast, withToast } from '../../../feedback/ToastContext';

const emptyChoice = { courseCode: '', decision: 'Passed' };

function termTitle(term) {
  return `${term.name} ${term.academicYear}`;
}

function termKey(term) {
  return `${term.academicYear}:${term.name}`;
}

function assignmentsForPlan(plan) {
  return Object.fromEntries([
    ...(plan.terms || []).flatMap((term) => (
      (term.courses || []).map((course) => [course.code, termKey(term)])
    )),
    ...(plan.exitExamSubstitution?.decision === 'Approved'
      ? []
      : (plan.unassignedCourses || []).map((course) => [course.code, ''])),
  ]);
}

function canAssignCourse(course, targetTerm, plan, assignments) {
  const terms = plan.terms || [];
  const courses = [
    ...terms.flatMap((term) => term.courses || []),
    ...(plan.unassignedCourses || []),
  ];
  const termIndices = new Map(terms.map((term, index) => [termKey(term), index]));
  const targetIndex = termIndices.get(termKey(targetTerm));
  const currentIndex = termIndices.get(assignments[course.code]);
  if (targetIndex === undefined) return false;
  if (termKey(targetTerm) === assignments[course.code]) return true;
  if (!course.offeringSeasons?.includes(targetTerm.name)) return false;

  for (const prerequisite of course.prerequisites || []) {
    const prerequisiteIndex = termIndices.get(assignments[prerequisite]);
    if (prerequisiteIndex !== undefined && prerequisiteIndex >= targetIndex) return false;
  }
  for (const dependent of courses) {
    if (!(dependent.prerequisites || []).includes(course.code)) continue;
    const dependentIndex = termIndices.get(assignments[dependent.code]);
    if (dependentIndex !== undefined && targetIndex >= dependentIndex) return false;
  }

  const targetLoad = courses.reduce((total, item) => {
    if (item.code === course.code || assignments[item.code] !== termKey(targetTerm)) return total;
    return total + item.creditHours;
  }, 0);
  return targetLoad + course.creditHours <= targetTerm.creditHourLimit
    || targetIndex === currentIndex;
}

export default function GraduationPlans() {
  const toast = useToast();
  const [students, setStudents] = useState([]);
  const [choices, setChoices] = useState({});
  const [generationResults, setGenerationResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generatingAll, setGeneratingAll] = useState(false);
  const [generatingFor, setGeneratingFor] = useState('');
  const [savingExamFor, setSavingExamFor] = useState('');
  const [requestingExamFor, setRequestingExamFor] = useState('');
  const [exitExamReasons, setExitExamReasons] = useState({});
  const [submittingPlanFor, setSubmittingPlanFor] = useState('');
  const [savingPlanFor, setSavingPlanFor] = useState('');
  const [deletingDraftFor, setDeletingDraftFor] = useState('');
  const [draftToDelete, setDraftToDelete] = useState(null);
  const [draftToSubmit, setDraftToSubmit] = useState(null);
  const [draftToRegenerate, setDraftToRegenerate] = useState(null);
  const [confirmBulkGeneration, setConfirmBulkGeneration] = useState(false);
  const [editingPlanFor, setEditingPlanFor] = useState('');
  const [planEdits, setPlanEdits] = useState({});
  const [generationErrors, setGenerationErrors] = useState({});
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
    setGeneratingAll(true);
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
      const message = `Generation finished: ${saved} saved; ${unsaved} computed but not saved; ${blocked} blocked by course or credit-hour constraints.`;
      setSuccessKind(unsaved || blocked ? 'warning' : 'success');
      setSuccess(message);
      if (unsaved === 0) await refresh();
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not generate graduation plans.');
    } finally {
      setGeneratingAll(false);
    }
  };

  const generatePlan = async (entry) => {
    const { student } = entry;
    setGeneratingFor(student.id);
    setGenerationErrors((current) => ({ ...current, [student.id]: '' }));
    try {
      const { data } = await api.post(`/graduation-plans/${encodeURIComponent(student.id)}/generate`);
      if (data.saved) {
        await refresh();
        toast.success(entry.plan ? 'Graduation-plan draft regenerated.' : 'Graduation plan generated as a private draft.');
      } else {
        setStudents((current) => current.map((item) => item.student.id === student.id
          ? { ...item, plan: data.plan, planSaved: false, planMessage: data.message }
          : item));
        toast.warning(data.message || 'The plan was generated but could not be saved.');
      }
    } catch (requestError) {
      setGenerationErrors((current) => ({
        ...current,
        [student.id]: requestError.response?.data?.message || 'Could not generate this graduation plan.',
      }));
    } finally {
      setGeneratingFor('');
    }
  };

  const savePlanEdits = async (entry) => {
    const { student, plan } = entry;
    const assignments = Object.entries(planEdits[student.id] || assignmentsForPlan(plan))
      .map(([courseCode, assignmentTermKey]) => ({ courseCode, termKey: assignmentTermKey }));
    setSavingPlanFor(student.id);
    try {
      await withToast(toast, () => api.put(`/graduation-plans/${encodeURIComponent(student.id)}`, {
        assignments,
      }), { success: 'Graduation-plan draft updated.', error: 'Could not update the graduation-plan draft.' });
      setEditingPlanFor('');
      setPlanEdits((current) => {
        const next = { ...current };
        delete next[student.id];
        return next;
      });
      await refresh();
    } catch {
      // withToast reports the save failure.
    } finally {
      setSavingPlanFor('');
    }
  };

  const submitPlan = async () => {
    if (!draftToSubmit) return;
    const { student } = draftToSubmit;
    setSubmittingPlanFor(student.id);
    try {
      await withToast(toast, () => api.put(`/graduation-plans/${encodeURIComponent(student.id)}`, {
        status: 'Submitted',
      }), {
        success: 'Graduation plan submitted to the Coordinator.',
        error: 'Could not submit the graduation plan.',
      });
      setDraftToSubmit(null);
      await refresh();
    } catch {
      // withToast reports the submission failure.
    } finally {
      setSubmittingPlanFor('');
    }
  };

  const startEditingPlan = (entry) => {
    setPlanEdits((current) => ({ ...current, [entry.student.id]: assignmentsForPlan(entry.plan) }));
    setEditingPlanFor(entry.student.id);
  };

  const cancelEditingPlan = (studentId) => {
    setEditingPlanFor('');
    setPlanEdits((current) => {
      const next = { ...current };
      delete next[studentId];
      return next;
    });
  };

  const updateCourseTerm = (studentId, courseCode, assignmentTermKey) => {
    setPlanEdits((current) => ({
      ...current,
      [studentId]: { ...current[studentId], [courseCode]: assignmentTermKey },
    }));
  };

  const deleteDraft = async () => {
    if (!draftToDelete) return;
    const { student } = draftToDelete;
    setDeletingDraftFor(student.id);
    try {
      await withToast(toast, () => api.delete(`/graduation-plans/${encodeURIComponent(student.id)}`), {
        success: 'Private graduation-plan draft deleted.',
        error: 'Could not delete the private draft.',
      });
      setDraftToDelete(null);
      await refresh();
    } catch {
      // withToast reports the request failure.
    } finally {
      setDeletingDraftFor('');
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

  const requestExitExam = async (entry) => {
    const { student } = entry;
    const courseCode = entry.plan?.unassignedCourses?.[0]?.code;
    setRequestingExamFor(student.id);
    try {
      await withToast(toast, () => api.post(`/graduation-plans/${encodeURIComponent(student.id)}/exit-exam`, {
        action: 'request',
        courseCode,
        reason: exitExamReasons[student.id] || '',
      }), {
        success: 'Exit-exam request sent to the Coordinator.',
        error: 'Could not submit the exit-exam request.',
      });
      setExitExamReasons((current) => ({ ...current, [student.id]: '' }));
      await refresh();
    } catch {
      // withToast reports the request failure.
    } finally {
      setRequestingExamFor('');
    }
  };

  return (
    <>
      <PageHeader
        title="Graduation plans"
        subtitle="Plans include all outstanding required courses for Advising Students assigned to you."
        actions={(
          <Button
            onClick={() => setConfirmBulkGeneration(true)}
            disabled={loading || generatingAll || Boolean(generatingFor) || Boolean(editingPlanFor)}
          >
            {generatingAll ? 'Generating plans…' : 'Generate plans for my students'}
          </Button>
        )}
      />

      {loading && <Alert>Loading assigned students…</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      {success && <Alert kind={successKind}>{success}</Alert>}
      <Alert>
        Draft plans are private to the Advisor who created them; students, Coordinators, and other Advisors cannot see them until submission.
      </Alert>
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
        const editingPlan = editingPlanFor === student.id;
        const currentAssignments = editingPlan
          ? planEdits[student.id] || assignmentsForPlan(plan)
          : assignmentsForPlan(plan || { terms: [] });
        const allPlannedCourses = [
          ...(plan?.terms || []).flatMap((term) => term.courses || []),
          ...(plan?.unassignedCourses || []),
        ];
        return (
          <Card key={student.id} title={`${student.fullName} (${student.studentId})`}>
            <p>
              <Badge>{student.role}</Badge>
              {' '}
              <Badge tone={plan?.status === 'Accepted' ? 'success' : plan?.status === 'Submitted' ? 'warning' : 'info'}>{plan ? plan.status || 'Draft' : 'No plan'}</Badge>
            </p>
            {plan?.status === 'Submitted' && (
              <Alert kind="warning">This plan is read-only while awaiting the Coordinator’s decision.</Alert>
            )}
            {plan?.status === 'Accepted' && (
              <Alert kind="success">The Coordinator accepted this plan, confirming the remaining requirements can be completed within one year.</Alert>
            )}
            {plan?.coordinatorDecision?.decision === 'Rejected' && (
              <Alert kind="warning">
                The Coordinator returned this plan as a private draft. Response: {plan.coordinatorDecision.responseNote}
              </Alert>
            )}
            {generationErrors[student.id] && <Alert kind="error">{generationErrors[student.id]}</Alert>}
            {entry.planReadError && (
              <Alert kind="warning">
                Could not verify whether a saved plan exists. {entry.planReadError}
              </Alert>
            )}
            {!plan && (
              <Button
                onClick={() => generatePlan(entry)}
                disabled={loading || generatingAll || Boolean(generatingFor) || Boolean(entry.planReadError)}
              >
                {generatingFor === student.id ? 'Generating plan…' : 'Generate plan'}
              </Button>
            )}
            {plan ? (
              <>
                {!['Submitted', 'Accepted'].includes(plan.status) && (
                  <div className="toolbar">
                    {editingPlan ? (
                      <>
                        <Button
                          onClick={() => savePlanEdits(entry)}
                          disabled={savingPlanFor === student.id}
                        >
                          {savingPlanFor === student.id ? 'Saving changes…' : 'Save draft changes'}
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => cancelEditingPlan(student.id)}
                          disabled={savingPlanFor === student.id}
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <>
                        {entry.planSaved !== false && (
                          <Button
                            variant="secondary"
                            onClick={() => startEditingPlan(entry)}
                              disabled={generatingAll || Boolean(generatingFor) || deletingDraftFor === student.id}
                          >
                            Edit draft
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          onClick={() => entry.planSaved === false ? generatePlan(entry) : setDraftToRegenerate(entry)}
                          disabled={generatingAll || Boolean(generatingFor) || deletingDraftFor === student.id}
                        >
                          {generatingFor === student.id
                            ? 'Generating plan…'
                            : entry.planSaved === false ? 'Retry generation' : 'Regenerate draft'}
                        </Button>
                        {entry.planSaved !== false && (
                          <Button
                            onClick={() => setDraftToSubmit(entry)}
                            disabled={generatingAll || Boolean(generatingFor) || deletingDraftFor === student.id}
                          >
                            Submit final plan
                          </Button>
                        )}
                      </>
                    )}
                    {entry.planSaved !== false && !editingPlan && (
                      <Button
                        variant="danger"
                        onClick={() => setDraftToDelete(entry)}
                        disabled={generatingFor === student.id || deletingDraftFor === student.id}
                      >
                        Delete draft
                      </Button>
                    )}
                  </div>
                )}
                {entry.planSaved === false && (
                  <Alert kind="warning">
                    This plan is a generated preview and was not saved. {entry.planMessage}
                  </Alert>
                )}
                <div className="toolbar align-center">
                  <Badge>{plan.remainingCourseCount} required courses</Badge>
                  <Badge>{plan.totalCreditHours} planned credit hours</Badge>
                  <span className="text-muted">Generated {formatDateTime(plan.generatedAt)}</span>
                </div>
                {plan.exitExamSubstitution?.decision === 'Passed' && (
                  <Alert kind="success">
                    Passed exit exam covers {plan.exitExamSubstitution.courseCode}; that failed course is omitted from this plan.
                  </Alert>
                )}
                {plan.exitExamSubstitution?.decision === 'Approved' && (
                  <Alert kind="success">
                    {plan.exitExamSubstitution.courseCode} is represented by an approved exit exam and does not need a term assignment.
                  </Alert>
                )}
                {(plan.unassignedCourses || [])
                  .filter((course) => plan.exitExamSubstitution?.decision !== 'Approved'
                    || course.code !== plan.exitExamSubstitution.courseCode)
                  .filter((course) => !editingPlan || !currentAssignments[course.code])
                  .map((course) => (
                  <Alert key={course.code} kind="warning">
                    {course.code} — {course.name} must be assigned to a valid term before this plan can be submitted. {course.reason}
                    {editingPlan && (
                      <Field
                        as="select"
                        label={`Planned term for ${course.code} — ${course.name}`}
                        name={`plan-term-${student.id}-${course.code}`}
                        value={currentAssignments[course.code] || ''}
                        hint={course.offeringSeasons?.length
                          ? 'Choose an upcoming term that offers this course and satisfies prerequisite and credit limits.'
                          : 'No valid term is available because this course has no configured offering season.'}
                        onChange={(event) => updateCourseTerm(student.id, course.code, event.target.value)}
                      >
                        <option value="">Choose a term</option>
                        {plan.terms.map((optionTerm) => (
                          <option
                            key={termKey(optionTerm)}
                            value={termKey(optionTerm)}
                            disabled={!canAssignCourse(course, optionTerm, plan, currentAssignments)}
                          >
                            {termTitle(optionTerm)}
                          </option>
                        ))}
                      </Field>
                    )}
                  </Alert>
                  ))}
                {plan.assumptions?.map((assumption) => (
                  <Alert key={assumption}>{assumption}</Alert>
                ))}
                {plan.terms?.length ? plan.terms
                  .filter((term) => editingPlan || (term.courses || []).length > 0)
                  .map((term) => {
                  const coursesInTerm = allPlannedCourses.filter((course) => (
                    currentAssignments[course.code] === termKey(term)
                  ));
                  const creditHours = coursesInTerm.reduce((total, course) => total + course.creditHours, 0);
                  return (
                    <section key={termTitle(term)} className="mt-3">
                    <h3>
                      {termTitle(term)} · {creditHours}/{term.creditHourLimit} credit hours
                      {term.approvedExtraHours > 0 ? ` (includes ${term.approvedExtraHours} approved extra hours)` : ''}
                    </h3>
                    <ul>
                      {coursesInTerm.map((course) => (
                        <li key={course.code}>
                          {editingPlan ? (
                            <Field
                              as="select"
                              label={`Planned term for ${course.code} — ${course.name}`}
                              name={`plan-term-${student.id}-${course.code}`}
                              value={currentAssignments[course.code]}
                              hint="Terms are disabled when course offering, prerequisite order, or credit limits would be violated."
                              onChange={(event) => updateCourseTerm(student.id, course.code, event.target.value)}
                            >
                              {plan.terms.map((optionTerm) => (
                                <option
                                  key={termKey(optionTerm)}
                                  value={termKey(optionTerm)}
                                  disabled={!canAssignCourse(course, optionTerm, plan, currentAssignments)}
                                >
                                  {termTitle(optionTerm)}
                                </option>
                              ))}
                            </Field>
                          ) : (
                            <>
                              <strong>{course.code}</strong> — {course.name} ({course.creditHours} credits)
                              {course.conditionalPrerequisites?.length
                                ? `; conditional on passing ${course.conditionalPrerequisites.join(', ')}`
                                : ''}
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                    {!coursesInTerm.length && <p className="mb-0">No courses assigned to this term.</p>}
                    </section>
                  );
                }) : <p className="mb-0">No required courses remain.</p>}
              </>
            ) : <p>No graduation plan has been generated yet.</p>}

            {entry.exitExamRequest && (
              <Alert kind={entry.exitExamRequest.status === 'Approved' ? 'success'
                : entry.exitExamRequest.status === 'Rejected' ? 'error' : 'warning'}>
                Exit-exam request for {entry.exitExamRequest.courseCode}: {entry.exitExamRequest.status}.
                {' '}{entry.exitExamRequest.reason}
                {entry.exitExamRequest.responseNote && ` Coordinator response: ${entry.exitExamRequest.responseNote}`}
              </Alert>
            )}
            {exitExamDecision && (
              <Alert kind={exitExamDecision.decision === 'Passed' ? 'success' : 'warning'}>
                Exit-exam result for {exitExamDecision.courseCode}: {exitExamDecision.decision}.
              </Alert>
            )}
            {!['Submitted', 'Accepted'].includes(plan?.status)
              && failedCourses.length === 1
              && plan?.unassignedCourses?.some((course) => course.code === failedCourses[0].code)
              && entry.planSaved !== false
              && !entry.exitExamRequest && (
              <>
            <form className="mt-3" onSubmit={(event) => { event.preventDefault(); requestExitExam(entry); }}>
                  <Field
                    as="textarea"
                    label={`Why ${failedCourses[0].code} cannot be placed in the draft plan`}
                    name={`exitExamReason-${student.id}`}
                    value={exitExamReasons[student.id] || ''}
                    required
                    minLength={10}
                    maxLength={1000}
                    onChange={(event) => setExitExamReasons((current) => ({
                      ...current,
                      [student.id]: event.target.value,
                    }))}
                    hint="Explain why this sole failed course cannot be repeated before graduation."
                  />
                  <Button type="submit" variant="secondary" disabled={requestingExamFor === student.id}>
                    {requestingExamFor === student.id ? 'Requesting…' : 'Request exit exam'}
                  </Button>
                </form>
              </>
            )}
            {!['Submitted', 'Accepted'].includes(plan?.status) && entry.exitExamRequest?.status === 'Approved'
              && failedCourses.some((course) => course.code === entry.exitExamRequest.courseCode) && (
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
      <ConfirmDialog
        open={Boolean(draftToDelete)}
        title="Delete private draft?"
        message={draftToDelete ? `Delete the graduation-plan draft for ${draftToDelete.student.fullName}? This cannot be undone.` : ''}
        confirmLabel="Delete draft"
        busyLabel="Deleting…"
        busy={Boolean(deletingDraftFor)}
        onConfirm={deleteDraft}
        onCancel={() => setDraftToDelete(null)}
      />
      <ConfirmDialog
        open={Boolean(draftToSubmit)}
        title="Submit final graduation plan?"
        message={draftToSubmit
          ? `Submit ${draftToSubmit.student.fullName}'s final plan to the Coordinator? It will become read-only while awaiting a decision.`
          : ''}
        confirmLabel="Submit plan"
        busyLabel="Submitting…"
        busy={Boolean(submittingPlanFor)}
        onConfirm={submitPlan}
        onCancel={() => setDraftToSubmit(null)}
      />
      <ConfirmDialog
        open={Boolean(draftToRegenerate)}
        title="Regenerate graduation-plan draft?"
        message={draftToRegenerate
          ? `Regenerating ${draftToRegenerate.student.fullName}'s plan will replace the current draft and discard its manual term changes.`
          : ''}
        confirmLabel="Regenerate draft"
        busyLabel="Generating…"
        busy={Boolean(generatingFor)}
        onConfirm={() => {
          const entry = draftToRegenerate;
          setDraftToRegenerate(null);
          if (entry) generatePlan(entry);
        }}
        onCancel={() => setDraftToRegenerate(null)}
      />
      <ConfirmDialog
        open={confirmBulkGeneration}
        title="Regenerate all graduation plans?"
        message="This replaces existing draft term changes for all assigned students. Submitted plans are not changed."
        confirmLabel="Generate all plans"
        busyLabel="Generating plans…"
        busy={generatingAll}
        onConfirm={() => {
          setConfirmBulkGeneration(false);
          generatePlans();
        }}
        onCancel={() => setConfirmBulkGeneration(false)}
      />
    </>
  );
}
