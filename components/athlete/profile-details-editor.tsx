"use client";

import { useRef, useState } from "react";
import { createBrowserClient } from "@/lib/supabase/client";
import { validDateOfBirth } from "@/lib/dob-gate";
import { CHECK_THE_YEAR, yearLooksWrong } from "@/lib/client-birthday";

export interface ProfileDetails {
  bio: string;
  birthday: string;
  phone: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
}

// Self-reported, athlete-owned — not the coach's private notes (that's
// athlete_notes, a separate coach-authored table). Same blur-persist
// pattern as AthleteNotesEditor; upserts the whole row on any field blur
// since it's one row per athlete, not one row per field.
export function ProfileDetailsEditor({
  athleteId,
  initial,
  showEmergencyContact = true,
}: {
  athleteId: string;
  initial: ProfileDetails;
  // An emergency contact is a client's; a coach is not asked for one.
  showEmergencyContact?: boolean;
}) {
  const [details, setDetails] = useState(initial);
  const saved = useRef(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function persist(next: ProfileDetails) {
    setSaving(true);
    setError(null);
    const supabase = createBrowserClient();
    const { error: upsertError } = await supabase.from("athlete_profile_details").upsert({
      athlete_id: athleteId,
      bio: next.bio || null,
      birthday: next.birthday || null,
      phone: next.phone || null,
      emergency_contact_name: next.emergencyContactName || null,
      emergency_contact_phone: next.emergencyContactPhone || null,
      updated_at: new Date().toISOString(),
    });
    if (!upsertError) saved.current = next;
    else setError("Couldn't save that. Check your connection and try again."); // never the database's own words (audit, Nov 6)
    setSaving(false);
  }

  function handleBlur(field: keyof ProfileDetails) {
    return () => {
      // A wrong year is asked again, not saved (it would make them a child to the app); the other fields still save, with the birthday as it was.
      const wrongYear = !!details.birthday && details.birthday !== saved.current.birthday && (!validDateOfBirth(details.birthday) || yearLooksWrong(details.birthday));
      const next = wrongYear ? { ...details, birthday: saved.current.birthday } : details;
      if (next[field] === saved.current[field]) return setError(wrongYear ? CHECK_THE_YEAR : null);
      void persist(next).then(() => wrongYear && setError(CHECK_THE_YEAR));
    };
  }

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="profile-bio" className="font-body text-xs text-steel">
          About me
        </label>
        <textarea
          id="profile-bio"
          value={details.bio}
          onChange={(e) => setDetails((d) => ({ ...d, bio: e.target.value }))}
          onBlur={handleBlur("bio")}
          rows={3}
          placeholder="Why you train, hobbies, whatever you want your coach to know about you."
          className="w-full mt-1 bg-graphite border border-steel/30 text-chalk px-2.5 py-2 font-body text-sm focus:outline-none focus:border-rust resize-none"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="profile-birthday" className="font-body text-xs text-steel">
            Birthday
          </label>
          <input
            id="profile-birthday"
            type="date"
            value={details.birthday}
            onChange={(e) => setDetails((d) => ({ ...d, birthday: e.target.value }))}
            onBlur={handleBlur("birthday")}
            className="w-full mt-1 h-11 bg-graphite border border-steel/30 text-chalk px-2.5 font-body text-sm focus:outline-none focus:border-rust"
          />
        </div>
        <div>
          <label htmlFor="profile-phone" className="font-body text-xs text-steel">
            Phone
          </label>
          <input
            id="profile-phone"
            type="tel"
            value={details.phone}
            onChange={(e) => setDetails((d) => ({ ...d, phone: e.target.value }))}
            onBlur={handleBlur("phone")}
            className="w-full mt-1 h-11 bg-graphite border border-steel/30 text-chalk px-2.5 font-body text-sm focus:outline-none focus:border-rust"
          />
        </div>
      </div>
      {showEmergencyContact && (
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="profile-emergency-name" className="font-body text-xs text-steel">
            Emergency contact name
          </label>
          <input
            id="profile-emergency-name"
            type="text"
            value={details.emergencyContactName}
            onChange={(e) => setDetails((d) => ({ ...d, emergencyContactName: e.target.value }))}
            onBlur={handleBlur("emergencyContactName")}
            className="w-full mt-1 h-11 bg-graphite border border-steel/30 text-chalk px-2.5 font-body text-sm focus:outline-none focus:border-rust"
          />
        </div>
        <div>
          <label htmlFor="profile-emergency-phone" className="font-body text-xs text-steel">
            Emergency contact phone
          </label>
          <input
            id="profile-emergency-phone"
            type="tel"
            value={details.emergencyContactPhone}
            onChange={(e) => setDetails((d) => ({ ...d, emergencyContactPhone: e.target.value }))}
            onBlur={handleBlur("emergencyContactPhone")}
            className="w-full mt-1 h-11 bg-graphite border border-steel/30 text-chalk px-2.5 font-body text-sm focus:outline-none focus:border-rust"
          />
        </div>
      </div>
      )}
      {showEmergencyContact && (
        <p className="font-body text-xs text-steel">
          Only visible to you and your coach — never shown to other clients.
        </p>
      )}
      {saving && <p className="font-body text-xs text-steel">Saving…</p>}
      {error && (
        <p className="font-body text-xs text-rust-ink" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
