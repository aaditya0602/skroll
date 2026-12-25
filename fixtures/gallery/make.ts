/**
 * Writes course.json: original lessons that together use every scene, question, simulation and theme.
 * Run with: node fixtures/gallery/make.ts
 */
import { writeFileSync } from "node:fs";
import katex from "katex";
import { z } from "zod";
import { CourseBundle, Question, ReelDraft, THEMES } from "../../src/schema/index.ts";

type DraftIn = z.input<typeof ReelDraft>;
type QuestionIn = z.input<typeof Question>;

const sources = [
  ["mem-1", "Memory notes", "Page 2, Paging"], ["mem-2", "Memory notes", "Page 5, The TLB"], ["mem-3", "Memory notes", "Page 8, Free lists"], ["mem-4", "Memory notes", "Page 11, Stack frames"],
  ["con-1", "Concurrency notes", "Page 1, Process states"], ["con-2", "Concurrency notes", "Page 4, Races"], ["con-3", "Concurrency notes", "Page 7, Semaphores"],
  ["alg-1", "Methods notes", "Page 1, Binary search"], ["alg-2", "Methods notes", "Page 6, Gradient descent"],
].map(([chunkId, docTitle, locator]) => ({ chunkId: chunkId!, docTitle: docTitle!, locator: locator! }));

const quotes: Record<string, string> = {
  "mem-1": "The page table maps each virtual page number to a physical frame number. The offset within the page is copied unchanged.",
  "mem-2": "The TLB is a small cache of recent translations. A hit avoids the extra memory access for the page table.",
  "mem-3": "First fit takes the first free block that is large enough. Best fit takes the smallest free block that is large enough.",
  "mem-4": "Each call pushes a new frame holding its own arguments and local variables. Returning pops that frame.",
  "con-1": "A process that waits for I/O is blocked. When the I/O completes it becomes ready, not running.",
  "con-2": "An increment is a load, an add and a store. If another thread runs between the load and the store, an update can be lost.",
  "con-3": "sem_wait blocks while the value is zero. sem_post adds one and wakes a waiting thread, if there is one.",
  "alg-1": "Each comparison with the middle element discards half of the remaining range, so n elements need about log2 n steps.",
  "alg-2": "Move against the gradient: w becomes w minus the learning rate times the gradient. Too large a rate overshoots the minimum.",
};
const ev = (chunkId: string) => [{ chunkId, quote: quotes[chunkId]! }];
const fact = (chunkId: string, text: string) => ({ text, origin: "source" as const, evidence: ev(chunkId) });
const own = (text: string) => ({ text, origin: "generated" as const, evidence: [] });

const units = [{ id: "memory", title: "Memory", order: 0 }, { id: "concurrency", title: "Concurrency", order: 1 }, { id: "methods", title: "Search and learning", order: 2 }];
const concept = (id: string, unitId: string, title: string, summary: string, chunk: string, prerequisites: string[] = [], difficulty = 1) => ({ id, unitId, objectiveIds: [`o-${id}`], title, summary, prerequisites, evidence: ev(chunk), difficulty });
const concepts = [
  concept("paging", "memory", "Paging and address translation", "How a virtual address becomes a physical one, one page at a time.", "mem-1"),
  concept("tlb", "memory", "The TLB", "A small cache that makes most translations nearly free.", "mem-2", ["paging"], 2),
  concept("free-lists", "memory", "Free lists and fit policies", "How malloc picks a block, and what fragmentation costs.", "mem-3"),
  concept("call-stack", "memory", "Stack frames", "Why every call gets its own copy of its local variables.", "mem-4"),
  concept("process-states", "concurrency", "Process states", "Ready, running and blocked, and what moves a process between them.", "con-1"),
  concept("races", "concurrency", "Race conditions", "How two correct-looking increments can lose an update.", "con-2", ["process-states"], 2),
  concept("semaphores", "concurrency", "Semaphores", "A counter that can put threads to sleep and wake them.", "con-3", ["races", "process-states"], 3),
  concept("binary-search", "methods", "Binary search", "Halving a sorted range until one candidate is left.", "alg-1"),
  concept("gradient-descent", "methods", "Gradient descent", "Walking downhill on a loss curve, one step at a time.", "alg-2", [], 2),
];

