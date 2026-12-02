import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { BETA_NOTICE_PARAGRAPHS, LEGAL_VERSIONS, PLACEHOLDER_SECTIONS, SUPPORT_EMAIL_TOKEN, betaNoticeParagraphs, legalTextSnapshot, supportEmail } from "@/lib/legal";

describe("beta notice", () => {
  it("has the approved paragraphs, in order", () => {
    const leads = BETA_NOTICE_PARAGRAPHS.map((p) => p.split(".")[0]);
    expect(leads).toEqual([
      "Early software",
      "Not medical advice",
      "AI is used",
      "Your data",
      "Who can see what",
      "Help search",
      "Texts are optional",
      "No minors' real data yet",
      "Payments and legal terms are not final",
      "Contact",
    ]);
  });

  it("carries no faith, reading or quote line anywhere (Ron: firm)", () => {
    const all = BETA_NOTICE_PARAGRAPHS.join(" ");
    expect(all).not.toMatch(/bible|scripture|king james|verse|psalm|faith|\bread during\b|\bquote/i);
  });

  it("says plainly what can go to the AI provider, and what does not", () => {
    const ai = BETA_NOTICE_PARAGRAPHS[2];
    expect(ai).toContain("Anthropic");
    expect(ai).toContain("photos");
    expect(ai).toContain("client names");
    expect(ai).toContain("strength numbers");
    expect(ai).toContain("injury or health concern");
    expect(ai).toContain("wearable readings");
    expect(ai).toContain("food allergies or dislikes");
    expect(ai).toContain("Messages between you and your coach, email, phone number, date of birth, body weight and progress photos are not sent.");
    expect(ai).toContain("draft for the coach to review");
  });

  it("names everyone who can see a client's data, and says the owner and admins of an organization can read its clients' records", () => {
    const data = BETA_NOTICE_PARAGRAPHS[3];
    expect(data).toContain("Your coach can see data in your group");
    expect(data).toContain("people who run your coach's organization can see your training data, wearable readings and posts, and the scheduling and billing details your coach keeps for you");
    expect(data).not.toContain("platform operator");
    expect(data).toContain("Your coach can mark you private from the organization, which hides your training and wearable data but not posts or scheduling and billing details");
    expect(data).toContain("People who run the platform can reach stored data only when needed to keep the service running.");
    const who = BETA_NOTICE_PARAGRAPHS[4];
    expect(who).toBe("Who can see what. The owner and admins of an organization can read its clients' messages, coach notes, intake forms, nutrition records, programs, bookings and payments, except for a client the coach has marked private from the organization. A coach sees only their own clients. Nobody sees another organization's data.");
  });

  it("says that unanswered help-search questions are kept, with names removed", () => {
    const help = BETA_NOTICE_PARAGRAPHS[5];
    expect(help).toContain("can't answer a question");
    expect(help).toContain("names, email addresses, links and long numbers removed");
    expect(help).toContain("not linked to your account");
  });

  it("fills in the support address in the contact paragraph", () => {
    const out = betaNoticeParagraphs("help@enduringstrengthco.com");
    expect(out[out.length - 1]).toContain("help@enduringstrengthco.com");
    expect(out.join(" ")).not.toContain(SUPPORT_EMAIL_TOKEN);
  });

  it("never shows a made-up address when none is set", () => {
    const out = betaNoticeParagraphs(null);
    expect(out[out.length - 1]).toContain("a contact address is being added");
    expect(out.join(" ")).not.toContain(SUPPORT_EMAIL_TOKEN);
    expect(out.join(" ")).not.toMatch(/@/);
  });

  it("reads the address from the environment by default", () => {
    const before = process.env.NEXT_PUBLIC_SUPPORT_EMAIL;
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL = " help@enduringstrengthco.com ";
    try {
      expect(supportEmail()).toBe("help@enduringstrengthco.com");
      expect(betaNoticeParagraphs().at(-1)).toContain("help@enduringstrengthco.com");
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_SUPPORT_EMAIL;
      else process.env.NEXT_PUBLIC_SUPPORT_EMAIL = before;
    }
  });
});

describe("the AI paragraph covers the AI builder's learning and conversation", () => {
  const ai = BETA_NOTICE_PARAGRAPHS.find((p) => p.startsWith("AI is used.")) ?? "";
  it("says what is sent when a coach builds or changes a program, explains a change, or takes part in the conversation", () => {
    expect(ai).toContain("When a coach asks the AI to build or change a program, the request and the coach's own exercise names are sent to the AI.");
    expect(ai).toContain("When a coach explains a change they made, the two exercise names and the coach's explanation are sent.");
    expect(ai).toContain("In the optional coaching conversation, the coach's answers and the structure of their own programs are sent.");
  });
  it("says a minor's request says so but the date of birth is never sent", () => {
    expect(ai).toContain("If a client is under 18, the request says so; the client's date of birth is never sent.");
  });
});

