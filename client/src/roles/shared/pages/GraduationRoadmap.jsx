import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Badge, Card, PageHeader, PageLoader, StatGrid, Table } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

// Graduation roadmap with delay impact.
// Normal Student, Advising Student: their own map (route <role>/roadmap).
// Advisor, Coordinator: a student's map (route <role>/students/:studentId/roadmap).
// Required courses are drawn by recommended semester with their prerequisite links and coloured
// passed, in progress, failed or remaining. Selecting a course shows how many terms later the
// student graduates if that course is failed.

const STATUS = {
  passed: { label: 'Passed', tone: 'success' },
  current: { label: 'In progress', tone: 'info' },
  failed: { label: 'Failed', tone: 'danger' },
  remaining: { label: 'Remaining', tone: 'neutral' },
  waived: { label: 'Not required', tone: 'neutral' },
};
// Map geometry in SVG units (the drawing scrolls sideways inside its frame on narrow screens).
const NODE_W = 104; const NODE_H = 52; const GAP_X = 22; const GAP_Y = 14; const PAD = 16; const HEAD = 34;

function layout(courses, semesters) {
  const columns = semesters.map((semester) => courses.filter((course) => course.semester === semester));
  const nodes = new Map();
  columns.forEach((list, column) => list.forEach((course, row) => {
    nodes.set(course.code, { course, x: PAD + column * (NODE_W + GAP_X), y: PAD + HEAD + row * (NODE_H + GAP_Y) });
  }));
  const edges = [];
  for (const { course, x, y } of nodes.values()) {
    for (const code of course.prerequisites) {
      const from = nodes.get(code);
      if (!from) continue;
      const x1 = from.x + NODE_W; const y1 = from.y + NODE_H / 2; const y2 = y + NODE_H / 2;
      const bend = Math.max(10, (x - x1) / 2);
      edges.push({ key: `${code}>${course.code}`, from: code, to: course.code, d: `M${x1} ${y1} C${x1 + bend} ${y1} ${x - bend} ${y2} ${x} ${y2}` });
    }
  }
  const rows = Math.max(1, ...columns.map((list) => list.length));
  return { nodes: [...nodes.values()], edges, width: PAD * 2 + columns.length * NODE_W + Math.max(0, columns.length - 1) * GAP_X,
    height: PAD * 2 + HEAD + rows * NODE_H + (rows - 1) * GAP_Y };
}

