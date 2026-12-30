import type { Bee, Hive } from '@shared/hive';
import type { SessionItem } from '@shared/session';
import { leadOf } from '@shared/team';
import type { TeamTool } from '../agents/driver';

type TeamItem = Extract<SessionItem, { kind: 'team' }>;

export interface TeamWork {
  hive: Hive;
  prompt: string;
  /** 让一个 Bot 执行一轮，返回它最后说的话。出错时抛出。 */
  turn(bee: Bee, prompt: string, options: { brief: string; tools: TeamTool[] }): Promise<string>;
  /** 显示在对话里，并记进 Waggle。 */
  record(event: Omit<TeamItem, 'id' | 'kind'>): void;
  signal: AbortSignal;
}

/** 蜂巢模式下，一个 Bot 最多因为同伴的消息被叫醒几次，防止互相回话停不下来。 */
const MAX_TURNS = 4;

const describe = (bee: Bee) =>
  `- ${bee.name}：${bee.role}${bee.instructions ? `。${bee.instructions.slice(0, 300)}` : ''}`;

const textInput = (input: Record<string, unknown>, key: string) =>
  typeof input[key] === 'string' ? input[key].trim() : '';

/** 负责人拆分工作，用 `assign` 派给其他 Bot，拿到结果后汇总。 */
export async function orchestrate(work: TeamWork): Promise<void> {
  const { hive, prompt, turn, record } = work;
  const lead = leadOf(hive);
  if (!lead) return;
  const others = hive.bees.filter((bee) => bee !== lead);
  if (others.length === 0) {
    await turn(lead, prompt, { brief: '', tools: [] });
    return;
  }

  // 一个 Bot 同一时间只做一件事，派给它的下一件排队等。
  const queues = new Map<string, Promise<unknown>>();
  const assign: TeamTool = {
    name: 'assign',
    description:
      '把一件工作交给一个 Bot，等它做完后返回结果。互不依赖的工作可以在同一次回复里多次调用，它们会同时进行。',
    input: { bot: 'Bot 的名字', task: '完整的任务说明。对方看不到你和用户的对话' },
    async run(input) {
      const task = textInput(input, 'task');
      const worker = others.find((bee) => bee.name === textInput(input, 'bot'));
      if (!worker) return `没有这个 Bot。可以选：${others.map((bee) => bee.name).join('、')}`;
      if (!task) return '任务说明不能为空';
      record({ beeId: lead.id, to: worker.id, act: 'assign', text: task });
      const previous = queues.get(worker.id) ?? Promise.resolve();
      const result = previous.then(() =>
        turn(worker, `负责人 ${lead.name} 交给你一件工作：\n\n${task}`, {
          brief: `你在团队里工作，负责人是 ${lead.name}。做完后用一段话说明结果、改了哪些文件、还有什么没解决，这段话会交给负责人。`,
          tools: [],
        }),
      );
      const settled = result.catch(
        (error: unknown) => `没有完成：${error instanceof Error ? error.message : String(error)}`,
      );
      queues.set(worker.id, settled);
      return (await settled) || '做完了，没有留下说明';
    },
  };
  const brief = [
    '你是这个团队的负责人。先想清楚怎么拆分，再用 assign 工具把工作派给合适的 Bot，最后检查结果并向用户汇总。',
    '很小的事可以自己做。两个 Bot 不要同时改同一个文件。',
    `团队里的其他 Bot：\n${others.map(describe).join('\n')}`,
  ].join('\n');
  await turn(lead, prompt, { brief, tools: [assign] });
}

