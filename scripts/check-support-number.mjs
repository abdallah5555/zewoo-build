/**
 * الرقم 01501600192 هو رقم خط البيزنس اللي بيبعت منه واتساب، ومش رقم حد يقدر
 * يكلمه. لو ظهر في أي حاجة الشخص بيقراها، يبقى فيه مكان بيرجّع الناس لرقم ميت.
 * السكربت ده بيفشل لو الرقم ظهر في شاشات التطبيق أو الصفحات العامة.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DEAD = '01501600192';
const ROOTS = ['app', 'src', 'public'];
const ALLOWED = new Set(['src/lib/whatsapp.ts']);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(tsx?|html|json|md)$/.test(entry)) out.push(full);
  }
  return out;
}

const bad = [];
for (const root of ROOTS) {
  for (const file of walk(root)) {
    if (ALLOWED.has(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (text.includes(DEAD)) bad.push(file);
  }
}

if (bad.length) {
  console.error(`The sending line ${DEAD} is not a number anyone can answer. Found in:`);
  for (const file of bad) console.error(`  ${file}`);
  process.exit(1);
}
console.log('support number check: nothing a person reads carries the sending line');
