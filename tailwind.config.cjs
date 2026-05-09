/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{vue,js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          50: "#f7fafc",
          100: "#eef4f7",
          200: "#d9e5eb",
          300: "#b5cbd5",
          400: "#88a7b7",
          500: "#64869a",
          600: "#4d697d",
          700: "#3e5564",
          800: "#344652",
          900: "#22313a",
          950: "#111a20",
        },
        clinical: {
          50: "#edf9f5",
          100: "#d5f1e6",
          200: "#afe2cf",
          300: "#7fceb2",
          400: "#4caf90",
          500: "#2f8c72",
          600: "#236f5d",
          700: "#1e594c",
          800: "#1c473e",
          900: "#193c35",
        },
        alert: {
          50: "#fcf5ec",
          100: "#f7e7d2",
          200: "#efcba3",
          300: "#e4a96f",
          400: "#db894b",
          500: "#cf6f31",
          600: "#b15728",
          700: "#934422",
          800: "#763822",
          900: "#602f1f",
        },
      },
      boxShadow: {
        clinical: "0 24px 80px rgba(17, 26, 32, 0.08)",
        "clinical-dark": "0 30px 80px rgba(0, 0, 0, 0.35)",
      },
      fontFamily: {
        sans: ['"Avenir Next"', '"Segoe UI"', "sans-serif"],
        mono: ['"SFMono-Regular"', '"Roboto Mono"', "monospace"],
      },
      borderRadius: {
        "4xl": "2rem",
      },
      backgroundImage: {
        "clinical-grid":
          "linear-gradient(to right, rgba(100, 134, 154, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(100, 134, 154, 0.08) 1px, transparent 1px)",
      },
    },
  },
  plugins: [],
};
