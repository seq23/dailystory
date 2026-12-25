// The one list of companies Time-2-Read sends data to. /subprocessors, the privacy policy and the
// data-transfers page all render from it, and src/test/guards/subprocessors-page.test.tsx checks it
// against the code (every host called has a vendor) and against docs/compliance/VENDOR_DPA_TRACKER.md.
// A new vendor goes here in the same PR that first sends it data.

export interface Subprocessor {
  name: string;
  purpose: string;
  dataProcessed: string;
  location: string;
  /** Omitted only when the vendor publishes no privacy policy; the card then says so. */
  privacyUrl?: string;
  /** Where a claim on the card comes from, shown as its own link. */
  source?: { label: string; url: string };
  riskTier: "high" | "medium" | "low";
  /** What it does for us, finishing "<name> …"; the tier's answer sentence is built from these. */
  role: string;
  /** Hosts (or "esm.sh/<sdk>") our code calls or loads for this vendor; the page guard fails on a host in code that no card claims. */
  hosts: string[];
  /**
   * The vendor's data processing agreement, exactly as VENDOR_DPA_TRACKER.md records it (owner,
   * 22 Nov 2026: accepting a vendor's published terms counts as signing). Every vendor has one:
   * the tracker's DPA matrix holds the original nine, its "Other vendors" table the rest, each
   * "signed" row with the vendor's live legal page linked.
   */
  dpa: DpaStatus;
}

export type DpaStatus = "signed" | "in-progress" | "signed-cloudflare" | "school-provider" | "no-personal-data";

export const DPA_LABEL: Record<DpaStatus, string> = {
  signed: "DPA signed",
  "in-progress": "DPA in progress",
  // Workers AI runs under the same Cloudflare account and Customer DPA as the hosting.
  "signed-cloudflare": "DPA signed (Cloudflare)",
  // ClassLink is the school's own roster provider: it sends us the roster; we send it nothing.
  "school-provider": "School’s provider (district DPA)",
  "no-personal-data": "No personal data sent",
};

