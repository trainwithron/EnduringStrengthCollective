import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { birthdayText, CHECK_THE_YEAR, yearLooksWrong } from "./client-birthday";
import { setClientBirthday } from "./client-birthday-server";
import { dobOkCookieValid, signDobOk } from "./dob-gate";

// Ron, Dec 7: "I need to be able to override client's birthday. Someone just put in the wrong date and it literally has them set for a year old."
const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const NOW = new Date("2026-12-07T20:00:00Z");
type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let writes: string[];
let failing: string | null;

const db: any = {
  from(table: string) {
    const filters: ((r: Row) => boolean)[] = [];
    let op = "select";
    let values: Row = {};
    const run = () => {
      if (failing === `${op} ${table}`) return { data: null, error: { message: "down" } };
      const hit = (tables[table] ??= []).filter((r) => filters.every((f) => f(r)));
      if (op !== "select") writes.push(`${op} ${table}`);
      if (op === "update") hit.forEach((r) => Object.assign(r, values));
      if (op === "insert") tables[table].push(values);
      return { data: hit, error: null };
    };
    const q: any = {
      select: () => q,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), q),
      order: () => q,
      range: () => q,
      update: (v: Row) => ((op = "update"), (values = v), q),
      insert: (v: Row) => ((op = "insert"), (values = v), q),
      maybeSingle: async () => {
        const r = run();
        return { data: (r.data as Row[] | null)?.[0] ?? null, error: r.error };
      },
      then: (resolve: (v: unknown) => void) => resolve(run()),
    };
    return q;
  },
};
const set = (over: Partial<{ coachId: string; athleteId: string; date: string; seen: string | null }> = {}) => setClientBirthday(db, { coachId: "coach", athleteId: "kid", date: "2005-09-10", seen: (tables.client_intake[0]?.date_of_birth as string) ?? null, now: NOW, ...over });
const intake = () => tables.client_intake[0];

beforeEach(() => {
  writes = [];
  failing = null;
  tables = {
    profiles: [{ id: "coach", full_name: "Coach Ron" }, { id: "kid", full_name: "Jay K" }],
    groups: [{ id: "g1", archived_at: null }, { id: "g2", archived_at: null }, { id: "old", archived_at: "2026-01-01" }],
    group_memberships: [
      { profile_id: "kid", group_id: "g1", role: "athlete", membership_type: "training" },
      { profile_id: "coach", group_id: "g1", role: "coach", membership_type: "training" },
    ],
    client_intake: [{ athlete_id: "kid", group_id: "g1", date_of_birth: "2026-09-10" }],
    athlete_profile_details: [],
    guardian_consents: [],
    notifications: [],
  };
});

describe("the coach corrects a client's birthday", () => {
  it("the wrong date is replaced, and both dates are on record for the client's coaches", async () => {
    expect(await set()).toEqual({ ok: true });
    expect(intake()).toMatchObject({ date_of_birth: "2005-09-10", group_id: "g1" });
    expect(tables.notifications).toEqual([
      { profile_id: "coach", group_id: "g1", type: "minor_consent_needed", body: "Coach Ron changed Jay K's birthday from September 10, 2026 to September 10, 2005.", link_path: "/groups/g1/athletes/kid" },
    ]);
  });

  it("the birthday in the client's own Settings is corrected with it, and one that is empty stays empty", async () => {
    tables.athlete_profile_details = [{ athlete_id: "kid", birthday: "2026-09-10" }];
    await set();
    expect(tables.athlete_profile_details[0].birthday).toBe("2005-09-10");
    tables.athlete_profile_details = [{ athlete_id: "kid", birthday: null }];
    await set({ date: "2004-09-10" });
    expect(tables.athlete_profile_details[0].birthday).toBeNull();
  });

  it("with none on file it is added, in the coach's group with them, and nobody is told of a change", async () => {
    tables.client_intake = [];
    expect(await set()).toEqual({ ok: true });
    expect(intake()).toEqual({ athlete_id: "kid", group_id: "g1", date_of_birth: "2005-09-10" });
    expect(tables.notifications).toEqual([]);
  });

  it("a date on file that the coach was not looking at is not replaced until they say so", async () => {
    expect(await set({ seen: null })).toMatchObject({ ok: false, status: 409, onFile: "2026-09-10" });
    expect(writes).toEqual([]);
    expect(await set({ seen: "2026-09-10" })).toEqual({ ok: true });
  });

  it("a birthday only in the client's Settings is filed where the age rules read it, even when it was right", async () => {
    tables.client_intake = [];
    tables.athlete_profile_details = [{ athlete_id: "kid", birthday: "2005-09-10" }];
    expect(await set({ seen: "2005-09-10" })).toEqual({ ok: true });
    expect(intake().date_of_birth).toBe("2005-09-10");
    expect(tables.notifications).toEqual([]);
    expect(src("components/coach/client-birthday.tsx")).toContain("if (saved && value === date) return setEditing(false);");
  });

  it("a pass given to an adult date ends within 15 minutes, a kept copy too, so a correction to a child's age takes hold", async () => {
    const pass = (await signDobOk("kid", "s", NOW.getTime()))!;
    expect(await dobOkCookieValid(pass, "kid", "s", NOW.getTime() + 14 * 60000)).toBe(true);
    expect(await dobOkCookieValid(pass, "kid", "s", NOW.getTime() + 15 * 60000)).toBe(false);
    const [id, until, sig] = pass.split(".");
    expect(await dobOkCookieValid(`${id}.${Number(until) + 9e6}.${sig}`, "kid", "s", NOW.getTime())).toBe(false);
  });

  it("a failed read or save says so and leaves the date that was there", async () => {
    tables.athlete_profile_details = [{ athlete_id: "kid", birthday: "2026-09-10" }];
    for (const f of ["select group_memberships", "select groups", "select client_intake", "select athlete_profile_details", "select guardian_consents", "update athlete_profile_details", "update client_intake"]) {
      failing = f;
      expect(await set(), f).toMatchObject({ ok: false, status: 502 });
      expect(intake().date_of_birth, f).toBe("2026-09-10");
    }
    expect(tables.notifications).toEqual([]);
  });
});

