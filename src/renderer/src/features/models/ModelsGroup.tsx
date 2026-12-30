import {
  CUSTOM_VENDOR,
  MAGPIE,
  type Provider,
  type ProviderDraft,
  VENDORS,
  type Vendor,
} from '@shared/providers';
import { useState } from 'react';
import { SettingsGroup } from '../../components/SettingsGroup';
import type { Providers } from '../../useProviders';
import { ProviderForm } from './ProviderForm';

const fromVendor = ({ id, name, protocol, endpoints: [first] }: Vendor): ProviderDraft => ({
  vendor: id,
  endpoint: first.id,
  name,
  protocol,
  baseUrl: first.baseUrl,
  models: [],
});

const CUSTOM: ProviderDraft = {
  vendor: CUSTOM_VENDOR,
  endpoint: '',
  name: '',
  protocol: 'chat',
  baseUrl: '',
  models: [],
};

const toDraft = ({ hasKey: _, ...provider }: Provider): ProviderDraft => provider;

export function ModelsGroup({ providers }: { providers: Providers }) {
  const [editing, setEditing] = useState<ProviderDraft | null>(null);
  const list = providers.list ?? [];

  if (editing) {
    return (
      <ProviderForm
        initial={editing}
        hasKey={list.some((one) => one.id === editing.id && one.hasKey)}
        providers={providers}
        onClose={() => setEditing(null)}
      />
    );
  }

  const unused = VENDORS.filter((vendor) => !list.some((one) => one.vendor === vendor.id));
  const hasMagpie = list.some((provider) => provider.id === MAGPIE.id);
  const add = (name: string, detail: string, draft: ProviderDraft) => (
    <div key={name} className="rule">
      <span className="shrink">
        <strong>{name}</strong>
        <span className="muted small block ellipsis">{detail}</span>
      </span>
      <button
        type="button"
        className="button"
        aria-label={`添加 ${name}`}
        onClick={() => setEditing(draft)}
      >
        添加
      </button>
    </div>
  );

  return (
    <>
      <SettingsGroup id="models" title="模型">
        <div className="rule">
          <span className="shrink">
            <strong>Claude Code 登录账号</strong>
            <span className="muted small block">
              没有选择供应商的模型时使用，账号来自这台电脑上的 Claude Code。
            </span>
          </span>
          <span className="tag tag-quiet">默认</span>
        </div>
        {list.map((provider) => (
          <div key={provider.id} className="rule">
            <span className="shrink">
              <strong>{provider.name}</strong>
              <span className="muted small block ellipsis" title={provider.models.join('\n')}>
                {provider.models.length} 个模型：{provider.models.join('、')}
              </span>
            </span>
            <button
              type="button"
              className="button"
              aria-label={`编辑 ${provider.name}`}
              onClick={() => setEditing(toDraft(provider))}
            >
              编辑
            </button>
          </div>
        ))}
      </SettingsGroup>
      <SettingsGroup id="custom-providers" title="自定义供应商">
        {add('其他供应商', '填写接口地址，支持 Claude 和 OpenAI 兼容格式，例如 Ollama', CUSTOM)}
        {!hasMagpie &&
          add('magpie', `本地模型网关，默认地址 ${MAGPIE.baseUrl}`, {
            ...CUSTOM,
            name: MAGPIE.name,
            protocol: 'anthropic',
            baseUrl: MAGPIE.baseUrl,
          })}
      </SettingsGroup>
      {unused.length > 0 && (
        <SettingsGroup id="vendors" title="模型厂商">
          {unused.map((vendor) =>
            add(vendor.name, new URL(vendor.endpoints[0].baseUrl).host, fromVendor(vendor)),
          )}
        </SettingsGroup>
      )}
    </>
  );
}
