import { describe, it, expect } from "vitest";
import { findDemo, youtubeEmbedUrl, demoThumbPath, isYoutubeId, youtubeThumbSource, type DemoRow } from "./exercise-demo";

const YT = "https://www.youtube.com/watch?v=abcdefghijk";
const library: DemoRow[] = [
  { name: "Bulgarian Split Squat", videoPath: null, youtubeUrl: null },
  { name: "Bulgarian Split Squats", videoPath: null, youtubeUrl: null },
  { name: "Rear Foot Elevated Split Squat", videoPath: null, youtubeUrl: YT },
  { name: "Barbell Rear Foot Elevated Split Squat", videoPath: null, youtubeUrl: "https://youtu.be/zzzzzzzzzzz" },
  { name: "Split Squat", videoPath: null, youtubeUrl: "https://youtu.be/yyyyyyyyyyy" },
  { name: "Walking Lunge", videoPath: null, youtubeUrl: "https://youtu.be/wwwwwwwwwww" },
  { name: "Reverse Lunge", videoPath: null, youtubeUrl: null },
  { name: "Dips", videoPath: null, youtubeUrl: "https://youtu.be/ddddddddddd" },
  { name: "Band Pull-Apart", videoPath: "uploads/band.mp4", youtubeUrl: "https://youtu.be/bbbbbbbbbbb" },
  { name: "Band Pull Apart", videoPath: null, youtubeUrl: "https://youtu.be/ccccccccccc" },
];

