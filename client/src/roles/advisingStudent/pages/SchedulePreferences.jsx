import { useEffect, useState } from 'react';
import { PageHeader, Card, Field, Button, Table, Alert, Badge } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import {
  DAYS, GROUP_TYPES, DAY_TYPES, TIME_TYPES, TYPE_LABELS, describePreference,
} from '../../shared/preferenceFormat';

// Req 57 - Advising Student: submit or update my scheduling preferences before the advising deadline.
// The order of the list is the priority (first = most important). Data: GET/PUT /api/preferences/me

const BLANK = { type: 'preferredDay', day: DAYS[0], timeDay: '', start: '', end: '', courseCode: '', groupType: '', groupNumber: '' };

const buildItem = (d) => {
  if (DAY_TYPES.includes(d.type)) return { type: d.type, day: d.day };
  if (TIME_TYPES.includes(d.type)) {
    return { type: d.type, start: d.start, end: d.end, ...(d.timeDay ? { day: d.timeDay } : {}) };
  }
  return {
    type: d.type,
    groupNumber: d.groupNumber.trim(),
    ...(d.courseCode.trim() ? { courseCode: d.courseCode.trim() } : {}),
    ...(d.groupType ? { groupType: d.groupType } : {}),
  };
};

const canAdd = (d) => {
  if (DAY_TYPES.includes(d.type)) return Boolean(d.day);
  if (TIME_TYPES.includes(d.type)) return Boolean(d.start && d.end && d.start < d.end);
  return Boolean(d.groupNumber.trim());
};

