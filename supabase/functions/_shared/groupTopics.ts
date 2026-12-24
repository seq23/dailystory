// "Read to a group": the fixed topic list, read by the screen (src/pages/GroupRead.tsx) and the
// server (./groupStory.ts). The id is all the browser sends; the words the model reads are these.
import type { Grade } from "./grades.ts";

export const GROUP_TOPICS = {
  animals: "animals",
  space: "space and the night sky",
  ocean: "the ocean",
  garden: "a garden",
  weather: "the weather",
  friendship: "being a good friend",
  mystery: "a gentle mystery",
  inventions: "building and inventing things",
} as const;
export type GroupTopic = keyof typeof GROUP_TOPICS;
export const GROUP_TOPIC_IDS = Object.keys(GROUP_TOPICS) as GroupTopic[];
export const GROUP_DEFAULT_GRADE: Grade = "2";
