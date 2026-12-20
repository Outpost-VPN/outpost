import en from "./locales/en.ts";
import ru from "./locales/ru.ts";
import zh from "./locales/zh.ts";
import fa from "./locales/fa.ts";
import type { LocaleId, PageId } from "./config.ts";

export interface Feature {
  icon: string;
  title: string;
  text: string;
}

export interface Step {
  title: string;
  text: string;
}

export interface Question {
  question: string;
  answer: string;
}

export interface Section {
  title: string;
  text: string[];
  bullets?: string[];
  commands?: ("postinstall" | "ssh" | "install")[];
  note?: string;
}

export interface Article {
  eyebrow: string;
  title: string;
  description: string;
  sections: Section[];
}

export interface Copy {
  meta: { title: string; description: string };
  nav: { features: string; works: string; docs: string; install: string; github: string; menu: string };
  common: { beta: string; read: string; copy: string; copied: string; requirements: string; language: string; home: string };
  hero: { eyebrow: string; title: string; accent: string; text: string; primary: string; secondary: string; note: string };
  proof: string[];
  benefits: { eyebrow: string; title: string; text: string; items: Feature[] };
  steps: { eyebrow: string; title: string; text: string; items: Step[] };
  preview: { title: string; subtitle: string; status: string; connections: string; routes: string; traffic: string; online: string; healthy: string; primary: string; fallback: string };
  control: { eyebrow: string; title: string; text: string; points: string[] };
  privacy: { eyebrow: string; title: string; text: string; points: Feature[]; link: string };
  setup: { eyebrow: string; title: string; text: string; needs: string[]; action: string; warning: string };
  faq: { eyebrow: string; title: string; items: Question[] };
  footer: { text: string; product: string; resources: string; legal: string; license: string; privacy: string };
  docs: Record<Exclude<PageId, "home">, Article>;
  notfound: { title: string; text: string; action: string };
}

export const copies: Record<LocaleId, Copy> = { en, ru, zh, fa };
