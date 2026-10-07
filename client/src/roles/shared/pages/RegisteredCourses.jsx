import { useState, useEffect } from 'react';
import { PageHeader, Card, Table, Alert, Badge, EmptyState } from '../../../ui';
import api from '../../../api';

// Req 32, 33 - Normal Student, Advising Student
const SECTIONS = [
  { key: 'lecture', label: 'Lecture' },
  { key: 'tutorial', label: 'Tutorial' },
  { key: 'lab', label: 'Lab' },
];

function SlotTable({ slots }) {
  return (
    <Table
      empty="Not assigned."
      rows={slots.map((s, i) => ({ ...s, id: i }))}
      columns={[
        { key: 'groupNumber', header: 'Group' },
        { key: 'day', header: 'Day' },
        { key: 'time', header: 'Time', render: (s) => `${s.startTime} – ${s.endTime}` },
        { key: 'room', header: 'Room' },
        {
          key: 'instructors',
          header: 'Instructor / TA',
          render: (s) => (s.instructors.length ? s.instructors.join(', ') : '—'),
        },
      ]}
    />
  );
}

export default function RegisteredCourses() {
  const [data, setData] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/students/me/registered-courses')
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load registered courses'));
  }, []);

  if (error) return <><PageHeader title="Registered courses" /><Alert kind="error">{error}</Alert></>;
  if (!data) return <PageHeader title="Registered courses" subtitle="Loading…" />;

  const selected = data.courses.find((c) => c.registrationId === selectedId);

  return (
    <>
      <PageHeader title="Registered courses" subtitle="Select a course to see its lecture, tutorial and lab details." />

      <section
        className="card"
        style={{ background: 'var(--color-primary-soft)', borderColor: 'var(--color-primary)' }}
        aria-label="Total registered credit hours"
      >
        <div style={{ color: 'var(--color-muted)' }}>Total Registered Credit Hours</div>
        <div style={{ fontSize: '2rem', fontWeight: 700 }}>{data.totalRegisteredCreditHours}</div>
        <div style={{ color: 'var(--color-muted)' }}>
          across {data.courses.length} course{data.courses.length === 1 ? '' : 's'}
        </div>
      </section>

      {data.courses.length === 0 ? (
        <EmptyState>You have no registered courses.</EmptyState>
      ) : (
        <Card title="Courses">
          <Table
            onRowClick={(c) => setSelectedId(c.registrationId === selectedId ? null : c.registrationId)}
            rows={data.courses.map((c) => ({ ...c, id: c.registrationId }))}
            columns={[
              { key: 'code', header: 'Code' },
              { key: 'name', header: 'Course' },
              { key: 'creditHours', header: 'Credit hours' },
              {
                key: 'sel',
                header: '',
                render: (c) => (c.registrationId === selectedId ? <Badge tone="success">Selected</Badge> : <Badge>View details</Badge>),
              },
            ]}
          />
        </Card>
      )}

      {selected && (
        <Card title={`${selected.code} — ${selected.name}`}>
          <p style={{ color: 'var(--color-muted)', marginTop: 0 }}>
            {selected.creditHours} credit hours
            {selected.term && ` · ${selected.term.name} ${selected.term.academicYear}`}
          </p>
          {SECTIONS.map(({ key, label }) => (
            <div key={key} style={{ marginBottom: 'var(--space-3)' }}>
              <h3 style={{ marginBottom: 'var(--space-2)' }}>{label}</h3>
              <SlotTable slots={selected.schedule[key]} />
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