export default function GraduationRoadmap() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const base = ROLE_PATHS[user.role];
  const [roadmap, setRoadmap] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const scrollRef = useRef(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.get(studentId ? `/graduation-roadmap/student/${encodeURIComponent(studentId)}` : '/graduation-roadmap/me')
      .then(({ data }) => {
        if (!active) return;
        setRoadmap(data);
        // Start on the course whose failure would cost the most terms.
        const worst = [...data.courses].sort((a, b) => (b.impact.delayTerms || 0) - (a.impact.delayTerms || 0))[0];
        setSelected(worst && worst.impact.delayTerms > 0 ? worst.code : '');
      })
      .catch((err) => { if (active) setError(getErrorMessage(err, 'Could not load the graduation roadmap')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [studentId]);

  const map = useMemo(() => (roadmap ? layout(roadmap.courses, roadmap.semesters) : null), [roadmap]);

  // On screens narrower than the map, bring the selected course into view inside the map's own frame.
  useEffect(() => {
    const frame = scrollRef.current;
    const node = map?.nodes.find((item) => item.course.code === selected);
    if (!frame || !node || frame.scrollWidth <= frame.clientWidth) return;
    frame.scrollLeft = Math.max(0, node.x + NODE_W / 2 - frame.clientWidth / 2);
  }, [selected, map]);
  const course = roadmap?.courses.find((item) => item.code === selected) || null;
  const linked = new Set(course ? [course.code, ...course.prerequisites, ...course.dependents] : []);
  const critical = (roadmap?.courses || []).filter((item) => item.impact.delayTerms > 0)
    .sort((a, b) => b.impact.delayTerms - a.impact.delayTerms || a.code.localeCompare(b.code))
    .map((item) => ({ ...item, id: item.code }));
  const summary = roadmap?.summary;
  const own = !studentId;

  const criticalColumns = [
    { key: 'code', header: 'Course', render: (item) => <span className="draft-course"><strong>{item.code}</strong><span className="text-muted text-small">{item.name}</span></span> },
    { key: 'status', header: 'Status', render: (item) => <Badge tone={STATUS[item.status].tone}>{STATUS[item.status].label}</Badge> },
    { key: 'plannedTerm', header: 'Planned for', render: (item) => item.plannedTerm || (item.status === 'current' ? 'This term' : '—') },
    { key: 'delay', header: 'Delay if failed', render: (item) => `${item.impact.delayTerms} term${item.impact.delayTerms === 1 ? '' : 's'}` },
    { key: 'newGraduation', header: 'Graduation would move to', render: (item) => item.impact.newGraduation || '—' },
  ];

  return (
    <>
      <PageHeader
        title="Graduation roadmap"
        subtitle={roadmap
          ? own ? 'Your required courses, how they depend on each other, and what failing one would cost.'
            : `${roadmap.student.fullName} (${roadmap.student.studentId})${roadmap.student.major ? ` · ${roadmap.student.major}` : ''}${roadmap.student.currentSemester ? ` · Semester ${roadmap.student.currentSemester}` : ''}`
          : undefined}
        actions={!own && <Link className="btn btn-secondary" to={`${base}/students/${studentId}`}>Back to student</Link>}
      />

      {loading && <PageLoader>Loading graduation roadmap…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}

      {roadmap && !error && !loading && (
        <>
          <Card title="Earliest graduation">
            <p className="roadmap-graduation">{roadmap.graduation.term || (roadmap.graduation.known ? 'No further terms needed' : 'Cannot be worked out yet')}</p>
            {roadmap.graduation.known
              ? <p className="text-muted mt-0">{roadmap.graduation.message}{roadmap.graduation.termsRemaining ? ` That is ${roadmap.graduation.termsRemaining} more term${roadmap.graduation.termsRemaining === 1 ? '' : 's'}.` : ''}</p>
              : <Alert kind="warning">{roadmap.graduation.message}</Alert>}
            <StatGrid
              items={[
                { label: 'Passed', value: summary.passed },
                { label: 'In progress', value: summary.current },
                { label: 'Failed, to retake', value: summary.failed },
                { label: 'Remaining', value: summary.remaining },
                { label: 'Courses that delay graduation if failed', value: summary.criticalCourses },
              ]}
            />
          </Card>

          {roadmap.courses.length === 0 ? (
            <Card title="Course map"><Alert>No required courses are recorded for this major yet.</Alert></Card>
          ) : (
            <Card title="Course map">
              <p className="text-muted mt-0">Each column is a semester of the study plan. Lines join a course to the courses it unlocks. Select a course to see what failing it would cost.</p>
              <ul className="roadmap-legend" aria-label="Legend">
                {Object.entries(STATUS).filter(([key]) => summary[key] > 0).map(([key, { label }]) => (
                  <li key={key}><span className={`roadmap-key is-${key}`} aria-hidden="true" />{label}</li>
                ))}
                {summary.criticalCourses > 0 && <li><strong>+2</strong> terms later if failed</li>}
              </ul>

              <div className="roadmap-selected" aria-live="polite">
                {!course && <p className="text-muted m-0">No course selected. Select one on the map to see its prerequisites, the courses it unlocks and the delay if it is failed.</p>}
                {course && (
                  <>
                    <div className="roadmap-selected-head">
                      <h3>{course.code} {course.name}</h3>
                      <span className="badge-row">
                        <Badge tone={STATUS[course.status].tone}>{STATUS[course.status].label}</Badge>
                        <Badge>{course.creditHours} credit hours</Badge>
                        {course.semester && <Badge>Semester {course.semester}</Badge>}
                      </span>
                    </div>
                    <Alert kind={course.impact.delayTerms > 0 ? 'warning' : 'info'}>{course.impact.message}</Alert>
                    <dl className="roadmap-facts">
                      <div><dt>Planned for</dt><dd>{course.plannedTerm || (course.status === 'current' ? 'This term' : '—')}</dd></div>
                      <div><dt>Needs first</dt><dd>{course.prerequisites.length ? course.prerequisites.join(', ') : 'No prerequisites'}</dd></div>
                      <div>
                        <dt>Unlocks</dt>
                        <dd>{course.dependents.length ? `${course.dependents.join(', ')}${course.unlocksCount > course.dependents.length ? ` and ${course.unlocksCount - course.dependents.length} more after them` : ''}` : 'No later course depends on it'}</dd>
                      </div>
                    </dl>
                  </>
                )}
              </div>

              <div className="roadmap-scroll" ref={scrollRef} tabIndex={0} role="group" aria-label="Course map. Scroll sideways to see every semester.">
                <svg className="roadmap-svg" width={map.width} height={map.height} viewBox={`0 0 ${map.width} ${map.height}`}>
                  {roadmap.semesters.map((semester, column) => (
                    <text key={String(semester)} className="roadmap-column" x={PAD + column * (NODE_W + GAP_X) + NODE_W / 2} y={PAD + 14} textAnchor="middle">
                      {semester ? `Semester ${semester}` : 'Any semester'}
                    </text>
                  ))}
                  {map.edges.map((edge) => (
                    <path key={edge.key} d={edge.d}
                          className={`roadmap-edge${course && (edge.from === course.code || edge.to === course.code) ? ' is-active' : ''}${course && edge.from !== course.code && edge.to !== course.code ? ' is-dim' : ''}`} />
                  ))}
                  {map.nodes.map(({ course: node, x, y }) => (
                    <g key={node.code} role="button" tabIndex={0} aria-pressed={selected === node.code}
                       aria-label={`${node.code} ${node.name}, ${STATUS[node.status].label}. ${node.impact.message}`}
                       className={`roadmap-node is-${node.status}${selected === node.code ? ' is-selected' : course && linked.has(node.code) ? ' is-linked' : ''}`}
                       onClick={() => setSelected(node.code)}
                       onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(node.code); } }}>
                      <title>{node.name}</title>
                      <rect x={x} y={y} width={NODE_W} height={NODE_H} rx="8" />
                      <text className="roadmap-code" x={x + 8} y={y + 21}>{node.code}</text>
                      <text className="roadmap-status" x={x + 8} y={y + 40}>
                        {STATUS[node.status].label}{node.impact.delayTerms > 0 ? ` +${node.impact.delayTerms}` : ''}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            </Card>
          )}

          <Card title="Courses that delay graduation if failed">
            <Table columns={criticalColumns} rows={critical} onRowClick={(item) => setSelected(item.code)}
                   rowLabel={(item) => `Show ${item.code} on the map`} label="Courses that delay graduation if failed"
                   empty="Failing any single course would not move the graduation term." />
            {roadmap.assumptions.length > 0 && (
              <>
                <h3 className="section-title">How this is worked out</h3>
                <ul className="plan-notes">{roadmap.assumptions.map((note) => <li key={note}>{note}</li>)}</ul>
              </>
            )}
          </Card>
        </>
      )}
    </>
  );
}
