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
      // Catppuccin Mocha palette. The slate scale is remapped so existing
      // `slate-*` utilities render as the dark theme's surfaces and text
      // instead of the stock light greys.
      colors: {
        surface: '#313244',
        crust: '#11111b',
        primary: '#cba6f7',
        'primary-light': '#45475a',
        'primary-dark': '#b4befe',
        success: '#a6e3a1',
        'success-light': '#26332c',
        warning: '#f9e2af',
        'warning-light': '#3a3325',
        danger: '#f38ba8',
        'danger-light': '#3a2530',
        slate: {
          50: '#1e1e2e',
          100: '#45475a',
          200: '#45475a',
          300: '#585b70',
          400: '#7f849c',
          500: '#9399b2',
          600: '#a6adc8',
          700: '#bac2de',
          800: '#cdd6f4',
          900: '#cdd6f4',
          950: '#11111b',
        },
        green: {
          100: '#26332c',
          500: '#a6e3a1',
          700: '#a6e3a1',
          800: '#a6e3a1',
        },
        red: {
          100: '#3a2530',
          500: '#f38ba8',
          700: '#f38ba8',
          800: '#f38ba8',
        },
        blue: {
          50: '#1e2a3a',
          100: '#263447',
          500: '#89b4fa',
          600: '#89b4fa',
          700: '#89b4fa',
          800: '#89b4fa',
        },
        amber: {
          100: '#3a3325',
          800: '#f9e2af',
        },
      },
    },
  },
  plugins: [],
};
