import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const SKIP_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.pdf',
  '.zip',
  '.ico',
]);

const PATTERNS = [
  {
    name: 'private key',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  },
  {
    name: 'Supabase service role assignment',
    regex: /SUPABASE_SERVICE_ROLE_KEY\s*=\s*eyJ[A-Za-z0-9._-]+/,
  },
  {
    name: 'GitHub token',
    regex: /gh[pousr]_[A-Za-z0-9]{20,}/,
  },
  {
    name: 'OpenAI-style key',
    regex: /sk-[A-Za-z0-9]{20,}/,
  },
  {
    name: 'committed env file',
    regex: /^\.env$/,
    pathOnly: true,
  },
];

let findings = 0;
const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
  .split(/\r?\n/)
  .filter(Boolean)
  .filter((file) => file !== '.env.example');

for (const file of files) {
  if (SKIP_EXTENSIONS.has(file.slice(file.lastIndexOf('.')))) continue;
  let stats;
  try {
    stats = statSync(file);
  } catch {
    continue;
  }
  if (!stats.isFile() || stats.size > 1024 * 1024) continue;

  for (const pattern of PATTERNS) {
    if (pattern.pathOnly) {
      if (file === '.env') {
        console.error(`Secret check: committed env file detected: ${file}`);
        findings += 1;
      }
      continue;
    }
    let content;
    try {
      content = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    if (pattern.regex.test(content)) {
      console.error(`Secret check: ${pattern.name} detected in ${file}`);
      findings += 1;
    }
  }
}

if (findings > 0) {
  console.error(`Secret check failed with ${findings} finding(s).`);
  process.exit(1);
}

console.log(`Secret check passed for ${files.length} tracked files.`);
