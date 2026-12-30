import type { MagpieStatus } from '@shared/magpie';
import {
  EFFORTS,
  type Effort,
  IMAGE_TYPES,
  type ImageInput,
  MAX_IMAGES,
  type Skill,
} from '@shared/session';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { matches } from '../search/match';
import { toImageInput } from './images';

const EFFORT_LABEL: Record<Effort, string> = {
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '很高',
  max: '最高',
};

/** Claude Code 认识的别名，总是指向该系列的最新模型。 */
const CLAUDE_MODELS = [
  { id: 'fable', name: 'Claude Fable' },
  { id: 'opus', name: 'Claude Opus' },
  { id: 'sonnet', name: 'Claude Sonnet' },
  { id: 'haiku', name: 'Claude Haiku' },
];

interface Draft {
  text: string;
  model: string;
  effort: Effort | '';
}

/** 切换页面后再回来，没发出去的内容和选择还在。 */
const drafts = new Map<string, Draft>();
const EMPTY: Draft = { text: '', model: '', effort: '' };

interface ComposerProps {
  hiveId: string;
  threadId: string;
  placeholder: string;
  /** 没有单独选择模型时用什么。 */
  defaultModel: string;
  running: boolean;
  magpie: MagpieStatus | null;
}

export function Composer({
  hiveId,
  threadId,
  placeholder,
  defaultModel,
  running,
  magpie,
}: ComposerProps) {
  const [draft, setDraft] = useState(drafts.get(threadId) ?? EMPTY);
  const [images, setImages] = useState<(ImageInput & { key: string })[]>([]);
  const [skill, setSkill] = useState<Skill | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [closed, setClosed] = useState(false);
  const [active, setActive] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const listId = useId();

  const change = (patch: Partial<Draft>) => {
    const next = { ...draft, ...patch };
    drafts.set(threadId, next);
    setDraft(next);
  };

  // 只有整个输入是 “/词” 时才当作在选 skill，路径和普通句子不受影响。
  const query = /^\/([^\s/]*)$/.exec(draft.text)?.[1];
  const choosing = query !== undefined && !closed;
  const found = choosing
    ? skills.filter((candidate) => matches(query, candidate.name, candidate.description))
    : [];

  // 每次打开都重新读，刚加的 skill 能马上看到。
  useEffect(() => {
    if (choosing) void window.alveary.listSkills(hiveId).then(setSkills);
  }, [choosing, hiveId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 文字变化时重新计算高度。
  useEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 220)}px`;
  }, [draft.text]);

  function choose(next: Skill) {
    setSkill(next);
    change({ text: '' });
    field.current?.focus();
  }

  async function addImages(files: File[]) {
    if (files.length === 0) return;
    const added = await Promise.all(files.map(toImageInput));
    const usable = added.filter((image) => image !== null);
    const room = MAX_IMAGES - images.length;
    setImages((all) =>
      [...all, ...usable.map((image) => ({ ...image, key: crypto.randomUUID() }))].slice(
        0,
        MAX_IMAGES,
      ),
    );
    if (usable.length > room) setProblem(`一次最多 ${MAX_IMAGES} 张图片，多出的没有添加`);
    else if (usable.length < files.length) setProblem('只支持 PNG、JPEG、GIF 和 WebP 图片');
    else setProblem(null);
  }

  const empty = !draft.text.trim() && !skill && images.length === 0;

  async function send() {
    if (empty || running || sending) return;
    setSending(true);
    const reason = await window.alveary.sendPrompt({
      hiveId,
      threadId,
      text: draft.text,
      images: images.map(({ mediaType, data, thumbnail }) => ({ mediaType, data, thumbnail })),
      ...(skill ? { skillId: skill.id } : {}),
      ...(draft.model ? { model: draft.model } : {}),
      ...(draft.effort ? { effort: draft.effort } : {}),
    });
    setSending(false);
    setProblem(reason);
    if (reason) return;
    change({ text: '' });
    setImages([]);
    setSkill(null);
  }

  function onKeyDown(event: KeyboardEvent) {
    // 输入法选词时的回车不归我们管。
    if (event.nativeEvent.isComposing) return;
    if (choosing) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setClosed(true);
        return;
      }
      if (found.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        const next = (active + (event.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length;
        setActive(next);
        document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' });
        return;
      }
      const picked = found[active];
      if (picked && (event.key === 'Enter' || event.key === 'Tab')) {
        event.preventDefault();
        choose(picked);
        return;
      }
    }
    if (event.key === 'Backspace' && !draft.text && skill) {
      setSkill(null);
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  const online = magpie?.state === 'online' ? magpie : null;
  const known = [...CLAUDE_MODELS, ...(online ? [...online.groups, ...online.models] : [])].some(
    (model) => model.id === draft.model,
  );

  return (
    <div className="composer-area">
      {problem && (
        <p className="modal-error error" role="alert">
          {problem}
        </p>
      )}
      {choosing && (
        <div className="skill-menu">
          <div id={listId} role="listbox" aria-label="选择 skill">
            {found.map((candidate, index) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: 键盘操作由输入框统一处理。
              <div
                key={candidate.id}
                id={`${listId}-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={index === active}
                className="palette-item"
                onMouseMove={() => setActive(index)}
                onClick={() => choose(candidate)}
              >
                <strong className="nowrap">/{candidate.name}</strong>
                <span className="muted small ellipsis">{candidate.description}</span>
                <span className="muted small nowrap push">
                  {candidate.source === 'project' ? '项目' : '个人'}
                </span>
              </div>
            ))}
          </div>
          {found.length === 0 && (
            <p className="muted small list-empty">
              没有匹配的 skill。可以放在项目的 .claude/skills，或你的主目录 ~/.claude/skills。
            </p>
          )}
        </div>
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 拖放只是补充，按钮和粘贴也能加图片。 */}
      <div
        className="composer-box"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void addImages([...event.dataTransfer.files]);
        }}
      >
        {(skill || images.length > 0) && (
          <div className="attachments">
            {skill && (
              <span className="tag skill-chip">
                /{skill.name}
                <button
                  type="button"
                  className="remove"
                  aria-label={`不用 ${skill.name}`}
                  onClick={() => setSkill(null)}
                >
                  ×
                </button>
              </span>
            )}
            {images.map((image, index) => (
              <span key={image.key} className="thumbnail">
                <img src={image.thumbnail} alt={`第 ${index + 1} 张图片`} />
                <button
                  type="button"
                  className="remove"
                  aria-label={`移除第 ${index + 1} 张图片`}
                  onClick={() => setImages((all) => all.filter((one) => one !== image))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={field}
          rows={2}
          aria-label={placeholder}
          aria-controls={choosing ? listId : undefined}
          aria-activedescendant={found.length > 0 ? `${listId}-${active}` : undefined}
          placeholder={placeholder}
          value={draft.text}
          onChange={(event) => {
            change({ text: event.target.value });
            setClosed(false);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            const files = [...event.clipboardData.files];
            if (files.length === 0) return;
            event.preventDefault();
            void addImages(files);
          }}
        />
        <div className="composer-bar">
          <input
            ref={picker}
            type="file"
            hidden
            multiple
            accept={IMAGE_TYPES.join(',')}
            onChange={(event) => {
              void addImages([...(event.target.files ?? [])]);
              event.target.value = '';
            }}
          />
          <button type="button" className="chip" onClick={() => picker.current?.click()}>
            图片
          </button>
          <button
            type="button"
            className="chip"
            disabled={!!draft.text && !choosing}
            title={draft.text && !choosing ? '清空输入后再选 skill' : undefined}
            onClick={() => {
              change({ text: choosing ? '' : '/' });
              setClosed(false);
              setActive(0);
              field.current?.focus();
            }}
          >
            Skill
          </button>
          <select
            aria-label="模型"
            className="chip"
            value={draft.model}
            onChange={(event) => change({ model: event.target.value })}
          >
            <option value="">{defaultModel}</option>
            <optgroup label="Claude">
              {CLAUDE_MODELS.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </optgroup>
            {online && online.groups.length > 0 && (
              <optgroup label="magpie 路由组">
                {online.groups.map((model) => (
                  <option key={model.id}>{model.id}</option>
                ))}
              </optgroup>
            )}
            {online && online.models.length > 0 && (
              <optgroup label="magpie">
                {online.models.map((model) => (
                  <option key={model.id}>{model.id}</option>
                ))}
              </optgroup>
            )}
            {draft.model && !known && <option>{draft.model}</option>}
          </select>
          <select
            aria-label="思考程度"
            className="chip"
            value={draft.effort}
            onChange={(event) => change({ effort: event.target.value as Effort | '' })}
          >
            <option value="">思考：默认</option>
            {EFFORTS.map((effort) => (
              <option key={effort} value={effort}>
                思考：{EFFORT_LABEL[effort]}
              </option>
            ))}
          </select>
          {running ? (
            <button
              type="button"
              className="button push"
              onClick={() => void window.alveary.stopSession(threadId)}
            >
              停下
            </button>
          ) : (
            <button
              type="button"
              className="button button-primary push"
              disabled={empty || sending}
              onClick={() => void send()}
            >
              发送
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
