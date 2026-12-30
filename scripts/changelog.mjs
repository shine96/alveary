// 输出一个版本的更新说明，没写就报错。用法：node scripts/changelog.mjs [版本号]，加 --check 只检查不输出
import { readFileSync } from 'node:fs';

const version =
  process.argv.slice(2).find((argument) => argument !== '--check') ??
  JSON.parse(readFileSync('package.json', 'utf8')).releaseVersion;
const sections = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).slice(1);
const section = sections.find((text) => text.startsWith(`${version}（`));
const notes = section?.slice(section.indexOf('\n')).trim();
if (!notes) {
  console.error(`CHANGELOG.md 里没有 ${version} 的说明，先写好再提交`);
  process.exit(1);
}
if (!process.argv.includes('--check')) console.log(notes);
