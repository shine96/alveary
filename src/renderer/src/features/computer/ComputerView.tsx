import type { ComputerPermissions, PrivacyPane } from '@shared/computer';
import type { Hive } from '@shared/hive';
import { useEffect, useState } from 'react';

const PERMISSIONS: { pane: PrivacyPane; label: string; purpose: string }[] = [
  { pane: 'accessibility', label: '辅助功能', purpose: '让 Bot 点按和输入桌面应用' },
  { pane: 'screen', label: '屏幕录制', purpose: '让 Bot 看到桌面应用的窗口' },
];

export function ComputerView({ hives }: { hives: Hive[] }) {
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
    <main className="page">
      <div>
        <h1>
          Computer <small>本机</small>
        </h1>
        <p className="muted">Bot 在这台电脑上工作。文件留在本地，发给模型的内容除外。</p>
      </div>
      {permissions && (
        <section>
          <h2>macOS 权限</h2>
          <p className="muted small">
            操作桌面应用的功能还没做好，现在不需要授权。只用文件和终端时，始终不需要。
          </p>
          <div className="rules">
            {PERMISSIONS.map(({ pane, label, purpose }) => (
              <div key={pane} className="rule">
                <span>
                  <strong>{label}</strong>
                  <span className="muted small block">{purpose}</span>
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
          </div>
        </section>
      )}
      <section>
        <h2>项目文件夹</h2>
        {folders.length === 0 ? (
          <p className="muted">还没有蜂巢使用项目文件夹。</p>
        ) : (
          <div className="rules">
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
          </div>
        )}
      </section>
    </main>
  );
}
