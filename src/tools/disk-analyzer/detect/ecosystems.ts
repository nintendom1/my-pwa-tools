// Developer ecosystems: one row each. Used by the dependencies, build-artifacts, virtualenv and
// test-report categories, and by project detection (inactivity). Adding an ecosystem = one row.
export interface Ecosystem {
  id: string;
  name: string;
  /** Files that identify a project root (globs allowed). */
  markers: string[];
  /** Dependency directories next to / below a marker. */
  deps?: string[];
  /** Generated build output. */
  build?: string[];
  /** Files that show dependencies are reproducible (evidence, not a guarantee). */
  lockfiles?: string[];
  restore: string;
}

export const ECOSYSTEMS: Ecosystem[] = [
  {
    id: 'node',
    name: 'Node.js',
    markers: ['package.json'],
    deps: ['node_modules'],
    lockfiles: ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock'],
    restore: 'npm ci   (or pnpm install --frozen-lockfile / yarn install --frozen-lockfile)',
  },
  {
    id: 'nextjs',
    name: 'Next.js',
    markers: ['next.config.*'],
    build: ['.next'],
    restore: 'npm run build',
  },
  {
    id: 'vite',
    name: 'Vite',
    markers: ['vite.config.*'],
    build: ['dist', '.vite'],
    restore: 'npm run build',
  },
  {
    id: 'python',
    name: 'Python',
    markers: ['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'],
    build: ['__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache'],
    lockfiles: ['poetry.lock', 'uv.lock', 'Pipfile.lock', 'requirements.lock'],
    restore: 'Python regenerates caches automatically on the next run',
  },
  {
    id: 'rust',
    name: 'Rust',
    markers: ['Cargo.toml'],
    build: ['target'],
    lockfiles: ['Cargo.lock'],
    restore: 'cargo build',
  },
  {
    id: 'dotnet',
    name: '.NET',
    markers: ['*.csproj', '*.sln', '*.fsproj', '*.vbproj'],
    build: ['bin', 'obj'],
    lockfiles: ['packages.lock.json'],
    restore: 'dotnet build',
  },
  {
    id: 'java',
    name: 'Java',
    markers: ['pom.xml', 'build.gradle', 'build.gradle.kts'],
    build: ['target', 'build', '.gradle'],
    restore: 'mvn package   (or gradle build)',
  },
  {
    id: 'unity',
    name: 'Unity',
    markers: ['ProjectSettings'],
    build: ['Library', 'Temp', 'Logs'],
    restore: 'Reopen the project in Unity (it reimports assets; the first open can take a while)',
  },
  {
    id: 'android',
    name: 'Android',
    markers: ['settings.gradle', 'settings.gradle.kts'],
    build: ['build', '.gradle'],
    restore: 'gradle build',
  },
  {
    id: 'flutter',
    name: 'Flutter',
    markers: ['pubspec.yaml'],
    build: ['.dart_tool', 'build'],
    lockfiles: ['pubspec.lock'],
    restore: 'flutter pub get && flutter build',
  },
  {
    id: 'typescript',
    name: 'TypeScript',
    markers: ['tsconfig.json'],
    build: ['*.tsbuildinfo'],
    restore: 'tsc --build',
  },
  {
    id: 'terraform',
    name: 'Terraform',
    markers: ['*.tf'],
    build: ['.terraform'],
    lockfiles: ['.terraform.lock.hcl'],
    restore: 'terraform init',
  },
];

export const ALL_MARKERS = [...new Set(ECOSYSTEMS.flatMap((e) => e.markers))];
export const ARTIFACT_NAMES = new Set(
  ECOSYSTEMS.flatMap((e) => [...(e.deps ?? []), ...(e.build ?? [])]).map((n) => n.toLowerCase()),
);
