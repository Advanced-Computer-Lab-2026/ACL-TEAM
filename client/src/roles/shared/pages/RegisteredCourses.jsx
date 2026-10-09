import { Fragment, useState, useEffect, useRef } from 'react';
import { PageHeader, Card, Table, Alert, Button, EmptyState } from '../../../ui';
import api from '../../../api';

// Req 32, 33 - Normal Student, Advising Student
const SECTIONS = [
  { key: 'lecture', label: 'Lecture' },
  { key: 'tutorial', label: 'Tutorial' },
  { key: 'lab', label: 'Lab' },
];

function SlotTable({ schedule = {} }) {
  const rows = SECTIONS.flatMap(({ key, label }) => {
    const slots = schedule[key] || [];
    return slots.length
      ? slots.map((slot, index) => ({ ...slot, id: `${key}-${index}`, type: label }))
      : [{ id: key, type: label, unassigned: true }];
  });
  return (
    <Table
      rows={rows}
      columns={[
        { key: 'type', header: 'Session', render: (s) => <strong>{s.type}</strong> },
        { key: 'groupNumber', header: 'Group', render: (s) => s.groupNumber ?? '—' },
        { key: 'day', header: 'Day', render: (s) => s.unassigned ? <span className="registered-session-unassigned">Not assigned</span> : s.day },
        { key: 'time', header: 'Time', render: (s) => s.unassigned ? '—' : `${s.startTime} – ${s.endTime}` },
        { key: 'room', header: 'Room', render: (s) => s.room || '—' },
        {
          key: 'instructors',
          header: 'Instructor / TA',
          render: (s) => (s.instructors?.length ? s.instructors.join(', ') : '—'),
        },
      ]}
    />
  );
}

export default function RegisteredCourses() {
  const [data, setData] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [error, setError] = useState('');
  const detailsHeading = useRef(null);

  useEffect(() => {
    api
      .get('/students/me/registered-courses')
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load registered courses'));
  }, []);

  useEffect(() => {
    if (selectedId) detailsHeading.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  if (error) return <><PageHeader title="Registered courses" /><Alert kind="error">{error}</Alert></>;
  if (!data) return <PageHeader title="Registered courses" subtitle="Loading…" />;

  const toggleCourse = (id) => setSelectedId((current) => current === id ? null : id);

  return (
    <>
      <PageHeader
        title="Registered courses"
        subtitle="Your enrolled courses for the current semester. Select View details to see your assigned sessions."
      />

      <section
        className="card"
        style={{ background: 'var(--color-primary-soft)', borderColor: 'var(--color-primary)' }}
        aria-label="Total registered credit hours"
      >
        {data.term && <h2>{data.term.name} {data.term.academicYear}</h2>}
        <div style={{ color: 'var(--color-muted)' }}>Total Registered Credit Hours</div>
        <div style={{ fontSize: '2rem', fontWeight: 700 }}>{data.totalRegisteredCreditHours}</div>
        <div style={{ color: 'var(--color-muted)' }}>
          across {data.courses.length} enrolled course{data.courses.length === 1 ? '' : 's'}
        </div>
      </section>

      {data.courses.length === 0 ? (
        <EmptyState>
          {data.term ? 'You have no enrolled courses for the current semester.' : 'There is no active academic term.'}
        </EmptyState>
      ) : (
        <Card title="Courses">
          <div className="table-wrap">
            <table className="table registered-courses-table" aria-label="Current enrolled courses">
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Course</th>
                  <th scope="col">Credit hours</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {data.courses.map((course) => {
                  const expanded = course.registrationId === selectedId;
                  const detailsId = `course-details-${course.registrationId}`;
                  return (
                    <Fragment key={course.registrationId}>
                      <tr
                        className={`clickable${expanded ? ' registered-course-selected' : ''}`}
                        onClick={() => toggleCourse(course.registrationId)}
                      >
                        <td><strong>{course.code}</strong></td>
                        <td>{course.name}</td>
                        <td>{course.creditHours}</td>
                        <td>
                          <Button
                            variant={expanded ? 'primary' : 'secondary'}
                            aria-expanded={expanded}
                            aria-controls={expanded ? detailsId : undefined}
                            aria-label={`${expanded ? 'Hide' : 'View'} details for ${course.code}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleCourse(course.registrationId);
                            }}
                          >
                            {expanded ? 'Hide details' : 'View details'}
                          </Button>
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="registered-course-details-row">
                          <td colSpan={4}>
                            <section id={detailsId} className="registered-course-details" aria-labelledby={`${detailsId}-heading`}>
                              <div className="registered-course-details-heading">
                                <h3 id={`${detailsId}-heading`} ref={detailsHeading}>Assigned sessions</h3>
                                {course.term && <span className="registered-course-meta">{course.term.name} {course.term.academicYear}</span>}
                              </div>
                              <SlotTable schedule={course.schedule} />
                            </section>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
