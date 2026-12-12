import { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, EmptyState, PageHeader, PageLoader, Table, formatDateTime } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast, withToast } from '../../../feedback/ToastContext';

// Probation early-warning and recovery planner (Normal Student, Advising Student).
// The student picks the grade they expect in each course they are taking now and sees the projected
// cumulative GPA against the 3.7 probation line straight away. Saving shares the projection with
// their advisor and the coordinator. Nothing here changes the recorded GPA.

const BEST = 0.7;
const WORST = 5;
const standingTone = (standing) => (standing === 'Probation' ? 'warning' : 'success');
const gpaText = (gpa) => (gpa == null ? '—' : Number(gpa).toFixed(1));
const position = (gpa) => `${Math.min(100, Math.max(0, ((gpa - BEST) / (WORST - BEST)) * 100))}%`;
const courseWord = (count) => `${count} course${count === 1 ? '' : 's'}`;

function targetText(plan) {
  const { target, current } = plan;
  if (!target) return plan.courses.length ? 'Every course has an expected grade. Change one to see how the projection moves.' : '';
  const rest = `the ${target.courses === plan.courses.length ? '' : 'remaining '}${courseWord(target.courses)} (${target.creditHours} credit hours)`;
  if (!target.achievable) {
    return `Even with A+ in ${rest}, your GPA would be ${gpaText(target.bestGpa)}, still at or above 3.7. Recovery will take more than this term: talk to your advisor about a plan.`;
  }
  if (target.alwaysSafe) return `Any passing grade in ${rest} keeps your GPA below 3.7.`;
  const goal = current.standing === 'Probation' ? 'To leave probation' : 'To stay clear of probation';
  return `${goal} you need an average of ${target.grade} or better in ${rest}. That would bring your GPA to ${gpaText(target.gpa)}.`;
}

