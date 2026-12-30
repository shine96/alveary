import type { Hive } from '@shared/hive';
import type { Theme } from '@shared/settings';
import type { UpdateState } from '@shared/update';
import { useEffect, useRef } from 'react';
import { SETTINGS_VIEWS, type SettingsViewId } from '../../routes';
import type { Providers } from '../../useProviders';
import { AgentsGroup } from '../agents/AgentsGroup';
import { ComputerGroup } from '../computer/ComputerGroup';
import { ModelsGroup } from '../models/ModelsGroup';
import { AppearanceGroup } from './AppearanceGroup';
import { UpdatesGroup } from './UpdatesGroup';

interface SettingsDialogProps {
  group: SettingsViewId;
  onGroupChange(group: SettingsViewId): void;
  onClose(): void;
  hives: Hive[];
  providers: Providers;
  update: UpdateState;
  theme: Theme;
  onThemeChange(theme: Theme): Promise<void>;
  autoUpdate: boolean;
  onAutoUpdateChange(automatic: boolean): Promise<void>;
}

function Group(props: SettingsDialogProps) {
  switch (props.group) {
    case 'appearance':
      return <AppearanceGroup theme={props.theme} onChange={props.onThemeChange} />;
    case 'models':
      return <ModelsGroup providers={props.providers} />;
    case 'agents':
      return <AgentsGroup />;
    case 'computer':
      return <ComputerGroup hives={props.hives} />;
    case 'updates':
      return (
        <UpdatesGroup
          update={props.update}
          hives={props.hives}
          automatic={props.autoUpdate}
          onAutomaticChange={props.onAutoUpdateChange}
        />
      );
  }
}

/** 左侧选分组，右侧单独滚动。 */
export function SettingsDialog(props: SettingsDialogProps) {
  const { group, onGroupChange, onClose, update } = props;
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="modal settings-dialog"
      aria-labelledby="settings-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <nav className="settings-nav" aria-label="设置分组">
        <h1 id="settings-title">设置</h1>
        {SETTINGS_VIEWS.map((view) => (
          <button
            key={view.id}
            type="button"
            className="nav-item"
            aria-current={view.id === group ? 'page' : undefined}
            onClick={() => onGroupChange(view.id)}
          >
            <span className="nav-name">{view.zh}</span>
            {view.id === 'updates' && update.status === 'ready' && (
              <span className="tag push">可更新</span>
            )}
          </button>
        ))}
        <button type="button" className="button settings-close" onClick={onClose}>
          关闭
        </button>
      </nav>
      {/* key 让切换分组后从顶部开始。 */}
      <div key={group} className="settings-body">
        <Group {...props} />
      </div>
    </dialog>
  );
}
