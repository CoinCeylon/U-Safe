export type ButtonVariant = 'primary' | 'secondary' | 'danger';

export interface ButtonOptions {
  label: string;
  variant?: ButtonVariant;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-crust shadow-sm hover:bg-primary-dark',
  secondary: 'border border-slate-300 bg-surface text-slate-700 hover:bg-slate-50 hover:text-slate-900',
  danger: 'bg-danger text-crust shadow-sm hover:bg-danger/90',
};

export const button = ({
  label,
  variant = 'primary',
  onClick,
  disabled = false,
  type = 'button',
}: ButtonOptions): HTMLButtonElement => {
  const element = document.createElement('button');
  element.type = type;
  element.disabled = disabled;
  element.textContent = label;
  element.className = `inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none ${variantClasses[variant]}`;

  if (onClick) {
    element.addEventListener('click', onClick);
  }

  return element;
};