describe("finding an exercise's demo by what the exercise is", () => {
  it("uses the exact name when that row has a demo", () => {
    expect(findDemo(library, "Walking Lunge")?.foundAs).toBe("Walking Lunge");
    expect(findDemo(library, "  walking lunge ")?.foundAs).toBe("Walking Lunge");
  });

  it("finds the demo on a duplicate spelling: plural, hyphen, word order", () => {
    expect(findDemo(library, "Walking Lunges")?.foundAs).toBe("Walking Lunge");
    expect(findDemo(library, "Dip")?.foundAs).toBe("Dips");
    expect(findDemo(library, "Pull Apart Band")?.foundAs).toBe("Band Pull-Apart");
  });

  it("Ron's case: a Bulgarian split squat with no video of its own uses the rear foot elevated split squat's", () => {
    expect(findDemo(library, "Bulgarian Split Squat")?.foundAs).toBe("Rear Foot Elevated Split Squat");
    expect(findDemo(library, "Bulgarian Split Squats")?.youtubeUrl).toBe(YT);
    expect(findDemo(library, "Rear Foot Elevated Split Squats")?.foundAs).toBe("Rear Foot Elevated Split Squat");
  });

  it("prefers an upload over a YouTube link among duplicates", () => {
    const d = findDemo(library, "Band Pull-Aparts");
    expect(d?.foundAs).toBe("Band Pull-Apart");
    expect(d?.videoPath).toBe("uploads/band.mp4");
  });

  it("never borrows a demo from a different movement that merely shares a word", () => {
    expect(findDemo(library, "Reverse Lunge")).toBeNull();
    expect(findDemo(library, "Lateral Lunge")).toBeNull();
    expect(findDemo(library, "Split Squat")?.foundAs).toBe("Split Squat");
    expect(findDemo(library, "Rear Foot Elevated Split Squat Machine")).toBeNull();
  });

  it("returns nothing for an empty name, an empty library, or a link that is not a YouTube video", () => {
    expect(findDemo(library, "   ")).toBeNull();
    expect(findDemo([], "Walking Lunge")).toBeNull();
    expect(findDemo([{ name: "Press", videoPath: null, youtubeUrl: "https://example.com/video" }], "Press")).toBeNull();
  });

  it("Dec 5 audit: a heavily used name finds the video its same-movement duplicate holds, and never a different exercise's", () => {
    const v = (name: string): DemoRow => ({ name, videoPath: `uploads/${name}.mp4`, youtubeUrl: null });
    const ron: DemoRow[] = [
      v("Dumbbell Rear Foot Elevated Split Squat"),
      v("Barbell Rear Foot Elevated Split Squat"),
      v("Barbell Strict Press"),
      v("Strict Pull-Up"),
      v("Copenhagen Plank"),
      v("Hollow Body Hold"),
      v("Jump Rope (Single Unders)"),
      v("Cat Cow"),
      v("Dumbbell Lateral Raise"),
      v("Dumbbell Rear Delt Raise"),
      v("Dumbbell Curl"),
      v("Cable Triceps Pushdown"),
    ];
    const found = (name: string) => findDemo(ron, name)?.foundAs ?? null;
    expect(found("Bulgarian Split Squat")).toBe("Dumbbell Rear Foot Elevated Split Squat");
    expect(found("Barbell Overhead Press")).toBe("Barbell Strict Press");
    expect(found("Pull-Up")).toBe("Strict Pull-Up");
    expect(found("Adductor Side Planks (Copenhagen Plank)")).toBe("Copenhagen Plank");
    expect(found("Hollow Hold (Dish)")).toBe("Hollow Body Hold");
    expect(found("Jump Rope")).toBe("Jump Rope (Single Unders)");
    expect(found("Cat Camel")).toBe("Cat Cow");
    expect(found("Lateral Raises")).toBe("Dumbbell Lateral Raise");
    expect(found("Rear Delt Fly")).toBe("Dumbbell Rear Delt Raise");
    expect(found("Dumbbell Bicep Curls (Supinated Grip)")).toBe("Dumbbell Curl");
    expect(found("Tricep Pushdown")).toBe("Cable Triceps Pushdown");
    // different exercises stay apart
    expect(found("Cable Tricep Pushdown (Rope)")).toBeNull();
    expect(found("Cable Rear Delt Flyes")).toBeNull();
    expect(found("Hollow Body Plank")).toBeNull();
    expect(found("Push Press")).toBeNull();
    expect(found("Weighted Pull Ups")).toBeNull();
    expect(found("Cable Shoulder Lateral Raises")).toBeNull();
  });

  it("chooses the same row every time when several qualify", () => {
    const rows: DemoRow[] = [
      { name: "Chin-Up", videoPath: null, youtubeUrl: "https://youtu.be/aaaaaaaaaaa" },
      { name: "Chin Ups", videoPath: null, youtubeUrl: "https://youtu.be/bbbbbbbbbbb" },
    ];
    expect(findDemo(rows, "Chin Up")?.foundAs).toBe("Chin-Up");
    expect(findDemo([...rows].reverse(), "Chin Up")?.foundAs).toBe("Chin-Up");
  });
});

describe("the embed link", () => {
  it("is the no-cookie embed, never autoplaying", () => {
    const u = youtubeEmbedUrl("https://youtu.be/abcdefghijk")!;
    expect(u).toContain("youtube-nocookie.com/embed/abcdefghijk");
    expect(u).not.toContain("autoplay");
  });
  it("is null for something that is not a YouTube link", () => {
    expect(youtubeEmbedUrl("https://example.com/x")).toBeNull();
  });
});

describe("the thumbnail", () => {
  it("is served from our own route, never straight from YouTube's image host", () => {
    expect(demoThumbPath("https://youtu.be/abcdefghijk")).toBe("/api/demo-thumb/abcdefghijk");
    expect(demoThumbPath("https://www.youtube.com/watch?v=abcdefghijk&t=5")).toBe("/api/demo-thumb/abcdefghijk");
    expect(demoThumbPath("https://example.com/x")).toBeNull();
    expect(demoThumbPath(null)).toBeNull();
  });
  it("accepts only a well-formed 11-character video id, so the route cannot be pointed anywhere else", () => {
    expect(isYoutubeId("abcdefghijk")).toBe(true);
    expect(isYoutubeId("../../etc/passwd")).toBe(false);
    expect(isYoutubeId("abc")).toBe(false);
    expect(isYoutubeId("abcdefghij?")).toBe(false);
    expect(youtubeThumbSource("abcdefghijk")).toBe("https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg");
  });
});
