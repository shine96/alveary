import type { AuditEntry } from '@shared/audit';
import type { Hive } from '@shared/hive';
import { LEVEL_LABEL, RULE_IDS, RULES } from '@shared/rules';
import { useEffect, useState } from 'react';
import { Filters } from '../../components/Filters';
import { formatTime } from '../../format';
import type { Dispatch } from '../../useHives';

const PAGE_SIZE = 50;

interface PropolisViewProps {
  hive: Hive;
  dispatch: Dispatch;
}

export function PropolisView({ hive, dispatch }: PropolisViewProps) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [saved, setSaved] = useState(false);

  // hive 每次改动都会换成新对象，正好用来触发重新读取。
  useEffect(() => {
    let current = true;
    void window.alveary.listAudit(hive.id).then((list) => {
      if (current) setEntries(list);
    });
    return () => {
      current = false;
    };
  }, [hive]);

  return (
    <main className="page">
      <header className="page-header">
        <h1>
          Propolis <small>治理</small>
        </h1>
        <button
          type="button"
          className="button"
          onClick={() =>
            void dispatch({ type: 'hive.setPaused', hiveId: hive.id, paused: !hive.paused })
          }
        >
          {hive.paused ? '全部恢复' : '停下所有 Bot'}
        </button>
      </header>
      {hive.paused && (
        <p className="banner" role="status">
          所有 Bot 已停下，不会开始新的操作。
        </p>
      )}
      <section>
        <h2>哪些事要先问你</h2>
        <p className="muted small">对这个项目里的所有 Bot 生效。</p>
        <div className="rules">
          {RULE_IDS.map((rule) => (
            <div key={rule} className="rule">
              <span className="nav-name">{RULES[rule].label}</span>
              <Filters
                label={RULES[rule].label}
                options={RULES[rule].levels.map((level) => ({
                  value: level,
                  label: LEVEL_LABEL[level],
                }))}
                value={hive.rules[rule]}
                onChange={(level) =>
                  void dispatch({ type: 'rule.set', hiveId: hive.id, rule, level })
                }
              />
            </div>
          ))}
        </div>
      </section>
      <section>
        <div className="page-header">
          <div>
            <h2>审计记录</h2>
            <p className="muted small">保存在这台电脑上，删除项目后仍然保留。</p>
          </div>
          <button
            type="button"
            className="button"
            disabled={entries.length === 0}
            onClick={async () => setSaved(await window.alveary.exportAudit(hive.id))}
          >
            {saved ? '已导出' : '导出 CSV'}
          </button>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">时间</th>
              <th scope="col">谁</th>
              <th scope="col">做了什么</th>
              <th scope="col">依据</th>
            </tr>
          </thead>
          <tbody>
            {entries.slice(0, limit).map((entry) => (
              <tr key={entry.id}>
                <td className="muted nowrap">{formatTime(entry.at)}</td>
                <td className="nowrap">{entry.actor === 'user' ? '你' : entry.actor}</td>
                <td>{entry.action}</td>
                <td className="muted nowrap">{entry.basis}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {entries.length > limit && (
          <button type="button" className="button more" onClick={() => setLimit(limit + PAGE_SIZE)}>
            再显示 {Math.min(PAGE_SIZE, entries.length - limit)} 条
          </button>
        )}
      </section>
    </main>
  );
}