export const subprocessors: Subprocessor[] = [
  {
    name: "Supabase",
    role: "runs sign-in and the database (accounts, child profiles, reading data)",
    purpose: "Database, authentication, and edge functions",
    dataProcessed: "User accounts, profiles, reading data, child profiles",
    location: "United States (AWS)",
    privacyUrl: "https://supabase.com/privacy",
    riskTier: "high",
    dpa: "signed",
    hosts: ["supabase.co"],
  },
  {
    name: "Stripe",
    role: "takes payments for Premium",
    purpose: "Payment processing for premium subscriptions",
    dataProcessed: "Email, payment information, subscription status",
    location: "United States",
    privacyUrl: "https://stripe.com/privacy",
    riskTier: "high",
    dpa: "signed",
    hosts: ["stripe.com", "esm.sh/stripe"],
  },
  {
    name: "Resend",
    role: "sends account and receipt email",
    purpose: "Transactional email delivery",
    dataProcessed: "Email addresses, transactional email content",
    location: "United States",
    privacyUrl: "https://resend.com/legal/privacy-policy",
    riskTier: "high",
    dpa: "signed",
    hosts: ["resend.com"],
  },
  {
    name: "ClassLink",
    role: "sends a school’s class rosters when a district connects it",
    purpose: "School roster import (OneRoster)",
    dataProcessed: "Student names and roster ids for the classes a school connects; we keep the first name and last initial",
    location: "United States",
    privacyUrl: "https://www.classlink.com/company/privacy",
    riskTier: "high",
    dpa: "school-provider",
    hosts: ["classlink.com"],
  },
  {
    name: "Cloudflare Workers AI",
    role: "writes story text and quizzes, answers word help, describes story pictures, reads stories and tapped words aloud, and turns voice clips into text",
    purpose: "AI text model (Google Gemma), the reading voice (Deepgram Aura-2) and speech-to-text (Whisper), all hosted by Cloudflare; does not train on or keep what it receives",
    dataProcessed: "Story prompts (the reader’s age, grade, favorites, hobbies and typed request) and quizzes, with the reader’s name replaced by a stand-in before it leaves (other names typed into a request are sent as written); text a reader asks to spell, translate or define, as written. When Workers AI fails or gives an unusable answer, the same request goes to OpenAI (below); only when both fail does the app serve its own backup story or quiz, leave spelling as typed, show no translation, and look a word up in its own dictionary or the Free Dictionary API. To describe a story picture (never on school accounts), Workers AI receives the story page’s text with the reader’s name replaced by a stand-in; other names on the page are sent as written; if it fails, no picture is made and that text is not sent to OpenAI. It also reads aloud: the finished story, including the reader’s first name when the story uses it, and words and explanations a reader taps to hear; if it fails, the device’s own voice reads instead, never ElevenLabs. Voice clips from every account (home accounts since December 24, 2026) are turned into text here, after a tap on the microphone; Time-2-Read does not store the clip; if it cannot be turned into text, the child is asked to try again and the clip is not sent to OpenAI or any other provider. Cloudflare does not use Workers AI content to train models and keeps no inputs or outputs after the request",
    source: { label: "Cloudflare Workers AI data usage", url: "https://developers.cloudflare.com/workers-ai/platform/data-usage/" },
    location: "Global (Cloudflare network)",
    privacyUrl: "https://www.cloudflare.com/privacypolicy/",
    riskTier: "medium",
    dpa: "signed-cloudflare",
    hosts: ["api.cloudflare.com"],
  },
  {
    name: "OpenAI",
    role: "writes story text, quizzes and word help only when Cloudflare Workers AI fails or gives an unusable answer",
    purpose: "Backup AI text model (GPT-6 Luna, paid API); admin-only fallback pictures",
    // One line per use, so a parent can read it at 320 px (review of #198, 5 Dec 2026).
    // Each line ends ". " before its break, so the voice guard reads the lines apart.
    dataProcessed: "Backup text, only when Workers AI fails or gives an unusable answer: what Workers AI would have received (the reader’s name swapped for a stand-in in stories and quizzes; other names, and text to spell, translate or define, as written). Storage is off. OpenAI does not use API data to train its models and keeps it up to 30 days to check for abuse (Time-2-Read has no zero data retention). \nAdmin pictures: a fixed picture description, with no reader’s data. \nVoice clips: none since December 24, 2026. Until that day, home accounts’ clips were sent here to be turned into text",
    source: { label: "OpenAI API data controls", url: "https://developers.openai.com/api/docs/guides/your-data" },
    location: "United States",
    privacyUrl: "https://openai.com/policies/privacy-policy",
    riskTier: "medium",
    dpa: "signed",
    hosts: ["openai.com"],
  },
  {
    name: "ElevenLabs",
    role: "no longer receives anything from readers and still holds what it was sent before",
    purpose: "No reader feature uses it since December 2026. Admin voice tools (voice list, usage totals, word pronunciations) still call it, with no reader’s data",
    dataProcessed: "Nothing new from any reader: reading aloud moved from ElevenLabs to Cloudflare Workers AI and the talking voice helper is switched off. Sent before those changes: for home accounts (until December 23, 2026) and for linked and school accounts (until December 5, 2026), story text (including the child’s first name when the story used it) and words and explanations a reader tapped to hear; for signed-in accounts that used voice mode (until December 23, 2026), what the reader said, the words they asked about and, in some conversations, the story’s title, which can include the reader’s first name. The voice helper ran on Anthropic’s Claude through ElevenLabs, with backups from Google, Anthropic or OpenAI. ElevenLabs deletes the text of those voice conversations after 30 days. A record that each call happened stays, and deleting an account does not remove it. A parent or school can ask us to delete those call records, and any story text sent until December 23, 2026 that we can trace to the child, by writing to privacy@time-2-read.com",
    location: "United States",
    privacyUrl: "https://elevenlabs.io/privacy",
    riskTier: "medium",
    dpa: "in-progress",
    hosts: ["elevenlabs.io"],
  },
  {
    name: "Runware",
    role: "draws the story pictures",
    purpose: "AI image generation for story illustrations",
    dataProcessed: "The picture scene, plus the reader’s avatar look, age and favorite color; never a name. Runware keeps generated images up to 7 days",
    location: "Europe / United States",
    privacyUrl: "https://runware.ai/privacy",
    riskTier: "medium",
    dpa: "in-progress",
    hosts: ["runware.ai"],
  },
  {
    name: "Free Dictionary API",
    role: "looks up a word when our own dictionary has no entry",
    purpose: "Word definitions",
    dataProcessed: "One word at a time, sent from our server with no account details; a word that is a reader’s or account’s name is never sent",
    location: "Not published",
    riskTier: "medium",
    dpa: "no-personal-data",
    hosts: ["dictionaryapi.dev"],
  },
  {
    name: "Cloudflare",
    role: "hosts and protects the site and sees visitors’ IP addresses",
    purpose: "Hosting, CDN, DDoS protection, Web Application Firewall",
    dataProcessed: "IP addresses, request metadata",
    location: "Global",
    privacyUrl: "https://www.cloudflare.com/privacypolicy/",
    riskTier: "low",
    dpa: "signed",
    hosts: [],
  },
  {
    name: "GitHub",
    role: "holds the source code and runs the builds (no user data)",
    purpose: "Source code hosting and CI/CD pipelines",
    dataProcessed: "Source code only — no user data",
    location: "United States",
    privacyUrl: "https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement",
    riskTier: "low",
    dpa: "signed",
    hosts: [],
  },
];
