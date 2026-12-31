import type { Hive } from '@shared/hive';
import type { UpdateState } from '@shared/update';
import { SettingsGroup } from '../../components/SettingsGroup';

function describe(update: UpdateState): string {
  switch (update.status) {
    case 'unsupported':
      return '从源码运行时不检查更新。';
    case 'idle':
      return '还没有检查更新。';
    case 'checking':
      return '正在检查更新。';
    case 'latest':
      return '已经是最新版本。';
    case 'downloading':
      return `正在下载 ${update.version}，已完成 ${update.percent}%。`;
    case 'ready':
      return update.kind === 'reload'
        ? `${update.version} 已下载好，只改了界面。更新时 Bot 不会停下，输入框里没发送的内容会清空。`
        : `${update.version} 已下载好，重启后生效。不重启的话，退出应用后再打开就是新版本。`;
    case 'failed':
      return update.message;
  }
}

interface UpdatesGroupProps {
  update: UpdateState;
  hives: Hive[];
  automatic: boolean;
  onAutomaticChange(automatic: boolean): Promise<void>;
}

export function UpdatesGroup({ update, hives, automatic, onAutomaticChange }: UpdatesGroupProps) {
  const working = hives
    .flatMap((hive) => hive.bees)
    .filter((bee) => bee.status === 'running' || bee.status === 'waiting').length;
  const busy = update.status === 'checking' || update.status === 'downloading';

  return (
    <SettingsGroup id="updates" title="更新">
      <div className="rule">
        <span className="shrink">
          <strong>Alveary {__RELEASE_VERSION__}</strong>{' '}
          <span className="tag tag-quiet">预览版</span>
          <span
            className={update.status === 'failed' ? 'error small block' : 'muted small block'}
            role="status"
          >
            {describe(update)}
            {update.status === 'ready' &&
              update.kind !== 'reload' &&
              working > 0 &&
              `现在重启会停下 ${working} 个 Bot。`}
          </span>
        </span>
        <span className="actions">
          {update.status === 'failed' && (
            <button
              type="button"
              className="button"
              onClick={() => void window.alveary.openReleases()}
            >
              打开下载页
            </button>
          )}
          {update.status === 'ready' ? (
            <button
              type="button"
              className="button button-primary"
              onClick={() => void window.alveary.installUpdate()}
            >
              {update.kind === 'reload' ? '更新界面' : '重启并更新'}
            </button>
          ) : (
            update.status !== 'unsupported' && (
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => void window.alveary.checkUpdate()}
              >
                检查更新
              </button>
            )
          )}
        </span>
      </div>
      <label className="rule">
        <span>
          <strong>自动更新</strong>
          <span className="muted small block">
            打开应用后和每 4 小时检查一次，有新版本就在后台下载。多数更新只有几
            MB，少数要下载完整安装包，约 300 MB。
          </span>
        </span>
        <input
          type="checkbox"
          checked={automatic}
          onChange={(event) => void onAutomaticChange(event.target.checked)}
        />
      </label>
    </SettingsGroup>
  );
}
