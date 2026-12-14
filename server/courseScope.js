// Optional sections remain readable but do not count towards progress.
const outsideCoursePlan = new Set(
  (process.env.WORKBENCH_ELECTIVES ?? '4.5').split(',').map(s => s.trim()).filter(Boolean),
);

export function isOutsideCoursePlan(key) {
  return outsideCoursePlan.has(String(key ?? '').split('-')[0]);
}

export function coursePlanSections(plan = []) {
  return plan.filter((item) => !isOutsideCoursePlan(item.key ?? item.sectionKey));
}
