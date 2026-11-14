const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');

// Req 60 - the bachelor project follows the extra-hours approval flow. When extra hours are
// approved for a student whose open draft has a project waiting for that approval, the
// project is approved too; its payment choice is still made by the student afterwards.
// Returns true when a project was approved.
module.exports = async function approveBachelorProject(studentId) {
  const result = await AdvisingScheduleDraft.updateOne(
    { student: studentId, status: { $ne: 'Processed' }, processedAt: null, 'bachelorProject.approvalStatus': 'Pending' },
    { $set: { 'bachelorProject.approvalStatus': 'Approved', blockingStep: 'Student must choose a payment option' } }
  );
  return result?.modifiedCount === 1;
};
