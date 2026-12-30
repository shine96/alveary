/** 怎样装上：`reload` 只重新加载界面，`restart` 重启后换代码，`install` 换掉整个应用。 */
export type ReadyUpdate = 'reload' | 'restart' | 'install';

export type UpdateState =
  /** 开发模式，或没有安装包的系统。 */
  | { status: 'unsupported' }
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'latest' }
  | { status: 'downloading'; version: string; percent: number }
  /** 已经下载并校验，退出或重启时安装。 */
  | { status: 'ready'; version: string; kind: ReadyUpdate }
  | { status: 'failed'; message: string };
