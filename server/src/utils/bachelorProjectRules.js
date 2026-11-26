// Requirement 60 also classifies these courses as humanities in older catalogues.
function bachelorCategory(course) {
  const name = course.name || course.courseName || '';
  const code = course.code || course.courseCode || '';
  return (course.type || course.category) === 'huma'
    || /^(DE\s*\d+|SEMN\s*1001|MNGT\s*601|HUMA\s*1001)$/i.test(code)
    || /^(German\b|Seminar$|Introduction to Management$|Project Management$)/i.test(name)
    ? 'huma' : 'core';
}

// Coverage is derived from the live requests, so cancellations and refunds revoke it.
function bachelorCoverage(draft, requests = [], courseByCode = new Map()) {
  const matching = requests.filter((request) => (!request.term || !draft.term
    || String(request.term._id || request.term) === String(draft.term))
    && request.decision?.status === 'Approved'
    && !['Cancelled', 'Refunded'].includes(request.settlement?.status));
  return (draft.courses || []).map((course) => {
    const requiredHours = courseByCode.get(course.courseCode)?.creditHours ?? course.creditHours;
    const hours = (settled) => matching.reduce((sum, request) => sum + (
      !settled || ['Paid', 'Deferred to Next Installment'].includes(request.settlement?.status)
        ? (request.items || []).filter((item) => item.code === course.courseCode)
          .reduce((total, item) => total + Number(item.creditHours || 0), 0)
        : 0
    ), 0);
    return { code: course.courseCode, approved: hours(false) >= requiredHours,
      settled: hours(true) >= requiredHours };
  });
}

function bachelorProjectState(draft, requests = [], courseByCode = new Map()) {
  if (!draft?.bachelorProject) return null;
  const coverage = bachelorCoverage(draft, requests, courseByCode);
  const approved = coverage.every((course) => course.approved);
  const settled = coverage.every((course) => course.settled);
  const deferred = requests.some((request) => request.decision?.status === 'Approved'
    && (!request.term || !draft.term || String(request.term._id || request.term) === String(draft.term))
    && request.settlement?.status === 'Deferred to Next Installment'
    && request.items?.some((item) => coverage.some((course) => course.code === item.code)));
  let approvalStatus = 'Not Required';
  let paymentStatus = 'Not Required';
  if (coverage.length) {
    approvalStatus = approved ? 'Approved' : 'Pending';
    paymentStatus = 'Awaiting Payment Choice';
    if (settled) paymentStatus = deferred ? 'Deferred to Next Installment' : 'Paid';
  }
  return { ...draft.bachelorProject, approvalStatus, paymentStatus };
}

function bachelorSelectionError(draft, requests, items, courseByCode) {
  if (!draft?.bachelorProject) return null;
  const selected = new Map((draft.courses || []).map((course) => [course.courseCode,
    courseByCode.get(course.courseCode) || course]));
  const live = requests.filter((request) => ['Pending', 'Approved'].includes(request.decision?.status)
    && !['Cancelled', 'Refunded'].includes(request.settlement?.status));
  for (const item of [...live.flatMap((request) => request.items || []), ...items]) {
    selected.set(item.code, courseByCode.get(item.code) || item);
  }
  const courses = [...selected.values()];
  const huma = courses.filter((course) => bachelorCategory(course) === 'huma').length;
  return huma > 2 || courses.length - huma > 2
    ? 'With the bachelor project, request at most two core and two humanities courses in total.' : null;
}

module.exports = { bachelorCategory, bachelorCoverage, bachelorProjectState, bachelorSelectionError };
