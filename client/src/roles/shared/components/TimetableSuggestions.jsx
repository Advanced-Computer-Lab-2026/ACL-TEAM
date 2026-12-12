import { useState } from 'react';
import { Alert, Badge, Button, Card } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { TYPE_LABELS, describePreference } from '../preferenceFormat';

// Smart draft builder (Advisor, Coordinator): asks the server for up to three clash-free timetables
// for the courses in the draft, each scored against the student's scheduling preferences.
// Choosing one saves its groups through the normal slot-assignment request (onApply).
// studentId: the student's database id. disabled: the draft cannot be edited or has unsaved changes.

const scoreTone = (option) => {
  if (!option.totalPreferences) return 'neutral';
  if (option.metCount === option.totalPreferences) return 'success';
  return option.metCount ? 'warning' : 'danger';
};

export default function TimetableSuggestions({ studentId, disabled = false, disabledReason = '', busy = false, onApply }) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [applying, setApplying] = useState(null);
  const [applied, setApplied] = useState(null);

  const suggest = async () => {
    setLoading(true);
    setError('');
    setApplied(null);
    try {
      const { data } = await api.get(`/students/${encodeURIComponent(studentId)}/draft-schedule/suggestions`);
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(getErrorMessage(err, 'Could not suggest a timetable'));
    } finally {
      setLoading(false);
    }
  };

  const use = async (option) => {
    setApplying(option.id);
    const saved = await onApply(option.assignments);
    setApplying(null);
    if (saved) setApplied(option.id);
  };

  const options = result?.options || [];

  return (
    <Card title="Suggest timetable">
      <p className="text-muted mt-0">
        Get up to three clash-free timetables for the courses in this draft, ranked by how many of the student&apos;s preferences each one meets.
        Nothing is saved until you choose an option.
      </p>
      <div className="toolbar is-flush align-center">
        <Button variant="secondary" loading={loading} onClick={suggest} disabled={disabled || loading || busy}>
          {loading ? 'Finding timetables…' : result ? 'Suggest again' : 'Suggest timetable'}
        </Button>
        {disabled && disabledReason && <span className="text-muted text-small">{disabledReason}</span>}
      </div>

      {error && <div className="mt-3"><Alert kind="error">{error}</Alert></div>}

      {result && !error && (
        <div className="mt-3" aria-live="polite">
          {result.problems?.length > 0 && (
            <Alert kind="warning">
              <p className="mt-0">{result.message}</p>
              <ul className="list-compact">{result.problems.map((problem) => <li key={problem.message}>{problem.message}</li>)}</ul>
            </Alert>
          )}
          {!result.problems?.length && result.message && <Alert kind={options.length ? 'info' : 'warning'}>{result.message}</Alert>}

          {options.length > 0 && (
            <ol className="suggestion-grid" aria-label="Suggested timetables">
              {options.map((option) => (
                <li key={option.id} className="suggestion-option">
                  <div className="suggestion-head">
                    <h3>{option.label}</h3>
                    <Badge tone={scoreTone(option)}>{option.summary}</Badge>
                  </div>
                  <p className="text-muted text-small m-0">
                    {option.days.length} day{option.days.length === 1 ? '' : 's'} on campus: {option.days.join(', ')}
                  </p>

                  {option.preferences.length > 0 && (
                    <ul className="suggestion-preferences">
                      {option.preferences.map((preference) => (
                        <li key={preference.index}>
                          <Badge tone={preference.met ? 'success' : 'warning'}>{preference.met ? 'Met' : 'Not met'}</Badge>
                          <span><strong>{TYPE_LABELS[preference.type] || preference.type}:</strong> {describePreference(preference.item)}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <ul className="suggestion-sessions">
                    {option.sessions.map((session) => (
                      <li key={session.id}>
                        <span className="nowrap">{session.day.slice(0, 3)} {session.startTime}–{session.endTime}</span>
                        <span>{session.courseCode} {session.type} {session.groupNumber}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="toolbar is-flush align-center">
                    <Button loading={applying === option.id} onClick={() => use(option)}
                            disabled={disabled || busy || applying != null}
                            aria-label={`Use ${option.label.toLowerCase()}: ${option.summary}`}>
                      {applying === option.id ? 'Saving…' : `Use ${option.label.toLowerCase()}`}
                    </Button>
                    {applied === option.id && <Badge tone="success">Saved to the draft</Badge>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </Card>
  );
}
