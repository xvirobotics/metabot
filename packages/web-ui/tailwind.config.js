/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ["class"],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // MetaBot Core design tokens (CSS-variable driven, dual theme)
        bg: {
          0: "var(--bg-0)",
          1: "var(--bg-1)",
          2: "var(--bg-2)",
          3: "var(--bg-3)",
          elev: "var(--bg-elev)",
        },
        'text-1': "var(--text-1)",
        'text-2': "var(--text-2)",
        'text-3': "var(--text-3)",
        accent: {
          DEFAULT: "rgb(var(--accent-rgb) / <alpha-value>)",
          2: "var(--accent-2)",
          3: "var(--accent-3)",
          soft: "var(--accent-soft)",
          foreground: "var(--accent-fg)",
        },
        violet: {
          DEFAULT: "var(--accent-3)",
          soft: "var(--violet-soft)",
        },
        ok: "rgb(var(--ok-rgb) / <alpha-value>)",
        warn: "rgb(var(--warn-rgb) / <alpha-value>)",
        danger: "rgb(var(--danger-rgb) / <alpha-value>)",
        terminated: "var(--terminated)",
        unknown: "var(--unknown)",
        running: "var(--running)",
        'border-glow': "var(--border-glow)",
        // XVI Robotics VIS 标准色（Pantone 校准）
        xvi: {
          mist: "#DEE5ED",
          sky: "#B9D9EB",
          cornflower: "#6DACE4",
          cyan: "#01A2E1",
          deep: "#00558C",
          ink: "#101820",
        },
        // shadcn/ui palette (HSL vars)
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
          foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        shaccent: {
          DEFAULT: "hsl(var(--sh-accent))",
          foreground: "hsl(var(--sh-accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
      fontFamily: {
        sans: ["'Inter Variable'", "-apple-system", "BlinkMacSystemFont", "'MiSans'", "'PingFang SC'", "'Noto Sans SC'", "'Segoe UI'", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["'Inter Variable'", "-apple-system", "BlinkMacSystemFont", "'MiSans'", "'PingFang SC'", "'Noto Sans SC'", "'Segoe UI'", "ui-sans-serif", "system-ui", "sans-serif"],
        brand: ["'Inter Variable'", "-apple-system", "BlinkMacSystemFont", "'MiSans'", "'PingFang SC'", "'Noto Sans SC'", "'Segoe UI'", "ui-sans-serif", "system-ui", "sans-serif"],
        tech: ["'Inter Variable'", "-apple-system", "BlinkMacSystemFont", "'MiSans'", "'PingFang SC'", "'Noto Sans SC'", "'Segoe UI'", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["'JetBrains Mono'", "'MiSans'", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      backgroundImage: {
        'grad-aurora': "var(--grad-aurora)",
        'grad-accent': "var(--grad-accent)",
        'grad-halo': "var(--grad-halo)",
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
        // legacy hover glow（V1 页面仍引用 shadow-glow）
        glow: "0 2px 12px rgba(0, 0, 0, 0.08)",
        // V2 辉光三级（§2.3）
        'glow-sm': "var(--glow-sm)",
        'glow-md': "var(--glow-md)",
        'glow-lg': "var(--glow-lg)",
        'glow-violet': "var(--glow-violet-md)",
        'glow-danger': "var(--glow-danger-md)",
        'highlight-inset': "var(--highlight-inset)",
        modal: "var(--elev-shadow)",
      },
      borderRadius: {
        "2xl": "calc(var(--radius) + 4px)",
        xl: "calc(var(--radius) + 2px)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        xs: "calc(var(--radius) - 6px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "caret-blink": {
          "0%,49%": { opacity: "1" },
          "50%,100%": { opacity: "0" },
        },
        "pulse-ring": {
          "0%": { transform: "scale(1)", opacity: "0.5" },
          "100%": { transform: "scale(1.6)", opacity: "0" },
        },
        shimmer: {
          from: { backgroundPosition: "-200% 0" },
          to: { backgroundPosition: "200% 0" },
        },
        "breathe-danger": {
          "0%, 100%": { borderColor: "rgba(248, 113, 113, 0.28)", boxShadow: "0 0 0 rgba(248,113,113,0)" },
          "50%": { borderColor: "rgba(248, 113, 113, 0.6)", boxShadow: "0 0 20px rgba(248,113,113,0.1)" },
        },
        "violet-breathe": {
          "0%, 100%": { borderColor: "rgba(167, 139, 250, 0.3)", boxShadow: "0 0 0 rgba(167,139,250,0)" },
          "50%": { borderColor: "rgba(167, 139, 250, 0.55)", boxShadow: "0 0 20px rgba(167,139,250,0.1)" },
        },
        "aurora-a": {
          to: { transform: "translate(9vw, 7vh) scale(1.12)" },
        },
        "aurora-b": {
          to: { transform: "translate(-8vw, -6vh) scale(1.08) rotate(8deg)" },
        },
        "aurora-c": {
          to: { transform: "translate(-6vw, -9vh) scale(1.15)" },
        },
        "beam-spin": {
          to: { "--beam-angle": "360deg" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "caret-blink": "caret-blink 1s step-end infinite",
        "pulse-ring": "pulse-ring 1.8s ease-out infinite",
        shimmer: "shimmer 1.8s linear infinite",
        "breathe-danger": "breathe-danger 2.6s ease-in-out infinite",
        "violet-breathe": "violet-breathe 2.6s ease-in-out infinite",
        "aurora-a": "aurora-a 70s ease-in-out infinite alternate",
        "aurora-b": "aurora-b 90s ease-in-out infinite alternate",
        "aurora-c": "aurora-c 80s ease-in-out infinite alternate",
        "beam-spin": "beam-spin 6s linear infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
}
