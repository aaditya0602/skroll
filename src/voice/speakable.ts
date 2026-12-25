/** Spoken form of technical text. Captions keep the original; only the synthesiser sees this. */

const WORDS: Record<string, string> = {
  SIGCHLD: "sig child", SIGALRM: "sig alarm", SIGSEGV: "sig seg V", SIGTSTP: "sig T S T P", SIGUSR1: "sig user 1", SIGUSR2: "sig user 2",
  pthread: "p thread", pthreads: "p threads", mmap: "m map", munmap: "m un map", sbrk: "S break",
  execvp: "exec V P", execve: "exec V E", execv: "exec V", execlp: "exec L P", waitpid: "wait P I D",
  printf: "print F", stdin: "standard in", stdout: "standard out", stderr: "standard error",
  PID: "P I D", PIDs: "P I Ds", TLB: "T L B", TLBs: "T L Bs", C11: "C eleven", C99: "C ninety nine",
};

const UNITS: Record<string, string> = {
  KB: "kilobyte", KiB: "kibibyte", MB: "megabyte", MiB: "mebibyte", GB: "gigabyte", GiB: "gibibyte", TB: "terabyte",
  ms: "millisecond", us: "microsecond", "µs": "microsecond", ns: "nanosecond", kHz: "kilohertz", MHz: "megahertz", GHz: "gigahertz",
};

type Rule = [RegExp, string | ((...m: string[]) => string)];

/** Applied in order: constructs that contain punctuation go before the operator rules. */
const RULES: Rule[] = [
  [/`/g, ""],
  // file paths (/usr/bin, ./a.out, src/main.c) and bare file names; "read/write" is left alone
  [/(?<![\w.~/])(?:(?:~|\.{1,2})?\/[\w.-]+(?:\/[\w.-]+)*\/?|(?:[\w.-]+\/)+[\w-]+\.[A-Za-z]\w*)/g,
    (p) => p.replace(/\.+$/, "").replace(/\//g, " slash ").replace(/~/g, "tilde").replace(/(?<=\w)\.(?=\w)/g, " dot ").replace(/\./g, "dot ") + (/\.$/.test(p) ? "." : "")],
  [/\b([\w-]+)\.(c|h|cpp|py|java|txt|sh|so|o|md|out)\b/g, "$1 dot $2"],
  [/\b0x([0-9a-fA-F]+)\b/g, (_, h) => `hex ${h!.toUpperCase().split("").join(" ")}`],
  [/(\d+(?:\.\d+)?)(?:\s?(KiB|MiB|GiB|KB|MB|GB|TB|kHz|MHz|GHz)|(ms|us|µs|ns))\b/g,
    (_, n, a, b) => `${n} ${UNITS[(a || b)!]}${n === "1" || (a || b)!.endsWith("Hz") ? "" : "s"}`],
  [/(?<![A-Za-z0-9_])([OΘΩ])\(((?:[^()]|\([^()]*\))*)\)/g, (_, f, x) => `${f === "O" ? "O" : f === "Θ" ? "theta" : "omega"} of ${x}`],
  [/\^2\b/g, " squared"],
  [/\^3\b/g, " cubed"],
  [/\^/g, " to the "],
  [/#(?=include|define)/g, ""],
  // calls: fork() -> fork, free(p) -> free p; "thread(s)" is left alone
  [/\b([A-Za-z_]\w*)\(\)/g, "$1"],
  [/\b([A-Za-z_]\w*)\((?!e?s\))([^()]*)\)/g, "$1 $2"],
  [/\b([A-Za-z_]\w*)\[([^\][]+)\]/g, "$1 sub $2"],

  [/(?<=\S)->(?=\S)/g, " arrow "],
  [/->|→/g, " to "],
  [/!=|≠/g, " not equal to "],
  [/==/g, " equals "],
  [/<=|≤/g, " less than or equal to "],
  [/>=|≥/g, " greater than or equal to "],
  [/<</g, " shift left "],
  [/>>/g, " shift right "],
  [/&&/g, " and "],
  [/\|\|/g, " or "],
  [/\+\+/g, " plus plus "],
  [/\+=/g, " plus equals "],
  [/-=/g, " minus equals "],
  [/(?<=\s)=(?=\s)/g, "equals"],
  [/(?<=\s)<(?=\s)/g, "less than"],
  [/(?<=\s)>(?=\s)/g, "greater than"],
  [/(?<=\s)\|(?=\s)/g, "pipe"],
  [/(?<=\w)\|(?=\w)/g, " or "],
  [/(?<=^|[\s(,])&(?=[A-Za-z_*])/g, "address of "],
  [/&/g, " and "],
  [/(?<=\s)\*(?=\s)/g, "times"],
  [/\*/g, " star "],
  [/(?<=^|[\s(])!(?=[A-Za-z_(])/g, "not "],

  // snake_case; shouted parts (MAP_PRIVATE) would be spelled out, so lower them
  [/\b\w*_\w*\b/g, (w) => w.split("_").filter(Boolean).map((s) => (/^[A-Z]{3,}$/.test(s) ? s.toLowerCase() : s)).join(" ")],
  [/\b[A-Za-z][A-Za-z0-9]*\b/g, (w) => (Object.hasOwn(WORDS, w) ? WORDS[w]! : w)],
  [/\bSIG([A-Z]{2,})\b/g, (_, s) => `sig ${s!.toLowerCase()}`],
];

export function speakable(text: string): string {
  let out = text;
  for (const [re, to] of RULES) out = out.replace(re, to as string);
  return out.replace(/\s+/g, " ").replace(/ (?=[,.;:?!)](\s|$))/g, "").trim();
}
