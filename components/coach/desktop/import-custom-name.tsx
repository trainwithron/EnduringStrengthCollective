"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import type { AliasEntry } from "@/lib/exercise-matching";
import { searchExercises } from "@/lib/exercise-search";
import { customName, enterChoice, type CustomName } from "@/lib/import-match-review";

// A name of the coach's own for one import suggestion (Ron, Nov 30: "it would be nice to click into the suggestions and customize the names from there"). "Use another name"
// opens a box filled with the suggested name; as the coach types, up to 5 exercises of their library show (the builder's own search), and a name that is not in the library is
// offered as a new exercise. The choice is the row's third option, next to "Use the match" and "Add it as its own new exercise".
export function ImportCustomName({
  rowKey,
  suggested,
  libraryNames,
  aliases,
  value,
  onChoose,
}: {
  rowKey: string;
  suggested: string;
  libraryNames: string[];
  aliases: AliasEntry[];
  value: CustomName | null;
  onChoose: (choice: CustomName) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(suggested);
  const results = text.trim() ? searchExercises(text, libraryNames, aliases, 5) : [];
  const typed = customName(text, libraryNames);
  // "Add <typed> as a new exercise" only when the typed name is not already one of the coach's exercises (that one is in the list above).
  const offerNew = typed?.isNew ? typed : null;
  // Enter: the library exercise the text is, else the top one in the list; never a new exercise (half-typed "Dumb" must not become one: adding is a deliberate tap).
  const onEnter = enterChoice(text, libraryNames, results[0]?.name ?? null);

  function choose(choice: CustomName | null) {
    if (!choice) return;
    onChoose(choice);
    setOpen(false);
  }

  return (
    <div className="mt-1" data-import-custom-name>
      <label className="flex items-center gap-2 font-body text-xs text-chalk">
        <input type="radio" name={`fuzzy-${rowKey}`} checked={!!value} onChange={() => setOpen(true)} />
        {value ? (
          <>
            Use: <span className="text-steel">{value.name}</span>
            {value.isNew && <span className="text-steel">(new exercise)</span>}
          </>
        ) : (
          <>Use another name</>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={value ? `Change the name for ${suggested}` : `Type another name instead of ${suggested}`}
          className="inline-flex items-center justify-center w-11 h-11 -my-3 text-steel hover:text-chalk"
        >
          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </label>
      {open && (
        <div className="mt-1 ml-6 space-y-1">
          <input
            type="text"
            value={text}
            autoFocus
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // kept to this box: the import's own Escape (leave the import) and the Spotlight panel's (close it) must not fire
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                choose(onEnter);
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              }
            }}
            aria-label={`Exercise name for ${suggested}`}
            className="w-full h-11 sm:h-9 bg-graphite border border-steel/30 text-chalk px-2 font-body text-sm focus:outline-none focus:border-rust"
          />
          {results.length > 0 && (
            <ul className="border border-steel/20 divide-y divide-steel/15" aria-label="Your exercises">
              {results.map((r) => (
                <li key={r.name}>
                  <button type="button" onClick={() => choose({ name: r.name, isNew: false })} className="w-full text-left min-h-11 sm:min-h-9 px-2 font-body text-xs text-chalk hover:bg-surface-2">
                    {r.name}
                    {r.viaAlias && <span className="text-steel"> ({r.viaAlias})</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {offerNew && (
            <button type="button" onClick={() => choose(offerNew)} className="w-full text-left min-h-11 sm:min-h-9 px-2 font-body text-xs text-rust-ink border border-dashed border-steel/30">
              Add &ldquo;{offerNew.name}&rdquo; as a new exercise
            </button>
          )}
        </div>
      )}
    </div>
  );
}
