export interface Release {
  version: string;
  file: string;
  sha256: string;
}

/** 从 SHA256SUMS.txt 里找出 `mac-x64` 这样的安装包，或 `app-<外壳指纹>` 这样的代码包。文件名格式不对的一律忽略。 */
export function findRelease(checksums: string, target: string): Release | null {
  for (const line of checksums.split('\n')) {
    const match =
      /^([0-9a-f]{64}) [ *](Alveary-(\d+\.\d+\.\d+)-([a-z]+-[a-z0-9]+)\.(?:dmg|exe|bin))$/.exec(
        line.trim(),
      );
    const [, sha256, file, version, platform] = match ?? [];
    if (sha256 && file && version && platform === target) return { version, file, sha256 };
  }
  return null;
}

/** 按数字比较，所以 0.0.0010 比 0.0.0009 新，0.0.1 和 0.0.0001 相同。 */
export function isNewer(candidate: string, current: string): boolean {
  const left = candidate.split('.').map(Number);
  const right = current.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}
