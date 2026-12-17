/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./ui/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        chassis: {
          bg: "#111419",
          tray: "#171B22",
          panel: "#1C212A",
          elevated: "#232A35",
          border: "#2B3340",
        },
        led: {
          amber: "#F59E0B",
          cyan: "#38BDF8",
          green: "#22C55E",
          red: "#EF4444",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};
