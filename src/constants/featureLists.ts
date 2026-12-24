// Centralized feature lists used across Pricing, MyAccount, and StylePreview
//
// TIER POLICY COMPLIANCE NOTE: 
// Image generation quality is NOT listed as a differentiator because
// ALL users (free and premium) receive Tier 1 images with identical quality.
// Premium benefits focus on other features as documented below.

export const freeFeatures: string[] = [
  "3 free stories to try Time-2-Read",
  "Stories with pictures",
  "Customize your story (Limited)",
  "Text-to-speech suite: Hear it, Explain it, and phonetic breakdown",
  "Read-aloud in your device's voice",
  "Achievements, points, badges, and reading streaks (In session only)",
  "End-of-session report with milestones",
  // Signed in only: a guest gets neither (her ruling 22 Nov 2026, "free readers should
  // get less"). The 5 is READ_ALOUD_FREE_SENTENCES_PER_DAY: pricing-voice-truth.test.tsx.
  "Voice commands on the story page (free account)",
  "Read-aloud practice, 5 sentences a day (free account)",
];

export const premiumFeatures: string[] = [
  "Customize your story",
  "Unlimited reading time",
  "Stories with pictures",
  "Text-to-speech suite: Hear it, Explain it, phonetic breakdown, and word highlighting from Pre-K to 4th grade",
  "Read-aloud in a natural voice, replay any time",
  "Achievements, points, badges, and reading streaks",
  "End-of-session report with milestones",
  "Voice commands on the story page",
  "Unlimited read-aloud practice",
];

export const additionalOfferings: string[] = [
  "Personalized live story generation (Your story doesn't end until you decide!)",
  "Saved stories, favorites, and collections",
  "Saved stories keep their pictures",
  "Parent / Teacher dashboard with insights and analytics",
  "Vocabulary tracking and practice quizzes",
  "Comprehension questions after reading",
  "Mini-games to reinforce vocabulary and phonics",
  "Reading timer and progress tracking",
  "Reading level you can change any time, with automatic step-up in 6th to 10th grade",
  "Vocabulary word bank and review activities",
  "Reading suggestions for each child on the parent dashboard",
  "Mobile-optimized audio controls and kid-friendly UI",
  "Priority support",
];

// Only what the code does today (8 Nov 2026): curriculum alignment, learning goals,
// multi-seat licensing and SLAs were listed but never built. Truth: docs/sales/capabilities.md.
export const enterpriseFeatures: string[] = [
  "Admin & educator dashboards",
  "Assessment & reporting",
  "Bulk user management",
  "Priority support",
];