/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // Navi FormatiQ brand palette — Deep Teal primary.
      colors: {
        brand: {
          50: "#E6F5F7",
          100: "#C2E8ED",
          200: "#8FD4DD",
          300: "#5BBFC9",
          400: "#2FA8B5",
          500: "#0A5A66", // Primary brand color (Deep Teal)
          600: "#084E59",
          700: "#063F48",
          800: "#043139",
          900: "#02222A",
        },
        ink: {
          50: "#F7F9FA",
          100: "#EEF2F4",
          200: "#DCE3E7",
          300: "#B7C2C8",
          400: "#8593A0",
          500: "#5A6976",
          600: "#3E4C58",
          700: "#2B3640",
          800: "#1A222A",
          900: "#0E141A",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
      },
      boxShadow: {
        card: "0 1px 2px rgba(14, 20, 26, 0.04), 0 1px 3px rgba(14, 20, 26, 0.06)",
        "card-hover":
          "0 10px 25px -8px rgba(10,90,102,0.18), 0 4px 10px -4px rgba(14, 20, 26, 0.08)",
        nav: "0 1px 0 rgba(14, 20, 26, 0.06)",
        campaign:
          "0 1px 3px rgba(14, 20, 26, 0.06), 0 2px 8px rgba(14, 20, 26, 0.04)",
        "campaign-hover":
          "0 4px 16px rgba(10,90,102,0.12), 0 2px 8px rgba(14, 20, 26, 0.06)",
        modal:
          "0 20px 60px rgba(14, 20, 26, 0.25), 0 8px 20px rgba(14, 20, 26, 0.10)",
        footer:
          "0 -2px 10px rgba(14, 20, 26, 0.06)",
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.125rem",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "scale-in": {
          "0%": { opacity: "0", transform: "scale(0.95)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
        "slide-up": {
          "0%": { opacity: "0", transform: "translateY(16px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.4s ease-out both",
        "fade-in": "fade-in 0.2s ease-out both",
        "scale-in": "scale-in 0.25s ease-out both",
        "slide-up": "slide-up 0.35s ease-out both",
      },
    },
  },
  plugins: [],
};