const drafts: DraftIn[] = [
  {
    id: "paging-core", conceptId: "paging", role: "core", format: "explainer", title: "Where a pointer really points",
    scenes: [
      { kind: "hook", alt: "Title card: your pointer is not a real address.", headline: "Your pointer is not a real address", sub: "The hardware rewrites every single one before it touches memory.", beats: [{ say: "Print a pointer and you see a number. It is not the place in memory where your data sits." }, { say: "Something translates it, on every load and every store. That something is the page table." }] },
      {
        kind: "graph", alt: "A virtual address goes from the CPU to the page table. A valid page leads to physical memory. An invalid page leads to the operating system, which loads the page and retries.", title: "One address, one detour",
        nodes: [
          { id: "cpu", label: "CPU", sub: "virtual address", shape: "round", tone: "a", col: 1, row: 0 },
          { id: "table", label: "Page table", sub: "one entry per page", col: 1, row: 1 },
          { id: "valid", label: "Valid?", shape: "diamond", tone: "b", col: 1, row: 2 },
          { id: "ram", label: "Physical memory", shape: "cylinder", tone: "c", col: 0, row: 3 },
          { id: "os", label: "OS fault handler", sub: "loads the page", tone: "neutral", col: 2, row: 3 },
        ],
        edges: [{ id: "e1", from: "cpu", to: "table", label: "page number" }, { id: "e2", from: "table", to: "valid" }, { id: "e3", from: "valid", to: "ram", label: "yes" }, { id: "e4", from: "valid", to: "os", label: "no" }, { id: "e5", from: "os", to: "table", label: "retry", dashed: true }],
        beats: [
          { say: "The CPU issues a virtual address, and the page number inside it picks one entry in the page table.", show: ["cpu", "table", "e1"], flow: ["e1"] },
          { say: "If that entry is valid, it names a physical frame and the access goes straight to memory.", show: ["valid", "ram", "e2", "e3"], flow: ["e2", "e3"], highlight: ["ram"] },
          { say: "If not, the CPU traps to the operating system, which loads the page, fixes the entry and tries again.", show: ["os", "e4", "e5"], flow: ["e4", "e5"], highlight: ["os"] },
        ],
      },
      {
        kind: "grid", alt: "A page table with a valid bit and a frame number for pages zero to four. Page three starts invalid and is filled in with frame seven after a fault.", title: "The table is just rows",
        columns: ["Valid", "Frame"], rows: [{ header: "Page 0", cells: ["1", "3"] }, { header: "Page 1", cells: ["1", "0"] }, { header: "Page 2", cells: ["1", "5"] }, { header: "Page 3", cells: ["0", "none"] }, { header: "Page 4", cells: ["1", "2"] }],
        beats: [
          { say: "One row per virtual page. The valid bit says whether the frame number can be trusted." },
          { say: "Page two is valid and lives in frame five. Neighbouring pages can land anywhere.", highlight: [{ row: 2 }] },
          { say: "Page three is not in memory. Touch it and you get a page fault.", highlight: [{ row: 3, col: 0 }] },
          { say: "The handler reads the page into frame seven, then sets the valid bit. Your program never notices, apart from the wait.", set: [{ row: 3, col: 0, value: "1" }, { row: 3, col: 1, value: "7" }] },
        ],
      },
      {
        kind: "equation", alt: "Worked example. With 256 byte pages, address hex 2A4 is page 2, offset hex A4. Page 2 is in frame 5, so the physical address is hex 5A4.", title: "Translate 0x2A4 by hand",
        beats: [
          { say: "With pages of 256 bytes, the low eight bits are the offset and the rest is the page number.", latex: "\\text{page size} = 2^{8} = 256", note: "8 offset bits" },
          { say: "Divide by the page size to get the page. That is page two.", latex: "\\left\\lfloor \\frac{\\text{0x2A4}}{2^{8}} \\right\\rfloor = 2", note: "page number" },
          { say: "What is left over is the offset, and it is never translated.", latex: "\\text{0x2A4} \\bmod 2^{8} = \\text{0xA4}", note: "offset, copied as it is" },
          { say: "Page two is in frame five, so the bytes are at 5A4 in hex.", latex: "5 \\cdot 2^{8} + \\text{0xA4} = \\text{0x5A4}", note: "physical address" },
        ],
      },
      { kind: "recap", alt: "Recap: the page number is looked up, the offset is copied, an invalid entry means a page fault.", points: ["The page number is looked up", "The offset is copied unchanged", "An invalid entry is a page fault, not a crash"], beats: [{ say: "So: look up the page number, and copy the offset.", pointsShown: 2 }, { say: "And a page fault is routine. It is how pages get loaded in the first place.", pointsShown: 3 }] },
    ],
    claims: [fact("mem-1", "The page table maps virtual page numbers to frame numbers."), fact("mem-1", "The offset is copied unchanged."), own("The worked example uses 256 byte pages. Real systems usually use 4096 bytes or more.")],
    deeper: { paragraphs: ["A 48 bit address space with 4 KiB pages has 2^36 pages. A flat table with 8 byte entries would need 512 GiB for each process, so real tables are trees. Only the branches that are in use exist.", "Entries also carry permission bits. A write to a read-only page faults too, which is how copy-on-write works: both processes share a frame until one of them writes."], evidence: ev("mem-1") },
    sim: { engine: "address-translation", prompt: "Flip the bits of a virtual address and watch where it lands.", pageBits: 6, pageTable: [{ vpn: 0, pfn: 3, valid: true }, { vpn: 1, pfn: 0, valid: true }, { vpn: 2, pfn: 5, valid: true }, { vpn: 3, pfn: 0, valid: false }, { vpn: 4, pfn: 2, valid: true }] },
  },
  {
    id: "tlb-core", conceptId: "tlb", role: "core", format: "explainer", title: "The cache that saves paging",
    scenes: [
      { kind: "hook", alt: "Title card: paging should double the cost of memory.", headline: "Paging should make memory twice as slow", sub: "Every load needs the table first, and the table is in memory too.", beats: [{ say: "One load, two trips to memory: first the page table, then the data. That should hurt." }] },
      {
        kind: "chart", alt: "Bar chart of average access time. 201 nanoseconds with no hits, 151 at a 50 percent hit rate, 111 at 90 percent and 102 at 99 percent.", title: "Hits make the detour vanish", chart: "bar",
        x: { label: "TLB hit rate", min: -0.6, max: 3.6, ticks: [{ at: 0, label: "0%" }, { at: 1, label: "50%" }, { at: 2, label: "90%" }, { at: 3, label: "99%" }] },
        y: { label: "Average access, ns", min: 0, max: 220, ticks: [{ at: 0, label: "0" }, { at: 100, label: "100" }, { at: 200, label: "200" }] },
        series: [{ id: "avg", label: "Average time", tone: "a", points: [[0, 201], [1, 151], [2, 111], [3, 102]] }],
        beats: [
          { say: "Say memory takes 100 nanoseconds and a TLB check takes one. With no hits, a load costs 201.", show: ["avg"], marker: { x: 0, y: 201, label: "two trips" } },
          { say: "At a 99 percent hit rate the average is 102. The table walk has almost disappeared.", marker: { x: 3, y: 102, label: "102 ns" } },
        ],
      },
      {
        kind: "compare", alt: "Comparison of a TLB hit and a TLB miss by memory trips, time and who does the work.", title: "Hit or miss", left: "TLB hit", right: "TLB miss",
        rows: [{ aspect: "Memory trips", left: "One: just the data", right: "Two: table entry, then data" }, { aspect: "Cost here", left: "101 ns", right: "201 ns" }, { aspect: "Afterwards", left: "Nothing changes", right: "The translation is cached for next time" }],
        beats: [{ say: "A hit goes straight to the data. A miss pays for the table entry first.", rowsShown: 2 }, { say: "But a miss also teaches the TLB, so the next access to that page is quick.", rowsShown: 3 }],
      },
      { kind: "recap", alt: "Recap: the TLB caches translations, hits skip the table, and locality keeps the hit rate high.", points: ["The TLB caches translations", "A hit skips the page table", "Locality keeps the hit rate high"], beats: [{ say: "A small cache of translations, saved by the fact that programs keep touching the same few pages.", pointsShown: 3 }] },
    ],
    claims: [fact("mem-2", "A TLB hit avoids the extra memory access."), own("The 100 ns and 1 ns costs are round numbers chosen for the example.")],
    deeper: { paragraphs: ["The average is 1 + 100 + (1 - h) * 100 nanoseconds, where h is the hit rate: the TLB check, the data, and a table access only on a miss.", "With a four level page table a miss costs up to four extra accesses, which is why hit rates matter even more in practice."], evidence: ev("mem-2") },
  },
  {
    id: "free-lists-core", conceptId: "free-lists", role: "core", format: "comparison", title: "malloc goes shopping",
    scenes: [
      { kind: "hook", alt: "Title card: malloc has to pick a hole.", headline: "malloc has to pick a hole", sub: "You ask for 24 bytes. It has 16, 48 and 32 free.", beats: [{ say: "You ask for 24 bytes. The allocator has a list of holes and has to choose one." }] },
      {
        kind: "containers", alt: "A free list with blocks of 16, 48 and 32 bytes. First fit takes the 48 byte block. Best fit takes the 32 byte block.", title: "Two ways to choose",
        containers: [{ id: "free", label: "Free list", layout: "queue" }, { id: "used", label: "In use", layout: "set" }],
        items: [{ id: "b16", label: "16 bytes", tone: "a" }, { id: "b48", label: "48 bytes", tone: "a" }, { id: "b32", label: "32 bytes", tone: "a" }, { id: "x64", label: "64 bytes", tone: "neutral" }],
        beats: [
          { say: "Three holes, in list order. The request is for 24 bytes.", place: { free: ["b16", "b48", "b32"], used: ["x64"] }, vars: { request: "24", policy: "none" } },
          { say: "First fit walks the list. Sixteen is too small, 48 is big enough, so it stops there.", place: { free: ["b16", "b32"], used: ["x64", "b48"] }, highlight: ["b48"], vars: { policy: "first fit", spare: "24" } },
          { say: "Best fit reads the whole list and takes 32, the tightest hole that works. Only eight bytes are spare.", place: { free: ["b16", "b48"], used: ["x64", "b32"] }, highlight: ["b32"], vars: { policy: "best fit", spare: "8" } },
        ],
      },
      {
        kind: "array", alt: "A heap drawn to scale with blocks of 6, 2, 4, 2 and 8 words. The free block of 6 splits into 4 in use and 2 free. Later the used block of 2 is freed and joins the free space on both sides into 8.", title: "Split on malloc, join on free",
        items: [{ id: "f6", label: "6/0", size: 6 }, { id: "u2", label: "2/1", size: 2 }, { id: "f4", label: "4/0", size: 4 }, { id: "v2", label: "2/1", size: 2 }, { id: "f8", label: "8/0", size: 8 }, { id: "n4", label: "4/1", size: 4 }, { id: "r2", label: "2/0", size: 2 }, { id: "m8", label: "8/0", size: 8 }],
        beats: [
          { say: "Each box is a block: its size in words, then one if it is in use. We need four words.", order: ["f6", "u2", "f4", "v2", "f8"], pointers: { p: 0 } },
          { say: "The first block has six. Keep four, and the other two stay free.", order: ["n4", "r2", "u2", "f4", "v2", "f8"], pointers: { p: 0, rest: 1 }, highlight: ["n4", "r2"] },
          { say: "Now free the next block. It has free space on both sides, so all three join into eight.", order: ["n4", "m8", "v2", "f8"], pointers: { p: 1 }, highlight: ["m8"] },
        ],
      },
      {
        kind: "code", alt: "C code for a first fit search through a linked free list. It returns the first block that is large enough.", title: "First fit is one loop", language: "c",
        lines: ["block *first_fit(size_t need) {", "  block *b = free_list;", "  while (b != NULL) {", "    if (b->size >= need)", "      return b;", "    b = b->next;", "  }", "  return NULL;  // ask the OS for more", "}"],
        beats: [
          { say: "Start at the head of the list.", highlight: [2], vars: { need: "24", "b->size": "16" } },
          { say: "Sixteen is less than 24, so move on to the next block.", highlight: [4, 6], vars: { "b->size": "48" } },
          { say: "Forty-eight is enough. Return it and stop looking.", highlight: [4, 5] },
          { say: "If the loop runs out, no hole fits, even if the free bytes add up to plenty.", highlight: [8], vars: { "b->size": "none" } },
        ],
      },
      { kind: "recap", alt: "Recap: first fit is quick, best fit wastes less per request, and both can fragment the heap.", points: ["First fit stops early", "Best fit leaves the smallest leftover", "Both can still fragment the heap"], beats: [{ say: "First fit is quick and best fit is thrifty. Neither one saves you from fragmentation.", pointsShown: 3 }] },
    ],
    claims: [fact("mem-3", "First fit takes the first block that is large enough."), fact("mem-3", "Best fit takes the smallest block that is large enough."), own("The block sizes are invented for the example.")],
    deeper: { paragraphs: ["Real allocators split the block they choose and put the remainder back on the list. Best fit tends to leave slivers that are too small to use again.", "When a block is freed, merging it with free neighbours is called coalescing. Without it, a heap can fill with small holes that never grow back."], evidence: ev("mem-3") },
    sim: { engine: "free-list", prompt: "Allocate and free blocks until a request fails with plenty of bytes still free.", heapSize: 128, policy: "first-fit" },
  },
  {
    id: "call-stack-core", conceptId: "call-stack", role: "core", format: "code-trace", title: "Every call gets its own room",
    scenes: [
      { kind: "hook", alt: "Title card: one variable name, three different variables.", headline: "One name, three variables", sub: "How does fact(3) not trip over its own n?", beats: [{ say: "Recursion uses the same variable name at every level. Somehow the values never collide." }] },
      {
        kind: "containers", alt: "A call stack. main calls fact of 3, which calls fact of 2, which calls fact of 1. Then the frames pop in reverse order with results 1, 2 and 6.", title: "Push, push, push, pop",
        containers: [{ id: "stack", label: "Call stack", layout: "stack", capacity: 5 }, { id: "done", label: "Returned", layout: "set" }],
        items: [{ id: "main", label: "main" }, { id: "f3", label: "fact n=3", tone: "a" }, { id: "f2", label: "fact n=2", tone: "b" }, { id: "f1", label: "fact n=1", tone: "c" }],
        beats: [
          { say: "Main calls fact of three. A new frame goes on top, with its own n.", place: { stack: ["main", "f3"] }, highlight: ["f3"], vars: { result: "?" } },
          { say: "It needs fact of two, which needs fact of one. Each call gets a frame of its own.", place: { stack: ["main", "f3", "f2", "f1"] }, highlight: ["f1"] },
          { say: "Fact of one returns one. Its frame is popped, and n equals two is back on top, untouched.", place: { stack: ["main", "f3", "f2"], done: ["f1"] }, highlight: ["f2"], vars: { result: "1" } },
          { say: "Then two, then six. Last in, first out, all the way back to main.", place: { stack: ["main"], done: ["f1", "f2", "f3"] }, vars: { result: "6" } },
        ],
      },
      {
        kind: "code", alt: "Recursive factorial in C with a trace of n and the printed result 6.", title: "The same story in code", language: "c",
        lines: ["int fact(int n) {", "  if (n == 1) return 1;", "  return n * fact(n - 1);", "}", "", "int main(void) {", "  printf(\"%d\\n\", fact(3));", "}"],
        beats: [
          { say: "Main asks for fact of three, and has to wait for the answer.", highlight: [7], vars: { n: "3" } },
          { say: "Each level is stuck on this multiply until the deeper call returns.", highlight: [3], vars: { n: "2", waiting: "2 calls" } },
          { say: "The base case returns, the multiplies finish, and out comes six.", highlight: [2, 7], vars: { n: "1", waiting: "0 calls" }, output: "6" },
        ],
      },
      { kind: "recap", alt: "Recap: a call pushes a frame, a return pops it, and locals live in the frame.", points: ["A call pushes a frame", "Locals live in that frame", "A return pops it, and the locals are gone"], beats: [{ say: "Locals live exactly as long as their frame. That is why returning a pointer to one is a bad idea.", pointsShown: 3 }] },
    ],
    claims: [fact("mem-4", "Each call pushes a frame with its own locals."), own("The factorial program is our own example.")],
    deeper: { paragraphs: ["Popping a frame does not erase it. The stack pointer moves and the old bytes stay until something overwrites them, which is why a dangling pointer to a local sometimes seems to work."], evidence: ev("mem-4") },
  },
  {
    id: "process-states-core", conceptId: "process-states", role: "core", format: "timeline", title: "Mostly, processes wait",
    scenes: [
      { kind: "hook", alt: "Title card: your program is mostly not running.", headline: "Your program is mostly not running", sub: "It is ready, or it is waiting. Those are different.", beats: [{ say: "At any moment, most processes are not on a CPU. The interesting question is why not." }] },
      {
        kind: "graph", alt: "State diagram. New goes to ready. Ready goes to running when dispatched. Running goes back to ready on a timer, to blocked on I/O, or to done on exit. Blocked goes to ready when the I/O completes.", title: "Three states that matter",
        nodes: [{ id: "new", label: "New", shape: "circle", col: 0, row: 0 }, { id: "ready", label: "Ready", sub: "could run", shape: "round", tone: "b", col: 0, row: 1 }, { id: "running", label: "Running", sub: "on a CPU", shape: "round", tone: "c", col: 2, row: 1 }, { id: "blocked", label: "Blocked", sub: "waiting for I/O", shape: "round", tone: "a", col: 1, row: 2 }, { id: "done", label: "Done", shape: "circle", col: 2, row: 0 }],
        edges: [{ id: "admit", from: "new", to: "ready", label: "admit" }, { id: "run", from: "ready", to: "running", label: "dispatch" }, { id: "timer", from: "running", to: "ready", label: "timer" }, { id: "io", from: "running", to: "blocked", label: "read()" }, { id: "wake", from: "blocked", to: "ready", label: "I/O done" }, { id: "exit", from: "running", to: "done", label: "exit" }],
        beats: [
          { say: "Ready means it could run if a CPU were free. The scheduler dispatches it, and then it is running.", show: ["new", "ready", "running", "admit", "run"], flow: ["admit", "run"] },
          { say: "A timer interrupt sends it back to ready. It did nothing wrong, its turn is just over.", show: ["timer"], flow: ["timer"], highlight: ["ready"] },
          { say: "If it asks for I/O it blocks. When the data arrives it goes to ready, not to running.", show: ["blocked", "io", "wake"], flow: ["io", "wake"], highlight: ["blocked"] },
          { say: "There is no arrow from blocked to running. Everyone goes through the ready queue.", show: ["done", "exit"], highlight: ["ready"] },
        ],
      },
      {
        kind: "timeline", alt: "Timeline of processes A and B and a disk. A runs, starts a disk read and blocks. B runs while the disk works. When the disk finishes, A waits in ready until B's time slice ends.", title: "One CPU, two processes",
        tracks: [{ id: "a", label: "Process A" }, { id: "b", label: "Process B" }, { id: "disk", label: "Disk" }],
        spans: [{ id: "a1", track: "a", start: 0, end: 25, label: "running", tone: "c" }, { id: "b0", track: "b", start: 0, end: 25, label: "ready", tone: "b" }, { id: "a2", track: "a", start: 25, end: 60, label: "blocked", tone: "a" }, { id: "d1", track: "disk", start: 25, end: 60, label: "reading", tone: "neutral" }, { id: "b1", track: "b", start: 25, end: 80, label: "running", tone: "c" }, { id: "a3", track: "a", start: 60, end: 80, label: "ready", tone: "b" }, { id: "a4", track: "a", start: 80, end: 100, label: "running", tone: "c" }, { id: "b2", track: "b", start: 80, end: 100, label: "ready", tone: "b" }],
        arrows: [{ id: "req", fromTrack: "a", toTrack: "disk", at: 25, label: "read()" }, { id: "irq", fromTrack: "disk", toTrack: "a", at: 60, label: "data ready" }],
        beats: [
          { say: "A runs while B sits in the ready queue. Then A asks the disk for data.", until: 27 },
          { say: "A is blocked, so B gets the CPU. The disk and B work at the same time.", until: 58, highlight: ["b1"] },
          { say: "The data arrives, but B still has the CPU. A is ready, and still not running.", until: 78, highlight: ["a3"] },
          { say: "B's slice ends and A finally runs again.", until: 100, highlight: ["a4"] },
        ],
      },
      { kind: "recap", alt: "Recap: ready means waiting for a CPU, blocked means waiting for an event, and waking goes to ready.", points: ["Ready: waiting for a CPU", "Blocked: waiting for an event", "Waking up leads to ready, never straight to running"], beats: [{ say: "Ready waits for a CPU. Blocked waits for the world.", pointsShown: 2 }, { say: "And waking up only puts you back in line.", pointsShown: 3 }] },
    ],
    claims: [fact("con-1", "When I/O completes, a blocked process becomes ready, not running.")],
    deeper: { paragraphs: ["Some schedulers do preempt the running process as soon as a higher priority one wakes. Even then the woken process passes through ready first. It simply does not stay there long."], evidence: ev("con-1") },
  },
  {
    id: "races-core", conceptId: "races", role: "core", format: "misconception", title: "One plus one is one",
    scenes: [
      { kind: "hook", alt: "Title card: two threads add one, and the counter goes up by one.", headline: "Two threads add one. The total goes up by one.", sub: "No crash, no warning, just a wrong number.", beats: [{ say: "Two threads each add one to a counter. Sometimes it only goes up by one, and nothing complains." }] },
      {
        kind: "code", alt: "The statement counter plus plus next to the three machine steps it becomes: load, add, store.", title: "counter++ is three steps", language: "asm",
        lines: ["; counter++;", "load   r1, counter", "add    r1, r1, 1", "store  counter, r1"],
        beats: [{ say: "It looks like one step in C. The machine does three.", highlight: [1] }, { say: "Load the value into a register, add one there, then store it back.", highlight: [2, 3, 4] }],
      },
      {
        kind: "timeline", alt: "Interleaving of two threads. Both load 5. Thread 1 stores 6, then thread 2 also stores 6, so one increment is lost.", title: "The unlucky order",
        tracks: [{ id: "t1", label: "Thread 1" }, { id: "t2", label: "Thread 2" }],
        spans: [{ id: "l1", track: "t1", start: 0, end: 16, label: "load 5", tone: "a" }, { id: "l2", track: "t2", start: 18, end: 34, label: "load 5", tone: "a" }, { id: "p1", track: "t1", start: 36, end: 50, label: "add, r1 = 6", tone: "neutral" }, { id: "s1", track: "t1", start: 50, end: 64, label: "store 6", tone: "c" }, { id: "p2", track: "t2", start: 66, end: 82, label: "add, r1 = 6", tone: "neutral" }, { id: "s2", track: "t2", start: 82, end: 100, label: "store 6 again", tone: "b" }],
        beats: [
          { say: "Thread one loads five. Before it can store, thread two loads five as well.", until: 35, highlight: ["l2"] },
          { say: "Thread one adds and stores six. So far so good.", until: 65 },
          { say: "Thread two is still holding the old five. It also stores six, on top of the first one.", until: 100, highlight: ["s2"] },
        ],
      },
      { kind: "recap", alt: "Recap: an increment is three steps, a switch in between can lose one, and a lock keeps the steps together.", points: ["counter++ is load, add, store", "A switch in between loses an update", "A lock keeps the three steps together"], beats: [{ say: "The fix is not to run faster. It is to make sure nobody else gets in between the load and the store.", pointsShown: 3 }] },
    ],
    claims: [fact("con-2", "An increment is a load, an add and a store."), fact("con-2", "An interleaving between the load and the store can lose an update."), own("The starting value of 5 is our own example.")],
    deeper: { paragraphs: ["The same bug can happen with one CPU, because a timer interrupt can land between the load and the store. More cores just make it easier to hit.", "An atomic fetch-and-add makes the three steps indivisible in hardware. A mutex does the same job for longer critical sections."], evidence: ev("con-2") },
    sim: { engine: "lock-interleaving", prompt: "Step the threads by hand and make them lose an update.", threads: 2, increments: 1 },
  },
  {
    id: "semaphores-core", conceptId: "semaphores", role: "core", format: "walkthrough", title: "A counter with a waiting room",
    scenes: [
      { kind: "hook", alt: "Title card: a counter that can put you to sleep.", headline: "A number that can put threads to sleep", sub: "And wake them up again. That is the whole trick.", beats: [{ say: "A semaphore is an integer with manners. When it hits zero, you wait." }] },
      {
        kind: "containers", alt: "Three threads use a semaphore with value 2. Two enter the pool. The third waits until one posts.", title: "Two connections, three threads",
        containers: [{ id: "ready", label: "Ready", layout: "queue" }, { id: "wait", label: "Waiting on sem", layout: "queue" }, { id: "pool", label: "Using a connection", layout: "set", capacity: 2 }],
        items: [{ id: "a", label: "Thread A", tone: "a" }, { id: "b", label: "Thread B", tone: "b" }, { id: "c", label: "Thread C", tone: "c" }],
        beats: [
          { say: "Two database connections, so the semaphore starts at two.", place: { ready: ["a", "b", "c"] }, vars: { sem: "2" } },
          { say: "A and B call wait. Each takes one, and the value drops to zero.", place: { ready: ["c"], pool: ["a", "b"] }, highlight: ["a", "b"], vars: { sem: "0" } },
          { say: "C calls wait and finds zero. It sleeps. It does not spin and burn CPU time.", place: { wait: ["c"], pool: ["a", "b"] }, highlight: ["c"] },
          { say: "A calls post, and that wakes C, which takes the free connection.", place: { ready: ["a"], pool: ["c", "b"] }, highlight: ["c"], vars: { sem: "0" } },
        ],
      },
      {
        kind: "code", alt: "C code: sem_wait before using a connection and sem_post after.", title: "Wait, use, post", language: "c",
        lines: ["sem_t pool;", "sem_init(&pool, 0, 2);", "", "void *worker(void *arg) {", "  sem_wait(&pool);", "  use_connection();", "  sem_post(&pool);", "  return NULL;", "}"],
        beats: [{ say: "The starting value is the number of things there are to share.", highlight: [2], vars: { pool: "2" } }, { say: "Wait takes one or sleeps. Post gives it back and wakes a sleeper.", highlight: [5, 7], vars: { pool: "1" } }],
      },
      { kind: "recap", alt: "Recap: the value counts free resources, wait takes one or sleeps, post returns one and wakes a waiter.", points: ["The value counts what is free", "Wait takes one, or sleeps", "Post gives one back and wakes a waiter"], beats: [{ say: "Count, sleep, wake. Start it at one and you have something very like a lock.", pointsShown: 3 }] },
    ],
    claims: [fact("con-3", "sem_wait blocks while the value is zero."), own("The connection pool is our own example.")],
    deeper: { paragraphs: ["A semaphore started at one behaves like a mutex, with one difference: any thread may post, not only the one that waited. That makes semaphores good for signalling and mutexes good for ownership."], evidence: ev("con-3") },
  },
  {
    id: "binary-search-core", conceptId: "binary-search", role: "core", format: "walkthrough", title: "Throw half away, repeat",
    scenes: [
      { kind: "hook", alt: "Title card: find one item in a million with twenty looks.", headline: "One in a million, in 20 looks", sub: "It only works if somebody sorted first.", beats: [{ say: "A million sorted values, and you can find any one of them in about twenty looks." }] },
      {
        kind: "array", alt: "Binary search for 27 in 3 8 12 19 27 31 44 52. The middle is 19, then 31, then 27.", title: "Looking for 27",
        items: [["i0", "3"], ["i1", "8"], ["i2", "12"], ["i3", "19"], ["i4", "27"], ["i5", "31"], ["i6", "44"], ["i7", "52"]].map(([id, label]) => ({ id: id!, label: label! })),
        beats: [
          { say: "Eight sorted values. Low and high mark the part that could still hold 27.", order: ["i0", "i1", "i2", "i3", "i4", "i5", "i6", "i7"], pointers: { lo: 0, hi: 7 } },
          { say: "Look at the middle: 19. Too small, so everything to its left is too small as well.", order: ["i0", "i1", "i2", "i3", "i4", "i5", "i6", "i7"], pointers: { lo: 0, mid: 3, hi: 7 }, highlight: ["i3"] },
          { say: "Low jumps past it. The new middle is 31, which is too big.", order: ["i0", "i1", "i2", "i3", "i4", "i5", "i6", "i7"], pointers: { lo: 4, mid: 5, hi: 7 }, highlight: ["i5"], dim: ["i0", "i1", "i2", "i3"] },
          { say: "One candidate is left, and it is 27. Three looks instead of five.", order: ["i0", "i1", "i2", "i3", "i4", "i5", "i6", "i7"], pointers: { lo: 4, mid: 4, hi: 4 }, highlight: ["i4"], dim: ["i0", "i1", "i2", "i3", "i5", "i6", "i7"] },
        ],
      },
      {
        kind: "chart", alt: "Line chart of worst-case looks against list size up to 64. Linear search rises to 64. Binary search reaches 7.", title: "Why halving wins", chart: "line",
        x: { label: "Items in the list", min: 0, max: 64, ticks: [{ at: 0, label: "0" }, { at: 16, label: "16" }, { at: 32, label: "32" }, { at: 64, label: "64" }] },
        y: { label: "Looks in the worst case", min: 0, max: 64, ticks: [{ at: 0, label: "0" }, { at: 32, label: "32" }, { at: 64, label: "64" }] },
        series: [{ id: "linear", label: "One by one", tone: "b", points: [[1, 1], [64, 64]] }, { id: "binary", label: "Binary search", tone: "a", points: [[1, 1], [2, 2], [4, 3], [8, 4], [16, 5], [32, 6], [64, 7]] }],
        beats: [
          { say: "Checking one by one, 64 items can take 64 looks.", show: ["linear"], marker: { x: 64, y: 64, label: "64 looks" } },
          { say: "Binary search takes at most seven. Double the list and it takes one more.", show: ["binary"], highlight: ["binary"], marker: { x: 64, y: 7, label: "7 looks" } },
        ],
      },
      { kind: "recap", alt: "Recap: the list must be sorted, each look halves the range, and doubling the list costs one more look.", points: ["Sorted input, or no deal", "Each look halves the range", "Twice the list, one more look"], beats: [{ say: "Sorted input is the entry fee. After that, halving does the work.", pointsShown: 3 }] },
    ],
    claims: [fact("alg-1", "Each comparison discards half of the remaining range."), own("The eight values are our own example.")],
    deeper: { paragraphs: ["In C, (lo + hi) / 2 can overflow when both are large. Writing lo + (hi - lo) / 2 gives the same middle without the overflow.", "The worst case for n items is floor(log2 n) + 1 looks: 7 for 64 items and 20 for a million."], evidence: ev("alg-1") },
    sim: { engine: "binary-search", prompt: "You are the algorithm. Pick the element binary search would check next.", values: [4, 9, 13, 21, 28, 33, 40, 57, 62, 75] },
  },
  {
    id: "gradient-descent-core", conceptId: "gradient-descent", role: "core", format: "explainer", title: "Walking downhill blind",
    scenes: [
      { kind: "hook", alt: "Title card: find the bottom of a valley without seeing it.", headline: "Find the bottom without seeing the valley", sub: "All you get is the slope under your feet.", beats: [{ say: "You cannot see the valley. You can only feel which way the ground tilts. That is enough." }] },
      {
        kind: "chart", alt: "The curve w squared. A marker starts at w equals 3 and steps down to 1.8, 1.08 and close to zero.", title: "Follow the slope down", chart: "line",
        x: { label: "Weight w", min: -3.5, max: 3.5, ticks: [{ at: -3, label: "-3" }, { at: 0, label: "0" }, { at: 3, label: "3" }] },
        y: { label: "Loss, w squared", min: 0, max: 12, ticks: [{ at: 0, label: "0" }, { at: 5, label: "5" }, { at: 10, label: "10" }] },
        series: [{ id: "loss", label: "Loss", tone: "a", points: Array.from({ length: 41 }, (_, i): [number, number] => { const x = Math.round((-3.4 + i * 0.17) * 100) / 100; return [x, Math.round(x * x * 1000) / 1000]; }) }],
        beats: [
          { say: "Start at w equals three. The loss is nine, and the ground slopes up to the right.", show: ["loss"], marker: { x: 3, y: 9, label: "start: w = 3" } },
          { say: "Step the other way. The slope is steep, so the step is big.", marker: { x: 1.8, y: 3.24, label: "w = 1.8" } },
          { say: "Nearer the bottom the slope flattens, and the steps shrink on their own.", marker: { x: 1.08, y: 1.17, label: "w = 1.08" } },
        ],
      },
      {
        kind: "equation", alt: "The update rule. New w is w minus eta times the gradient 2w. With eta 0.2 and w 3 the new w is 1.8.", title: "The step, in symbols",
        beats: [
          { say: "The gradient of w squared is two w.", latex: "f(w) = w^2 \\quad\\Rightarrow\\quad f'(w) = 2w", note: "slope at w" },
          { say: "Subtract the gradient, scaled by a learning rate called eta.", latex: "w \\leftarrow w - \\eta \\, f'(w)", note: "minus means downhill" },
          { say: "With a rate of 0.2, three becomes 1.8.", latex: "3 - 0.2 \\cdot 6 = 1.8", note: "one step" },
        ],
      },
      {
        kind: "graph", alt: "Training loop: predict, measure the loss, compute the gradient, update the weights, and repeat until the loss stops falling.", title: "Now do it a million times",
        nodes: [{ id: "predict", label: "Predict", tone: "a", col: 0, row: 0 }, { id: "loss", label: "Measure loss", tone: "b", col: 2, row: 0 }, { id: "grad", label: "Get gradient", tone: "neutral", col: 2, row: 1 }, { id: "update", label: "Update weights", tone: "c", col: 0, row: 1 }, { id: "stop", label: "Stop", sub: "loss is flat", shape: "round", col: 1, row: 2 }],
        edges: [{ id: "g1", from: "predict", to: "loss" }, { id: "g2", from: "loss", to: "grad" }, { id: "g3", from: "grad", to: "update" }, { id: "g4", from: "update", to: "predict", label: "repeat" }, { id: "g5", from: "grad", to: "stop", dashed: true }],
        beats: [{ say: "Predict, measure, get the gradient, update. Then go around again.", show: ["predict", "loss", "grad", "update", "g1", "g2", "g3", "g4"], flow: ["g1", "g2", "g3", "g4"] }, { say: "Stop when the loss stops falling, or when the budget does.", show: ["stop", "g5"], highlight: ["stop"] }],
      },
      { kind: "recap", alt: "Recap: the gradient points uphill so step the other way, and the learning rate sets the step size.", points: ["The gradient points uphill, so go the other way", "The learning rate sets the step size", "Too big a rate jumps over the bottom"], beats: [{ say: "Go against the gradient, and pick a step you can live with.", pointsShown: 3 }] },
    ],
    claims: [fact("alg-2", "Subtract the learning rate times the gradient."), fact("alg-2", "Too large a rate overshoots the minimum."), own("The curve w squared and the rate 0.2 are our own example.")],
    deeper: { paragraphs: ["For f(w) = w^2 each step multiplies w by (1 - 2 * rate). Below 0.5 it shrinks smoothly, between 0.5 and 1 it jumps from side to side while shrinking, and above 1 it blows up.", "Real losses have many dimensions and many valleys, but the update rule is the same one, applied to every weight at once."], evidence: ev("alg-2") },
    sim: { engine: "gradient-descent", prompt: "Choose a learning rate and step toward the minimum. Then try to break it.", start: 3, rate: 0.2 },
  },
  {
    id: "races-again", conceptId: "races", role: "remedial", format: "code-trace", title: "Follow the registers",
    scenes: [
      { kind: "hook", alt: "Title card: watch the registers, not the variable.", headline: "Watch the registers, not the counter", sub: "The stale copy is where the bug hides.", beats: [{ say: "Let us try that again, but this time keep an eye on what each thread is holding." }] },
      {
        kind: "grid", alt: "Trace table with columns thread 1 register, thread 2 register and counter. Both registers hold 5, both become 6, and the counter ends at 6.", title: "Who holds what",
        columns: ["T1 register", "T2 register", "counter"], rows: [{ header: "Start", cells: ["", "", "5"] }, { header: "T1 load", cells: ["5", "", "5"] }, { header: "T2 load", cells: ["", "", ""] }, { header: "T1 store", cells: ["", "", ""] }, { header: "T2 store", cells: ["", "", ""] }],
        beats: [
          { say: "The counter is five. Thread one copies it into its register.", highlight: [{ row: 1, col: 0 }] },
          { say: "Thread two copies it too. Now there are two private fives.", set: [{ row: 2, col: 0, value: "5" }, { row: 2, col: 1, value: "5" }, { row: 2, col: 2, value: "5" }], highlight: [{ row: 2, col: 1 }] },
          { say: "Thread one adds and stores six. Thread two's copy does not change.", set: [{ row: 3, col: 0, value: "6" }, { row: 3, col: 1, value: "5" }, { row: 3, col: 2, value: "6" }], highlight: [{ row: 3, col: 1 }] },
          { say: "Thread two turns its stale five into six and stores that. Two increments, and the counter moved once.", set: [{ row: 4, col: 0, value: "6" }, { row: 4, col: 1, value: "6" }, { row: 4, col: 2, value: "6" }], highlight: [{ row: 4, col: 2 }] },
        ],
      },
      { kind: "recap", alt: "Recap: registers are private, and a stale copy overwrites newer work.", points: ["Registers are private to each thread", "A stale copy overwrites newer work"], beats: [{ say: "The counter was never the problem. The stale copy was.", pointsShown: 2 }] },
    ],
    claims: [fact("con-2", "If another thread runs between the load and the store, an update can be lost.")],
    deeper: { paragraphs: ["Writing the trace as a table is a good exam habit: one row per step, one column per place a value can live."], evidence: ev("con-2") },
    sim: { engine: "lock-interleaving", prompt: "Lose an update on purpose, then stop it with a lock.", threads: 2, increments: 2 },
  },
];

