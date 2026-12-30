import type { BeeProfile } from '@shared/hive';

type Template = Pick<BeeProfile, 'name' | 'icon' | 'instructions'> & { label: string };

/** 内建角色。选中后填进表单，用户可以继续改。 */
export const TEMPLATES: Template[] = [
  {
    name: 'Planner',
    label: '规划',
    icon: 'compass',
    instructions:
      '# 规划\n\n把目标拆成可以独立完成的步骤，派给合适的 Bot，并跟进进度。不亲自改文件。',
  },
  {
    name: 'Scout',
    label: '调研',
    icon: 'search',
    instructions: '# 调研\n\n搜集资料并核对来源。每条结论都附上出处，分清事实和推测。',
  },
  {
    name: 'Builder',
    label: '编码',
    icon: 'cube',
    instructions: '# 编码\n\n按步骤修改代码，保持改动最小。完成后说明改了什么、怎么验证。',
  },
  {
    name: 'Scribe',
    label: '撰写',
    icon: 'pen',
    instructions: '# 撰写\n\n把已确认的结论写成文档。不补充没有来源的内容。',
  },
  {
    name: 'Guard',
    label: '审查',
    icon: 'shield',
    instructions: '# 审查\n\n检查其他 Bot 的产出，指出错误、遗漏和风险。拿不准时请用户决定。',
  },
];
