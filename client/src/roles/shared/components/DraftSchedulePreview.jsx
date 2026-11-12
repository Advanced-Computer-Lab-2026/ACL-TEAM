import { useMemo, useState } from 'react';
import { Card, Table, Alert, EmptyState } from '../../../ui';
import WeeklySchedule from './WeeklySchedule';

// Advisor, Coordinator - preview the weekly timetable of the courses chosen for a draft schedule.
// Slots are not assigned yet (reqs 75-78), so the advisor picks which lecture, tutorial and lab
// group to look at for each course. Nothing here is saved.

const TYPES = ['Lecture', 'Tutorial', 'Lab'];

const minutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

const groupsOf = (course, type) => [...new Set(course.slots.filter((s) => s.type === type).map((s) => s.groupNumber))].sort((a, b) => a - b);

// Default: the first group of every type.
const defaultChoice = (course) => Object.fromEntries(TYPES.map((type) => [type, groupsOf(course, type)[0] ?? null]));

export default function DraftSchedulePreview({ courses }) {
  const [choices, setChoices] = useState({});
  const choiceFor = (course) => ({ ...defaultChoice(course), ...choices[course.courseCode] });
  const choose = (code, type, value) => setChoices((all) => ({ ...all, [code]: { ...all[code], [type]: Number(value) } }));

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
      <Card title="Schedule preview">
        <EmptyState>The weekly preview appears once courses are added to the draft.</EmptyState>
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
      const slot = course.slots.find((s) => s.type === type && s.groupNumber === choiceFor(course)[type]);
      return (
        <>
          <select className="input-md" aria-label={`${course.courseCode} ${type} group`} value={choiceFor(course)[type] ?? ''}
                  onChange={(event) => choose(course.courseCode, type, event.target.value)}>
            {groups.map((group) => <option key={group} value={group}>Group {group}</option>)}
          </select>
          {slot && (
            <span className="text-muted text-small"> {slot.day.slice(0, 3)} {slot.startTime} · {slot.remainingCapacity} seats left</span>
          )}
        </>
      );
    },
  });

  return (
    <Card title="Schedule preview">
      <p className="text-muted mt-0">
        Preview only: choose a group per course to see the week. Groups are not saved here; slots are assigned in a later step.
      </p>
      <Table columns={[{ key: 'courseCode', header: 'Course' }, ...TYPES.map(groupColumn)]}
             rows={courses.map((course) => ({ ...course, id: course.courseCode }))} />
      {unscheduled.length > 0 && (
        <Alert kind="warning">No published slots this term for: {unscheduled.join(', ')}.</Alert>
      )}
      {clashes.length > 0 ? (
        <Alert kind="warning">
          These groups clash:
          <ul className="mb-0">{clashes.map((clash) => <li key={clash}>{clash}</li>)}</ul>
        </Alert>
      ) : <Alert kind="success">No clashes with the selected groups.</Alert>}
      <WeeklySchedule courses={preview} title="Weekly preview" ariaLabel="Draft schedule weekly preview" />
    </Card>
  );
}
