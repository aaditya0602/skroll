import { describe, expect, it } from "vitest";
import { speakable } from "../../src/voice/speakable.ts";

describe("speakable", () => {
  it.each([
    ["mmap() with MAP_PRIVATE|MAP_ANONYMOUS", "m map with map private or map anonymous"],
    ["`malloc()` returns a pointer.", "malloc returns a pointer."],
    ["Merge sort is O(n log n).", "Merge sort is O of n log n."],
    ["O(n^2) beats O(log(n))?", "O of n squared beats O of log n?"],
    ["Address 0x2A", "Address hex 2 A"],
    ["fork() then execvp()", "fork then exec V P"],
    ["The kernel sends SIGCHLD, not SIGINT.", "The kernel sends sig child, not sig int."],
    ["pthread_create starts a pthread", "p thread create starts a p thread"],
    ["p->next", "p arrow next"],
    ["ready -> running", "ready to running"],
    ["x != y && a <= b", "x not equal to y and a less than or equal to b"],
    ["pass &x, then read *p", "pass address of x, then read star p"],
    ["char **argv and int* q", "char star star argv and int star q"],
    ["a & b, Q&A", "a and b, Q and A"],
    ["C11 adds atomics", "C eleven adds atomics"],
    ["The PID and the TLB", "The P I D and the T L B"],
    ["mmap the file", "m map the file"],
    ["set max_heap_size with MAP_PRIVATE", "set max heap size with map private"],
    ["Open /usr/bin/ls.", "Open slash usr slash bin slash ls."],
    ["Edit src/main.c or ./a.out", "Edit src slash main dot c or dot slash a dot out"],
    ["A 4KB page, 1 MB, 10ms", "A 4 kilobytes page, 1 megabyte, 10 milliseconds"],
    ["call free(p) on buf[i]", "call free p on buf sub i"],
    ["read/write by the thread(s), i.e. both", "read/write by the thread(s), i.e. both"],
  ])("%s", (input, spoken) => expect(speakable(input)).toBe(spoken));
});
