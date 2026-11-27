import { useEffect, useMemo, useState } from 'react';
import { Card, Table, Alert, EmptyState, Button } from '../../../ui';
import WeeklySchedule from './WeeklySchedule';

// Select actual course groups, preview clashes, then persist exact session IDs.
// Optional: title and intro replace the card's heading and first line, courseColumn replaces the
// Course column, endColumn adds a last column (e.g. Remove), and children go under the preview.

const TYPES = ['Lecture', 'Tutorial', 'Lab'];

const minutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

const groupsOf = (course, type) => [...new Set(course.slots.filter((s) => s.type === type).map((s) => s.groupNumber))].sort((a, b) => a - b);

// Start with saved assignments; an empty draft has no implicit assignments.
const defaultChoice = (course) => Object.fromEntries(TYPES.map((type) => [type, course.slots.find((s) => s.type === type && (course.assignedSlots || []).includes(s.id))?.groupNumber ?? null]));

const DEFAULT_TITLE = 'Assign lecture, tutorial and lab groups';
const DEFAULT_INTRO = 'Choose groups for the courses already added to this draft, then save the slot assignments. A clash-free preview alone does not complete validation.';

export default function DraftSchedulePreview({ courses, editable = false, busy = false, onSave, onDirtyChange, bachelorProject = null,
  title = DEFAULT_TITLE, intro = DEFAULT_INTRO, courseColumn, endColumn, children }) {
  const [choices, setChoices] = useState({});
  const choiceFor = (course) => ({ ...defaultChoice(course), ...choices[course.courseCode] });
  const choose = (code, type, value) => setChoices((all) => ({ ...all, [code]: { ...all[code], [type]: value === '' ? null : Number(value) } }));

  const assignments = courses.map((course) => ({ courseCode: course.courseCode,
    slotIds: course.slots.filter((slot) => slot.groupNumber === choiceFor(course)[slot.type]).map((slot) => slot.id) }));
  const dirty = assignments.some((entry, index) => JSON.stringify([...entry.slotIds].sort()) !== JSON.stringify([...(courses[index].assignedSlots || [])].sort()));
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const { preview, clashes } = useMemo(() => {
    const sessions = [];
    const previewCourses = courses.map((course) => {
      const choice = { ...defaultChoice(course), ...choices[course.courseCode] };
      const picked = (type) => course.slots.filter((s) => s.type === type && s.groupNumber === choice[type]);
      for (const type of TYPES) {
        for (const slot of picked(type)) sessions.push({ ...slot, code: course.courseCode });
      }
      return {
        code: course.courseCode,
        name: course.courseName,
        schedule: { lecture: picked('Lecture'), tutorial: picked('Tutorial'), lab: picked('Lab') },
      };
    });

    const found = [];
    sessions.forEach((a, i) => sessions.slice(i + 1).forEach((b) => {
      if (a.day === b.day && minutes(a.startTime) < minutes(b.endTime) && minutes(b.startTime) < minutes(a.endTime)) {
        found.push(`${a.code} ${a.type} and ${b.code} ${b.type} overlap on ${a.day} (${a.startTime}–${a.endTime} / ${b.startTime}–${b.endTime})`);
      }
    }));
    return { preview: previewCourses, clashes: found };
  }, [courses, choices]);

  if (!courses.length) {
    return (
      <Card title={title}>
        <EmptyState>The weekly preview appears once courses are added to the draft.</EmptyState>
        {children}
      </Card>
    );
  }

  const unscheduled = courses.filter((course) => !course.slots.length).map((course) => course.courseCode);
  const groupColumn = (type) => ({
    key: type,
    header: `${type} group`,
    render: (course) => {
      const groups = groupsOf(course, type);
      if (!groups.length) return '—';
      // A group can meet more than once a week for one component, so list every session it has.
      const sessions = course.slots.filter((s) => s.type === type && s.groupNumber === choiceFor(course)[type]);
      return (
        <>
          <select aria-label={`${course.courseCode} ${type} group`} value={choiceFor(course)[type] ?? ''} disabled={!editable || busy}
                  onChange={(event) => choose(course.courseCode, type, event.target.value)}>
            <option value="">Unassigned</option>
            {groups.map((group) => <option key={group} value={group}>Group {group}</option>)}
          </select>
          {sessions.length > 0 && (
            <span className="group-sessions text-muted text-small">{sessions.map((slot) => `${slot.day.slice(0, 3)} ${slot.startTime}`).join(' + ')} · {Math.min(...sessions.map((slot) => slot.remainingCapacity))} seats left</span>
          )}
        </>
      );
    },
  });

  return (
    <Card title={title}>
      <p className="text-muted mt-0">{intro}</p>
      <Table columns={[courseColumn || { key: 'courseCode', header: 'Course' }, ...TYPES.map(groupColumn), ...(endColumn ? [endColumn] : [])]}
             rows={courses.map((course) => ({ ...course, id: course.courseCode }))} className="group-table" />
      {unscheduled.length > 0 && (
        <Alert kind="warning">No published slots this term for: {unscheduled.join(', ')}.</Alert>
      )}
      {clashes.length > 0 ? (
        <Alert kind="warning">
          These groups clash:
          <ul className="mb-0">{clashes.map((clash) => <li key={clash}>{clash}</li>)}</ul>
        </Alert>
      ) : <Alert kind="success">No clashes in these selections. Saved assignments must also pass the schedule validation.</Alert>}
      {editable && <>
        {dirty && <Alert>These group selections have not been saved.</Alert>}
        <Button variant="secondary" disabled={busy || !dirty || clashes.length > 0} onClick={async () => { if (await onSave(assignments)) setChoices({}); }}>Save slot assignments</Button>
      </>}
      <WeeklySchedule courses={preview} title="Weekly preview" ariaLabel="Draft schedule weekly preview" />
      {bachelorProject && (
        <p className="text-muted mb-0">
          Bachelor project ({bachelorProject.courseCode}, {bachelorProject.semester} term, {bachelorProject.creditHours} credit hours) is part of this schedule. It has no weekly sessions.
        </p>
      )}
      {children}
    </Card>
  );
}