export default function GpaPlanner() {
  const toast = useToast();
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [grades, setGrades] = useState({});
  const [savedGrades, setSavedGrades] = useState({});
  const [saving, setSaving] = useState(false);
  const request = useRef(0);

  const toMap = (list) => Object.fromEntries((list || []).map((entry) => [entry.registrationId, entry.grade]));

  useEffect(() => {
    let active = true;
    api.get('/gpa-planner/me')
      .then(({ data }) => {
        if (!active) return;
        setPlan(data);
        setGrades(toMap(data.expectedGrades));
        setSavedGrades(toMap(data.expectedGrades));
      })
      .catch((err) => { if (active) setError(getErrorMessage(err, 'Could not load the GPA planner')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const body = (map) => ({ grades: Object.entries(map).filter(([, grade]) => grade).map(([registrationId, grade]) => ({ registrationId, grade })) });

  // Recalculate on every change; a slower, older answer never overwrites a newer one.
  const preview = async (next) => {
    setGrades(next);
    setPreviewError('');
    const mine = request.current += 1;
    try {
      const { data } = await api.post('/gpa-planner/me/preview', body(next));
      if (mine === request.current) setPlan((old) => ({ ...old, ...data }));
    } catch (err) {
      if (mine === request.current) setPreviewError(getErrorMessage(err, 'Could not project the GPA'));
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await withToast(toast, () => api.put('/gpa-planner/me', body(grades)), {
        success: (res) => res.data.message,
        error: 'Could not save the expected grades',
      });
      request.current += 1;
      setPlan(data);
      setGrades(toMap(data.expectedGrades));
      setSavedGrades(toMap(data.expectedGrades));
    } catch { /* the toast already explains the failure */ } finally {
      setSaving(false);
    }
  };

  const entered = Object.values(grades).filter(Boolean).length;
  const dirty = JSON.stringify(body(grades).grades.sort((a, b) => a.registrationId.localeCompare(b.registrationId)))
    !== JSON.stringify(body(savedGrades).grades.sort((a, b) => a.registrationId.localeCompare(b.registrationId)));

  const columns = [
    { key: 'code', header: 'Course', render: (course) => <span className="draft-course"><strong>{course.code}</strong><span className="text-muted text-small">{course.name}</span></span> },
    { key: 'creditHours', header: 'Credit hours', align: 'end' },
    {
      key: 'grade',
      header: 'Expected grade',
      render: (course) => (
        <select aria-label={`Expected grade for ${course.code}`} value={grades[course.registrationId] || ''}
                onChange={(event) => preview({ ...grades, [course.registrationId]: event.target.value })}>
          <option value="">Not set</option>
          {plan.grades.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
        </select>
      ),
    },
  ];

  const projected = plan?.projected;
  const current = plan?.current;

  return (
    <>
      <PageHeader
        title="GPA planner"
        subtitle="Enter the grades you expect this term to see your projected GPA and what you need to stay clear of probation."
      />

      {loading && <PageLoader>Loading GPA planner…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}

      {plan && !error && (
        <div className="planner-layout">
          <Card title="Projection">
            <div className="gpa-figures">
              <div>
                <span className="text-muted text-small">Current GPA</span>
                <strong>{gpaText(current.gpa)}</strong>
                {current.standing && <Badge tone={standingTone(current.standing)}>{current.standing}</Badge>}
              </div>
              <div aria-live="polite">
                <span className="text-muted text-small">Projected GPA</span>
                <strong>{gpaText(projected.gpa)}</strong>
                {projected.standing && <Badge tone={standingTone(projected.standing)}>{projected.standing}</Badge>}
              </div>
            </div>

            {projected.gpa != null && (
              <>
                <div className="gpa-scale" role="img"
                     aria-label={`Projected GPA ${gpaText(projected.gpa)} on a scale from 0.7 (best) to 5.0. Probation starts at 3.7.`}>
                  <span className="gpa-scale-danger" style={{ '--from': position(plan.probationLine) }} />
                  <span className="gpa-scale-line" style={{ '--at': position(plan.probationLine) }} />
                  {current.gpa != null && <span className="gpa-scale-mark is-current" style={{ '--at': position(current.gpa) }} />}
                  <span className="gpa-scale-mark" style={{ '--at': position(projected.gpa) }} />
                </div>
                <div className="gpa-scale-labels text-muted text-small" aria-hidden="true" style={{ '--at': position(plan.probationLine) }}>
                  <span>0.7 best</span><span className="gpa-scale-label-line">3.7 probation</span><span>5.0</span>
                </div>
              </>
            )}

            <p className="text-muted text-small">On the German scale a lower GPA is better. A GPA of 3.7 or above means probation.</p>
            {previewError && <Alert kind="error">{previewError}</Alert>}
            {plan.crossesLine && projected.standing === 'Probation' && (
              <Alert kind="warning">With these grades your GPA would reach {gpaText(projected.gpa)} and you would be on probation.</Alert>
            )}
            {plan.crossesLine && projected.standing !== 'Probation' && (
              <Alert kind="success">With these grades your GPA would improve to {gpaText(projected.gpa)} and you would leave probation.</Alert>
            )}
            {projected.margin != null && !plan.crossesLine && entered > 0 && (
              <p className="m-0">
                {projected.margin > 0
                  ? `That is ${projected.margin.toFixed(1)} below the probation line.`
                  : projected.margin === 0 ? 'That is exactly on the probation line, which counts as probation.'
                    : `That is ${Math.abs(projected.margin).toFixed(1)} above the probation line.`}
              </p>
            )}
            {targetText(plan) && <div className="card-section"><h3 className="section-title mt-0">What you need</h3><p className="m-0">{targetText(plan)}</p></div>}
          </Card>

          <Card title="Courses you are taking now">
            {plan.courses.length === 0 ? (
              <EmptyState>You have no courses in progress, so there is nothing to project yet. Your GPA is {gpaText(current.gpa)}.</EmptyState>
            ) : (
              <>
                <Table columns={columns} rows={plan.courses.map((course) => ({ ...course, id: course.registrationId }))}
                       label="Courses in progress and expected grades" />
                <div className="toolbar is-flush mt-3 align-center">
                  <Button loading={saving} onClick={save} disabled={saving || !dirty}>{saving ? 'Saving…' : 'Save expected grades'}</Button>
                  <Button variant="danger" onClick={() => preview({})} disabled={saving || entered === 0}>Clear grades</Button>
                  <span className="text-muted text-small">
                    {dirty ? 'You have unsaved changes.' : plan.savedAt && entered > 0 ? `Saved ${formatDateTime(plan.savedAt)}. Your advisor can see this projection.` : 'Saving shares the projection with your advisor.'}
                  </span>
                </div>
              </>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