describe("legalTextSnapshot", () => {
  it("is the beta notice as shown, with its version and the support address", () => {
    const snap = legalTextSnapshot("beta_notice", "help@enduringstrengthco.com")!;
    expect(snap).toContain(`(version ${LEGAL_VERSIONS.beta_notice})`);
    for (const p of betaNoticeParagraphs("help@enduringstrengthco.com")) expect(snap).toContain(p);
  });
  it("covers the terms and the privacy policy as shown", () => {
    for (const d of ["terms", "privacy"] as const) {
      const snap = legalTextSnapshot(d)!;
      expect(snap).toContain(LEGAL_VERSIONS[d]);
      for (const s of PLACEHOLDER_SECTIONS[d]) expect(snap).toContain(s.body);
    }
  });
  it("leaves the waiver to its own snapshot", () => {
    expect(legalTextSnapshot("waiver")).toBeNull();
  });
});

describe("the AI paragraph covers every route that calls the AI", () => {
  // The beta notice's AI paragraph (and the privacy page's pointer to it) must describe what is sent. When a NEW file starts calling the AI this list fails:
  // read what that route sends and update the paragraph in lib/legal.ts first, then add the file here.
  const COVERED = [
    "app/api/admin/trivia/generate/route.ts",
    // The Nutrition Spot's one-meal suggestion: the coach's planner (app/api/ai/generate-meal-plan) and the automatic allergy rebuild (app/api/nutrition/allergy-rebuild) both call it.
    "lib/ai-meal-slot.ts",
    // The week meal planner (Dec 2): the same kinds of data as the one-meal suggestion (the targets, the diet, food rules, likes and dislikes, the coach's note and recipe names,
    // the under-18 line); no client name. "A meal suggestion is written" covers it. Its route and the template assign route both call it.
    "lib/meal-week/server.ts",
    "app/api/ai/generate-program/route.ts",
    // One day at a time: the same program-building data as generate-program (the coach's words, the days built so far, the exercise library, a client's injury and age context), so the same paragraph covers it.
    "app/api/ai/build-day/route.ts",
    "app/api/ai/edit-weeks/route.ts",
    "app/api/ai/coach-conversation/route.ts",
    "app/api/ai/explain-program/route.ts",
    "app/api/ai/learn-reason/route.ts",
    "app/api/ai/parse-food-log/route.ts",
    "app/api/ai/parse-food-photo/route.ts",
    "app/api/ai/parse-inbody-scan/route.ts",
    "app/api/ai/parse-recipe/route.ts",
    "app/api/ai/parse-session-nl/route.ts",
    "app/api/ai/parse-workout/route.ts",
    // a photo of a filled printed team sheet: the photo (printed short names and what was written) and the sheet's exercise names (Nov 20)
    "app/api/team-sheet/photo/route.ts",
    "app/api/ai/pick-template/route.ts",
    "app/api/learning/notes/route.ts",
    "app/api/ai/suggest-patterns/route.ts",
    "app/api/biomech-tags/suggest/route.ts",
    "app/api/coach/video-checkin/summarize/route.ts",
    "app/api/collective-intelligence/chat/route.ts",
    "app/api/cron/coach-briefing/route.ts",
    "app/api/session-pattern-check/route.ts",
    "lib/spotter-cornerstone-synthesis.ts",
    "lib/spotter-overarching-synthesis.ts",
  ];
  // The helper libraries those routes build their requests from: the "not sent" promise is checked here too.
  const HELPERS = ["lib/collective-intelligence-lookups.ts", "lib/coach-briefing-gather.ts", "lib/spotter-tier1-sync.ts", "app/api/ai/generate-meal-plan/route.ts", "app/api/nutrition/allergy-rebuild/route.ts"];
  function walk(dir: string, out: string[]) {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === ".next" || name === ".git") continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full, out);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(full);
    }
  }
  const root = process.cwd();
  const files: string[] = [];
  for (const top of ["app", "lib"]) walk(join(root, top), files);
  const callers = files
    .filter((f) => /\bcallClaude\(/.test(readFileSync(f, "utf8")))
    .map((f) => relative(root, f).split("\\").join("/"))
    .filter((f) => f !== "lib/anthropic-client.ts")
    .sort();

  it("lists exactly the files that call the AI today", () => {
    expect(callers).toEqual([...COVERED].sort());
  });

  // What the notice promises is not sent. None of the AI-calling files reads these.
  it("keeps the promise that messages, phone, date of birth, body weight and progress photos are not sent", () => {
    const banned = /direct_messages|\bphone\b|date_of_birth|\bbirthday\b|body_weight|progress_photo/i;
    for (const f of [...COVERED, ...HELPERS]) {
      expect(readFileSync(join(root, f), "utf8"), f).not.toMatch(banned);
    }
  });
});
