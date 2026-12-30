import {
  CUSTOM_VENDOR,
  PROTOCOLS,
  type Protocol,
  type ProviderDraft,
  VENDORS,
} from '@shared/providers';
import { type FormEvent, useState } from 'react';
import { Field } from '../../components/Field';
import type { Providers } from '../../useProviders';
import { matches } from '../search/match';

interface ProviderFormProps {
  initial: ProviderDraft;
  hasKey: boolean;
  providers: Providers;
  onClose(): void;
}

export function ProviderForm({ initial, hasKey, providers, onClose }: ProviderFormProps) {
  const [draft, setDraft] = useState(initial);
  const [key, setKey] = useState('');
  /** 出现过的模型都留在列表里，取消勾选后还能再选回来。 */
  const [available, setAvailable] = useState(initial.models);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState<'fetch' | 'save' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  const custom = draft.vendor === CUSTOM_VENDOR;
  const vendor = VENDORS.find((candidate) => candidate.id === draft.vendor);
  const change = (patch: Partial<ProviderDraft>) => setDraft({ ...draft, ...patch });
  const complete = (): ProviderDraft => ({ ...draft, ...(key.trim() ? { key: key.trim() } : {}) });

  const word = filter.trim();
  const shown = word ? available.filter((model) => matches(word, model)) : available;
  const toggle = (model: string) =>
    change({
      models: draft.models.includes(model)
        ? draft.models.filter((one) => one !== model)
        : [...draft.models, model],
    });

  async function fetchModels() {
    setBusy('fetch');
    const result = await window.alveary.fetchModels(complete());
    setBusy(null);
    setProblem(result.ok ? null : result.message);
    if (result.ok) setAvailable([...new Set([...draft.models, ...result.models])]);
  }

  function addTyped() {
    if (!word) return;
    if (!available.includes(word)) setAvailable([word, ...available]);
    if (!draft.models.includes(word)) change({ models: [...draft.models, word] });
    setFilter('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy('save');
    const message = await providers.save(complete());
    setBusy(null);
    if (message) setProblem(message);
    else onClose();
  }

  async function remove() {
    if (!draft.id) return;
    const message = await providers.remove(draft.id);
    if (message) setProblem(message);
    else onClose();
  }

  return (
    <form className="provider-form" onSubmit={save} autoComplete="off">
      <button type="button" className="link provider-back" onClick={onClose}>
        返回模型列表
      </button>
      <h2>{draft.id ? initial.name : custom ? '添加自定义供应商' : `添加 ${draft.name}`}</h2>
      {custom && (
        <>
          <Field label="名称">
            <input
              required
              maxLength={40}
              value={draft.name}
              onChange={(event) => change({ name: event.target.value })}
            />
          </Field>
          <Field label="接口格式">
            <select
              value={draft.protocol}
              onChange={(event) => change({ protocol: event.target.value as Protocol })}
            >
              {Object.entries(PROTOCOLS).map(([id, { label }]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="接口地址"
            hint={`例如 ${PROTOCOLS[draft.protocol].example}，不用写后面的具体路径。`}
          >
            <input
              required
              className="mono"
              maxLength={500}
              value={draft.baseUrl}
              onChange={(event) => change({ baseUrl: event.target.value })}
            />
          </Field>
        </>
      )}
      {vendor && vendor.endpoints.length > 1 && (
        <Field label="地区或套餐" hint="不同地区和套餐的密钥不通用。">
          <select
            value={draft.endpoint}
            onChange={(event) => change({ endpoint: event.target.value })}
          >
            {vendor.endpoints.map((endpoint) => (
              <option key={endpoint.id} value={endpoint.id}>
                {endpoint.label}（{new URL(endpoint.baseUrl).host}）
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field
        label={custom ? 'API 密钥（没有可不填）' : 'API 密钥'}
        hint="加密保存在这台电脑上，只发给这个供应商，Bot 读不到。"
      >
        <input
          type="password"
          className="mono"
          autoComplete="off"
          maxLength={2000}
          placeholder={hasKey ? '已保存，不更换就留空' : ''}
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
      </Field>
      <fieldset className="field model-picker">
        <legend className="field-label">模型（已选 {draft.models.length} 个）</legend>
        <div className="field-row">
          <input
            className="mono model-filter"
            aria-label="筛选或输入模型 ID"
            placeholder="筛选，或输入模型 ID"
            maxLength={200}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              addTyped();
            }}
          />
          <button
            type="button"
            className="button"
            disabled={!word || draft.models.includes(word)}
            onClick={addTyped}
          >
            添加这个 ID
          </button>
          <button
            type="button"
            className="button"
            disabled={busy !== null}
            onClick={() => void fetchModels()}
          >
            {busy === 'fetch' ? '正在读取' : '读取模型列表'}
          </button>
        </div>
        {shown.length > 0 ? (
          <div className="model-options">
            {shown.map((model) => (
              <label key={model} className="model-option">
                <input
                  type="checkbox"
                  checked={draft.models.includes(model)}
                  onChange={() => toggle(model)}
                />
                <span className="mono ellipsis" title={model}>
                  {model}
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="muted small">
            {available.length > 0
              ? '没有匹配的模型。'
              : '填好密钥后读取列表，再勾选要用的模型。读不到时可以直接输入模型 ID。'}
          </p>
        )}
      </fieldset>
      {problem && (
        <p className="modal-error error" role="alert">
          {problem}
        </p>
      )}
      <div className="modal-actions">
        {draft.id &&
          (removing ? (
            <button type="button" className="button button-danger" onClick={() => void remove()}>
              确认删除供应商和密钥
            </button>
          ) : (
            <button type="button" className="button" onClick={() => setRemoving(true)}>
              删除供应商
            </button>
          ))}
        <button type="submit" className="button button-primary push" disabled={busy !== null}>
          保存
        </button>
      </div>
    </form>
  );
}
