import type { Access } from '@shared/access';
import type { Provider } from '@shared/providers';
import { IMAGE_TYPES, type ImageInput, MAX_FILES, MAX_IMAGES, type Skill } from '@shared/session';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { ModelSelect } from '../../components/ModelSelect';
import { AccessMenu } from './AccessMenu';
import { toImageInput } from './images';
import { filterSlash, slashAt } from './slash';

/** `/` 菜单里的一项：添加内容、操作对话，或选择 skill。 */
interface Option {
  id: string;
  name: string;
  about: string;
  /** 不显示，只用来搜索。 */
  keywords?: string;
  group: string;
  run(): void;
}

interface Draft {
  text: string;
  model: string;
}

/** 切换页面后再回来，没发出去的内容和选择还在。 */
const drafts = new Map<string, Draft>();
const EMPTY: Draft = { text: '', model: '' };

interface ComposerProps {
  hiveId: string;
  threadId: string;
  placeholder: string;
  running: boolean;
  /** 这段对话的权限，执行中也能改，马上生效。 */
  access: Access;
  inProject: boolean;
  onAccess(access: Access): void;
  /** 有内容可以清空时才有。 */
  onClear?(): void;
  /** 有它才能选模型。 */
  providers: Provider[] | undefined;
}

export function Composer({
  hiveId,
  threadId,
  placeholder,
  running,
  access,
  inProject,
  onAccess,
  onClear,
  providers,
}: ComposerProps) {
  const draftKey = `${hiveId}/${threadId}`;
  const [draft, setDraft] = useState(drafts.get(draftKey) ?? EMPTY);
  const [images, setImages] = useState<(ImageInput & { key: string })[]>([]);
  const [skill, setSkill] = useState<Skill | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [caret, setCaret] = useState(draft.text.length);
  const [closed, setClosed] = useState(false);
  const [active, setActive] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** 改完文字后光标要放回哪里。 */
  const caretAfter = useRef<number | null>(null);
  const listId = useId();

  const change = (patch: Partial<Draft>) => {
    const next = { ...draft, ...patch };
    drafts.set(draftKey, next);
    setDraft(next);
  };

  const slash = closed ? null : slashAt(draft.text, caret);
  const options: Option[] = [
    {
      id: 'files',
      name: '添加文件',
      about: '从电脑里选，Bot 可以直接读取',
      keywords: 'file',
      group: '添加',
      run: () => void addFiles(),
    },
    {
      id: 'images',
      name: '添加图片',
      about: '也可以直接粘贴或拖进来',
      keywords: 'image',
      group: '添加',
      run: () => picker.current?.click(),
    },
    ...(onClear && !running
      ? [
          {
            id: 'clear',
            name: '清空对话',
            about: '从头开始聊',
            keywords: 'clear',
            group: '操作',
            run: onClear,
          },
        ]
      : []),
    ...(skills ?? []).map((one) => ({
      id: one.id,
      name: one.name,
      about: one.description,
      group: one.source === 'project' ? '项目 skill' : '个人 skill',
      run: () => setSkill(one),
    })),
  ];
  const found = slash ? filterSlash(options, draft.text, slash) : [];
  // 写在句子里的 / 没有匹配时，多半只是普通文字，不打扰。
  const choosing = !!slash && (found.length > 0 || slash.start === 0);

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
    if (caretAfter.current === null) return;
    element.setSelectionRange(caretAfter.current, caretAfter.current);
    caretAfter.current = null;
  }, [draft.text]);

  /** 去掉输入的 `/词`，再执行选中的一项。 */
  function choose(option: Option) {
    if (slash) {
      const { start, query } = slash;
      change({ text: draft.text.slice(0, start) + draft.text.slice(start + 1 + query.length) });
      setCaret(start);
      caretAfter.current = start;
    }
    setActive(0);
    field.current?.focus();
    option.run();
  }

  async function addFiles() {
    const picked = await window.alveary.pickFiles();
    field.current?.focus();
    const all = [...new Set([...files, ...picked])];
    setFiles(all.slice(0, MAX_FILES));
    setProblem(all.length > MAX_FILES ? `一次最多 ${MAX_FILES} 个文件，多出的没有添加` : null);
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
    else if (usable.length < files.length)
      setProblem('只支持 PNG、JPEG、GIF 和 WebP 图片，其他文件请输入 / 添加');
    else setProblem(null);
  }

  const empty = !draft.text.trim() && !skill && images.length + files.length === 0;

  async function send() {
    if (empty || running || sending) return;
    setSending(true);
    const reason = await window.alveary.sendPrompt({
      hiveId,
      threadId,
      text: draft.text,
      images: images.map(({ mediaType, data, thumbnail }) => ({ mediaType, data, thumbnail })),
      files,
      ...(skill ? { skillId: skill.id } : {}),
      ...(providers && draft.model ? { model: draft.model } : {}),
    });
    setSending(false);
    setProblem(reason);
    if (reason) return;
    change({ text: '' });
    setImages([]);
    setFiles([]);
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

  return (
    <div className="composer-area">
      {problem && (
        <p className="modal-error error" role="alert">
          {problem}
        </p>
      )}
      {choosing && (
        <div className="skill-menu">
          <div id={listId} role="listbox" aria-label="添加内容或选择 skill">
            {found.map((option, index) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: 键盘操作由输入框统一处理。
              <div
                key={option.id}
                id={`${listId}-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={index === active}
                className="palette-item"
                onMouseMove={() => setActive(index)}
                onClick={() => choose(option)}
              >
                <strong className="nowrap">{option.name}</strong>
                <span className="muted small ellipsis">{option.about}</span>
                <span className="muted small nowrap push">{option.group}</span>
              </div>
            ))}
          </div>
          {found.length === 0 && <p className="muted small list-empty">没有匹配的操作或 skill。</p>}
          {skills?.length === 0 && (
            <p className="muted small list-empty">
              还没有 skill。可以放在项目的 .claude/skills，或你的主目录 ~/.claude/skills。
            </p>
          )}
        </div>
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 拖放只是补充，菜单和粘贴也能加图片。 */}
      <div
        className="composer-box"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void addImages([...event.dataTransfer.files]);
        }}
      >
        {(skill || images.length + files.length > 0) && (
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
            {files.map((file) => (
              <span key={file} className="tag skill-chip" title={file}>
                {file.split(/[/\\]/).at(-1)}
                <button
                  type="button"
                  className="remove"
                  aria-label={`移除 ${file}`}
                  onClick={() => setFiles((all) => all.filter((one) => one !== file))}
                >
                  ×
                </button>
              </span>
            ))}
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
            setCaret(event.target.selectionStart);
            setClosed(false);
            setActive(0);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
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
              field.current?.focus();
            }}
          />
          <AccessMenu value={access} inProject={inProject} onChange={onAccess} />
          {providers && (
            <ModelSelect
              label="模型"
              className="chip"
              value={draft.model}
              defaultLabel="各 Bot 自己的模型"
              providers={providers}
              onChange={(model) => change({ model })}
            />
          )}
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
