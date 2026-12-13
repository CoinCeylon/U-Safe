export const card = (title: string, ...content: Node[]): HTMLDivElement => {
  const element = document.createElement('div');
  element.className =
    'flex flex-col gap-3 rounded-xl border border-slate-200 bg-surface p-5 shadow-sm';

  const heading = document.createElement('h2');
  heading.className = 'text-base font-semibold tracking-tight text-slate-900';
  heading.textContent = title;

  element.append(heading, ...content);
  return element;
};