const questions: QuestionIn[] = [
  { id: "q-paging-1", conceptId: "paging", type: "mcq", prompt: "Which part of a virtual address is copied into the physical address without being translated?", choices: [{ id: "offset", text: "The page offset" }, { id: "vpn", text: "The page number", misconception: "You may be thinking that the page number is kept. It is the part that gets swapped for a frame number." }, { id: "valid", text: "The valid bit", misconception: "The valid bit is in the page table entry. It is not part of the address at all." }], answer: "offset", rationale: "Translation only replaces the page number with a frame number. A page and a frame have the same size, so a byte keeps its position inside.", evidence: ev("mem-1"), difficulty: 1 },
  { id: "q-paging-2", conceptId: "paging", type: "numeric", prompt: "Pages are 256 bytes. Page 2 is in frame 5. What is the physical address of virtual address 0x210, in decimal?", answer: 1296, tolerance: 0, rationale: "0x210 is page 2, offset 0x10. Frame 5 starts at 5 * 256 = 1280, and 1280 + 16 = 1296.", evidence: ev("mem-1"), difficulty: 2 },
  { id: "q-paging-3", conceptId: "paging", type: "order", prompt: "Put the steps of handling a page fault in order.", items: [{ id: "retry", text: "The instruction runs again" }, { id: "trap", text: "The CPU traps to the operating system" }, { id: "load", text: "The page is read into a free frame" }, { id: "update", text: "The page table entry is marked valid" }], answer: ["trap", "load", "update", "retry"], rationale: "The entry can only be marked valid once the data is in the frame, and the instruction can only succeed after that.", evidence: ev("mem-1"), difficulty: 2 },
  { id: "q-tlb-1", conceptId: "tlb", type: "truefalse", prompt: "A TLB miss always means a page fault.", answer: false, rationale: "A miss only means the translation is not cached. The page table is checked next, and the entry there is usually valid.", evidence: ev("mem-2"), difficulty: 1 },
  { id: "q-free-1", conceptId: "free-lists", type: "mcq", prompt: "The free list holds blocks of 40, 24 and 32 bytes, in that order. Which one does best fit choose for a request of 30 bytes?", choices: [{ id: "b40", text: "40 bytes", misconception: "That is what first fit would do: take the first block that is large enough." }, { id: "b24", text: "24 bytes", misconception: "24 is the closest number, but the block is too small to hold 30 bytes." }, { id: "b32", text: "32 bytes" }], answer: "b32", rationale: "32 is the smallest block that is still at least 30 bytes, so it leaves the least over.", evidence: ev("mem-3"), difficulty: 1 },
  { id: "q-stack-1", conceptId: "call-stack", type: "output", prompt: "What does this program print?", code: "void f(int n) {\n  if (n == 0) return;\n  f(n - 1);\n  printf(\"%d \", n);\n}\n\nint main(void) {\n  f(3);\n}", answer: "1 2 3", rationale: "Each call prints only after the deeper call returns, so the innermost frame, n = 1, prints first.", evidence: ev("mem-4"), difficulty: 2 },
  { id: "q-states-1", conceptId: "process-states", type: "match", prompt: "Match each event with what happens to the process.", pairs: [{ id: "timer", left: "Its time slice ends", right: "Running to ready" }, { id: "read", left: "It calls read() on a slow disk", right: "Running to blocked" }, { id: "data", left: "The disk data arrives", right: "Blocked to ready" }], rationale: "Only an event the process waits for moves it out of blocked, and it always goes to ready first.", evidence: ev("con-1"), difficulty: 1 },
  { id: "q-races-1", conceptId: "races", type: "mcq", prompt: "Two threads each run counter++ once, starting from 0, with no lock. Which final values are possible?", choices: [{ id: "only2", text: "Only 2", misconception: "You may be treating counter++ as a single step. It is a load, an add and a store." }, { id: "both", text: "1 or 2" }, { id: "zero", text: "0, 1 or 2", misconception: "Each thread stores a value that is at least 1, so 0 cannot be the last value written." }], answer: "both", rationale: "If one thread finishes first, the result is 2. If both load 0 before either stores, both write 1.", evidence: ev("con-2"), difficulty: 2 },
  { id: "q-races-2", conceptId: "races", type: "multi", prompt: "Which of these would prevent the lost update? Choose all that apply.", choices: [{ id: "mutex", text: "Holding a mutex around the increment" }, { id: "atomic", text: "Using an atomic fetch-and-add" }, { id: "faster", text: "Using a faster CPU", misconception: "Speed changes how often the bad order happens, not whether it can." }, { id: "local", text: "Copying the counter to a local variable first", misconception: "That is what the register already does. The copy going stale is the bug." }], answers: ["mutex", "atomic"], rationale: "Both make the load, add and store happen as one unit, so no other thread can get in between.", evidence: ev("con-2"), difficulty: 2 },
  { id: "q-sem-1", conceptId: "semaphores", type: "numeric", prompt: "A semaphore starts at 3. Five threads call sem_wait and nobody posts. How many threads are asleep?", answer: 2, tolerance: 0, unit: "threads", rationale: "Three waits succeed and take the value to zero. The other two find zero and block.", evidence: ev("con-3"), difficulty: 2 },
  { id: "q-binary-1", conceptId: "binary-search", type: "numeric", prompt: "In the worst case, how many elements does binary search look at in a sorted list of 32?", answer: 6, tolerance: 0, unit: "looks", rationale: "The range goes 32, 16, 8, 4, 2, 1. That is floor(log2 32) + 1 = 6 looks.", evidence: ev("alg-1"), difficulty: 2 },
  { id: "q-gradient-1", conceptId: "gradient-descent", type: "mcq", prompt: "On f(w) = w^2 the loss grows with every step. What is the most likely cause?", choices: [{ id: "big", text: "The learning rate is too large" }, { id: "small", text: "The learning rate is too small", misconception: "A small rate is slow, but every step still goes downhill." }, { id: "min", text: "It has reached the minimum", misconception: "At the minimum the gradient is zero, so w would stop moving." }], answer: "big", rationale: "Each step overshoots the bottom and lands higher on the other side, so the next gradient is even larger.", evidence: ev("alg-2"), difficulty: 1 },
];

