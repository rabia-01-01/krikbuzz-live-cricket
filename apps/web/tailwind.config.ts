import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        stadium: {
          bg: "#070b10",
          surface: "#0e1520",
          card: "#131c2a",
          border: "#223047",
          pitch: "#10b981",
          pitchDark: "#059669",
          gold: "#f59e0b",
          wicket: "#ef4444",
          boundary: "#38bdf8"
        }
      }
    }
  },
  plugins: []
};

export default config;
