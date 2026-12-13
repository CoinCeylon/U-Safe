export default {
  content: [
    './index.html',
    './student/index.html',
    './university/index.html',
    './ugc/index.html',
    './src/**/*.{js,ts}',
    './src/**/*.html',
  ],
  theme: {
    extend: {
      // Gruvbox Dark palette. The slate scale is remapped so existing
      // `slate-*` utilities render as the dark theme's surfaces and text
      // instead of the stock light greys.
      colors: {
        surface: '#3c3836',
        crust: '#1d2021',
        primary: '#fe8019',
        'primary-light': '#4a3524',
        'primary-dark': '#fabd2f',
        success: '#b8bb26',
        'success-light': '#32361a',
        warning: '#fabd2f',
        'warning-light': '#3a3320',
        danger: '#fb4934',
        'danger-light': '#3a2321',
        slate: {
          50: '#282828',
          100: '#3c3836',
          200: '#504945',
          300: '#665c54',
          400: '#928374',
          500: '#a89984',
          600: '#bdae93',
          700: '#d5c4a1',
          800: '#ebdbb2',
          900: '#fbf1c7',
          950: '#1d2021',
        },
        green: {
          100: '#32361a',
          500: '#b8bb26',
          700: '#b8bb26',
          800: '#b8bb26',
        },
        red: {
          100: '#3a2321',
          500: '#fb4934',
          700: '#fb4934',
          800: '#fb4934',
        },
        blue: {
          50: '#26323a',
          100: '#2e3b42',
          500: '#83a598',
          600: '#83a598',
          700: '#83a598',
          800: '#83a598',
        },
        amber: {
          100: '#3a3320',
          800: '#fabd2f',
        },
      },
    },
  },
  plugins: [],
};