export default function SchedulePreferences() {
  const [items, setItems] = useState([]);
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState(BLANK);
  const [deadline, setDeadline] = useState({ date: null, open: true });
  const [savedAt, setSavedAt] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null); // { kind, text } - load errors only
  const [slotRequests, setSlotRequests] = useState([]);
  const [slotDraft, setSlotDraft] = useState({ courseCode: '', slotType: 'Tutorial', toGroupNumber: '', reason: '' });
  const [submittingSlot, setSubmittingSlot] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api.get('/preferences/me')
      .then(({ data }) => {
        setDeadline(data.deadline);
        if (data.preferences) {
          setItems(data.preferences.items);
          setNote(data.preferences.note);
          setSavedAt(data.preferences.updatedAt);
        }
      })
      .catch((err) => setNotice({ kind: 'error', text: err.response?.data?.message || 'Could not load your preferences' }))
      .finally(() => setLoading(false));

    api.get('/schedules/slot-change-requests')
      .then(({ data }) => setSlotRequests(data.requests || []))
      .catch(() => {});
  }, []);

  const submitSlotRequest = async (e) => {
    e.preventDefault();
    if (!slotDraft.courseCode.trim() || !slotDraft.toGroupNumber) return;
    setSubmittingSlot(true);
    try {
      const { data } = await api.post('/schedules/slot-change-requests', {
        courseCode: slotDraft.courseCode.trim(),
        slotType: slotDraft.slotType,
        toGroupNumber: Number(slotDraft.toGroupNumber),
        reason: slotDraft.reason.trim(),
      });
      setSlotRequests((prev) => [data.request, ...prev]);
      setSlotDraft({ courseCode: '', slotType: 'Tutorial', toGroupNumber: '', reason: '' });
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not submit slot-change request'));
    } finally {
      setSubmittingSlot(false);
    }
  };

  const withdrawSlotRequest = async (requestId) => {
    try {
      const { data } = await api.delete(`/schedules/slot-change-requests/${requestId}`);
      setSlotRequests((prev) => prev.map((r) => (r._id === requestId ? data.request : r)));
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not withdraw slot-change request'));
    }
  };

  const locked = !deadline.open;
  const change = (updater) => { setItems(updater); setDirty(true); setNotice(null); };
  const setField = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }));

  const add = (e) => {
    e.preventDefault();
    if (!canAdd(draft)) return;
    change((list) => [...list, buildItem(draft)]);
    setDraft((d) => ({ ...BLANK, type: d.type }));
  };

  const move = (index, step) => change((list) => {
    const next = [...list];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    return next;
  });

  const remove = (index) => change((list) => list.filter((_, i) => i !== index));

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const { data } = await api.put('/preferences/me', { items, note });
      setItems(data.preferences.items);
      setSavedAt(data.preferences.updatedAt);
      setDeadline(data.deadline);
      setDirty(false);
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not save your preferences'));
    } finally {
      setSaving(false);
    }
  };

  const rows = items.map((item, index) => ({ ...item, rank: index + 1, index }));
  const columns = [
    { key: 'rank', header: 'Priority' },
    { key: 'type', header: 'Type', render: (r) => TYPE_LABELS[r.type] },
    { key: 'details', header: 'Preference', render: (r) => describePreference(r) },
    {
      key: 'actions', header: '',
      render: (r) => (
        <div className="toolbar is-flush">
          <Button variant="secondary" aria-label={`Move ${describePreference(r)} up`}
                  disabled={locked || r.index === 0} onClick={() => move(r.index, -1)}>Up</Button>
          <Button variant="secondary" aria-label={`Move ${describePreference(r)} down`}
                  disabled={locked || r.index === items.length - 1} onClick={() => move(r.index, 1)}>Down</Button>
          <Button variant="secondary" aria-label={`Remove ${describePreference(r)}`}
                  disabled={locked} onClick={() => remove(r.index)}>Remove</Button>
        </div>
      ),
    },
  ];

  const isDay = DAY_TYPES.includes(draft.type);
  const isTime = TIME_TYPES.includes(draft.type);

  return (
    <>
      <PageHeader title="Scheduling preferences"
                  subtitle="Tell your advisor how you would like your schedule to look" />

      {loading && <Alert>Loading your preferences…</Alert>}
      {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}

      {!loading && (locked ? (
        <Alert kind="warning">
          The advising deadline ({new Date(deadline.date).toLocaleDateString()}) has passed. Your preferences can no longer be changed.
        </Alert>
      ) : deadline.date && (
        <Alert kind="info">You can change your preferences until {new Date(deadline.date).toLocaleDateString()}.</Alert>
      ))}

      <Alert kind="info">
        Preferences are not guaranteed. They cannot override mandatory courses, prerequisites, published
        offerings, group capacity, timetable clashes, credit-hour limits or approved extra-hour rules.
      </Alert>

      <Card title="Add a preference">
        <form onSubmit={add} className="toolbar">
          <Field as="select" name="type" label="Type" value={draft.type} onChange={setField('type')} disabled={locked}>
            {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Field>

          {isDay && (
            <Field as="select" name="day" label="Day" value={draft.day} onChange={setField('day')} disabled={locked}>
              {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
            </Field>
          )}

          {isTime && (
            <>
              <Field name="start" label="From" type="time" value={draft.start} onChange={setField('start')} disabled={locked} />
              <Field name="end" label="To" type="time" value={draft.end} onChange={setField('end')} disabled={locked} />
              <Field as="select" name="timeDay" label="Day" value={draft.timeDay} onChange={setField('timeDay')} disabled={locked}>
                <option value="">Any day</option>
                {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
              </Field>
            </>
          )}

          {!isDay && !isTime && (
            <>
              <Field name="courseCode" label="Course (optional)" placeholder="CSEN 301" value={draft.courseCode}
                     onChange={setField('courseCode')} disabled={locked} />
              <Field as="select" name="groupType" label="Group type" value={draft.groupType} onChange={setField('groupType')} disabled={locked}>
                <option value="">Any</option>
                {GROUP_TYPES.map((g) => <option key={g} value={g}>{g}</option>)}
              </Field>
              <Field name="groupNumber" label="Group number" placeholder="5" value={draft.groupNumber}
                     onChange={setField('groupNumber')} disabled={locked} />
            </>
          )}

          <Button type="submit" disabled={locked || !canAdd(draft)}>Add</Button>
        </form>
      </Card>

      <Card title="Your preferences (most important first)">
        <Table columns={columns} rows={rows} empty="You have not added any preferences. You will still receive a schedule." />
        <div className="mt-3">
          <Field as="textarea" name="note" label="Note for your advisor (optional)" rows={3} maxLength={500}
                 value={note} disabled={locked} hint={`${note.length}/500`}
                 onChange={(e) => { setNote(e.target.value); setDirty(true); setNotice(null); }} />
        </div>
        <div className="toolbar is-flush">
          <Button onClick={save} disabled={locked || saving || !dirty}>
            {saving ? 'Saving…' : 'Save preferences'}
          </Button>
          {savedAt && <span className="text-muted">Last saved {new Date(savedAt).toLocaleString()}</span>}
        </div>
      </Card>

      <Card title="Slot-change requests">
        <form onSubmit={submitSlotRequest} className="toolbar mb-3">
          <Field
            name="slotCourseCode"
            label="Course code"
            placeholder="CSEN 301"
            value={slotDraft.courseCode}
            onChange={(e) => setSlotDraft((d) => ({ ...d, courseCode: e.target.value }))}
            disabled={locked || submittingSlot}
          />
          <Field
            as="select"
            name="slotType"
            label="Session type"
            value={slotDraft.slotType}
            onChange={(e) => setSlotDraft((d) => ({ ...d, slotType: e.target.value }))}
            disabled={locked || submittingSlot}
          >
            <option value="Lecture">Lecture</option>
            <option value="Tutorial">Tutorial</option>
            <option value="Lab">Lab</option>
          </Field>
          <Field
            name="toGroupNumber"
            label="Target group"
            type="number"
            min="1"
            placeholder="2"
            value={slotDraft.toGroupNumber}
            onChange={(e) => setSlotDraft((d) => ({ ...d, toGroupNumber: e.target.value }))}
            disabled={locked || submittingSlot}
          />
          <Field
            name="slotReason"
            label="Reason (optional)"
            placeholder="Avoid clash"
            value={slotDraft.reason}
            onChange={(e) => setSlotDraft((d) => ({ ...d, reason: e.target.value }))}
            disabled={locked || submittingSlot}
          />
          <Button
            type="submit"
            disabled={locked || submittingSlot || !slotDraft.courseCode.trim() || !slotDraft.toGroupNumber}
          >
            {submittingSlot ? 'Submitting…' : 'Submit slot-change request'}
          </Button>
        </form>

        <Table
          columns={[
            { key: 'courseCode', header: 'Course' },
            { key: 'slotType', header: 'Type' },
            { key: 'toGroupNumber', header: 'Target group', render: (r) => `Group ${r.toGroupNumber}` },
            { key: 'reason', header: 'Reason', render: (r) => r.reason || '—' },
            {
              key: 'status',
              header: 'Status',
              render: (r) => (
                <Badge
                  tone={
                    r.status === 'Approved'
                      ? 'success'
                      : r.status === 'Rejected'
                        ? 'danger'
                        : r.status === 'Withdrawn'
                          ? 'neutral'
                          : 'warning'
                  }
                >
                  {r.status}
                </Badge>
              ),
            },
            {
              key: 'actions',
              header: '',
              render: (r) =>
                r.status === 'Pending' ? (
                  <Button variant="secondary" onClick={() => withdrawSlotRequest(r._id)}>
                    Withdraw
                  </Button>
                ) : null,
            },
          ]}
          rows={slotRequests}
          empty="No slot-change requests submitted."
        />
      </Card>
    </>
  );
}