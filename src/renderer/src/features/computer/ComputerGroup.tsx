import type { ComputerPermissions, PrivacyPane } from '@shared/computer';
import type { Hive } from '@shared/hive';
import { useEffect, useState } from 'react';
import { SettingsGroup } from '../../components/SettingsGroup';

const PERMISSIONS: { pane: PrivacyPane; label: string; purpose: string }[] = [
  { pane: 'accessibility', label: '辅助功能', purpose: '让 Bot 点按和输入桌面应用' },
  { pane: 'screen', label: '屏幕录制', purpose: '让 Bot 看到桌面应用的窗口' },
];

export function ComputerGroup({ hives }: { hives: Hive[] }) {
  const [permissions, setPermissions] = useState<ComputerPermissions>(null);

  // 用户从系统设置切回来时重新读取。
  useEffect(() => {
    const refresh = () => void window.alveary.computerPermissions().then(setPermissions);
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  const folders = hives.filter((hive) => hive.folder);

  return (
    <SettingsGroup id="computer" title="本机">
      {permissions &&
        PERMISSIONS.map(({ pane, label, purpose }) => (
          <div key={pane} className="rule">
            <span>
              <strong>{label}</strong>
              <span className="muted small block">
                {purpose}。这个功能还没做好，现在不需要授权。
              </span>
            </span>
            <span className="actions">
              <span className={permissions[pane] ? 'tag tag-ok' : 'tag tag-quiet'}>
                {permissions[pane] ? '已授权' : '未授权'}
              </span>
              <button
                type="button"
                className="button"
                onClick={() => void window.alveary.openPrivacyPane(pane)}
              >
                打开系统设置
              </button>
            </span>
          </div>
        ))}
      {folders.length === 0 && <p className="rule muted">还没有项目使用文件夹。</p>}
      {folders.map((hive) => (
        <div key={hive.id} className="rule">
          <span className="shrink">
            <strong>{hive.name}</strong>
            <span className="mono muted block ellipsis" title={hive.folder}>
              {hive.folder}
            </span>
          </span>
          <button
            type="button"
            className="button"
            onClick={() => void window.alveary.revealFolder(hive.id)}
          >
            在文件夹中显示
          </button>
        </div>
      ))}
    </SettingsGroup>
  );
}