describe("who may, and which dates", () => {
  it("not yourself, not a stranger, not through a social seat or a retired group", async () => {
    expect(await set({ athleteId: "coach" })).toMatchObject({ status: 403 });
    expect(await set({ coachId: "stranger" })).toMatchObject({ status: 403 });
    tables.group_memberships[0].membership_type = "social";
    expect(await set()).toMatchObject({ status: 403 });
    tables.group_memberships[0] = { profile_id: "kid", group_id: "old", role: "athlete", membership_type: "training" };
    tables.group_memberships[1].group_id = "old";
    expect(await set()).toMatchObject({ status: 403 });
    expect(writes).toEqual([]);
  });

  it("not while the client is also in a live group this coach does not coach; a retired one does not count", async () => {
    tables.group_memberships.push({ profile_id: "kid", group_id: "g2", role: "athlete", membership_type: "social" });
    expect(await set()).toMatchObject({ status: 403 });
    expect(writes).toEqual([]);
    tables.group_memberships[2].group_id = "old";
    expect(await set()).toEqual({ ok: true });
  });

  it("a parent or guardian's withdrawal is not undone by an adult date; a date under 18 may still be corrected", async () => {
    tables.client_intake[0].date_of_birth = "2010-09-10";
    tables.guardian_consents = [{ athlete_id: "kid", status: "withdrawn", withdrawn_at: "2026-12-01", voided_by: null }];
    expect(await set()).toMatchObject({ status: 409 });
    expect(writes).toEqual([]);
    expect(await set({ date: "2011-09-10" })).toEqual({ ok: true });
  });

  it("a date that is not real, in the future, or under 5 years ago is refused", async () => {
    for (const date of ["", "2005-02-31", "2027-01-01", "1890-01-01", "2026-09-10", "2021-12-08"]) expect(await set({ date }), date).toMatchObject({ ok: false, status: 400 });
    expect(await set({ date: "2021-12-07" })).toEqual({ ok: true });
  });

  it("says the age in years", () => {
    expect(birthdayText("2005-09-10", NOW)).toBe("September 10, 2005 (age 21)");
    expect(birthdayText("2005-12-31", NOW)).toBe("December 31, 2005 (age 20)");
    expect(birthdayText("2026-09-10", NOW)).toBe("September 10, 2026 (age 0)");
  });
});

describe("where it shows, and the wrong year is caught before it is saved", () => {
  it("the client page: in Personal Info, beside the under-13 stop and beside a teen's wait, never on your own page", () => {
    const page = src("app/(coach)/groups/[groupId]/athletes/[athleteId]/page.tsx");
    expect(page.split('{!selfView && <ClientBirthday athleteId={params.athleteId} date={birthdayOnFile} saved={!!intake?.date_of_birth} clientName={profile?.full_name ?? "this client"} />}').length - 1).toBe(3);
    expect(page).toContain("const birthdayOnFile = (intake?.date_of_birth ?? profileDetails?.birthday ?? null)");
  });

  it("every place a person types their own birthday asks again about a year like that", () => {
    expect(yearLooksWrong("2026-09-10", NOW)).toBe(true);
    expect(yearLooksWrong("2014-09-10", NOW)).toBe(false); // a real child is still stopped by the age rule, not asked to try another date
    expect(CHECK_THE_YEAR).toContain("Check the year");
    for (const f of ["components/intake/birthday-form.tsx", "components/intake/intake-form.tsx", "components/athlete/profile-details-editor.tsx", "app/api/client-requests/signup/route.ts", "app/api/client-requests/submit/route.ts"]) {
      expect(src(f), f).toMatch(/yearLooksWrong\(/);
    }
  });
});
