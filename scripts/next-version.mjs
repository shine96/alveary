// 用法：npm run version:next            末尾加 1，例如 0.0.0001 → 0.0.0002
//       npm run version:next -- 1.2.0   使用指定的版本号
import { readFileSync, writeFileSync } from 'node:fs';

const [requested] = process.argv.slice(2);
const { releaseVersion: current } = JSON.parse(readFileSync('package.json', 'utf8'));

function increment(version) {
  const parts = version.split('.');
  const last = parts.pop();
  // 保留末尾的位数。
  return [...parts, String(Number(last) + 1).padStart(last.length, '0')].join('.');
}

const next = requested ?? increment(current);
if (!/^\d+\.\d+\.\d+$/.test(next)) {
  console.error(`版本号必须是三段数字，例如 0.0.0002，收到的是 ${next}`);
  process.exit(1);
}
// semver 不允许前导零。
const semver = next.split('.').map(Number).join('.');

for (const file of ['package.json', 'package-lock.json']) {
  const content = JSON.parse(readFileSync(file, 'utf8'));
  content.version = semver;
  if (file === 'package.json') content.releaseVersion = next;
  else content.packages[''].version = semver;
  writeFileSync(file, `${JSON.stringify(content, null, 2)}\n`);
}
console.log(`${current} → ${next}`);
