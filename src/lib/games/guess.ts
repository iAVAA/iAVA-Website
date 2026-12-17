/** Pure logic for "Guess the language". */

export interface Snippet {
  lang: string;
  code: string;
}

export const SNIPPETS: Snippet[] = [
  {
    lang: "Python",
    code: "def fib(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a",
  },
  {
    lang: "Python",
    code: "squares = {x: x**2 for x in range(10) if x % 2}\nprint(sorted(squares.items()))",
  },
  {
    lang: "C",
    code: '#include <stdio.h>\n\nint main(void) {\n    char *s = "iava";\n    while (*s) putchar(*s++);\n    return 0;\n}',
  },
  {
    lang: "C++",
    code: "std::vector<int> v{3, 1, 2};\nstd::ranges::sort(v);\nfor (auto& x : v) std::cout << x << '\\n';",
  },
  {
    lang: "C#",
    code: 'var names = people\n    .Where(p => p.Age > 18)\n    .Select(p => p.Name)\n    .ToList();\nConsole.WriteLine($"{names.Count} adults");',
  },
  {
    lang: "Java",
    code: "public record Point(int x, int y) {\n    public double norm() {\n        return Math.sqrt(x * x + y * y);\n    }\n}",
  },
  {
    lang: "JavaScript",
    code: "const debounce = (fn, ms) => {\n  let t;\n  return (...args) => {\n    clearTimeout(t);\n    t = setTimeout(() => fn(...args), ms);\n  };\n};",
  },
  {
    lang: "TypeScript",
    code: "type Result<T> =\n  | { ok: true; value: T }\n  | { ok: false; error: string };\n\nfunction unwrap<T>(r: Result<T>): T {\n  if (!r.ok) throw new Error(r.error);\n  return r.value;\n}",
  },
  {
    lang: "Dart",
    code: "class Track {\n  final String title;\n  const Track(this.title);\n}\n\nvoid main() => print(Track('Midnight drive').title);",
  },
  {
    lang: "SQL",
    code: "SELECT genre, COUNT(*) AS n\nFROM movies\nWHERE year >= 2020\nGROUP BY genre\nHAVING COUNT(*) > 5\nORDER BY n DESC;",
  },
  {
    lang: "Rust",
    code: 'fn main() {\n    let words = vec!["stack", "the", "stack"];\n    let total: usize = words.iter().map(|w| w.len()).sum();\n    println!("{total}");\n}',
  },
  {
    lang: "Go",
    code: "func worker(jobs <-chan int, out chan<- int) {\n\tfor j := range jobs {\n\t\tout <- j * 2\n\t}\n}",
  },
  {
    lang: "Kotlin",
    code: 'data class User(val name: String, val age: Int)\n\nfun main() {\n    val u = User("Salvatore", 22)\n    println(u.copy(age = 23))\n}',
  },
  {
    lang: "PHP",
    code: '<?php\n$movies = $pdo->query("SELECT * FROM movies")->fetchAll();\nforeach ($movies as $m) {\n    echo "<li>{$m[\'title\']}</li>";\n}',
  },
  {
    lang: "Haskell",
    code: "quicksort :: Ord a => [a] -> [a]\nquicksort [] = []\nquicksort (p:xs) =\n  quicksort [x | x <- xs, x < p] ++ [p] ++ quicksort [x | x <- xs, x >= p]",
  },
  {
    lang: "Ruby",
    code: '%w[astro react three].each_with_index do |lib, i|\n  puts "#{i + 1}. #{lib.capitalize}"\nend',
  },
  {
    lang: "Swift",
    code: "struct Drone {\n    var altitude: Double\n    mutating func climb(by m: Double) {\n        altitude += m\n    }\n}",
  },
  {
    lang: "Python",
    code: '@app.get("/agents/{name}")\nasync def agent(name: str):\n    return {"name": name, "status": "ready"}',
  },
  {
    lang: "C++",
    code: "template <typename T>\nT clamp(T v, T lo, T hi) {\n    return v < lo ? lo : (v > hi ? hi : v);\n}",
  },
  {
    lang: "Java",
    code: 'List<String> langs = List.of("it", "en", "es");\nlangs.stream()\n     .map(String::toUpperCase)\n     .forEach(System.out::println);',
  },
];

export const LANGS = [...new Set(SNIPPETS.map((s) => s.lang))];

export interface Round {
  snippet: Snippet;
  options: string[];
}

function shuffle<T>(arr: T[], rand: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

/** Pick a snippet not used recently and three wrong options. */
export function nextRound(
  rand: () => number,
  recent: number[] = [],
): { round: Round; index: number } {
  const pool = SNIPPETS.map((_, i) => i).filter((i) => !recent.includes(i));
  const index = pool[Math.floor(rand() * pool.length)] ?? 0;
  const snippet = SNIPPETS[index] as Snippet;
  const wrong = shuffle(
    LANGS.filter((l) => l !== snippet.lang),
    rand,
  ).slice(0, 3);
  return { round: { snippet, options: shuffle([snippet.lang, ...wrong], rand) }, index };
}

/** Faster answers score more: 100 base plus up to 100 for speed. */
export function points(msLeft: number, msTotal: number): number {
  return 100 + Math.round((Math.max(0, msLeft) / msTotal) * 100);
}
