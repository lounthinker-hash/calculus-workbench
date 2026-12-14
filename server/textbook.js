import { buildSectionSources } from './sectionSources.js';
import { readUnits } from './units.js';

export const TEXTBOOK_NAME = '同济大学数学系《高等数学》（第八版）上册';

export function textbookSourceRules(courseRoot, unit, chapter, mode = 'section') {
  // Manual chapter-wide runs carry the chapter metadata without its learning-path unit.
  if (!unit && chapter?.unitId && (mode === 'capstone' || chapter.kind === 'capstone')) {
    unit = readUnits(courseRoot).find((item) => item.id === chapter.unitId);
  }
  return [
    '【本次资料与题源】',
    `以${TEXTBOOK_NAME}转写正文为准，按教材组织定义、定理条件、例题及习题。配套课件、平时作业（已发布小节）、往年期末卷、练习集用于判断本节考法和选题。KIRA 和视频用于补充讲法与题型，注意各自的勘误。`,
    '题号、书页和 PDF 页分别以对应原题正文为据。索引用于定位；归入某节不等于题干或解法相同。保留来源的原例号、大小题号及区分重号的页码，视频用 BV 号和讲解时间定位。',
    '逐题在 source 写明「原题＋坐标」「改编自＋坐标」或「自拟」。只有题干、条件与原题一致才可标作原题。缺原文时标明待核，不猜编号。教材与课程常规范围外、仅数三、拓展备查的题不列入常规训练。',
    '精讲示范可以完整解答。独立练习与留测题的答案保存在工作台折叠的 keySteps 中，题面、标题和讲义正文保留给学生尝试。',
    '下面提供的是服务端从课程文件提取的内容。文件名与行号仅用于引用，API 模型无法自行访问本机文件。只按已提供正文核对；缺少题面或条件时标记待核。仅回复请求的结果。',
    buildSectionSources({ courseRoot, unit, chapter, mode }),
  ].filter(Boolean).join('\n');
}
