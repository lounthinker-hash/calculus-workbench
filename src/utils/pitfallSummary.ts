/** Keep mathematical expressions whole while respecting the saved-note limits. */
export function preparePitfallNote(title: string, checkAction: string): { title: string; checkAction: string } | null {
  const text = title.trim();
  const action = checkAction.trim();
  if (!text) return null;
  if (text.length <= 200) {
    return action.length <= 1500 ? { title: text, checkAction: action } : null;
  }

  // A long formula belongs in the details; slicing it could break LaTeX syntax.
  const details = [text, action].filter(Boolean).join('\n\n');
  return details.length <= 1500
    ? { title: '公式与要点复习', checkAction: details }
    : null;
}
