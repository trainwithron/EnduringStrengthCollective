import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freeEmailFromNeverSetUpAccount, isWeakPassword } from "@/lib/never-set-up-account";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

// Ron, Dec 11: Adrian's own unfinished sign-up held his Gmail, so the account his coach made could not take it, and his password was refused with only "Couldn't save your details".
function fake(users: { id: string; email: string }[], profiles: string[]) {
  const deleted: string[] = [];
  const serviceRole = {
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: users.filter((u) => !deleted.includes(u.id)) }, error: null }),
        deleteUser: async (id: string) => {
          deleted.push(id);
          return { error: null };
        },
      },
    },
    from: () => ({ select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: profiles.includes(id) ? { id } : null, error: null }) }) }) }),
  };
  return { serviceRole, deleted };
}

describe("an email held by a sign-up that was never finished", () => {
  it("nobody has it: free, nothing removed", async () => {
    const f = fake([{ id: "a", email: "x@y.com" }], ["a"]);
    expect(await freeEmailFromNeverSetUpAccount(f.serviceRole, "new@y.com", "me")).toBe("free");
    expect(f.deleted).toEqual([]);
  });
  it("only an account with no profile has it: that account is removed (case ignored)", async () => {
    const f = fake([{ id: "old", email: "Adrian@Gmail.com" }], []);
    expect(await freeEmailFromNeverSetUpAccount(f.serviceRole, "adrian@gmail.com", "me")).toBe("freed");
    expect(f.deleted).toEqual(["old"]);
  });
  it("a real account (it has a profile) keeps it, and is never removed", async () => {
    const f = fake([{ id: "real", email: "adrian@gmail.com" }], ["real"]);
    expect(await freeEmailFromNeverSetUpAccount(f.serviceRole, "adrian@gmail.com", "me")).toBe("taken");
    expect(f.deleted).toEqual([]);
  });
  it("the account itself is never counted", async () => {
    const f = fake([{ id: "me", email: "adrian@gmail.com" }], []);
    expect(await freeEmailFromNeverSetUpAccount(f.serviceRole, "adrian@gmail.com", "me")).toBe("free");
    expect(f.deleted).toEqual([]);
  });
  it("adding a client, the coach setting their email, correcting it, and the client's own set-up all use it", () => {
    expect(read("lib/create-unclaimed-client.ts")).toContain("(await freeEmailFromNeverSetUpAccount(serviceRole, args.email)) === \"freed\"");
    expect(read("app/api/clients/fix-email/route.ts")).toContain("(await freeEmailFromNeverSetUpAccount(serviceRole, trimmed, athleteId)) === \"freed\"");
    expect(read("app/api/clients/correct-email/route.ts")).toContain("(await freeEmailFromNeverSetUpAccount(serviceRole, trimmed, athleteId)) === \"taken\"");
    expect(read("app/api/clients/complete-claim/route.ts")).toContain("(await freeEmailFromNeverSetUpAccount(serviceRole, email, user.id)) === \"freed\"");
  });
});

describe("a password the sign-in service calls weak", () => {
  it("is recognised and said plainly", () => {
    expect(isWeakPassword({ message: "Password is known to be weak and easy to guess, please choose a different one." })).toBe(true);
    expect(isWeakPassword({ code: "weak_password" })).toBe(true);
    expect(isWeakPassword({ message: "Error updating user" })).toBe(false);
    expect(read("app/api/clients/complete-claim/route.ts")).toContain("if (isWeakPassword(updateError)) return NextResponse.json({ error: WEAK_PASSWORD_MESSAGE }, { status: 400 });");
  });
});
