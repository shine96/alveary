import type { Bee, Decision, Hive } from '@shared/hive';
import { defaultRules } from '@shared/rules';
import type { ReducerContext } from './reducer';

/** 用来了解界面的示例，不对应任何真实运行。界面上必须标明“示例”。 */
export function createSampleHive({ now, newId }: ReducerContext): Hive {
  const minutesAgo = (minutes: number) =>
    new Date(Date.parse(now) - minutes * 60_000).toISOString();
  const DAY = 24 * 60;
  const planB = newId();

  const bee = (
    id: string,
    name: string,
    role: string,
    icon: Bee['icon'],
    runtimeId: string,
    status: Bee['status'],
    activity: string,
  ): Bee => ({ id, name, role, icon, runtimeId, status, activity, instructions: role, model: '' });

  const votes = (entries: [string, Decision['votes'][number]['choice'], string][]) =>
    entries.map(([beeId, choice, reason]) => ({ beeId, choice, reason }));

  return {
    id: newId(),
    name: 'Q4 市场研究',
    goal: '比较三家竞品的定价，给出 Q4 定价建议和一份简报。',
    sample: true,
    paused: false,
    mode: 'hive',
    at: now,
    bees: [
      bee('forager-b', 'Forager-B', '定价建模', 'cube', 'pi', 'running', '正在计算方案 B 的毛利率'),
      bee('forager-a', 'Forager-A', '财报拆解', 'chart', 'codex', 'running', '正在拆解季度财报'),
      {
        ...bee(
          'guard-01',
          'Guard-01',
          '合规审查',
          'shield',
          'claude-code',
          'waiting',
          '在等你确认跨境客户的调价条款',
        ),
        waitingFor: planB,
      },
      bee('scribe-01', 'Scribe-01', '研报撰稿', 'pen', 'claude-code', 'running', '正在写第二章'),
      bee('forager-c', 'Forager-C', '客户访谈', 'chat', 'opencode', 'idle', '访谈纪要已入库'),
      bee('scout-02', 'Scout-02', '渠道采集', 'search', 'gemini', 'idle', '已交出渠道数据'),
      bee(
        'scout-01',
        'Scout-01',
        '竞品探查',
        'compass',
        'claude-code',
        'running',
        '正在核对竞品的席位门槛',
      ),
    ],
    waggle: [
      {
        id: newId(),
        from: 'forager-c',
        to: 'scribe-01',
        at: minutesAgo(9),
        kind: 'handoff',
        text: '8 位客户里有 5 位更看重锁价，而不是更低的单价。',
        basis: '客户访谈纪要',
      },
      {
        id: newId(),
        from: 'scout-02',
        to: 'scout-01',
        at: minutesAgo(6),
        kind: 'conclusion',
        text: '渠道侧没有发现新的折扣政策。',
        basis: '12 份渠道报价',
      },
      {
        id: newId(),
        from: 'scout-01',
        to: 'forager-b',
        at: minutesAgo(4),
        kind: 'handoff',
        text: '三家竞品把企业版门槛降到 50 席，并附年度锁价。',
        basis: '竞品 A、B、C 定价页',
      },
      {
        id: newId(),
        from: 'forager-a',
        to: 'forager-b',
        at: minutesAgo(3),
        kind: 'handoff',
        text: '按 Q3 续费留存测算，方案 B 可提升毛利率，建议提交共识。',
        basis: '三家上市公司季度财报',
      },
      {
        id: newId(),
        from: 'scribe-01',
        to: 'comb',
        at: minutesAgo(2),
        kind: 'conclusion',
        text: '前两章结论已写入初稿，等 Guard-01 复核。',
        basis: 'Q4 定价与竞品简报.md',
      },
      {
        id: newId(),
        from: 'guard-01',
        to: 'quorum',
        at: minutesAgo(1),
        kind: 'ask',
        text: '跨境客户自动调价是否满足欧盟与中国的合规要求，需要人工确认。',
        basis: '定价方案 B 第 3 条，合规清单',
        decisionId: planB,
      },
    ],
    memories: [
      {
        id: newId(),
        kind: 'fact',
        title: '竞品企业版门槛已降到 50 席',
        body: '竞品 A 从 100 席降到 50 席，三家都附年度锁价。',
        source: '竞品 A、B、C 定价页',
        scope: 'hive',
        author: 'scout-01',
        at: minutesAgo(4),
        enabled: true,
      },
      {
        id: newId(),
        kind: 'rule',
        title: '对外价格调整必须由人批准',
        body: '任何对外生效的价格变动，都要先经你批准。',
        source: '你说的',
        scope: 'hive',
        author: 'user',
        at: minutesAgo(2 * DAY),
        enabled: true,
      },
      {
        id: newId(),
        kind: 'rule',
        title: '简报用中文，术语保留英文',
        body: '正文用中文写，产品名和行业术语保留英文。',
        source: '你说的',
        scope: 'scribe-01',
        author: 'user',
        at: minutesAgo(3 * DAY),
        enabled: true,
      },
      {
        id: newId(),
        kind: 'decision',
        title: '不采用方案 A',
        body: '方案 A 会压低中小客户的续费率。',
        source: '共识记录',
        scope: 'hive',
        author: 'forager-b',
        at: minutesAgo(DAY),
        enabled: true,
      },
      {
        id: newId(),
        kind: 'file',
        title: 'Q4 定价与竞品简报.md',
        body: '简报初稿，已写完前两章。',
        source: '项目文件夹',
        scope: 'hive',
        author: 'scribe-01',
        at: minutesAgo(2),
        enabled: true,
      },
    ],
    decisions: [
      {
        id: planB,
        title: '采纳定价方案 B',
        detail: '企业版门槛改为 50 席，并提供年度锁价。它涉及合规，也会改变对外价格。',
        at: minutesAgo(3),
        needsUser: true,
        votes: votes([
          ['forager-b', 'agree', '测算显示方案 B 的毛利率高于方案 A。'],
          ['forager-a', 'agree', '和 Q3 续费留存数据一致。'],
          ['scout-01', 'agree', '三家竞品都已采用 50 席门槛。'],
          ['scribe-01', 'agree', '结论清楚，可以写进简报。'],
          ['guard-01', 'pending', '跨境自动调价要先由人确认。'],
        ]),
      },
      {
        id: newId(),
        title: '不采用方案 A',
        detail: '维持 100 席门槛会压低中小客户的续费率。',
        at: minutesAgo(DAY),
        needsUser: false,
        votes: votes([
          ['forager-b', 'agree', '毛利率更低。'],
          ['forager-a', 'agree', '续费留存会下降。'],
          ['scout-01', 'agree', '门槛高于所有竞品。'],
          ['guard-01', 'agree', '没有合规问题。'],
          ['scribe-01', 'disagree', '想先补充客户访谈。'],
        ]),
      },
    ],
    rules: defaultRules(),
    honey: {
      title: 'Q4 定价与竞品简报.md',
      sections: [
        { title: '竞品与渠道格局', status: '已核对' },
        { title: '定价方案 B 测算', status: '撰写中' },
        { title: '合规与风险附录', status: '等你确认' },
      ],
    },
  };
}
