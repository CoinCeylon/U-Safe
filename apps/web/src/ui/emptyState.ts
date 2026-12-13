export const emptyState = (title: string, description?: string): HTMLDivElement => {
  const element = document.createElement('div');
  element.className =
    'flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-surface px-5 py-10 text-center';

  const heading = document.createElement('p');
  heading.className = 'text-sm font-semibold text-slate-900';
  heading.textContent = title;
  element.append(heading);

  if (description !== undefined) {
    const text = document.createElement('p');
    text.className = 'text-sm text-slate-600';
    text.textContent = description;
    element.append(text);
  }

  return element;
};
