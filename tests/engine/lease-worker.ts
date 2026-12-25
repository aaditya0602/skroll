/** One of several processes racing for tasks: `node lease-worker.ts <home> <course> <start time>`. Prints the task ids it was handed. */
import { setTimeout as sleep } from "node:timers/promises";
import { createEngine } from "../../src/engine/index.ts";

const [home, courseId, startAt] = process.argv.slice(2);
const engine = createEngine({ home });
const got: string[] = [];
while (Date.now() < Number(startAt));
for (;;) {
  const [p] = engine.nextTasks(courseId!, 1, undefined, "lesson");
  if (!p) break;
  got.push(p.taskId);
  // A rejected submission is a write too, and must not lose the lease.
  if (engine.submit(courseId!, p.taskId, {}).status !== "rejected") throw new Error("expected a rejection");
  // Agents think between calls. Without a pause the first process takes everything before the others get the lock.
  await sleep(Math.random() * 20);
}
engine.close();
console.log(JSON.stringify(got));
