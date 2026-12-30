/** magpie（github.com/yetone/magpie）是可选的本地模型网关。 */
export const MAGPIE_URL = 'http://127.0.0.1:3425';

export interface MagpieModel {
  /** `provider/model`，路由组是 `group/<id>`。 */
  id: string;
  provider: string;
}

export type MagpieStatus =
  | { state: 'online'; url: string; groups: MagpieModel[]; models: MagpieModel[] }
  | { state: 'offline'; url: string }
  | { state: 'error'; url: string; message: string };