/** Reading-speed estimate, as the build does for caption-only reels. */
const duration = (say: string) => Math.round(700 + say.length * 58);

const reels = drafts.map((d, i) => {
  let t = 0;
  const beatStarts = d.scenes.map((s) => s.beats.map((b) => { const at = t; t += duration(b.say); return at; }));
  const mathml = Object.fromEntries(d.scenes.flatMap((s, n) => (s.kind === "equation" ? [[String(n), s.beats.map((b) => katex.renderToString(b.latex, { output: "mathml", displayMode: true }))]] : [])));
  return { ...d, theme: THEMES[i % 3]!, timeline: { beatStarts, totalMs: t }, questionIds: questions.filter((q) => q.conceptId === d.conceptId).map((q) => q.id), mathml };
});

const objectives = [
  ...concepts.map((c) => ({ id: `o-${c.id}`, unitId: c.unitId, text: `Explain ${c.title.toLowerCase()}.`, evidence: c.evidence, status: "supported" as const })),
  { id: "o-deadlock", unitId: "concurrency", text: "State the four conditions for deadlock and break one of them.", evidence: [], status: "missing" as const },
  { id: "o-replacement", unitId: "memory", text: "Compare LRU and clock page replacement.", evidence: [], status: "missing" as const },
];

const bundle = CourseBundle.parse({
  schemaVersion: 1, courseId: "skroll-gallery", version: 1, title: "Systems in motion", builtAt: "2026-01-01T00:00:00Z",
  units, objectives, concepts, reels, questions, sources,
  coverage: { objectives: objectives.length, supported: concepts.length, taught: concepts.length, practiced: concepts.length, missing: ["o-deadlock", "o-replacement"] },
});
writeFileSync(new URL("./course.json", import.meta.url), JSON.stringify(bundle, null, 1) + "\n");
console.log(`${bundle.reels.length} reels, ${bundle.questions.length} questions`);