/** 所有 Bot 同时开始，自己认领工作，用消息协作，直到都做完并且没有未读消息。 */
export async function swarm(work: TeamWork): Promise<void> {
  const { hive, prompt, turn, record, signal } = work;
  const claims: string[] = [];
  const inbox = new Map<string, string[]>(hive.bees.map((bee) => [bee.id, []]));
  const turns = new Map<string, number>();
  const active = new Map<string, Promise<void>>();
  const board = () => (claims.length > 0 ? claims.join('\n') : '还没有人认领');

  const toolsFor = (bee: Bee): TeamTool[] => [
    {
      name: 'claim',
      description: '认领一部分工作，返回所有人已经认领的内容。发现和别人重复时，换一部分做。',
      input: { task: '你要做的部分，写清楚会改哪些文件' },
      async run(input) {
        const task = textInput(input, 'task');
        if (!task) return '认领内容不能为空';
        const before = board();
        claims.push(`- ${bee.name}：${task}`);
        record({ beeId: bee.id, to: 'hive', act: 'claim', text: task });
        return `已认领。在你之前：\n${before}`;
      },
    },
    {
      name: 'board',
      description: '查看所有人认领了什么，以及同伴发给你的新消息。',
      input: {},
      async run() {
        const messages = inbox.get(bee.id)?.splice(0) ?? [];
        return `认领情况：\n${board()}\n\n新消息：\n${messages.join('\n') || '没有'}`;
      },
    },
    {
      name: 'tell',
      description: '给一个同伴或所有人发消息，例如交接结果、提问或指出问题。没有必要的寒暄不要发。',
      input: { to: '同伴的名字，或“所有人”', message: '消息内容' },
      async run(input) {
        const to = textInput(input, 'to');
        const message = textInput(input, 'message');
        if (!message) return '消息不能为空';
        const peers = hive.bees.filter((peer) => peer !== bee);
        const receivers = to === '所有人' ? peers : peers.filter((peer) => peer.name === to);
        if (receivers.length === 0) {
          return `没有这个同伴。可以选：${peers.map((peer) => peer.name).join('、')}、所有人`;
        }
        const [only] = receivers;
        record({
          beeId: bee.id,
          to: receivers.length === 1 && only ? only.id : 'hive',
          act: 'tell',
          text: message,
        });
        const missed = receivers.filter((peer) => !deliver(peer, `${bee.name}：${message}`));
        return missed.length > 0
          ? `已发出，但 ${missed.map((peer) => peer.name).join('、')} 这次不会再处理新消息了`
          : '已发出';
      },
    },
  ];

  const loop = async (bee: Bee, first: string) => {
    let next = first;
    while (next && !signal.aborted) {
      turns.set(bee.id, (turns.get(bee.id) ?? 0) + 1);
      const peers = hive.bees.filter((peer) => peer !== bee);
      const brief = [
        '你和同伴一起完成用户交代的工作，没有负责人，大家同时开始。',
        '先用 claim 认领适合你角色的部分，再动手。不要做别人认领的，也不要改别人正在改的文件。',
        '需要对方配合或交接结果时用 tell，想看进展时用 board。没有适合你的部分就说明原因并结束，不要硬找事做。',
        '做完后用一段话向用户说明你的结果。',
        `你的同伴：\n${peers.map(describe).join('\n')}`,
      ].join('\n');
      // 一个 Bot 出错不影响其他 Bot，错误已经显示在对话里。
      await turn(bee, next, { brief, tools: toolsFor(bee) }).catch(() => undefined);
      const messages = canWake(bee) ? (inbox.get(bee.id)?.splice(0) ?? []) : [];
      next = messages.length > 0 ? `同伴发来了消息：\n${messages.join('\n')}` : '';
    }
    active.delete(bee.id);
  };
  const canWake = (bee: Bee) => (turns.get(bee.id) ?? 0) < MAX_TURNS;
  /** 返回对方还会不会看到这条消息。 */
  const deliver = (bee: Bee, message: string): boolean => {
    if (active.has(bee.id)) {
      inbox.get(bee.id)?.push(message);
      return true;
    }
    if (!canWake(bee) || signal.aborted) return false;
    active.set(bee.id, loop(bee, `同伴发来了消息：\n${message}`));
    return true;
  };

  for (const bee of hive.bees) active.set(bee.id, loop(bee, prompt));
  // 等待期间可能有 Bot 被叫醒，所以要等到一个都不剩。
  while (active.size > 0) await Promise.all(active.values());
}
