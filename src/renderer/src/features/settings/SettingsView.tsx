import type { Hive } from '@shared/hive';
import type { MagpieStatus } from '@shared/magpie';
import type { Theme } from '@shared/settings';
import type { UpdateState } from '@shared/update';
import { useEffect } from 'react';
import type { SettingsViewId } from '../../routes';
import { AgentsGroup } from '../agents/AgentsGroup';
import { ComputerGroup } from '../computer/ComputerGroup';
import { ModelsGroup } from '../models/ModelsGroup';
import { AppearanceGroup } from './AppearanceGroup';
import { UpdatesGroup } from './UpdatesGroup';

interface SettingsViewProps {
  /** 打开时滚动到哪一组。 */
  group: SettingsViewId;
  hives: Hive[];
  magpie: { status: MagpieStatus | null; refresh(): Promise<void> };
  update: UpdateState;
  theme: Theme;
  onThemeChange(theme: Theme): Promise<void>;
  autoUpdate: boolean;
  onAutoUpdateChange(automatic: boolean): Promise<void>;
}

export function SettingsView(props: SettingsViewProps) {
  const { group, hives, magpie, update } = props;
  useEffect(() => {
    document.getElementById(`settings-${group}`)?.scrollIntoView({ block: 'start' });
  }, [group]);

  return (
    <main className="page settings">
      <h1>设置</h1>
      <AppearanceGroup theme={props.theme} onChange={props.onThemeChange} />
      <ModelsGroup status={magpie.status} onRefresh={magpie.refresh} />
      <AgentsGroup />
      <ComputerGroup hives={hives} />
      <UpdatesGroup
        update={update}
        hives={hives}
        automatic={props.autoUpdate}
        onAutomaticChange={props.onAutoUpdateChange}
      />
    </main>
  );
}
