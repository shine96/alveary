export interface AuditEntry {
  id: string;
  hiveId: string;
  at: string;
  /** `user`，或执行操作的 Bot 名字。 */
  actor: string;
  action: string;
  basis: string;
}
